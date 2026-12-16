import assert from "node:assert/strict";
import { build } from "esbuild";
import { statSync } from "node:fs";

const options = {
  bundle: true,
  // Keep identifiers and semantics; omit formatting bytes from the actual startup artifact.
  minifyWhitespace: true,
  format: "esm",
  platform: "node",
  target: "es2022",
  external: ["node:*", "cloudflare:*"],
  conditions: ["workerd", "worker", "browser", "import", "default"],
  mainFields: ["browser", "module", "main"],
  logLevel: "warning",
};
const dir = ".output/owner-first-paint";
const uiModule = "__cove_first_paint_ui_catalog.mjs";
await build({
  ...options,
  entryPoints: ["src/features/fore/ui-catalog.server.ts"],
  outfile: dir + "/" + uiModule,
});
const read = await build({
  ...options,
  entryPoints: ["src/storefront-strangler/owner-first-paint-entrypoint.ts"],
  outfile: dir + "/read.mjs",
  metafile: true,
  plugins: [
    {
      name: "private-owner-lazy-ui-catalog",
      setup(build) {
        build.onResolve({ filter: /^\.\/ui-catalog\.server$/ }, () => ({
          path: "./" + uiModule,
          external: true,
        }));
      },
    },
  ],
});
const entry = Object.values(read.metafile.outputs)[0];
assert.ok(entry.imports.some((x) => x.path === "./" + uiModule && x.kind === "dynamic-import"));
assert.ok(!Object.keys(entry.inputs).some((name) => /\/locales\/[^/]+\.json$/.test(name)));
assert.ok(statSync(dir + "/read.mjs").size < 400 * 1024, "Private read entry startup budget");
console.log("Owner first-paint eager read bytes:", statSync(dir + "/read.mjs").size);
