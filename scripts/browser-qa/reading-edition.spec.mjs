import { test, expect } from "@playwright/test";
import { build } from "esbuild";

let bundle;
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `export {default as JSZip} from 'jszip'; export * from './src/features/fore/reading-edition';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "ReadingEdition",
    write: false,
    logLevel: "silent",
  });
  bundle = result.outputFiles[0].text;
});

test("reading derivatives remove source extras while retaining genuine chapters, notes and saved sibling slots", async ({
  page,
}) => {
  await page.goto("/");
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async () => {
    const { JSZip, prepareReadingEdition, readingTocTargetOmitted } = ReadingEdition;
    const make = () => {
      const zip = new JSZip();
      zip.file(
        "text.xhtml",
        '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>The Project Gutenberg eBook of Book</title></head><body><div id="pg-header">The Project Gutenberg eBook of Book</div><h1 id="chapter">Original chapter</h1><p id="saved">Keep this passage.</p><aside id="notes">The author’s original notes.</aside><div class="transnote" id="source-notes">Source transcriber note</div><div id="pg-footer">Project Gutenberg license</div></body></html>',
      );
      zip.file(
        "toc.ncx",
        '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="a"><navLabel><text>Project Gutenberg license</text></navLabel><content src="text.xhtml#pg-footer"/></navPoint><navPoint id="b"><navLabel><text>Original chapter</text></navLabel><content src="text.xhtml#chapter"/></navPoint><navPoint id="c"><navLabel><text>Author notes</text></navLabel><content src="text.xhtml#notes"/></navPoint></navMap></ncx>',
      );
      const opf = new DOMParser().parseFromString(
        '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/><item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine><itemref idref="text"/></spine></package>',
        "application/xml",
      );
      return { zip, opf };
    };
    const book = { sourceName: "gutenberg", copyright: false, title: "Book" };
    const { zip, opf } = make();
    const metadata = await prepareReadingEdition(zip, opf, "book.opf", book);
    const cleaned = await zip.file("text.xhtml").async("string");
    const doc = new DOMParser().parseFromString(cleaned, "application/xhtml+xml");
    const originals = [];
    for (const overrides of [{ uploaded: true }, { copyright: true }, { sourceName: "licensed" }]) {
      const item = make();
      await prepareReadingEdition(item.zip, item.opf, "book.opf", { ...book, ...overrides });
      originals.push(
        (await item.zip.file("text.xhtml").async("string")).includes(
          "The Project Gutenberg eBook of Book",
        ),
      );
    }
    return {
      cleaned,
      toc: await zip.file("toc.ncx").async("string"),
      ids: Array.from(doc.querySelector("body").children).map((n) => n.id),
      metadata,
      originals,
      malformed: readingTocTargetOmitted("%bad", []),
    };
  });
  expect(result.cleaned).toContain("Keep this passage.");
  expect(result.cleaned).toContain("The author’s original notes.");
  expect(result.cleaned).not.toContain("Source transcriber note");
  expect(result.cleaned).not.toContain("The Project Gutenberg eBook of Book");
  expect(result.ids).toEqual([
    "pg-header",
    "chapter",
    "saved",
    "notes",
    "source-notes",
    "pg-footer",
  ]);
  expect(result.toc).not.toContain("Project Gutenberg license");
  expect(result.toc).toContain("Original chapter");
  expect(result.toc).toContain("Author notes");
  expect(result.originals).toEqual([true, true, true]);
  expect(result.malformed).toBe(false);
});
