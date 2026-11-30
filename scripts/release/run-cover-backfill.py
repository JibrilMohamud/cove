#!/usr/bin/env python3
"""Resume a manifest-bound public-domain cover batch using GitHub OIDC."""
import concurrent.futures
import hashlib
import importlib.util
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "extract", Path(__file__).resolve().parents[1] / "extract-epub-covers.py"
)
extract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extract)
origin = "https://cove-epub-cover-backfill.cove-jibrilmohamud.workers.dev"
shard = int(sys.argv[1])
lock = threading.Lock()
token = ""
expiry = 0


def identity():
    global token, expiry
    with lock:
        if time.time() >= expiry:
            url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
            url += "&" if "?" in url else "?"
            url += urllib.parse.urlencode({"audience": "cove-epub-cover-backfill"})
            req = urllib.request.Request(url, headers={
                "Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]
            })
            with urllib.request.urlopen(req, timeout=30) as response:
                token = json.load(response)["value"]
            expiry = time.time() + 180
        return token


def call(path, method="GET", data=None, extra=None, attempts=6):
    for attempt in range(attempts):
        try:
            headers = {"Authorization": "Bearer " + identity(), **(extra or {})}
            req = urllib.request.Request(origin + path, data=data, headers=headers, method=method)
            with urllib.request.urlopen(req, timeout=100) as response:
                limit = extract.MAX_EPUB if path.startswith("/source/") else 2 * 1024 * 1024
                result = response.read(limit + 1)
                if len(result) > limit:
                    raise ValueError("response too large")
                return result
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if error.code not in (403, 429, 500, 502, 503, 504):
                raise
        except (OSError, TimeoutError):
            pass
        time.sleep(min(30, 2 ** attempt))
    raise RuntimeError("batch gateway unavailable")


def process(row):
    identifier = row["id"]
    suffix = "/" + str(shard) + "/" + identifier
    try:
        if call("/thumb" + suffix, "HEAD") is not None:
            return identifier, "existing"
        data = call("/source" + suffix)
        if data is None or hashlib.sha256(data).hexdigest() != row["sha256"]:
            return identifier, "source-mismatch"
        cover, method, _ = extract.extract(data)
        if len(cover) > 512 * 1024:
            return identifier, "oversized-cover"
        receipt = json.loads(call("/thumb" + suffix, "PUT", cover, {
            "Content-Type": "image/webp", "x-cover-method": method
        }))
        if receipt["sha256"] != hashlib.sha256(cover).hexdigest():
            return identifier, "receipt-mismatch"
        return identifier, method
    except Exception as error:
        return identifier, "failed:" + type(error).__name__


rows = json.loads(call("/manifest/" + str(shard), attempts=45))
counts = {}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for number, (identifier, result) in enumerate(pool.map(process, rows), 1):
        counts[result] = counts.get(result, 0) + 1
        if number % 100 == 0:
            print(json.dumps({"shard": shard, "processed": number, "counts": counts}), flush=True)
        if result not in ("existing", "declared-cover", "first-page-image", "first-page-text"):
            print(json.dumps({"id": identifier, "result": result}), flush=True)
print(json.dumps({"shard": shard, "total": len(rows), "counts": counts}), flush=True)
if sum(counts.get(k, 0) for k in (
    "existing", "declared-cover", "first-page-image", "first-page-text"
)) != len(rows):
    sys.exit(1)
