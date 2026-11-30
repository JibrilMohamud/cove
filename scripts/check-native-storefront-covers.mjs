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
  const { coverOf, coverCandidates } = await import(path.join(root, "client.mjs"));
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
  assert.deepEqual(coverCandidates(sample), [
    sample.formats["image/webp"],
    "/covers/1000.png",
    sample.formats["image/jpeg"],
  ]);
  assert.equal(coverOf({ ...sample, editionId: "ed_other_1000" }), sample.formats["image/jpeg"]);
  console.log("PASS: bundled authentic cover paths, exact edition mapping and collision denial");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
