import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const source = JSON.parse(readFileSync("vercel.json", "utf8"));

test("all Vercel Git deployments, including previews, are retired", () => {
  assert.equal(source.git?.deploymentEnabled, false);
});

test("the historical project has no deployable Cove services or rewrites", () => {
  assert.equal(source.services, undefined);
  assert.equal(source.rewrites, undefined);
  assert.equal(source.crons, undefined);
  assert.equal(source.functions, undefined);
});
