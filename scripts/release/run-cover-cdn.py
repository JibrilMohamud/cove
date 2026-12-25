#!/usr/bin/env python3
"""Publish rights-eligible covers to the Cove cover CDN, or revoke/restore them.

The worker (scripts/release/cover-cdn-worker.mjs) decides what is eligible and
checks rights again at write time; this runner only resizes approved covers
into the CDN's fixed widths and uploads them in small bundles.

  run-cover-cdn.py publish [--limit N]
  run-cover-cdn.py revoke  --ids 1,2,3 --reason "why"
  run-cover-cdn.py restore --ids 1,2,3
  run-cover-cdn.py sweep
  run-cover-cdn.py status
  run-cover-cdn.py coverage
"""
import argparse
import concurrent.futures
import hashlib
import io
import json
import os
import re
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

ORIGIN = os.environ.get("COVE_COVER_CDN_ORIGIN", "https://cove-cover-cdn.cove-jibrilmohamud.workers.dev")
AUDIENCE = "cove-cover-cdn"
WIDTHS = (240, 480, 720)
QUALITY = 80
# AVIF at 60 matches WebP at 80 for these covers (PSNR) and is about 12% smaller.
AVIF_QUALITY = 60
AVIF_SPEED = 6
BUNDLE_SIZE = 25
MAX_VARIANT_BYTES = 400 * 1024

_lock = threading.Lock()
_token = ""
_expiry = 0.0


def diagnostic(**data):
    print(json.dumps(data, sort_keys=True), flush=True)


def identity():
    global _token, _expiry
    with _lock:
        if time.time() >= _expiry:
            url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
            url += ("&" if "?" in url else "?") + urllib.parse.urlencode({"audience": AUDIENCE})
            req = urllib.request.Request(
                url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]}
            )
            with urllib.request.urlopen(req, timeout=30) as response:
                _token = json.load(response)["value"]
            _expiry = time.time() + 180
        return _token


def call(path, method="GET", data=None, content_type=None, attempts=6, binary=False):
    for attempt in range(attempts):
        headers = {"Authorization": "Bearer " + identity(), "User-Agent": "CoveCoverCdn/1.0"}
        if content_type:
            headers["Content-Type"] = content_type
        req = urllib.request.Request(ORIGIN + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=300) as response:
                body = response.read(8 * 1024 * 1024 + 1)
                return (body, dict(response.headers)) if binary else json.loads(body)
        except urllib.error.HTTPError as error:
            raw = error.headers.get("x-cove-cover-stage", "")
            stage = raw if re.fullmatch(r"[a-z0-9_]{1,50}", raw) else "edge_or_unknown"
            diagnostic(phase=path.split("/")[1], status=error.code, stage=stage)
            if error.code == 404 and binary:
                return None
            if error.code not in (409, 429, 500, 502, 503, 504):
                raise RuntimeError("cover_cdn_" + stage + "_" + str(error.code)) from None
        except (OSError, TimeoutError):
            diagnostic(phase=path.split("/")[1], stage="transport_error")
        if attempt + 1 < attempts:
            time.sleep(min(60, 2 ** (attempt + 1)))
    raise RuntimeError("cover_cdn_unavailable " + path.split("?")[0])


def encode_avif(resized):
    """The same picture as AVIF, without metadata; smaller settings if too large."""
    for quality in (AVIF_QUALITY, 45):
        buffer = io.BytesIO()
        resized.save(buffer, "AVIF", quality=quality, speed=AVIF_SPEED)
        data = buffer.getvalue()
        if len(data) <= MAX_VARIANT_BYTES:
            return data
    raise ValueError("avif variant too large")


def variants(source):
    """The fixed CDN widths, never upscaled, as lossy WebP without metadata.
    Each variant also carries "avif": the same picture as AVIF."""
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(source)) as image:
        image = ImageOps.exif_transpose(image)
        image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
        if image.width < 16 or image.height < 16 or image.height > 4 * image.width:
            raise ValueError("cover dimensions")
        out = []
        for width in WIDTHS:
            target = min(width, image.width)
            height = max(16, round(image.height * target / image.width))
            resized = image if target == image.width else image.resize((target, height), Image.LANCZOS)
            buffer = io.BytesIO()
            resized.save(buffer, "WEBP", quality=QUALITY, method=4)
            data = buffer.getvalue()
            if len(data) > MAX_VARIANT_BYTES:
                buffer = io.BytesIO()
                resized.save(buffer, "WEBP", quality=60, method=4)
                data = buffer.getvalue()
            if len(data) > MAX_VARIANT_BYTES:
                raise ValueError("variant too large")
            out.append({"width": target, "height": height, "data": data, "avif": encode_avif(resized)})
        return out


