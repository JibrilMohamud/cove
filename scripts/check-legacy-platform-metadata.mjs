import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { legacySitesHosting } from "./legacy-sites-metadata.mjs";

const read = (path) => readFileSync(path, "utf8");
const stage = read("scripts/stage-sites.mjs");

for (const directory of [".openai", ".lovable", "config/integrations"])
  assert.equal(existsSync(directory), false, directory + " must remain absent");
assert.deepEqual(legacySitesHosting, {
  project_id: "appgprj_6aaf4b7c06108191b9ff8cd55735fb24",
  d1: "DB",
  r2: "BUCKET",
});
assert.ok(
  stage.includes('import { legacySitesHosting } from "./legacy-sites-metadata.mjs"') &&
    stage.includes('writeFile("dist/.openai/hosting.json", JSON.stringify(legacySitesHosting'),
  "Legacy Sites artifact must retain the original generated metadata location and identity",
);
assert.doesNotMatch(stage, /config\/integrations\/|cp\("\.openai\/hosting\.json"/);
if (process.argv.includes("--after-build")) {
  assert.deepEqual(
    JSON.parse(read("dist/.openai/hosting.json")),
    legacySitesHosting,
    "Generated Sites package must preserve the exact project and binding IDs",
  );
  assert.equal(existsSync("dist/.openai/drizzle"), true, "Migrations must still be staged");
  assert.equal(existsSync("dist/server/index.js"), true, "Worker entry must still be staged");
}
console.log("PASS: legacy source directories absent; generated Sites package remains compatible");
