#!/usr/bin/env node
// The signed-out home may enter the browser's back-forward cache
// ("private, no-cache"); signed-in or unusual responses keep what they had.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "restorable-home-"));
try {
  const out = join(dir, "ingress.mjs");
  await build({
    entryPoints: ["src/lib/native-app-ingress.ts"],
    define: { __COVE_SHELF_SOURCE__: JSON.stringify("abc123") },
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    logLevel: "error",
  });
  const { restorableHome } = await import(pathToFileURL(out).href);
  const html = (cacheControl, extra = {}) =>
    new Response("<!doctype html>", {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": cacheControl,
        ...extra,
      },
    });
  const visitor = (headers = {}) => new Request("https://www.covereads.com/", { headers });
  const cc = (response) => response.headers.get("cache-control");

  assert.equal(cc(restorableHome(visitor(), html("no-store"))), "private, no-cache");
  assert.equal(cc(restorableHome(visitor(), html("private, no-store"))), "private, no-cache");
  for (const name of ["cookie", "authorization", "x-fore-authenticated-user-id"])
    assert.equal(cc(restorableHome(visitor({ [name]: "x" }), html("no-store"))), "no-store", name);
  assert.equal(
    cc(restorableHome(visitor(), html("no-store", { "set-cookie": "a=b" }))),
    "no-store",
  );
  const unavailable = new Response("busy", {
    status: 503,
    headers: { "content-type": "text/html", "cache-control": "no-store" },
  });
  assert.equal(cc(restorableHome(visitor(), unavailable)), "no-store");
  assert.equal(cc(restorableHome(visitor(), html("public, max-age=60"))), "public, max-age=60");
  console.log("PASS: signed-out home is restorable; signed-in and failed responses stay no-store");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
