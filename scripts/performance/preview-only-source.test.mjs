import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  PERFORMANCE_WORKFLOW,
  excludedPaths,
  excludedSourcePaths,
  importGraph,
  importerClosure,
  previewOnlyLeaks,
} from "./preview-only-source.mjs";

const workflow = readFileSync(PERFORMANCE_WORKFLOW, "utf8");
const previewOnly = [
  "src/storefront-strangler/worker.ts",
  "src/storefront-strangler/bootstrap-optimized.server.ts",
  "src/storefront-strangler/page-record.ts",
  "src/storefront-strangler/isolated-homepage-authority.ts",
  // A separately deployed Worker (cove-sounds-private-rollout). The same
  // proofs apply: nothing imports it and no production bundle contains it.
  "src/storefront-strangler/sounds-publication.worker.ts",
];

test("the performance gate ignores exactly the reviewed preview-only sources", () => {
  assert.deepEqual([...excludedSourcePaths(workflow)].sort(), [...previewOnly].sort());
  for (const file of excludedPaths(workflow)) assert.ok(existsSync(file), file + " is missing");
});

test("no source outside the preview-only set can import it", () => {
  const importers = importGraph();
  assert.deepEqual(previewOnlyLeaks(workflow, importers), []);
  // The graph sees real edges: the preview Worker does import these files.
  const closure = importerClosure(["src/storefront-strangler/page-record.ts"], importers);
  assert.ok(closure.has(path.normalize("src/storefront-strangler/bootstrap-optimized.server.ts")));
  assert.ok(closure.has(path.normalize("src/storefront-strangler/worker.ts")));
});

test("a new production importer would be reported", () => {
  const importers = importGraph();
  const page = path.normalize("src/storefront-strangler/page-record.ts");
  const fake = new Map(importers);
  fake.set(page, new Set([...(importers.get(page) ?? []), path.normalize("src/server.ts")]));
  assert.ok(previewOnlyLeaks(workflow, fake).includes(path.normalize("src/server.ts")));
});

test("no production build names a preview-only source as an entry", () => {
  const builds = [
    "scripts/release/build-production-consolidation.mjs",
    "scripts/build-native-app-ingress.mjs",
    "scripts/build-persistence-backend.mjs",
    "vite.config.ts",
    "wrangler.frontend.production.toml",
    "wrangler.frontend-full.production.toml",
    "wrangler.backend.production.toml",
  ];
  for (const file of builds) {
    const text = readFileSync(file, "utf8");
    for (const source of previewOnly) {
      const stem = path.basename(source).replace(/\.ts$/, "");
      const pattern =
        stem === "worker"
          ? /storefront-strangler\/worker\b|["'`]worker\.ts["'`]/
          : new RegExp(stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      assert.doesNotMatch(text, pattern, `${file} references ${source}`);
    }
  }
});

test("bundled production Workers contain no preview-only source", async () => {
  const { build } = await import("esbuild");
  const shared = {
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    target: "es2022",
    define: { __COVE_SHELF_SOURCE__: '"proof"' },
    external: ["node:*", "cloudflare:*"],
    logLevel: "silent",
  };
  const owner = {
    ...shared,
    platform: "node",
    alias: { jszip: "jszip/dist/jszip.min.js" },
    conditions: ["workerd", "worker", "browser", "import", "default"],
    mainFields: ["browser", "module", "main"],
  };
  const bundles = {
    owner: {
      ...owner,
      entryPoints: ["src/storefront-strangler/production-consolidated-owner.worker.ts"],
    },
    gateway: {
      ...owner,
      entryPoints: ["src/storefront-strangler/production-consolidated-gateway.worker.ts"],
    },
    biosync: {
      ...owner,
      entryPoints: ["src/storefront-strangler/production-biosync-ingress.worker.ts"],
    },
    edgeRenderer: {
      ...shared,
      platform: "browser",
      entryPoints: ["src/lib/edge-first-paint-render.ts"],
    },
    edgeIngress: {
      ...shared,
      platform: "browser",
      stdin: {
        resolveDir: process.cwd(),
        loader: "ts",
        contents: 'export { nativeAppIngress } from "./src/lib/native-app-ingress";',
      },
      external: [...shared.external, "./edge-first-paint-render"],
    },
  };
  const forbidden = previewOnly.map((f) => path.normalize(f));
  for (const [name, options] of Object.entries(bundles)) {
    const { metafile } = await build(options);
    const inputs = Object.keys(metafile.inputs).map((f) => path.normalize(f));
    assert.ok(inputs.length > 3, name + " bundled nothing");
    for (const file of forbidden) assert.ok(!inputs.includes(file), `${name} bundles ${file}`);
  }
});
