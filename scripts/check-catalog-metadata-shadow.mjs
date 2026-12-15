import { readCatalogShadowSource } from "../src/storefront-strangler/catalog-shadow-source.mjs";
import syncWorker, { shadowBindingAdapter } from "./release/catalog-shadow-sync.worker.mjs";
import {
  refreshCatalogShadow,
  readFreshShadowPopular,
  readRevisionShadowPopular,
  SOURCE_ID,
  REVISION_SQL,
  DELTA_SQL,
  MAX_AGE_MS,
} from "./release/catalog-shadow-refresh.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readShadowPopular } from "./release/catalog-shadow-reader.mjs";
import probe from "./release/catalog-shadow-placement-probe.mjs";
import { projectCatalogRow, runCatalogShadow } from "./release/catalog-metadata-shadow.mjs";

function fixture() {
  const target = new DatabaseSync(":memory:");
  target.exec(readFileSync("infra/publication-source/0002_catalog_metadata_shadow.sql", "utf8"));
  target.exec(readFileSync("infra/publication-source/0004_catalog_shadow_totals.sql", "utf8"));
  const source = new DatabaseSync(":memory:");
  source.exec(`
    CREATE TABLE products(id TEXT PRIMARY KEY,public_id,source_name,format,storefront_status,edition_id,source_external_id);
    CREATE TABLE editions(id PRIMARY KEY,public_id,title,language,release_status);
    CREATE TABLE catalog_search_documents(product_id PRIMARY KEY,suppressed,availability,fore_bestseller_score,external_book_id);
    CREATE TABLE digital_assets(edition_id,kind,current_version_id);
    CREATE TABLE asset_versions(id,source_url);
    CREATE TABLE edition_contributors(edition_id,contributor_id,role);
    CREATE TABLE contributors(id,name);
    INSERT INTO products VALUES
      ('prd_gutenberg_1','public-1','gutenberg','ebook','active','ed_gutenberg_1','1'),
      ('prd_gutenberg_2','public-2','gutenberg','ebook','active','ed_gutenberg_2','2'),
      ('prd_gutenberg_3','public-3','gutenberg','ebook','inactive','ed_gutenberg_3','3'),
      ('prd_gutenberg_pgau_a','public-a','gutenberg','ebook','active','ed_au','pgau_a');
    INSERT INTO editions SELECT edition_id,NULL,'Title '||source_external_id,'en','available' FROM products;
    INSERT INTO catalog_search_documents SELECT id,0,'available',0,source_external_id FROM products;
    INSERT INTO digital_assets VALUES ('ed_gutenberg_1','cover','cover1'),('ed_gutenberg_2','cover','cover2');
    INSERT INTO asset_versions VALUES ('cover1','https://www.gutenberg.org/cache/epub/1/pg1.cover.medium.jpg'),('cover2','https://private.invalid/epub');
    INSERT INTO contributors VALUES ('a','Author');
    INSERT INTO edition_contributors VALUES ('ed_gutenberg_1','a','author');
    ALTER TABLE products ADD COLUMN sku TEXT;
    UPDATE products SET sku=id;
    CREATE UNIQUE INDEX test_product_sku ON products(sku);
    CREATE UNIQUE INDEX test_product_public ON products(public_id);
    CREATE UNIQUE INDEX test_product_source ON products(source_name,source_external_id);
    CREATE UNIQUE INDEX test_edition_public ON editions(public_id);
    CREATE UNIQUE INDEX test_doc_external ON catalog_search_documents(external_book_id);
    ALTER TABLE digital_assets ADD COLUMN id TEXT;
    UPDATE digital_assets SET id=edition_id||kind;
    CREATE UNIQUE INDEX test_asset_id ON digital_assets(id);
    CREATE UNIQUE INDEX test_asset_kind ON digital_assets(edition_id,kind);
    ALTER TABLE asset_versions ADD COLUMN asset_id TEXT;
    ALTER TABLE asset_versions ADD COLUMN version_number INTEGER DEFAULT 1;
    UPDATE asset_versions SET asset_id=id;
    CREATE UNIQUE INDEX test_version_id ON asset_versions(id);
    CREATE UNIQUE INDEX test_version_asset ON asset_versions(asset_id,version_number);
    ALTER TABLE contributors ADD COLUMN slug TEXT DEFAULT '';
    CREATE UNIQUE INDEX test_contributor_slug ON contributors(slug) WHERE slug<>'';
  `);
  target
    .prepare(
      "INSERT INTO cove_catalog_shadow_progress(generation,state,created_at) VALUES(?,'building',?)",
    )
    .run("test", 1);
  const request = async ({ path, body }) => {
    const db = path.includes("4bd657ac-8789-403e-a28c-93aba8d0a989") ? source : target;
    const one = ({ sql, params = [] }) => {
      const s = db.prepare(sql);
      if (/^SELECT/i.test(sql)) return { success: true, results: s.all(...params), meta: {} };
      const r = s.run(...params);
      return { success: true, results: [], meta: { changes: Number(r.changes) } };
    };
    if (!body.batch) return { success: true, result: [one(body)] };
    db.exec("BEGIN");
    try {
      const result = body.batch.map(one);
      db.exec("COMMIT");
      return { success: true, result };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  const args = {
    account: "fixture",
    source: "4bd657ac-8789-403e-a28c-93aba8d0a989",
    target: "55b6f6b1-472b-4697-a78d-6dadd1fe49bd",
    generation: "test",
    pages: 1,
  };
  const db = {
    prepare(sql) {
      const s = target.prepare(sql);
      return {
        bind(...p) {
          return {
            async all() {
              return { results: s.all(...p) };
            },
            async first() {
              return s.get(...p) ?? null;
            },
          };
        },
      };
    },
  };
  return { source, target, request, args, db };
}

test("resumable copy, exact verification, no unverified or authorizing data", async () => {
  const f = fixture();
  await assert.rejects(readShadowPopular(f.db, "test", "US", 1, 60), /shadow_not_verified/);
  const copy = () => runCatalogShadow(f.request, { ...f.args, mode: "copy" });
  const verify = () => runCatalogShadow(f.request, { ...f.args, mode: "verify" });
  assert.equal((await copy()).state.copied_rows, 4);
  assert.equal((await copy()).state.state, "copied");
  assert.equal((await copy()).pages.length, 0);
  assert.equal((await verify()).state.verified_rows, 4);
  assert.equal((await verify()).state.state, "verified");
  const result = await readShadowPopular(f.db, "test", "US", 1, 1);
  assert.equal(result.count, 2);
  assert.equal(result.next, 2);
  assert.equal(result.results[0].productId, "prd_gutenberg_1");
  assert.equal(result.results[0].authors[0].name, "Author");
  assert.ok(result.results[0].formats["image/jpeg"]);
  const second = await readShadowPopular(f.db, "test", "US", 2, 1);
  assert.deepEqual(second.results[0].formats, {});
  assert.equal(second.next, null);
  assert.equal(second.results[0].downloadable, false);
  assert.equal(second.results[0].readingAvailability.state, "unavailable");
  assert.ok(!("offer" in second.results[0]));
  assert.equal((await readShadowPopular(f.db, "test", "AU", 1, 60)).count, 1);
  assert.equal((await readShadowPopular(f.db, "test", "US", 3, 1)).results.length, 0);
  await assert.rejects(readShadowPopular(f.db, "test", "US", 0, 60), /shadow_invalid_request/);
  await assert.rejects(readShadowPopular(f.db, "test", "GB", 1, 60), /shadow_invalid_request/);
  assert.equal((await probe.fetch(new Request("https://fixture.invalid/bench"), {})).status, 401);
  const token = "a".repeat(64);
  const env = { PROBE_TOKEN: token, SHADOW: f.db, GENERATION: "test" };
  const response = await probe.fetch(
    new Request("https://fixture.invalid/bench", { headers: { authorization: "Bearer " + token } }),
    env,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.count, 2);
  assert.match(body.digest, /^[a-f0-9]{64}$/);
  assert.ok(!("results" in body));
});

test("changed source during capture fails verification without publishing", async () => {
  const f = fixture();
  await runCatalogShadow(f.request, { ...f.args, mode: "copy", pages: 2 });
  f.source.exec("UPDATE editions SET title='changed' WHERE id='ed_gutenberg_1'");
  await assert.rejects(
    runCatalogShadow(f.request, { ...f.args, mode: "verify" }),
    /catalog_shadow_row_parity_failed/,
  );
  await assert.rejects(readShadowPopular(f.db, "test", "US", 1, 60), /shadow_not_verified/);
});

test("closed projection excludes arbitrary source capability fields", () => {
  const row = {
    source_rowid: 1,
    product_id: "prd_gutenberg_1",
    market: "US",
    title: "Title",
    language: "en",
    fore_bestseller_score: 0,
    source_external_id: "1",
    edition_id: "ed_gutenberg_1",
    storefront_status: "active",
    suppressed: 0,
    availability: "available",
    release_status: "available",
    authors_json: '["Author"]',
    offer: { type: "paid" },
    object_key: "private",
  };
  const data = projectCatalogRow(row);
  assert.ok(!("offer" in data));
  assert.ok(!("object_key" in data));
  assert.equal(data.visible, 1);
});

test("revision fence publishes only a fully verified generation, then heartbeats without recopying", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  let now = Date.now();
  const clock = () => now;
  const read = () => readFreshShadowPopular(f.db, "US", 1, 60, clock);
  const tick = (request = f.request) =>
    refreshCatalogShadow(request, { account: "fixture", pages: 1, clock });
  await assert.rejects(read(), /catalog_shadow_stale/);
  assert.equal((await tick()).state, "building");
  assert.equal((await tick()).state, "copied");
  assert.equal((await tick()).state, "copied");
  const published = await tick();
  assert.equal(published.state, "published");
  assert.equal(published.rows, 4);
  assert.equal((await read()).count, 2);
  now += 60_000;
  const heartbeat = await tick();
  assert.equal(heartbeat.state, "fresh");
  assert.equal(heartbeat.generation, published.generation);
  now += MAX_AGE_MS + 1;
  await assert.rejects(read(), /catalog_shadow_stale/);
  assert.equal((await tick()).state, "fresh");

  f.source.exec(
    "UPDATE catalog_search_documents SET suppressed=1 WHERE product_id='prd_gutenberg_1'",
  );
  assert.equal((await tick()).state, "building");
  await assert.rejects(read(), /catalog_shadow_stale/);
  // A source change inside a copy/verification tick cannot advance the head.
  let changed = false;
  const racing = async (req) => {
    if (!changed && req.path.includes(SOURCE_ID) && req.body.sql !== REVISION_SQL) {
      changed = true;
      f.source.exec("UPDATE editions SET title='Changed title' WHERE id='ed_gutenberg_2'");
    }
    return f.request(req);
  };
  assert.equal((await tick(racing)).state, "source_changed");
  await assert.rejects(read(), /catalog_shadow_stale/);
  for (let i = 0; i < 3; i++) await tick();
  const replacement = await tick();
  assert.equal(replacement.state, "published");
  assert.notEqual(replacement.generation, published.generation);
  const data = await read();
  assert.equal(data.count, 1);
  assert.equal(data.results[0].title, "Changed title");
  assert.equal(data.results[0].downloadable, false);

  const unreachable = async (req) => {
    if (req.path.includes(SOURCE_ID)) throw Error("source_unavailable");
    return f.request(req);
  };
  await assert.rejects(tick(unreachable), /source_unavailable/);
  await assert.rejects(read(), /catalog_shadow_stale/);
  assert.equal((await tick()).state, "fresh");
  f.target
    .prepare("UPDATE cove_catalog_shadow_control SET lease_until=? WHERE singleton=1")
    .run(now + 30_000);
  assert.equal((await tick()).state, "busy");
});

test("every current shadow dependency advances its transactional source revision", () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  const revision = () => f.source.prepare(REVISION_SQL).get().revision;
  const updates = [
    "UPDATE products SET public_id='changed' WHERE id='prd_gutenberg_1'",
    "UPDATE editions SET language='fr' WHERE id='ed_gutenberg_1'",
    "UPDATE catalog_search_documents SET fore_bestseller_score=2 WHERE product_id='prd_gutenberg_1'",
    "UPDATE digital_assets SET current_version_id='cover2' WHERE edition_id='ed_gutenberg_1'",
    "UPDATE asset_versions SET source_url='https://example.invalid' WHERE id='cover1'",
    "UPDATE edition_contributors SET role='editor' WHERE edition_id='ed_gutenberg_1'",
    "UPDATE contributors SET name='Renamed' WHERE id='a'",
  ];
  for (const sql of updates) {
    const before = revision();
    f.source.exec(sql);
    assert.equal(revision(), before + 1);
  }
  const before = revision();
  f.source.exec(
    "BEGIN; UPDATE products SET public_id='rollback' WHERE id='prd_gutenberg_1'; ROLLBACK;",
  );
  assert.equal(revision(), before);
  f.source.exec("UPDATE products SET public_id=public_id WHERE id='prd_gutenberg_1'");
  assert.equal(revision(), before);
});

