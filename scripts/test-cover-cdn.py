#!/usr/bin/env python3
"""Offline checks for the cover CDN runner: resizing and the bundle format."""
import hashlib
import importlib.util
import io
import json
import struct
from pathlib import Path

from PIL import Image

spec = importlib.util.spec_from_file_location(
    "runner", Path(__file__).resolve().parent / "release" / "run-cover-cdn.py"
)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


def webp(width, height, mode="RGB"):
    buffer = io.BytesIO()
    Image.new(mode, (width, height), (90, 60, 30) if mode == "RGB" else (90, 60, 30, 128)).save(
        buffer, "WEBP", quality=90
    )
    return buffer.getvalue()


# Large covers are reduced to exactly the CDN widths, keeping the aspect ratio.
large = runner.variants(webp(1000, 1500))
assert [v["width"] for v in large] == [240, 480, 720], large
assert [v["height"] for v in large] == [360, 720, 1080], large
for variant in large:
    data = variant["data"]
    assert data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    with Image.open(io.BytesIO(data)) as decoded:
        assert decoded.size == (variant["width"], variant["height"])
        assert "exif" not in decoded.info
    # Every width also comes as AVIF: the same picture, the same size.
    avif = variant["avif"]
    assert avif[4:8] == b"ftyp" and b"avif" in avif[8:32], avif[:32]
    with Image.open(io.BytesIO(avif)) as decoded:
        assert decoded.format == "AVIF"
        assert decoded.size == (variant["width"], variant["height"])

# Small covers are never upscaled; wider slots carry the source width.
small = runner.variants(webp(300, 450))
assert [v["width"] for v in small] == [240, 300, 300], small

# Transparency survives; extreme shapes are refused.
assert len(runner.variants(webp(500, 700, "RGBA"))) == 3
for width, height in ((8, 8), (100, 900)):
    try:
        runner.variants(webp(width, height))
    except ValueError:
        pass
    else:
        raise AssertionError("accepted %dx%d" % (width, height))

# The bundle matches the worker's parser: length-prefixed JSON, then bodies.
entries = [
    {"id": "1342", "assetHash": "a" * 64, "coverSha": "b" * 64, "variants": large},
    {"id": "84", "assetHash": "c" * 64, "coverSha": "d" * 64, "variants": small},
]
data = runner.bundle(entries)
(length,) = struct.unpack(">I", data[:4])
header = json.loads(data[4 : 4 + length])
offset = 4 + length
for entry, original in zip(header, entries):
    assert entry["id"] == original["id"] and len(entry["variants"]) == 3 and len(entry["avif"]) == 3
    # WebP bodies first, then AVIF, as the worker's parser reads them.
    for key, field in (("variants", "data"), ("avif", "avif")):
        for row, variant in zip(entry[key], original["variants"]):
            body = data[offset : offset + row["bytes"]]
            assert body == variant[field] and hashlib.sha256(body).hexdigest() == row["sha256"]
            assert (row["width"], row["height"]) == (variant["width"], variant["height"])
            offset += row["bytes"]
assert offset == len(data)

for bad in ("", "1,x", "0", "12345678901"):
    try:
        runner.ids_argument(bad)
    except SystemExit:
        pass
    else:
        raise AssertionError("accepted ids %r" % bad)
assert runner.ids_argument(" 1, 84 ") == ["1", "84"]
print("cover CDN runner checks passed")
