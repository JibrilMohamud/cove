import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const bundle = await build({
  entryPoints: ["src/storefront-strangler/production-quarantine-metadata.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const {
  quarantineCatalogResponse,
  quarantineCatalogReplicaResponse,
  quarantineCatalogPresentationResponse,
} = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const db = new DatabaseSync(":memory:");
db.exec(`
CREATE TABLE products(id TEXT PRIMARY KEY,public_id,source_name,format,storefront_status,edition_id,source_external_id);
CREATE TABLE editions(id PRIMARY KEY, public_id,title,language,release_status,publisher_id);
CREATE TABLE publishers(id PRIMARY KEY);
CREATE TABLE digital_assets(edition_id,kind,current_version_id);
CREATE TABLE asset_versions(id,source_url);
CREATE TABLE edition_contributors(edition_id,contributor_id,role);
CREATE TABLE contributors(id,name);
CREATE TABLE catalog_search_documents(product_id TEXT PRIMARY KEY, availability,suppressed,fore_bestseller_score,external_book_id);
CREATE INDEX idx_search_popular_stable ON catalog_search_documents(fore_bestseller_score DESC,external_book_id);
WITH RECURSIVE seq(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM seq WHERE x<24003)
INSERT INTO products SELECT 'prd_gutenberg_'||x, 'p'||x, 'gutenberg','ebook','active',x,x FROM seq;
INSERT INTO editions SELECT edition_id,NULL,'Title '||edition_id,'en','available',NULL FROM products;
INSERT INTO catalog_search_documents SELECT id,'available',edition_id=24003,0,edition_id FROM products;
ALTER TABLE catalog_search_documents ADD COLUMN fore_trending_score REAL DEFAULT 0;
`);
let totals = 0;
const adapter = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return {
      bind(...args) {
        return {
          all: () => ({ results: stmt.all(...args) }),
          first() {
            totals++;
            return stmt.get(...args);
          },
        };
      },
    };
  },
};
const get = (page, preview = false, country = "US") =>
  quarantineCatalogResponse(
    new Request("https://fixture.invalid/api/fore/catalog?page=" + page, {
      headers: { "x-cove-client-country": country },
    }),
    adapter,
    preview,
  );
assert.equal((await (await get(1, true)).json()).countPending, true);
const deferred = await (await get("2&deferCount=1")).json();
assert.equal(deferred.countPending, true);
assert.equal(deferred.results.length, 24);
assert.equal(deferred.results[0].id, "p25");
assert.ok(!deferred.next.includes("deferCount"));
assert.equal(totals, 0);
for (const page of [1, 2, 501, 1000, 1001, 1002]) {
  const body = await (await get(page)).json();
  assert.equal(body.count, 24002);
  assert.equal(body.countPending, false);
  assert.equal(!!body.next, page <= 1000);
  if (page <= 1001) assert.equal(body.results[0].id, "p" + ((page - 1) * 24 + 1));
}
assert.equal((await get(5000)).status, 400);
assert.equal((await (await get(1, false, "DE")).json()).count, 0);
// The public projection may use a replica, but never issues a write or an
// authoritative capability. Page and exact count use the SAME session.
let sessions = 0;
let receiptMode = "replica";
const native = {
  withSession(mode) {
    assert.equal(mode, "first-unconstrained");
    sessions++;
    return {
      prepare(sql) {
        assert.match(sql, /^SELECT /);
        const stmt = db.prepare(sql);
        return {
          bind(...args) {
            return {
              async all() {
                return {
                  success: true,
                  results: stmt.all(...args),
                  meta: {
                    served_by_primary: receiptMode === "primary" ? true : false,
                    changes: receiptMode === "write" ? 1 : 0,
                    rows_written: 0,
                    ...(receiptMode === "missing" ? { served_by_primary: undefined } : {}),
                  },
                };
              },
            };
          },
        };
      },
    };
  },
};
const replicaRequest = new Request("https://fixture.invalid/api/fore/catalog?page=2", {
  headers: { "x-cove-client-country": "US" },
});
const projected = await (await quarantineCatalogReplicaResponse(replicaRequest, native)).json();
assert.equal(sessions, 1);
assert.deepEqual(projected, await (await get(2)).json());
assert.ok(projected.results.every((book) => !book.offer && !book.downloadable));
assert.ok(projected.results.every((book) => book.readingAvailability.state === "unavailable"));
receiptMode = "primary";
assert.equal(
  (await (await quarantineCatalogReplicaResponse(replicaRequest, native)).json()).count,
  24002,
);
for (const mode of ["missing", "write"]) {
  receiptMode = mode;
  await assert.rejects(
    quarantineCatalogReplicaResponse(replicaRequest, native),
    /recovery_catalog_read_receipt_unverified/,
  );
}
await assert.rejects(
  quarantineCatalogReplicaResponse(replicaRequest, adapter),
  /recovery_catalog_replica_session_unavailable/,
);