test("private sync transport admits only a bounded closed primary read and strips private asset URLs", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  const sourceDb = {
    withSession(mode) {
      assert.equal(mode, "first-primary");
      return {
        prepare(sql) {
          assert.ok(
            sql === REVISION_SQL ||
              sql === DELTA_SQL ||
              sql.startsWith("SELECT p.rowid source_rowid"),
          );
          return {
            bind(...params) {
              return {
                async all() {
                  return {
                    success: true,
                    results: f.source.prepare(sql).all(...params),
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
  const makeRequest = (body) =>
    new Request("https://legal-authority.internal/__cove/catalog-shadow/source", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const page = await readCatalogShadowSource(
    makeRequest({ kind: "page", cursor: 0, limit: 500 }),
    sourceDb,
  );
  assert.equal(page.status, 200);
  const payload = await page.json();
  assert.equal(payload.results.length, 4);
  assert.equal(payload.results[1].cover_url, null);
  assert.equal(JSON.stringify(payload).includes("private.invalid"), false);
  assert.equal(
    (await readCatalogShadowSource(makeRequest({ kind: "page", cursor: 0, limit: 501 }), sourceDb))
      .status,
    400,
  );
  assert.equal(
    (
      await readCatalogShadowSource(
        makeRequest({ kind: "revision", sql: "SELECT * FROM users" }),
        sourceDb,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await readCatalogShadowSource(makeRequest({ kind: "revision" }), {
        withSession: () => ({
          prepare: () => ({
            bind: () => ({
              all: async () => ({ success: true, results: [], meta: { served_by_primary: false } }),
            }),
          }),
        }),
      })
    ).status,
    503,
  );

  const prepare = (sql) => ({
    bind(...params) {
      return {
        sql,
        params,
        async all() {
          const s = f.target.prepare(sql);
          if (/^SELECT/i.test(sql)) return { success: true, results: s.all(...params), meta: {} };
          const x = s.run(...params);
          return { success: true, results: [], meta: { changes: Number(x.changes) } };
        },
      };
    },
  });
  const db = {
    prepare,
    async batch(stmts) {
      f.target.exec("BEGIN");
      try {
        const result = await Promise.all(stmts.map((s) => s.all()));
        f.target.exec("COMMIT");
        return result;
      } catch (e) {
        f.target.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const env = {
    PUBLIC_SOURCE_DB: db,
    CANONICAL_CATALOG_SOURCE: {
      fetch: (request) => readCatalogShadowSource(request, sourceDb),
    },
    CATALOG_SHADOW_SOURCE_TOKEN: "a".repeat(64),
    COVE_CATALOG_SHADOW_SYNC_ENABLED: "1",
  };
  const adapter = shadowBindingAdapter(env);
  await assert.rejects(
    adapter({
      method: "POST",
      path: "/accounts/private-binding/d1/database/" + SOURCE_ID + "/query",
      body: { sql: "SELECT * FROM users" },
    }),
    /source_query_denied/,
  );
  await syncWorker.scheduled({ cron: "* * * * *" }, env);
  await syncWorker.scheduled({ cron: "* * * * *" }, env);
  assert.equal(
    f.target.prepare("SELECT checked_at>0 fresh FROM cove_catalog_shadow_control").get().fresh,
    1,
  );
  assert.equal(
    (await syncWorker.fetch(new Request("https://catalog-shadow.internal/popular?market=US"), env))
      .status,
    404,
  );
});

test("coalesced deltas patch the verified generation, including deletion and relation changes", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  const tick = (request = f.request) =>
    refreshCatalogShadow(request, { account: "fixture", deltaEnabled: true });
  await tick();
  const initial = await tick();
  assert.equal(initial.state, "published");
  f.source.exec("UPDATE contributors SET name='New Author' WHERE id='a'");
  f.source.exec("UPDATE editions SET title='New Title' WHERE id='ed_gutenberg_1'");
  f.source.exec("DELETE FROM products WHERE id='prd_gutenberg_2'");
  const changed = f.source.prepare(DELTA_SQL).all(initial.revision);
  assert.equal(changed.length, 2);
  assert.equal(changed[1].source_rowid, null);
  const patched = await tick();
  assert.equal(patched.state, "patched");
  assert.equal(patched.generation, initial.generation);
  assert.equal(patched.rows, 2);
  const data = await readFreshShadowPopular(f.db, "US", 1, 60);
  assert.equal(data.count, 1);
  assert.equal(data.results[0].title, "New Title");
  assert.equal(data.results[0].authors[0].name, "New Author");
  assert.equal(data.results[0].downloadable, false);

  f.source.exec("UPDATE products SET storefront_status='inactive' WHERE id='prd_gutenberg_1'");
  const badTarget = async (request) => {
    if (request.body.batch?.some((x) => x.sql.includes("SET active_revision="))) {
      request = {
        ...request,
        body: { batch: [...request.body.batch, { sql: "INSERT INTO missing_table VALUES(1)" }] },
      };
    }
    return f.request(request);
  };
  await assert.rejects(tick(badTarget), /missing_table/);
  await assert.rejects(readFreshShadowPopular(f.db, "US", 1, 60), /catalog_shadow_stale/);
  assert.equal((await tick()).state, "patched");
  assert.equal((await readFreshShadowPopular(f.db, "US", 1, 60)).count, 0);

  // Mutating on every tick is no longer a reason to restart the full copy.
  for (let i = 0; i < 5; i++) {
    f.source.prepare("UPDATE editions SET title=? WHERE id='ed_au'").run("AU " + i);
    const next = await tick();
    assert.equal(next.state, "patched");
    assert.equal(next.generation, initial.generation);
    assert.equal((await readFreshShadowPopular(f.db, "AU", 1, 60)).results[0].title, "AU " + i);
  }
});

test("replacement of a product journals both old and new rowids", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  const tick = () => refreshCatalogShadow(f.request, { account: "fixture", deltaEnabled: true });
  await tick();
  const before = await tick();
  assert.equal(before.state, "published");
  f.source.exec(`
    INSERT OR REPLACE INTO products(id,public_id,source_name,format,storefront_status,edition_id,source_external_id,sku)
    VALUES('prd_gutenberg_1','new-public','gutenberg','ebook','active','ed_gutenberg_1','1','prd_gutenberg_1')
  `);
  const dirty = f.source.prepare(DELTA_SQL).all(before.revision);
  assert.equal(dirty.length, 2);
  assert.equal(dirty[0].source_rowid, null);
  const next = await tick();
  assert.equal(next.state, "patched");
  const result = await readFreshShadowPopular(f.db, "US", 1, 60);
  assert.equal(result.count, 2);
  assert.equal(result.results[0].id, "new-public");
  assert.equal(result.results.filter((book) => book.productId === "prd_gutenberg_1").length, 1);
});

test("generation retention leaves active, candidate and manually named generations intact", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  const tick = () => refreshCatalogShadow(f.request, { account: "fixture", deltaEnabled: true });
  await tick();
  const active = await tick();
  for (const name of ["sync-abandoned", "sync-candidate", "manual-benchmark"]) {
    f.target
      .prepare(
        "INSERT INTO cove_catalog_shadow_progress(generation,state,created_at) VALUES(?,'building',1)",
      )
      .run(name);
    f.target
      .prepare(
        "INSERT INTO cove_catalog_shadow_rows SELECT ?,source_rowid,product_id,market,visible,title,language,popularity,external_id,payload FROM cove_catalog_shadow_rows WHERE generation=?",
      )
      .run(name, active.generation);
  }
  f.target.exec(
    "UPDATE cove_catalog_shadow_control SET candidate_generation='sync-candidate' WHERE singleton=1",
  );
  assert.equal((await tick()).state, "fresh");
  const generations = f.target
    .prepare("SELECT generation FROM cove_catalog_shadow_progress ORDER BY generation")
    .all()
    .map((row) => row.generation);
  assert.ok(!generations.includes("sync-abandoned"));
  assert.ok(generations.includes(active.generation));
  assert.ok(generations.includes("sync-candidate"));
  assert.ok(generations.includes("manual-benchmark"));
  assert.equal((await readFreshShadowPopular(f.db, "US", 1, 60)).count, 2);
});

test("revision-pinned presentation is independent of cron age but not a cleared pointer", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  let time = Date.now();
  const clock = () => time;
  const tick = () => refreshCatalogShadow(f.request, { account: "fixture", clock });
  await tick();
  const active = await tick();
  assert.equal(active.state, "published");
  time += MAX_AGE_MS + 1;
  await assert.rejects(readFreshShadowPopular(f.db, "US", 1, 24, clock), /catalog_shadow_stale/);
  const pinned = await readRevisionShadowPopular(f.db, "US", 1, 24, clock);
  assert.equal(pinned.generation, active.generation);
  assert.equal(pinned.sourceRevision, active.revision);
  const token = "a".repeat(64);
  let sessions = 0;
  let writeReceipt = false;
  const env = {
    CATALOG_SHADOW_PROBE_TOKEN: token,
    PUBLIC_SOURCE_DB: {
      withSession(mode) {
        assert.equal(mode, "first-unconstrained");
        sessions++;
        return {
          prepare(sql) {
            return {
              bind(...args) {
                return {
                  async all() {
                    return {
                      success: true,
                      results: f.target.prepare(sql).all(...args),
                      meta: { served_by_primary: false, changes: 0, rows_written: writeReceipt ? 1 : 0 },
                    };
                  },
                };
              },
            };
          },
        };
      },
    },
  };
  const request = () =>
    new Request("https://catalog-shadow.internal/popular-revision?market=US&limit=24", {
      headers: { authorization: "Bearer " + token },
    });
  const response = await syncWorker.fetch(request(), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sourceRevision, active.revision);
  assert.equal(sessions, 1);
  writeReceipt = true;
  assert.equal((await syncWorker.fetch(request(), env)).status, 503);
  f.target.exec("UPDATE cove_catalog_shadow_control SET checked_at=0");
  await assert.rejects(readRevisionShadowPopular(f.db, "US", 1, 24, clock), /catalog_shadow_stale/);
});

test("pinned page and exact totals share one read and reject replacement writes", async () => {
  const f = fixture();
  f.source.exec(readFileSync("scripts/release/catalog-shadow-source-revision.sql", "utf8"));
  f.target.exec(readFileSync("infra/publication-source/0003_catalog_shadow_control.sql", "utf8"));
  const tick = () => refreshCatalogShadow(f.request, { account: "fixture", deltaEnabled: true });
  await tick();
  const active = await tick();
  let calls = 0;
  const db = {
    prepare(sql) {
      calls++;
      return f.db.prepare(sql);
    },
  };
  const page = await readFreshShadowPopular(db, "US", 1, 1);
  assert.equal(calls, 1);
  assert.equal(page.count, 2);
  assert.equal(page.next, 2);
  const empty = await readFreshShadowPopular(db, "US", 3, 1);
  assert.equal(empty.count, 2);
  assert.equal(empty.results.length, 0);
  assert.equal(empty.next, null);
  assert.throws(
    () =>
      f.target.exec(
        "INSERT OR REPLACE INTO cove_catalog_shadow_rows SELECT * FROM cove_catalog_shadow_rows WHERE generation='" +
          active.generation +
          "' LIMIT 1",
      ),
    /shadow row replacement denied/,
  );
  f.source.exec(
    "UPDATE catalog_search_documents SET suppressed=1 WHERE product_id='prd_gutenberg_1'",
  );
  assert.equal((await tick()).state, "patched");
  assert.equal((await readFreshShadowPopular(db, "US", 1, 60)).count, 1);
  const totals = f.target
    .prepare(
      "SELECT market,total FROM cove_catalog_shadow_totals WHERE generation=? ORDER BY market",
    )
    .all(active.generation);
  assert.deepEqual(
    totals.map((row) => [row.market, row.total]),
    [
      ["AU", 1],
      ["OTHER", 0],
      ["US", 1],
    ],
  );
});
