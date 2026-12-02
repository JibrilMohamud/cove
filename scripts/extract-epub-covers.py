#!/usr/bin/env python3
"""Offline extraction from explicitly approved local EPUBs; never fetches network resources.

Input JSON: [{"id":"84","epub":"84.epub","sha256":"...","approved_public_cover":true}].
Output: epub/<id>.webp and an extraction receipt. No automatic public publication.
Requires Pillow. Supply a rights-approved manifest, not an unreviewed bucket listing.
"""
import argparse
import hashlib
import io
import json
import posixpath
import re
import warnings
import zipfile
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET

from PIL import Image, ImageDraw, ImageFont, ImageOps

MAX_EPUB = 32 * 1024 * 1024
MAX_EXPANDED = 60 * 1024 * 1024
MAX_XML = 1024 * 1024
MAX_IMAGE = 8 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 20_000_000


def local_name(node):
    return node.tag.rsplit("}", 1)[-1]


def target(base, href):
    ref = urlsplit(href)
    if ref.scheme or ref.netloc or ref.query or not ref.path:
        raise ValueError("remote or invalid EPUB reference")
    value = unquote(ref.path)
    if value.startswith("/") or "\\" in value:
        raise ValueError("absolute EPUB path")
    result = posixpath.normpath(posixpath.join(posixpath.dirname(base), value))
    if result.startswith("../") or result in (".", ".."):
        raise ValueError("EPUB path escapes archive")
    return result


def render_text_page(document):
    """Reflow the first readable page into a bounded, script-free thumbnail."""
    body = next((n for n in document.iter() if local_name(n) == "body"), None)
    if body is None:
        raise ValueError("no first-page body")
    pieces = []
    ignored = {"script", "style", "nav", "iframe", "object", "embed", "svg", "form",
               "template", "noscript", "audio", "video"}

    def visit(node):
        tag = local_name(node)
        if (tag in ignored or "hidden" in node.attrib or
                node.get("aria-hidden") == "true" or
                "pg-boilerplate" in node.get("class", "").split() or
                node.get("id") in ("pg-header", "pg-footer")):
            return
        if tag in {"p", "div", "h1", "h2", "h3", "h4", "br", "li", "section"}:
            pieces.append("\n")
        if node.text:
            pieces.append(node.text)
        for child in node:
            visit(child)
            if child.tail:
                pieces.append(child.tail)
        if tag in {"p", "div", "h1", "h2", "h3", "h4", "li", "section"}:
            pieces.append("\n")

    visit(body)
    content = "".join(pieces)
    # Older plain-text editions include an explicit source preamble. Render
    # actual book content, not the distributor's licensing boilerplate.
    start = re.search(r"\*{3}\s*START OF (?:THE |THIS )?PROJECT GUTENBERG[^*\n]*\*{3}", content, re.I)
    if start:
        content = content[start.end():]
    end = re.search(r"\*{3}\s*END OF (?:THE |THIS )?PROJECT GUTENBERG[^*\n]*\*{3}", content, re.I)
    if end:
        content = content[:end.start()]
    content = content[:6000]
    paragraphs = [" ".join(p.split()) for p in content.splitlines() if p.strip()]
    if not paragraphs:
        raise ValueError("no first-page text")
    image = Image.new("RGB", (480, 720), "#fffdf8")
    draw = ImageDraw.Draw(image)
    try:
        font = ImageFont.truetype("DejaVuSerif.ttf", 19)
    except OSError:
        font = ImageFont.load_default(size=19)
    x, y, width = 36, 40, 408
    for paragraph in paragraphs:
        line = ""
        for word in paragraph.split():
            for part in [word[i:i + 24] for i in range(0, len(word), 24)]:
                candidate = (line + " " + part).strip()
                if line and draw.textlength(candidate, font=font) > width:
                    draw.text((x, y), line, font=font, fill="#242424")
                    y += 27
                    line = part
                else:
                    line = candidate
                if y > 650:
                    break
            if y > 650:
                break
        if y <= 650 and line:
            draw.text((x, y), line, font=font, fill="#242424")
            y += 35
        if y > 650:
            break
    draw.line((36, 680, 444, 680), fill="#d6d0c4", width=1)
    draw.text((36, 687), "FIRST PAGE", font=ImageFont.load_default(), fill="#77716a")
    output = io.BytesIO()
    image.save(output, "WEBP", quality=82, method=4)
    return output.getvalue()


