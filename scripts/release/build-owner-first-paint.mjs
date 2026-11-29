import { build } from "esbuild";
await build({
  entryPoints: ["src/storefront-strangler/owner-first-paint-entrypoint.ts"],
  outfile: ".output/owner-first-paint/read.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "es2022",
  external: ["node:*", "cloudflare:*"],
  conditions: ["workerd", "worker", "browser", "import", "default"],
  mainFields: ["browser", "module", "main"],
  logLevel: "warning",
});
