"""Build the reviewed English text only. Preserve the original and provenance separately."""
import hashlib
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

# Source record https://www.gutenberg.org/ebooks/105 (English, US public domain).
source, target = map(Path, sys.argv[1:])
if hashlib.sha256(source.read_bytes()).hexdigest() != "c2944825e550ed06052bfba620f7efc43a449a81d0f248220951ec96e048aef7":
    raise ValueError("Unreviewed source edition")
chapters = []
with zipfile.ZipFile(source) as archive:
    for i in range(1, 25):
        name, = [n for n in archive.namelist() if n.endswith(f"-{i+1}.htm.xhtml")]
        body = ET.fromstring(archive.read(name)).find("{*}body")
        original = " ".join("".join(body.itertext()).split())
        for element in body.iter():
            element.tag = element.tag.split("}")[-1]
            if element.tag not in {"body", "div", "h2", "p", "i", "small", "a"}:
                raise ValueError("Unexpected element")
            element.attrib.clear()
            if element.tag == "a":
                element.tag = "span"
        title = "".join(body.find(".//h2").itertext()).strip()
        if not title.startswith("CHAPTER ") or "gutenberg" in original.lower():
            raise ValueError("Review required")
        chapters.append((title, ET.tostring(body, encoding="unicode"), original))

def page(title, body):
    return f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en"><head><title>{title}</title></head>{body}</html>'

with zipfile.ZipFile(target, "x") as out:
    def put(name, data):
        if name != "mimetype":
            ET.fromstring(data)
        out.writestr(zipfile.ZipInfo(name), data.encode("utf-8"))

    put("mimetype", "application/epub+zip")
    put("META-INF/container.xml", '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    items, spine, links = [], [], []
    for i, (title, body, original) in enumerate(chapters, 1):
        doc = page(title, body)
        if " ".join("".join(ET.fromstring(doc).find("{*}body").itertext()).split()) != original:
            raise ValueError("Text mismatch")
        put(f"c{i}.xhtml", doc)
        items.append(f'<item id="c{i}" href="c{i}.xhtml" media-type="application/xhtml+xml"/>')
        spine.append(f'<itemref idref="c{i}"/>')
        links.append(f'<li><a href="c{i}.xhtml">{title}</a></li>')
    put("nav.xhtml", page("Persuasion", '<body><h1>Persuasion</h1><p>Jane Austen</p><nav epub:type="toc"><h2>Contents</h2><ol>' + "".join(links) + '</ol></nav></body>'))
    put("package.opf", '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:3a665970-d22a-41a1-87b6-646c1d2302c5</dc:identifier><dc:title>Persuasion</dc:title><dc:creator>Jane Austen</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-17T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' + "".join(items) + '</manifest><spine><itemref idref="nav"/>' + "".join(spine) + '</spine></package>')
print(hashlib.sha256(target.read_bytes()).hexdigest())
