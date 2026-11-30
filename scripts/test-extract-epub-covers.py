import hashlib
import importlib.util
import io
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image

spec = importlib.util.spec_from_file_location(
    "extract_epub_covers", Path(__file__).with_name("extract-epub-covers.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def fixture(declared=True, legacy=False, href="cover.png", text_only=False):
    image = io.BytesIO()
    Image.new("RGB", (1600, 2400), "navy").save(image, "PNG")
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
        property_attr = ' properties="cover-image"' if declared and not legacy else ""
        metadata = '<meta name="cover" content="c"/>' if legacy else ""
        z.writestr("OEBPS/content.opf", f'<package><metadata>{metadata}</metadata><manifest><item id="c" href="{href}" media-type="image/png"{property_attr}/><item id="p" href="first.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="p"/></spine></package>')
        page = ('<html><body><h1>Chapter One</h1><p>First page text.</p>'
                '<script>ignored()</script></body></html>' if text_only else
                '<html><body><img src="cover.png"/></body></html>')
        z.writestr("OEBPS/first.xhtml", page)
        z.writestr("OEBPS/cover.png", image.getvalue())
    return archive.getvalue()


class CoverTests(unittest.TestCase):
    def test_epub3_epub2_and_first_page(self):
        for data, method in [(fixture(), "declared-cover"),
                             (fixture(False, True), "declared-cover"),
                             (fixture(False), "first-page-image")]:
            image, got, entry = module.extract(data)
            self.assertEqual(got, method)
            self.assertEqual(entry, "OEBPS/cover.png")
            with Image.open(io.BytesIO(image)) as decoded:
                self.assertEqual(decoded.format, "WEBP")
                self.assertEqual(decoded.size, (480, 720))

    def test_text_page_rendered(self):
        image, method, entry = module.extract(fixture(False, text_only=True))
        self.assertEqual(method, "first-page-text")
        self.assertEqual(entry, "OEBPS/first.xhtml")
        with Image.open(io.BytesIO(image)) as decoded:
            self.assertEqual(decoded.format, "WEBP")
            self.assertEqual(decoded.size, (480, 720))
            self.assertGreater(len(decoded.getcolors(480 * 720)), 2)

    def test_xml_declarations_denied(self):
        original = fixture()
        archive = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(original)) as src, zipfile.ZipFile(archive, "w") as dst:
            for name in src.namelist():
                data = src.read(name)
                if name == "META-INF/container.xml":
                    data = b'<!DOCTYPE container [<!ENTITY injected "x">]>' + data
                dst.writestr(name, data)
        with self.assertRaisesRegex(ValueError, "XML declaration"):
            module.extract(archive.getvalue())

    def test_remote_cover_rejected(self):
        with self.assertRaises(ValueError):
            module.extract(fixture(href="https://example.com/cover.png"))

    def test_manifest_approval_and_integrity(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "source"
            source.mkdir()
            data = fixture()
            (source / "84.epub").write_bytes(data)
            rows = [
                {"id": "84", "epub": "84.epub", "sha256": hashlib.sha256(data).hexdigest(),
                 "approved_public_cover": True},
                {"id": "85", "epub": "84.epub", "sha256": "wrong",
                 "approved_public_cover": True},
                {"id": "86", "epub": "84.epub", "approved_public_cover": False},
            ]
            receipt = module.run(rows, source, root / "output")
            self.assertEqual([r["status"] for r in receipt], ["extracted", "skipped", "skipped"])
            self.assertTrue((root / "output/epub/84.webp").exists())
            self.assertFalse((root / "output/epub/85.webp").exists())


if __name__ == "__main__":
    unittest.main()
