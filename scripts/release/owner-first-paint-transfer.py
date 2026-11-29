"""One-time public-source module transfer for the existing private owner.
No credentials, database data, or customer records are read or logged.
Both reconstructed modules MUST be checked against the reviewed build hashes.
"""
import base64
import difflib
import gzip
import hashlib
import json
from pathlib import Path
import struct
import sys

old = Path(sys.argv[1]).read_bytes()
digest = lambda data: hashlib.sha256(data).hexdigest()
assert digest(old) == "3661cd46ec8d3cd98f9f57c86941bb429ea0378b871d57e60a802d0580e39376"
a = old.splitlines(keepends=True)
offsets = [0]
for line in a:
    offsets.append(offsets[-1] + len(line))
for name in ("read.mjs", "__cove_first_paint_ui_catalog.mjs"):
    new = Path(".output/owner-first-paint", name).read_bytes()
    b = new.splitlines(keepends=True)
    patch, rebuilt = bytearray(), bytearray()
    for tag, i, j, k, l in difflib.SequenceMatcher(None, a, b, autojunk=True).get_opcodes():
        if tag == "equal":
            start, end = offsets[i], offsets[j]
            patch += b"C" + struct.pack(">II", start, end - start)
            rebuilt += old[start:end]
        elif k < l:
            literal = b"".join(b[k:l])
            patch += b"L" + struct.pack(">I", len(literal)) + literal
            rebuilt += literal
    assert rebuilt == new
    compressed = gzip.compress(patch, compresslevel=9, mtime=0)
    manifest = dict(name=name, bytes=len(new), sha256=digest(new),
                    deltaBytes=len(compressed), deltaSha256=digest(compressed))
    print("COVE_OWNER_MODULE_MANIFEST " + json.dumps(manifest))
    for offset in range(0, len(compressed), 1200):
        print("COVE_OWNER_MODULE_DELTA " + name + " " + str(offset) + " "
              + base64.b64encode(compressed[offset:offset+1200]).decode("ascii"))