// Exact API-envelope parity for the opt-in popular path. Never trust a
// stale shadow pointer or its capability fields, and retain canonical fallback.
receiptMode = "primary";
const epoch = "a".repeat(32);
let shadowRevision = 10;
let liveRevision = 10;
let shadowCalls = 0;
let primaryRevisionCalls = 0;
const currentPrimary = {
  withSession(mode) {
    if (mode !== "first-primary") return native.withSession(mode);
    primaryRevisionCalls++;
    return {
      prepare(sql) {
        assert.equal(
          sql,
          "SELECT epoch,revision FROM cove_catalog_shadow_revision WHERE singleton=1",
        );
        return {
          bind() {
            return {
              async all() {
                return {
                  success: true,
                  results: [{ epoch, revision: liveRevision }],
                  meta: { served_by_primary: true, rows_written: 0, changes: 0 },
                };
              },
            };
          },
        };
      },
    };
  },
};
const isolated = {
  PRIMARY_DB: currentPrimary,
  COVE_CATALOG_SHADOW_SERVING_ENABLED: "1",
  CATALOG_SHADOW_PROBE_TOKEN: "a".repeat(64),
  CATALOG_SHADOW_READER: {
    async fetch(request) {
      shadowCalls++;
      assert.equal(request.headers.get("authorization"), "Bearer " + "a".repeat(64));
      const url = new URL(request.url);
      assert.equal(url.pathname, "/popular-revision");
      const page = Number(url.searchParams.get("page"));
      const canonical = await (await get(page)).json();
      return Response.json(
        {
          generation: "sync-fixture",
          sourceEpoch: epoch,
          sourceRevision: shadowRevision,
          checkedAt: Date.now() - 600_000,
          count: canonical.count,
          next: canonical.next ? page + 1 : null,
          results: canonical.results.map((book) => ({
            ...book,
            productId: "prd_gutenberg_" + book.sourceExternalId,
            sourceExternalId: String(book.sourceExternalId),
            editionId: String(book.editionId),
            downloadable: true,
            formats: { ...book.formats, "application/epub+zip": "https://private.invalid" },
          })),
        },
        { headers: { "cache-control": "no-store" } },
      );
    },
  },
};
// The existing large fixture uses SQLite numeric IDs. Compare normalized
// strings as used by production; the private route rejects non-string IDs.
const shadowRequest = new Request("https://fixture.invalid/api/fore/catalog?page=2", {
  headers: { "x-cove-client-country": "US" },
});
const expected = await (await get(2)).json();
const sessionsBeforeIndependent = sessions;
const normalize = (body) => ({
  ...body,
  results: body.results.map((book) => ({
    ...book,
    editionId: String(book.editionId),
    sourceExternalId: String(book.sourceExternalId),
  })),
});
assert.deepEqual(
  normalize(await (await quarantineCatalogPresentationResponse(shadowRequest, isolated)).json()),
  normalize(expected),
);
assert.equal(shadowCalls, 1);
assert.equal(primaryRevisionCalls, 1);
assert.equal(sessions, sessionsBeforeIndependent);
assert.deepEqual(
  normalize(
    await (await quarantineCatalogPresentationResponse(shadowRequest, isolated, true)).json(),
  ),
  normalize(await (await get(2, true)).json()),
);
liveRevision++;
const readsBeforeFallback = sessions;
assert.deepEqual(
  await (await quarantineCatalogPresentationResponse(shadowRequest, isolated)).json(),
  expected,
);
assert.equal(sessions, readsBeforeFallback + 1);
shadowRevision++;
const beforeUnsupported = shadowCalls;
const unsupported = new Request("https://fixture.invalid/api/fore/catalog?page=2&format=ebook", {
  headers: { "x-cove-client-country": "US" },
});
assert.equal((await quarantineCatalogPresentationResponse(unsupported, isolated)).status, 200);
assert.equal(shadowCalls, beforeUnsupported);
const whitespaceSearch = new Request(
  "https://fixture.invalid/api/fore/catalog?page=2&q=%20",
  { headers: { "x-cove-client-country": "US" } },
);
// A raw nonempty whitespace query defaults to relevance in the shared parser.
// It must not enter the popular projection even though its trimmed text is empty.
assert.deepEqual(
  await (await quarantineCatalogPresentationResponse(whitespaceSearch, isolated)).json(),
  await (await quarantineCatalogResponse(whitespaceSearch, adapter)).json(),
);
assert.equal(shadowCalls, beforeUnsupported);

const thin = readFileSync("src/storefront-strangler/experience.ts", "utf8");
assert.ok(thin.includes('"/?page=2"'));
assert.doesNotMatch(thin, /"\/store[?"]/);
assert.match(readFileSync("src/routes/store.tsx", "utf8"), /search:\s*true/);
console.log(
  "PASS catalog recovery, bounded deep pages, exact counts, market isolation and navigation",
);
