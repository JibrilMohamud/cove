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
  const { coverOf } = await import(path.join(root, "client.mjs"));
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
  console.log("PASS: bundled authentic cover paths, exact edition mapping and collision denial");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
