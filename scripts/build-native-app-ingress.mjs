import assert from "node:assert/strict";
import { build } from "esbuild";
import { statSync } from "node:fs";
const output = ".output/server/native-app-ingress.mjs";
await build({
  entryPoints: ["src/lib/edge-first-paint-render.ts"],
  outfile: ".output/server/edge-first-paint-render.mjs",
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["cloudflare:*", "node:*"],
});
const result = await build({
  define: { __COVE_SHELF_SOURCE__: JSON.stringify(process.env.GITHUB_SHA || "local") },
  stdin: {
    resolveDir: process.cwd(),
    loader: "ts",
    contents: `
      import { nativeAppIngress } from "./src/lib/native-app-ingress";
      export default {
        fetch(request, env, ctx) {
          return nativeAppIngress(request, env, async () => {
            const app = await import("./index.mjs");
            return app.default.fetch(request, env, ctx);
          });
        }
      };
    `,
  },
  outfile: output,
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["./index.mjs", "cloudflare:*", "node:*"],
  metafile: true,
  plugins: [
    {
      name: "separate-edge-renderer",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/edge-first-paint-render$/ }, () => ({
          path: "./edge-first-paint-render.mjs",
          external: true,
        }));
      },
    },
  ],
});
assert.ok(statSync(output).size < 48 * 1024, "Cold ingress must remain below 48 KiB");
for (const input of Object.keys(result.metafile.inputs))
  assert.doesNotMatch(
    input,
    /(?:node_modules|api\.server|catalog-model|persistence-backend|\/routes\/)/,
  );
console.log("Native full-app ingress bytes:", statSync(output).size);
