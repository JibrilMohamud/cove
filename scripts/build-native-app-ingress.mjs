import assert from "node:assert/strict";
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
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
          return nativeAppIngress(request, env, async (forwarded) => {
            const app = await import("./index.mjs");
            return app.default.fetch(forwarded, env, ctx);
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

// Public edge Worker: only the ingress and the homepage renderer. Cloudflare
// loads a Worker's whole upload on a cold machine, so the 8 MB application
// lives in its own Worker behind a service binding (COVE_APP_FULL) and is
// never on the homepage path. request.cf and the original URL are preserved
// because the incoming Request is forwarded unchanged.
const edge = ".output/edge";
rmSync(edge, { recursive: true, force: true });
mkdirSync(edge, { recursive: true });
const edgeResult = await build({
  define: { __COVE_SHELF_SOURCE__: JSON.stringify(process.env.GITHUB_SHA || "local") },
  stdin: {
    resolveDir: process.cwd(),
    loader: "ts",
    contents: `
      import { nativeAppIngress } from "./src/lib/native-app-ingress";
      export default {
        fetch(request, env, ctx) {
          return nativeAppIngress(request, env, (forwarded) => {
            if (typeof env.COVE_APP_FULL?.fetch !== "function")
              return new Response("Application unavailable", { status: 503 });
            return env.COVE_APP_FULL.fetch(forwarded);
          }, ctx);
        }
      };
    `,
  },
  outfile: edge + "/native-app-ingress.mjs",
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["cloudflare:*", "node:*"],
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
copyFileSync(".output/server/edge-first-paint-render.mjs", edge + "/edge-first-paint-render.mjs");
assert.deepEqual(readdirSync(edge).sort(), [
  "edge-first-paint-render.mjs",
  "native-app-ingress.mjs",
]);
const edgeBytes = readdirSync(edge).reduce((n, f) => n + statSync(edge + "/" + f).size, 0);
assert.ok(edgeBytes < 128 * 1024, "Public edge Worker upload must remain below 128 KiB");
for (const input of Object.keys(edgeResult.metafile.inputs))
  assert.doesNotMatch(
    input,
    /(?:node_modules|api\.server|catalog-model|persistence-backend|\/routes\/)/,
  );
console.log("Public edge Worker upload bytes:", edgeBytes);
for (const input of Object.keys(result.metafile.inputs))
  assert.doesNotMatch(
    input,
    /(?:node_modules|api\.server|catalog-model|persistence-backend|\/routes\/)/,
  );
console.log("Native full-app ingress bytes:", statSync(output).size);
