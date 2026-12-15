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
const whitespaceSearch = new Request("https://fixture.invalid/api/fore/catalog?page=2&q=%20", {
  headers: { "x-cove-client-country": "US" },
});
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

{
  // Exercise production routing with physically distinct schemas. A missing
  // revision must never silently accept the detached result.
  const independent = new DatabaseSync(":memory:");
  const primary = new DatabaseSync(":memory:");
  for (const store of [independent, primary]) {
    store.exec(readFileSync("infra/catalog-query/0001_candidate.sql", "utf8"));
    store.exec(`
 INSERT INTO publishers VALUES('press','House');
 INSERT INTO categories VALUES('cat','Fiction');
 INSERT INTO series VALUES('s','Classics');
 INSERT INTO storefront_taxonomies VALUES('t','Books','1',1,'active');
 INSERT INTO storefront_taxonomy_nodes VALUES('node','t',NULL,'books','books','Books','',0,1,1,0,'','');
 INSERT INTO storefront_taxonomy_nodes VALUES('child','t','node','fiction','books/fiction','Fiction','',1,1,1,0,'','');
 `);
    for (let i = 1; i <= 3; i++) {
      const lang = i === 1 ? "fr" : "en";
      store.exec(`
 INSERT INTO products VALUES('prd_gutenberg_${i}','ed${i}','ebook','active','gutenberg','${i}','p${i}');
 INSERT INTO editions VALUES('ed${i}',NULL,'Austen ${i}','${lang}','available','press',NULL,'1818-01-01',NULL,NULL);
 INSERT INTO edition_categories VALUES('ed${i}','cat',0);
 INSERT INTO edition_languages VALUES('ed${i}','${lang}','content');
 INSERT INTO series_memberships VALUES('s','ed${i}');
 INSERT INTO edition_taxonomy_nodes VALUES('ed${i}','node');
 INSERT INTO edition_taxonomy_nodes SELECT 'ed${i}','child' WHERE ${i} <= 2;
 INSERT INTO catalog_search_documents VALUES('prd_gutenberg_${i}','${i}','Austen ${i}','','Jane Austen','','','','Fiction','classic','description','available',0,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,1,2,3,4,5,6);
 `);
    }
  }
  independent.exec(readFileSync("infra/catalog-query/0004_candidate_summary.sql", "utf8"));
  primary.exec(readFileSync("infra/catalog-query/0002_source_revision.sql", "utf8"));
  const epoch = primary.prepare("SELECT epoch FROM cove_query_revision").get().epoch;
  independent
    .prepare(
      "UPDATE cove_query_build SET state='verified',source_epoch=?,source_revision=0,verified_at=1",
    )
    .run(epoch);
  let canonicalReads = 0;
  let duplicateCountQueries = 0;
  let drift = false;
  let invalidReceipt = false;
  let invalidPrimary = false;
  let targetSessions = 0;
  function session(store) {
    return {
      withSession(mode) {
        assert.equal(mode, store === primary ? "first-primary" : "first-unconstrained");
        if (store === independent) targetSessions++;
        return {
          prepare(sql) {
            if (store === primary && !sql.includes("cove_query_revision")) canonicalReads++;
            if (sql.startsWith("SELECT COUNT(*) AS total")) duplicateCountQueries++;
            const stmt = store.prepare(sql);
            const all = (...args) => {
              const results = stmt.all(...args);
              if (store === independent && drift && sql.startsWith("SELECT COALESCE(p.public_id,p.id)")) {
                independent.exec("UPDATE cove_query_build SET source_revision=source_revision+1");
                drift = false;
              }
              return {
                success: true,
                results,
                meta: {
                  served_by_primary: store === primary && !invalidPrimary,
                  rows_written: store === independent && invalidReceipt ? 1 : 0,
                  changes: 0,
                },
              };
            };
            return {
              first: () => stmt.get(),
              all: () => all(),
              bind: (...args) => ({
                first: () => stmt.get(...args),
                all: () => all(...args),
              }),
            };
          },
        };
      },
    };
  }
  const isolatedEnv = {
    PRIMARY_DB: session(primary),
    CATALOG_QUERY_DB: session(independent),
    COVE_CATALOG_QUERY_DB_ID: "bbcc3141-9d92-4799-b30d-9b99d6e5529d",
  };
  async function browse(params) {
    const response = await quarantineCatalogPresentationResponse(
      new Request("https://fixture.invalid/api/fore/catalog?" + params, {
        headers: { "x-cove-client-country": "US" },
      }),
      isolatedEnv,
    );
    assert.equal(response.status, 200);
    return response.json();
  }
  const baseline = await browse("sort=popular&limit=1");
  assert.equal(baseline.count, 3);
  assert.equal(baseline.facets.languages.length, 2);
  assert.equal((await browse("category=Fiction&limit=1")).count, 3);
  // The two selected taxonomy nodes overlap. The relation-first aggregate
  // must preserve OR semantics and count each edition/product only once.
  const taxonomy = await browse("taxonomy=books,books/fiction&limit=1");
  assert.equal(taxonomy.count, 3);
  assert.deepEqual(taxonomy.facets, baseline.facets);
  const child = await browse("taxonomy=books/fiction&language=en&limit=1");
  assert.equal(child.count, 1);
  assert.equal(child.results[0].id, "p2");
  assert.deepEqual(child.facets.languages, [
    { value: "en", count: 1 },
    { value: "fr", count: 1 },
  ]);
  const combined = await browse("taxonomy=books/fiction&category=Fiction&limit=1");
  assert.equal(combined.count, 2);
  assert.equal((await browse(combined.next.split("?")[1])).results[0].id, "p2");
  assert.equal((await browse("taxonomy=missing&limit=1")).count, 0);
  const ftsTaxonomy = await browse("q=Austen&taxonomy=books/fiction&limit=1");
  assert.equal(ftsTaxonomy.count, 2);
  const beyond = await browse("taxonomy=books/fiction&page=5&limit=1");
  assert.equal(beyond.count, 2);
  assert.equal(beyond.results.length, 0);
  const filtered = await browse(
    "q=Austen&language=en&category=Fiction&publisher=House&series=Classics&limit=1",
  );
  assert.equal(filtered.count, 2);
  assert.deepEqual(filtered.facets.languages, [
    { value: "en", count: 2 },
    { value: "fr", count: 1 },
  ]);
  assert.deepEqual(filtered.facets.price, { min: 0, max: 0, currency: "USD" });
  assert.equal(filtered.results[0].id, "p2");
  assert.equal((await browse(filtered.next.split("?")[1])).results[0].id, "p3");
  assert.equal((await browse("deferCount=1&limit=1")).facets, undefined);
  assert.equal(duplicateCountQueries, 0);
  assert.equal(canonicalReads, 0);
  assert.ok(targetSessions > 0);
  drift = true;
  assert.deepEqual((await browse("sort=popular&limit=1")).results, baseline.results);
  assert.ok(canonicalReads > 0, "mid-projection revision drift must fall back");
  independent.exec("UPDATE cove_query_build SET source_revision=0");
  let before = canonicalReads;
  invalidReceipt = true;
  await browse("sort=popular&limit=1");
  assert.ok(canonicalReads > before, "write receipt must fall back");
  invalidReceipt = false;
  before = canonicalReads;
  invalidPrimary = true;
  await browse("sort=popular&limit=1");
  assert.ok(canonicalReads > before, "non-primary canonical receipt must fall back");
  invalidPrimary = false;
  primary.exec("DELETE FROM edition_languages WHERE language_code='en'");
  assert.equal((await browse("language=en")).count, 0);
  assert.ok(canonicalReads > 0);
}