def bundle(entries):
    header, bodies = [], []
    for entry in entries:
        rows = {"webp": [], "avif": []}
        for key, field in (("webp", "data"), ("avif", "avif")):
            for variant in entry["variants"]:
                data = variant[field]
                rows[key].append(
                    {
                        "width": variant["width"],
                        "height": variant["height"],
                        "bytes": len(data),
                        "sha256": hashlib.sha256(data).hexdigest(),
                    }
                )
                bodies.append(data)
        header.append(
            {
                "id": entry["id"],
                "assetHash": entry["assetHash"],
                "coverSha": entry["coverSha"],
                "variants": rows["webp"],
                "avif": rows["avif"],
            }
        )
    encoded = json.dumps(header, separators=(",", ":")).encode()
    return struct.pack(">I", len(encoded)) + encoded + b"".join(bodies)


def prepare(item):
    result = call("/source/%s/%s" % (item["id"], item["assetHash"]), binary=True)
    if result is None:
        return None
    body, headers = result
    if hashlib.sha256(body).hexdigest() != item["coverSha"]:
        diagnostic(phase="source", id=item["id"], stage="cover_sha_mismatch")
        return None
    try:
        return {**item, "variants": variants(body)}
    except Exception as error:  # a cover Pillow cannot read stays on the owner route
        diagnostic(phase="resize", id=item["id"], stage=type(error).__name__)
        return None


def upload(chunk):
    return call("/publish", "POST", bundle(chunk), "application/octet-stream")


def publish(limit, shard=""):
    cursor, totals = "", {"scanned": 0, "planned": 0, "published": 0, "skipped": 0, "failed": 0}
    started = time.time()
    query = {"shard": shard} if shard else {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool, concurrent.futures.ThreadPoolExecutor(
        max_workers=3
    ) as uploads:
        while True:
            page = call("/candidates?" + urllib.parse.urlencode({**query, **({"cursor": cursor} if cursor else {})}))
            totals["scanned"] += page["scanned"]
            items = page["items"][: max(0, limit - totals["planned"])] if limit else page["items"]
            totals["planned"] += len(items)
            prepared = [p for p in pool.map(prepare, items) if p]
            totals["failed"] += len(items) - len(prepared)
            chunks = [prepared[i : i + BUNDLE_SIZE] for i in range(0, len(prepared), BUNDLE_SIZE)]
            for result in uploads.map(upload, chunks):
                totals["published"] += len(result["published"])
                totals["skipped"] += len(result["skipped"])
                for key, reason in result["skipped"].items():
                    diagnostic(phase="publish", id=key, skipped=reason)
            diagnostic(phase="page", **totals, seconds=round(time.time() - started))
            cursor = page["cursor"] or ""
            if not cursor or (limit and totals["planned"] >= limit):
                break
    return totals


def ids_argument(raw):
    ids = [x.strip() for x in (raw or "").split(",") if x.strip()]
    if not ids or any(not re.fullmatch(r"[1-9][0-9]{0,9}", x) for x in ids):
        raise SystemExit("--ids must be comma-separated Gutenberg ids")
    return ids


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["publish", "revoke", "restore", "sweep", "status", "coverage"])
    parser.add_argument("--ids")
    parser.add_argument("--reason", default="")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--shard", default="", choices=["", *"123456789"])
    args = parser.parse_args()
    if args.action == "publish":
        diagnostic(phase="done", shard=args.shard, **publish(args.limit, args.shard))
    elif args.action in ("revoke", "restore"):
        body = {"ids": ids_argument(args.ids)}
        if args.action == "revoke":
            if len(args.reason.strip()) < 3:
                raise SystemExit("--reason is required to revoke")
            body["reason"] = args.reason.strip()
        diagnostic(phase=args.action, **call("/" + args.action, "POST", json.dumps(body).encode(), "application/json"))
    elif args.action == "coverage":
        report = call("/coverage")
        diagnostic(phase="coverage", **report)
        if report["missing"]:
            print("::warning::%d published covers lack an AVIF or WebP file" % report["missing"], flush=True)
    elif args.action == "sweep":
        diagnostic(phase="sweep", **call("/sweep", "POST", b"{}", "application/json"))
    status = call("/status")
    diagnostic(phase="status", **status)
    if status.get("alert"):
        print("::error::Cover CDN alert: " + json.dumps(status["alert"]), flush=True)
        sys.exit(1)
    if not status.get("purgeConfigured"):
        print("::error::Cover CDN purge token is not configured", flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
