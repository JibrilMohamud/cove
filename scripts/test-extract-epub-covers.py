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

    def test_remote_cover_uses_local_content_only(self):
        _, method, entry = module.extract(fixture(href="https://example.com/cover.png"))
        self.assertEqual((method, entry), ("first-page-image", "OEBPS/cover.png"))
        _, method, entry = module.extract(fixture(href="https://example.com/cover.png", text_only=True))
        self.assertEqual((method, entry), ("first-page-text", "OEBPS/first.xhtml"))

    def test_legacy_xhtml_safe_declarations_and_remote_only_wrapper(self):
        def with_pages(declaration):
            archive = io.BytesIO()
            with zipfile.ZipFile(io.BytesIO(fixture(href="https://example.com/cover.png"))) as src, zipfile.ZipFile(archive, "w") as dst:
                for name in src.namelist():
                    data = src.read(name)
                    if name == "OEBPS/content.opf":
                        data = data.replace(b'</manifest>', b'<item id="q" href="next.xhtml" media-type="application/xhtml+xml"/></manifest>').replace(b'</spine>', b'<itemref idref="q"/></spine>')
                    if name == "OEBPS/first.xhtml":
                        data = b'<!DOCTYPE html><html><body><img src="https://example.com/cover.png"/></body></html>'
                    dst.writestr(name, data)
                dst.writestr("OEBPS/next.xhtml", declaration + b'<html><body><h1>Actual chapter</h1></body></html>')
            return archive.getvalue()
        for declaration in (
            b'<!DOCTYPE html>',
            b"<!DOCTYPE html PUBLIC '-//W3C//DTD XHTML 1.1//EN' 'http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd'>",
        ):
            _, method, entry = module.extract(with_pages(declaration))
            self.assertEqual((method, entry), ("first-page-text", "OEBPS/next.xhtml"))
        with self.assertRaisesRegex(ValueError, "XML declaration"):
            module.extract(with_pages(b'<!DOCTYPE html [<!ENTITY x "unsafe">]>'))
        with self.assertRaisesRegex(ValueError, "XML declaration"):
            module.extract(with_pages(b'<!DOCTYPE html SYSTEM "https://example.com/remote.dtd">'))

    def test_large_archive_is_bounded(self):
        archive = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(fixture())) as src, zipfile.ZipFile(archive, "w") as dst:
            for name in src.namelist():
                dst.writestr(name, src.read(name))
            dst.writestr("OEBPS/large.bin", b"0" * (26 * 1024 * 1024))
        self.assertGreater(len(archive.getvalue()), 25 * 1024 * 1024)
        self.assertEqual(module.extract(archive.getvalue())[1], "declared-cover")
        with self.assertRaisesRegex(ValueError, "EPUB too large"):
            module.extract(b"0" * (module.MAX_EPUB + 1))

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
