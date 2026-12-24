import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { loadVisualCoverFixtures } from "./performance/visual-cover-fixtures.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-native-cover-"));
try {
  await build({
    entryPoints: ["src/features/fore/client.ts"],
    outfile: path.join(root, "client.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const { coverOf, coverCandidates, coverSrcSet } = await import(path.join(root, "client.mjs"));
  for (const f of loadVisualCoverFixtures().values()) {
    const book = {
      id: f.sourceExternalId,
      editionId: f.editionId,
      sourceExternalId: f.sourceExternalId,
      formats: { "image/jpeg": f.source },
    };
    assert.equal(coverOf(book), f.path);
    assert.equal(coverOf({ ...book, editionId: "ed_licensed_" + f.sourceExternalId }), f.source);
    assert.equal(coverOf({ ...book, uploaded: true }), f.source);
  }
  const sample = {
    id: "1000",
    sourceExternalId: "1000",
    editionId: "ed_gutenberg_1000",
    formats: {
      "image/jpeg": "https://example.com/cover.jpg",
      "image/webp": "https://covers.covereads.com/epub/1000.webp",
    },
  };
  assert.equal(coverOf(sample), sample.formats["image/webp"]);
  // A canonical edition never hotlinks a third-party cover.
  assert.deepEqual(coverCandidates(sample), [sample.formats["image/webp"], "/covers/1000.png"]);
  const unstored = {
    id: "4274",
    publicProductId: "prd_unstored",
    sourceExternalId: "4274",
    editionId: "ed_gutenberg_4274",
    formats: { "image/jpeg": "https://www.gutenberg.org/cache/epub/4274/pg4274.cover.medium.jpg" },
  };
  assert.deepEqual(
    coverCandidates(unstored),
    [],
    "no gutenberg.org hotlink: the fallback art shows",
  );
  assert.equal(coverOf({ ...sample, editionId: "ed_other_1000" }), sample.formats["image/jpeg"]);
  const laterPage = {
    id: "prd_page_two",
    publicProductId: "prd_page_two",
    sourceExternalId: "10019",
    editionId: "ed_gutenberg_10019",
    formats: {
      "image/jpeg": "https://www.gutenberg.org/cache/epub/10019/pg10019.cover.medium.jpg",
      "image/webp": "/api/fore/books/prd_page_two/cover",
    },
  };
  // A stored, approved cover: the image CDN first, then only the owner's
  // rights-checked route, so a revoked cover never falls back to a hotlink.
  assert.deepEqual(coverCandidates(laterPage), [
    "https://covers.covereads.com/v1/10019/480.webp",
    laterPage.formats["image/webp"],
  ]);
  assert.equal(
    coverSrcSet(coverOf(laterPage)),
    "https://covers.covereads.com/v1/10019/240.webp 240w, https://covers.covereads.com/v1/10019/480.webp 480w, https://covers.covereads.com/v1/10019/720.webp 720w",
  );
  assert.equal(coverSrcSet(laterPage.formats["image/webp"]), "");
  assert.equal(coverSrcSet("https://covers.covereads.com/v1/10019/240.webp"), "");
  // Non-numeric (regional) editions keep their existing order.
  const regional = { ...laterPage, sourceExternalId: "pgau_x", editionId: "ed_gutenberg_pgau_x" };
  assert.equal(coverOf(regional), laterPage.formats["image/webp"]);
  assert.equal(
    coverOf({ ...laterPage, editionId: "ed_other_10019" }),
    laterPage.formats["image/jpeg"],
  );
  console.log("PASS: bundled authentic cover paths, exact edition mapping and collision denial");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
