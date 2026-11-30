#!/usr/bin/env python3
"""Resumable, rights-approved thumbnail backfill into the PRIVATE EPUB R2 bucket.

Manifest is an independently reviewed JSON array of:
{id, object_key, sha256, approved_public_cover: true, approval_reference}.
The approval must cover the extracted artwork or first-page text, not merely
the catalog record. The owner checks current territorial rights at delivery.
Requires Pillow and boto3. Credentials use the standard AWS environment;
R2_ENDPOINT must identify the configured Cloudflare S3 API. No D1 mutations.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlsplit

_spec = importlib.util.spec_from_file_location(
    "extract_epub_covers", Path(__file__).with_name("extract-epub-covers.py"))
extractor = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(extractor)
MAX_THUMBNAIL = 512 * 1024
BUCKET = "cove-production-media"


def approved(row):
    identifier = row.get("id")
    digest = row.get("sha256")
    reference = row.get("approval_reference")
    return (
        isinstance(identifier, str)
        and re.fullmatch(r"(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})", identifier)
        and row.get("object_key") == f"epubs/{identifier}.epub"
        and isinstance(digest, str) and re.fullmatch(r"[a-f0-9]{64}", digest)
        and row.get("approved_public_cover") is True
        and isinstance(reference, str) and 1 <= len(reference) <= 256
        and reference.isascii() and all(32 <= ord(c) < 127 for c in reference)
    )


def process(client, row):
    identifier = row.get("id")
    if not approved(row):
        return {"id": identifier, "status": "denied", "reason": "missing exact cover approval"}
    source = row["sha256"]
    key = f"derived/epub-covers/{identifier}/{source}.webp"
    try:
        existing = client.head_object(Bucket=BUCKET, Key=key)
    except Exception as error:
        code = str(getattr(error, "response", {}).get("Error", {}).get("Code", ""))
        if code not in {"404", "NoSuchKey", "NotFound"}:
            raise
        existing = None
    if existing:
        metadata = existing.get("Metadata", {})
        if (existing.get("ContentType") != "image/webp"
                or not 12 <= existing.get("ContentLength", 0) <= MAX_THUMBNAIL
                or metadata.get("source-sha256") != source
                or metadata.get("approved-public-cover") != "true"
                or metadata.get("approval-reference") != row["approval_reference"]
                or not re.fullmatch(r"[a-f0-9]{64}", metadata.get("cover-sha256", ""))):
            raise ValueError("existing derivative metadata differs; manual review required")
        # Verify existing bytes as well: a metadata match alone is not completion.
        stream = client.get_object(Bucket=BUCKET, Key=key)["Body"]
        try:
            thumbnail = stream.read(MAX_THUMBNAIL + 1)
        finally:
            stream.close()
        if (len(thumbnail) != existing["ContentLength"]
                or hashlib.sha256(thumbnail).hexdigest() != metadata["cover-sha256"]
                or thumbnail[:4] != b"RIFF" or thumbnail[8:12] != b"WEBP"):
            raise ValueError("existing derivative integrity mismatch")
        return {"id": identifier, "status": "verified", "key": key, "source_sha256": source}

    response = client.get_object(Bucket=BUCKET, Key=row["object_key"])
    stream = response["Body"]
    try:
        if response.get("ContentLength", extractor.MAX_EPUB + 1) > extractor.MAX_EPUB:
            raise ValueError("EPUB exceeds size limit")
        data = stream.read(extractor.MAX_EPUB + 1)
    finally:
        stream.close()
    if len(data) > extractor.MAX_EPUB or hashlib.sha256(data).hexdigest() != source:
        raise ValueError("original EPUB integrity mismatch")
    thumbnail, method, _ = extractor.extract(data)
    if (not 12 <= len(thumbnail) <= MAX_THUMBNAIL
            or thumbnail[:4] != b"RIFF" or thumbnail[8:12] != b"WEBP"):
        raise ValueError("thumbnail exceeds size limit or is not WebP")
    digest = hashlib.sha256(thumbnail).hexdigest()
    client.put_object(
        Bucket=BUCKET, Key=key, Body=thumbnail, ContentType="image/webp",
        CacheControl="private, no-store",
        Metadata={"source-sha256": source, "cover-sha256": digest,
                  "approved-public-cover": "true",
                  "approval-reference": row["approval_reference"]})
    uploaded = client.head_object(Bucket=BUCKET, Key=key)
    if (uploaded.get("ContentLength") != len(thumbnail)
            or uploaded.get("Metadata", {}).get("cover-sha256") != digest):
        raise ValueError("uploaded derivative verification failed")
    return {"id": identifier, "status": "published-private", "key": key,
            "source_sha256": source, "cover_sha256": digest, "method": method}


def run(client, rows, receipt, workers=4):
    if not isinstance(rows, list) or not 1 <= workers <= 8:
        raise ValueError("invalid manifest or worker count")
    if any(not isinstance(row, dict) for row in rows):
        raise ValueError("manifest rows must be objects")
    ids = [row.get("id") for row in rows]
    if any(not isinstance(identifier, str) for identifier in ids) or len(set(ids)) != len(ids):
        raise ValueError("invalid or duplicate manifest IDs")
    counts = {}
    receipt.parent.mkdir(parents=True, exist_ok=True)
    with receipt.open("a", encoding="utf-8") as log, ThreadPoolExecutor(max_workers=workers) as pool:
        for offset in range(0, len(rows), workers * 4):
            futures = {pool.submit(process, client, row): row for row in rows[offset:offset + workers * 4]}
            for future in as_completed(futures):
                try:
                    result = future.result()
                except Exception as error:
                    # Do not print SDK response bodies, credentials or signed URLs.
                    result = {"id": futures[future]["id"], "status": "failed",
                              "reason": type(error).__name__}
                counts[result["status"]] = counts.get(result["status"], 0) + 1
                log.write(json.dumps(result, separators=(",", ":")) + "\n")
                log.flush()
            os.fsync(log.fileno())
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("--workers", type=int, default=4, choices=range(1, 9))
    args = parser.parse_args()
    endpoint = urlsplit(os.environ["R2_ENDPOINT"])
    if (endpoint.scheme != "https" or not re.fullmatch(
            r"[a-f0-9]{32}\.r2\.cloudflarestorage\.com", endpoint.netloc)
            or endpoint.path not in ("", "/") or endpoint.query or endpoint.fragment):
        raise ValueError("expected an account-specific Cloudflare R2 endpoint")
    import boto3
    from botocore.config import Config
    client = boto3.client("s3", endpoint_url=endpoint.geturl(), region_name="auto",
                          config=Config(retries={"mode": "standard", "max_attempts": 5},
                                        max_pool_connections=12, read_timeout=60))
    counts = run(client, json.loads(args.manifest.read_text()), args.receipt, args.workers)
    print(json.dumps(counts, sort_keys=True))
    return int(bool(counts.get("denied") or counts.get("failed")))


if __name__ == "__main__":
    raise SystemExit(main())
