#!/usr/bin/env python3
"""Extract an exact ten-book pilot before the manifest-bound full backfill."""
import concurrent.futures
import hashlib
import importlib.util
import json
import os
import re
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
pilot = sys.argv[1] == "--pilot"
repair = sys.argv[1] == "--repair"
exceptions = sys.argv[1] == "--exceptions"
exception_ids = {"3":["12254"],"7":["31030"],"10":["41613","43413","43417","43491"],"11":["44360","45332","46069","46125","46597","47089","47091"],"12":["49499","50428","51235","51563","51564","51565","51566","51863"],"13":["52910","54476","55740"],"14":["56167","56251","58211","59118"],"15":["63126"],"16":["64375","67159","67972"],"17":["68768","71273","71828"],"18":["72144","73531","74473"],"19":["77232","79113","79256","79467"]}
repair_ids = {"0":["105","121","1872","2852"],"1":["4558","4835"],"2":["10879","11304","11707"],"3":["13042","14086","14474","15784"],"4":["17629","18287","19722"],"5":["22321"],"8":["32342"],"10":["42324"],"11":["45907","47560"],"12":["49027","49791","50368"],"14":["57001"],"16":["64626"],"17":["71581"]}
selected_ids = repair_ids if repair else exception_ids if exceptions else None
shards = [0, 2] if pilot else [int(s) for s in selected_ids] if selected_ids else [int(sys.argv[1])]
audience = "cove-epub-cover-backfill" + ("-pilot" if pilot else "")
pilot_ids = ["1002","10019","10020","10021","10022","10023","10024","10025","10026","10027"]
lock = threading.Lock()
token = ""
expiry = 0


def diagnostic(**data):
    print(json.dumps(data, sort_keys=True), flush=True)


def identity():
    global token, expiry
    with lock:
        if time.time() >= expiry:
            url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
            url += "&" if "?" in url else "?"
            url += urllib.parse.urlencode({"audience": audience})
            req = urllib.request.Request(url, headers={
                "Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]
            })
            try:
                with urllib.request.urlopen(req, timeout=30) as response:
                    token = json.load(response)["value"]
            except urllib.error.HTTPError as error:
                raise RuntimeError("github_oidc_http_" + str(error.code)) from None
            except (OSError, ValueError, KeyError):
                raise RuntimeError("github_oidc_transport_or_response") from None
            if not isinstance(token, str) or not token:
                raise RuntimeError("github_oidc_missing_token")
            expiry = time.time() + 180
            diagnostic(phase="github_oidc", outcome="token_received")
        return token


def call(path, method="GET", data=None, extra=None, attempts=5):
    operation = path.split("/")[1]
    for attempt in range(attempts):
        jwt = identity()
        try:
            headers = {
                "Authorization": "Bearer " + jwt,
                "User-Agent": "CoveCoverBackfill/2.0",
                **(extra or {}),
            }
            req = urllib.request.Request(origin + path, data=data, headers=headers, method=method)
            with urllib.request.urlopen(req, timeout=100) as response:
                limit = extract.MAX_EPUB if operation == "source" else 2 * 1024 * 1024
                result = response.read(limit + 1)
                if len(result) > limit:
                    raise ValueError("response too large")
                if operation == "manifest":
                    diagnostic(phase="manifest", status=response.status)
                return result
        except urllib.error.HTTPError as error:
            raw = error.headers.get("x-cove-cover-stage", "")
            stage = raw if re.fullmatch(r"[a-z_]{1,50}", raw) else "edge_or_unknown"
            if error.code == 404 and operation != "manifest":
                return None
            diagnostic(phase=operation, method=method, status=error.code, stage=stage)
            if error.code not in (429, 500, 502, 503, 504):
                raise RuntimeError("gateway_" + stage + "_" + str(error.code)) from None
        except (OSError, TimeoutError):
            diagnostic(phase=operation, method=method, stage="transport_error")
        if attempt + 1 < attempts:
            time.sleep(min(15, 2 ** attempt))
    raise RuntimeError("gateway_" + operation + "_retry_exhausted")


def process(row):
    identifier = row["id"]
    suffix = "/" + str(row["shard"]) + "/" + identifier
    try:
        if call("/thumb" + suffix, "HEAD") is not None:
            return identifier, "existing"
        data = call("/source" + suffix)
        if data is None:
            return identifier, "source-missing"
        if hashlib.sha256(data).hexdigest() != row["sha256"]:
            return identifier, "source-mismatch"
        cover, method, _ = extract.extract(data)
        if len(cover) > 512 * 1024:
            return identifier, "oversized-cover"
        receipt = json.loads(call("/thumb" + suffix, "PUT", cover, {
            "Content-Type": "image/webp", "x-cover-method": method
        }))
        if receipt["sha256"] != hashlib.sha256(cover).hexdigest():
            return identifier, "receipt-mismatch"
        if call("/thumb" + suffix, "HEAD") is None:
            return identifier, "publication-missing"
        return identifier, method
    except Exception as error:
        # Emit only an allowlisted diagnostic, never a URL, body or token.
        reason = str(error)
        if isinstance(error, ValueError) and reason in (
            "EPUB too large", "unsafe or encrypted EPUB", "unsupported XML declaration",
            "EPUB entry too large", "no readable first page", "remote or invalid EPUB reference",
        ):
            diagnostic(id=identifier, reason=reason)
        return identifier, "failed:" + type(error).__name__


rows = []
for shard in shards:
    response = call("/manifest/" + str(shard))
    if response is None:
        raise RuntimeError("manifest_missing")
    batch = json.loads(response)
    if not isinstance(batch, list) or not batch:
        raise RuntimeError("manifest_empty")
    if selected_ids:
        expected = set(selected_ids[str(shard)])
        batch = [row for row in batch if row["id"] in expected]
        if len(batch) != len(expected) or {row["id"] for row in batch} != expected:
            raise RuntimeError("repair_manifest_scope_mismatch")
    rows.extend({**row, "shard": shard} for row in batch)
if pilot and (len(rows) != 10 or {row["id"] for row in rows} != set(pilot_ids)):
    raise RuntimeError("pilot_manifest_scope_mismatch")
diagnostic(phase="inventory", mode="pilot" if pilot else "repair" if repair else "exceptions" if exceptions else "full", total=len(rows))
counts = {}
success = ("existing", "declared-cover", "first-page-image", "first-page-text")
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for number, (identifier, result) in enumerate(pool.map(process, rows), 1):
        counts[result] = counts.get(result, 0) + 1
        if pilot or result not in success:
            diagnostic(id=identifier, result=result)
        if number % 100 == 0:
            diagnostic(processed=number, counts=counts)
diagnostic(total=len(rows), counts=counts)
if sum(counts.get(k, 0) for k in success) != len(rows):
    sys.exit(1)
