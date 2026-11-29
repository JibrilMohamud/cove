import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { constants, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const built = ".output/owner-first-paint";
const modules = ["read.mjs", "__cove_first_paint_ui_catalog.mjs"];

export function retainedOwnerDirectory(env = process.env) {
  assert.ok(env.RUNNER_TEMP && isAbsolute(env.RUNNER_TEMP), "Absolute runner temp required");
  return join(env.RUNNER_TEMP, "cove-owner-first-paint");
}

export function splitOwnerBuildMessage(directory) {
  const [read, ui] = modules.map((name) =>
    createHash("sha256")
      .update(readFileSync(join(directory, name)))
      .digest("hex"),
  );
  return "cove-first-paint-split-ui-v1 read=" + read + " ui=" + ui;
}

// Store the exact verified artifacts outside Nitro's disposable output.
// Never overwrite a previous receipt, silently rebuild, or accept a missing module.
export function retainOwnerArtifacts(source, destination) {
  const expected = splitOwnerBuildMessage(source);
  mkdirSync(destination);
  for (const name of modules)
    copyFileSync(join(source, name), join(destination, name), constants.COPYFILE_EXCL);
  assert.equal(splitOwnerBuildMessage(destination), expected);
  return expected;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const destination = retainedOwnerDirectory();
  if (process.argv[2] === "retain") {
    retainOwnerArtifacts(built, destination);
  } else {
    assert.equal(process.argv[2], "compare");
    assert.equal(splitOwnerBuildMessage(destination), splitOwnerBuildMessage(built));
  }
  console.log("PASS: retained reviewed owner modules match the build");
}