def extract(data):
    if len(data) > MAX_EPUB:
        raise ValueError("EPUB too large")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        names = {entry.filename for entry in entries}
        if (len(entries) > 3000 or len(names) != len(entries)
                or sum(entry.file_size for entry in entries) > MAX_EXPANDED
                or any(entry.flag_bits & 1 or entry.filename.startswith("/")
                       or ".." in entry.filename.split("/") for entry in entries)
                or "META-INF/encryption.xml" in names):
            raise ValueError("unsafe or encrypted EPUB")

        def read(name, limit):
            info = archive.getinfo(name)
            if info.file_size > limit:
                raise ValueError("EPUB entry too large")
            with archive.open(info) as stream:
                value = stream.read(limit + 1)
            if len(value) > limit:
                raise ValueError("EPUB entry exceeds bound")
            return value

        def xml(name, reading_page=False):
            value = read(name, MAX_XML)
            # Only known, inert HTML declarations in reading pages may be
            # discarded. Never resolve a DTD or allow an internal subset.
            if reading_page:
                value = re.sub(
                    br"""<!DOCTYPE\s+html\s*>|<!DOCTYPE\s+html\s+PUBLIC\s+(['"])-//W3C//DTD XHTML 1\.1//EN\1\s+(['"])http://www\.w3\.org/TR/xhtml11/DTD/xhtml11\.dtd\2\s*>""",
                    b"", value, count=1, flags=re.I)
            if b"\x00" in value or re.search(br"<!\s*(DOCTYPE|ENTITY)", value, re.I):
                raise ValueError("unsupported XML declaration")
            return ET.fromstring(value)

        if read("mimetype", 100) != b"application/epub+zip":
            raise ValueError("invalid EPUB mimetype")
        container = xml("META-INF/container.xml")
        root = next(n for n in container.iter() if local_name(n) == "rootfile")
        opf = target("", root.attrib["full-path"])
        package = xml(opf)
        items = {n.get("id"): n for n in package.iter() if local_name(n) == "item"}
        declared = next((n for n in items.values()
                         if "cover-image" in n.get("properties", "").split()), None)
        if declared is None:
            cover_id = next((n.get("content") for n in package.iter()
                             if local_name(n) == "meta" and n.get("name") == "cover"), None)
            declared = items.get(cover_id)

        def raster(name):
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(read(name, MAX_IMAGE))) as image:
                    if image.format not in ("JPEG", "PNG", "WEBP", "GIF"):
                        raise ValueError("unsupported cover image")
                    image.load()
                    picture = ImageOps.exif_transpose(image).convert("RGB")
                    picture.thumbnail((480, 720), Image.Resampling.LANCZOS)
                    output = io.BytesIO()
                    picture.save(output, "WEBP", quality=82, method=4)
                    return output.getvalue()

        if declared is not None and declared.get("media-type") in (
                "image/jpeg", "image/png", "image/webp", "image/gif"):
            try:
                name = target(opf, declared.attrib["href"])
            except ValueError:
                # A remote declaration does not authorize a network request.
                # Fall back to the first readable local spine page instead.
                name = None
            if name is not None and name in names:
                return raster(name), "declared-cover", name
        spine = (n for n in package.iter()
                 if local_name(n) == "itemref" and n.get("linear") != "no")
        for ref in spine:
            page = target(opf, items[ref.attrib["idref"]].attrib["href"])
            document = xml(page, reading_page=True)
            for node in document.iter():
                if local_name(node) not in ("img", "image"):
                    continue
                href = node.get("src") or node.get("href") or node.get(
                    "{http://www.w3.org/1999/xlink}href")
                if href:
                    try:
                        name = target(page, href)
                    except ValueError:
                        continue
                    if name in names and name.lower().endswith((".jpg", ".jpeg", ".png", ".webp", ".gif")):
                        return raster(name), "first-page-image", name
            try:
                return render_text_page(document), "first-page-text", page
            except ValueError as error:
                if str(error) not in ("no first-page body", "no first-page text"):
                    raise
        raise ValueError("no readable first page")


def run(manifest, source_dir, output_dir):
    source_dir = source_dir.resolve()
    destination = output_dir / "epub"
    destination.mkdir(parents=True, exist_ok=True)
    receipt = []
    seen = set()
    for row in manifest:
        identifier = str(row.get("id", ""))
        try:
            if (not re.fullmatch(r"[1-9][0-9]{0,8}", identifier)
                    or identifier in seen or row.get("approved_public_cover") is not True):
                raise ValueError("missing approval or invalid/duplicate source ID")
            seen.add(identifier)
            path = (source_dir / row["epub"]).resolve()
            if not path.is_relative_to(source_dir) or path.stat().st_size > MAX_EPUB:
                raise ValueError("invalid source path or size")
            data = path.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            if digest != row.get("sha256"):
                raise ValueError("EPUB SHA-256 mismatch")
            image, method, name = extract(data)
            key = identifier + ".webp"
            temporary = destination / (key + ".tmp")
            temporary.write_bytes(image)
            temporary.replace(destination / key)
            receipt.append({"id": identifier, "status": "extracted",
                            "key": "epub/" + key, "source_sha256": digest,
                            "cover_sha256": hashlib.sha256(image).hexdigest(),
                            "method": method, "entry": name, "bytes": len(image)})
        except (OSError, ValueError, KeyError, StopIteration, RuntimeError,
                ET.ParseError, zipfile.BadZipFile, Image.DecompressionBombError,
                Image.DecompressionBombWarning) as error:
            receipt.append({"id": identifier, "status": "skipped", "reason": str(error)})
    (output_dir / "cover-receipt.json").write_text(
        json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("source_dir", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    rows = run(json.loads(args.manifest.read_text()), args.source_dir, args.output_dir)
    print(json.dumps({"extracted": sum(r["status"] == "extracted" for r in rows),
                      "skipped": sum(r["status"] == "skipped" for r in rows)}))
