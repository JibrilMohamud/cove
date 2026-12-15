import assert from "node:assert/strict";
import { build } from "esbuild";
import { statSync, mkdirSync, writeFileSync } from "node:fs";
import { loadBibliographyPages } from "./edge-bibliography-publication.mjs";
const output = ".output/server/native-app-ingress.mjs";
mkdirSync(".output/server", { recursive: true });
const pages = await loadBibliographyPages();
writeFileSync(
  ".output/server/edge-bibliography-data.mjs",
  "export const edgeBibliographyPages = Object.freeze(" + JSON.stringify(pages) + ");\n",
);
const result = await build({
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
      name: "immutable-edge-bibliography",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/edge-bibliography-data$/ }, () => ({
          path: "./edge-bibliography-data.mjs",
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
