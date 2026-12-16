import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const dir = mkdtempSync(join(tmpdir(), "cove-query-"));
const outfile = join(dir, "paths.mjs");
await build({
  stdin: {
    contents:
      'export {authorProfile} from "./src/features/fore/retail-intelligence.server"; export {getEdition} from "./src/features/fore/audio.server";',
    resolveDir: process.cwd(),
  },
  platform: "node",
  format: "esm",
  bundle: true,
  outfile,
  banner: {
    js: 'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);',
  },
});
const { authorProfile, getEdition } = await import(pathToFileURL(outfile));
rmSync(dir, { recursive: true, force: true });

test("large bibliography keeps all 200 products in rank order without exceeding D1 statement limits", async () => {
  const ids = Array.from({ length: 200 }, (_, i) => "prd_" + i);
  const pages = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          assert(values.length <= 100);
          return {
            first: async () => ({ id: "author", name: "Test" }),
            all: async () => {
              if (sql.includes("LIMIT 61 OFFSET ?"))
                return {
                  results: ids
                    .slice(values[1], values[1] + 61)
                    .map((product_id) => ({ product_id })),
                };
              if (sql.includes("LIMIT 200"))
                return { results: ids.map((product_id) => ({ product_id })) };
              if (sql.includes("WHERE p.id IN")) {
                pages.push(values.length);
                return {
                  results: values
                    .slice()
                    .reverse()
                    .map((product_id) => ({
                      product_id,
                      source_name: "gutenberg",
                      title: product_id,
                    })),
                };
              }
              return { results: [] };
            },
          };
        },
      };
    },
  };
  const result = await authorProfile(db, "author", null);
  const seo = await authorProfile(db, "author", null, "US", true);
  assert.deepEqual(seo.author.links, result.author.links);
  assert.equal(seo.author.name, result.author.name);
  assert.equal(seo.bibliography.length, 0);
  assert.deepEqual(pages, [100, 100]);
  assert.deepEqual(
    result.bibliography.map((b) => b.productId),
    ids,
  );
  ids.push("prd_200", "prd_201", "prd_202", "prd_203", "prd_204");
  const seen = [];
  for (let page = 1; page <= 4; page++) {
    const part = await authorProfile(db, "author", null, "US", false, page);
    assert.equal(part.nextPage, page < 4 ? page + 1 : null);
    seen.push(...part.bibliography.map((b) => b.productId));
  }
  assert.deepEqual(seen, ids);
  await assert.rejects(authorProfile(db, "author", null, "US", false, 0), /Invalid bibliography/);
});
test("audio coverage is scoped to edition and checksums even when track identifiers collide", async () => {
  const tracks_json = JSON.stringify([{ id: "01", duration: 10, sha256: "a".repeat(64) }]);
  const reads = [];
  const env = {
    DB: {
      prepare(sql) {
        return {
          first: async () => {
            reads.push(sql);
            return { id: "pg-1" };
          },
          bind(...args) {
            reads.push(sql);
            return {
              first: async () => ({
                id: "pg-1",
                tracks_json,
                rights: "Public domain in the USA.",
                authors_json: "[]",
                epub_sha256: "x",
              }),
              all: async () => {
                assert.equal(args[0], "pg-1");
                return {
                  results: [
                    {
                      edition_id: "pg-2",
                      epub_sha256: "x",
                      track_id: "01",
                      audio_sha256: "a".repeat(64),
                      audio_present: 1,
                      summary_json: "invalid",
                    },
                    {
                      edition_id: "pg-1",
                      epub_sha256: "x",
                      track_id: "01",
                      audio_sha256: "b".repeat(64),
                      audio_present: 1,
                      summary_json: "invalid",
                    },
                  ],
                };
              },
            };
          },
        };
      },
    },
  };
  const e = await getEdition(env, "pg-1");
  assert.equal(e.coverage.preparedTracks, 0);
  assert.equal(e.alignment, null);
  assert.equal(reads.length, 4);
});
