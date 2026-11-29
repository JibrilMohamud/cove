import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  retainedOwnerDirectory,
  retainOwnerArtifacts,
  splitOwnerBuildMessage,
} from "./owner-first-paint-artifacts.mjs";

test("pre-build and post-build owner checks use the same retained module bytes", () => {
  const root = mkdtempSync(join(tmpdir(), "cove-owner-artifact-lifecycle-"));
  try {
    const output = join(root, "workspace", ".output");
    const source = join(output, "owner-first-paint");
    const runnerTemp = join(root, "runner-temp");
    mkdirSync(source, { recursive: true });
    mkdirSync(runnerTemp);
    const destination = retainedOwnerDirectory({ RUNNER_TEMP: runnerTemp });
    writeFileSync(join(source, "read.mjs"), "export const read = 1;");
    writeFileSync(join(source, "__cove_first_paint_ui_catalog.mjs"), "export const ui = 2;");
    const expected = splitOwnerBuildMessage(source);
    assert.equal(retainOwnerArtifacts(source, destination), expected);
    assert.equal(splitOwnerBuildMessage(destination), expected);
    // Model the destructive frontend build followed by a different output tree.
    rmSync(output, { recursive: true });
    mkdirSync(join(output, "server"), { recursive: true });
    assert.throws(() => splitOwnerBuildMessage(source), { code: "ENOENT" });
    assert.equal(splitOwnerBuildMessage(destination), expected);
    writeFileSync(join(destination, "read.mjs"), "export const read = 3;");
    assert.notEqual(splitOwnerBuildMessage(destination), expected);
    rmSync(join(destination, "__cove_first_paint_ui_catalog.mjs"));
    assert.throws(() => splitOwnerBuildMessage(destination), { code: "ENOENT" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("artifact verification requires an absolute runner directory", () => {
  assert.throws(() => retainedOwnerDirectory({}));
  assert.throws(() => retainedOwnerDirectory({ RUNNER_TEMP: ".output" }));
});
