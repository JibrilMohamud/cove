import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
export const dir = ".output/feasibility";
export const hash = (data) => createHash("sha256").update(data).digest("hex");
export async function compile() {
  const { build } = await import("esbuild");
  mkdirSync(dir, { recursive: true });
  const options = {
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "esm",
    write: false,
  };
  const renderer = (
    await build({ ...options, entryPoints: ["src/lib/edge-first-paint-render.ts"] })
  ).outputFiles[0].contents;
  const { renderEdgeFirstPaint } = await import(
    "data:text/javascript;base64," + Buffer.from(renderer).toString("base64")
  );
  const titles =
    "Pride and Prejudice|Moby Dick|The Adventures of Sherlock Holmes|A Room with a View|Alice’s Adventures in Wonderland|Dracula|Jane Eyre|Frankenstein|The Hound of the Baskervilles|The Great Gatsby|Wuthering Heights|Grimms’ Fairy Tales|Tom Sawyer|A Tale of Two Cities|The Picture of Dorian Gray|Metamorphosis|War and Peace|Peter Pan|Ulysses|Treasure Island|Great Expectations|Walden|The Iliad|A Christmas Carol".split(
      "|",
    );
  const authors =
    "Jane Austen|Herman Melville|Arthur Conan Doyle|E. M. Forster|Lewis Carroll|Bram Stoker|Charlotte Brontë|Mary Shelley|Arthur Conan Doyle|F. Scott Fitzgerald|Emily Brontë|Brothers Grimm|Mark Twain|Charles Dickens|Oscar Wilde|Franz Kafka|Leo Tolstoy|J. M. Barrie|James Joyce|Robert Louis Stevenson|Charles Dickens|Henry David Thoreau|Homer|Charles Dickens".split(
      "|",
    );
  const results =
    "1342 2701 1661 2641 11 345 1260 84 2852 64317 768 2591 74 98 174 5200 2600 16 4300 120 1400 205 1080 46"
      .split(" ")
      .map((id, i) => ({
        id,
        productId: "prd_qa_" + id,
        editionId: "ed_gutenberg_" + id,
        sourceExternalId: id,
        sourceName: "gutenberg",
        title: titles[i],
        authors: [{ name: authors[i] }],
        subjects: ["Classics"],
        offer: { type: "public-domain", amountMinor: 0, currency: "USD" },
        readingAvailability: { state: "stored" },
      }));
  const shelf = {
    page: { path: "/", pageType: "home", heading: "Bookstore", canonical: "/" },
    catalog: { preview: true, results, count: 24, next: 2 },
    context: {
      currency: "USD",
      locale: "en-US",
      direction: "ltr",
      rightsCountry: "US",
      storefrontCountry: "US",
      availableMarkets: [{ countryCode: "US", locales: ["en-US"] }],
    },
    catalogQuery: "search=&sort=popular&page=1&currency=USD",
  };
  const html = renderEdgeFirstPaint({ ...shelf, at: Date.now() }, "US");
  assert.equal((html.match(/data-product="prd_qa_/g) || []).length, 24);
  for (const marker of [
    'data-rights-country="US"',
    'id="thin-search"',
    'id="thin-filter-dialog"',
    'href="/library"',
    'id="literary-discovery-title"',
    "</html>",
  ])
    assert.ok(html.includes(marker), marker);
  const fixture = { html, shelf, generation: hash(JSON.stringify(shelf)) };
  const bundle = (
    await build({
      ...options,
      entryPoints: ["scripts/performance/feasibility/worker.mjs"],
      define: { COVE_FIXTURE: JSON.stringify(fixture) },
    })
  ).outputFiles[0].contents;
  writeFileSync(dir + "/worker.mjs", bundle);
  return {
    bytes: Buffer.byteLength(html),
    digest: hash(html),
    generation: fixture.generation,
    bundle: hash(bundle),
  };
}
export const worker = () => import(pathToFileURL(process.cwd() + "/" + dir + "/worker.mjs").href);
