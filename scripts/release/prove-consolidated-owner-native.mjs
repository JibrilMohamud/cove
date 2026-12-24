/** Native workerd/D1/SQLite-DO execution of the actual seven backend schedules.
 * Only disposable local fixtures and closed fake upstream responses. No tokens,
 * hosted resources or production permission. Empty external responses do not
 * prove supplier integration, populated commerce queues or production cutover.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, readdirSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  nativeReaderProvider,
  proveNativeOwnerReader,
} from "../test-native-owner-reader-fixture.mjs";
import {
  seedLocalCatalogFixture,
  markLocalRegionalSourcesFresh,
  seedLocalScheduledRecommendationJob,
  seedLocalProductionMaintenanceQueues,
  seedLocalBlockedProductionFeed,
  revokeLocalRecoveryRights,
  pinOneLocalArtifactDigest,
} from "../test-local-catalog-fixture.mjs";
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(
  process.env.COVE_MINIFLARE_MODULE || "miniflare",
);
// One statement per entry, as D1 batches need: trigger bodies keep their
// inner semicolons, comments are dropped.
function sqlStatements(text) {
  const out = [];
  let current = "";
  let depth = 0;
  for (const line of text.split("\n")) {
    if (/^\s*--/.test(line) || !line.trim()) continue;
    current += line + "\n";
    if (/^\s*BEGIN\s*$/i.test(line)) depth++;
    if (/^\s*END;\s*$/i.test(line)) depth--;
    if (depth === 0 && /;\s*$/.test(line)) {
      out.push(current.trim().replace(/;$/, ""));
      current = "";
    }
  }
  assert.equal(current.trim(), "", "unterminated SQL statement");
  return out;
}
const root = mkdtempSync(join(tmpdir(), "cove-native-schedules-"));
const raw = new DatabaseSync(":memory:");
const primary = "969f1ea0-5f57-4f3a-aa25-9c74e58f5af3";
const secret = "a".repeat(64);
const positive = process.argv.includes("--production-positive");
// Positive mode shares the whole production serving path with quarantine.
const quarantine = positive || process.argv.includes("--production-quarantine");
const production = quarantine || process.argv.includes("--production-maintenance");
const productionPrimaryLabel = "4bd657ac-8789-403e-a28c-93aba8d0a989";
const literary = "22222222-2222-4222-8222-222222222222";
const isolatedAudio = quarantine ? "5010a8f5-2e84-4691-89e0-5af6cb8825a6" : null;
const isolatedReader = process.argv.includes("--isolated-reader-activity")
  ? "4c970037-20e6-45fb-a117-ee17658c2aab"
  : null;
if (isolatedReader) assert.ok(quarantine, "Reader activity test requires recovery owner");
// D1 exec treats each line as a command. Compact only lexical whitespace;
// preserve quoted values and remove comments outside strings/identifiers.
function compactSql(input) {
  let out = "",
    quote = null;
  for (let i = 0; i < input.length; i++) {
    const c = input[i],
      next = input[i + 1];
    if (quote) {
      assert.ok(c !== "\n" && c !== "\r", "Multiline literal needs explicit migration handling");
      out += c;
      if (c === quote) {
        if (next === quote) {
          out += next;
          i++;
        } else quote = null;
      }
    } else if (c === "-" && next === "-") {
      while (i < input.length && input[i] !== "\n") i++;
      out += " ";
    } else if (c === "/" && next === "*") {
      const end = input.indexOf("*/", i + 2);
      assert.ok(end >= 0);
      i = end + 1;
      out += " ";
    } else if (c === "'" || c === '\"' || c === "`" || c === "[") {
      quote = c === "[" ? "]" : c;
      out += c;
    } else out += c === "\n" || c === "\r" ? " " : c;
  }
  assert.equal(quote, null);
  return out;
}

const crons = JSON.parse(
  "[" +
    readFileSync("wrangler.backend.production.toml", "utf8").match(
      /^crons\s*=\s*\[([^\]]*)\]/m,
    )[1] +
    "]",
);
assert.equal(crons.length, 7);
let mf;
let failUpstream = false;
let upstreamCalls = 0;
let catalogUpstreamCalls = 0;
try {
  const migrations = readdirSync("drizzle")
    .filter((n) => n.endsWith(".sql"))
    .sort();
  for (const name of migrations) raw.exec(readFileSync(join("drizzle", name), "utf8"));
  // Fixture helpers run only in Node, never in a production Worker bundle.
  const fixtureStatements = [];
  const fixtureDb = {
    exec: (sql) => raw.exec(sql),
    prepare(sql) {
      const statement = raw.prepare(sql);
      return {
        get: (...p) => statement.get(...p),
        all: (...p) => statement.all(...p),
        run(...params) {
          fixtureStatements.push({ sql, params });
          return statement.run(...params);
        },
      };
    },
  };
  seedLocalCatalogFixture(fixtureDb);
  markLocalRegionalSourcesFresh(fixtureDb);
  seedLocalScheduledRecommendationJob(fixtureDb);
  if (production) seedLocalProductionMaintenanceQueues(fixtureDb);
  if (quarantine)
    fixtureDb
      .prepare(
        "UPDATE catalog_state SET status='failed',next_url='https://fixture.invalid/books/',next_run_at=NULL,last_success_at=NULL,lease_token=NULL,lease_until=NULL WHERE id=1",
      )
      .run();
  const common = {
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    alias: { jszip: "jszip/dist/jszip.min.js" },
    mainFields: ["browser", "module", "main"],
    external: ["cloudflare:*", "node:*"],
    logLevel: "silent",
  };
  if (production) {
    execFileSync(process.execPath, ["scripts/release/build-production-consolidation.mjs"], {
      stdio: "inherit",
    });
    copyFileSync(".output/production-consolidation/owner.mjs", join(root, "owner.mjs"));
    copyFileSync(".output/production-consolidation/gateway.mjs", join(root, "caller.mjs"));
  } else {
    await build({
      ...common,
      entryPoints: [
        production
          ? "src/storefront-strangler/production-consolidated-owner.worker.ts"
          : "src/storefront-strangler/consolidated-owner-qa.worker.ts",
      ],
      outfile: join(root, "owner.mjs"),
    });
    await build({
      ...common,
      outfile: join(root, "caller.mjs"),
      entryPoints: [
        production
          ? "src/storefront-strangler/production-consolidated-gateway.worker.ts"
          : "src/storefront-strangler/consolidated-gateway-qa.worker.ts",
      ],
    });
  }
  const backendToken = "fixture-backend-authentication-0000000000";
  const tokenHash = createHash("sha256").update(backendToken).digest("hex");
  const fixtureSigningKeys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const fixtureSigningJwk = await crypto.subtle.exportKey("jwk", fixtureSigningKeys.privateKey);
  const bindings = {
    ...(production
      ? {
          COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED: "1",
          COVE_PRODUCTION_PERSISTENCE_CRON_ENABLED: "1",
          FORE_ENVIRONMENT: "production",
          FORE_AUTH_MODE: "supabase",
          STRIPE_SECRET_KEY: "sk_test_native_schedule_fixture",
          COVE_RIGHTS_OWNER_ENABLED: quarantine ? "1" : "0",
          ...(quarantine
            ? {
                COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED: positive ? "0" : "1",
                COVE_PRODUCTION_POSITIVE_OWNER_ENABLED: positive ? "1" : "0",
                COVE_PRODUCTION_STOREFRONT_READ_ENABLED: "1",
                COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT: "fetch-v2",
                COVE_CATALOG_SHADOW_SERVING_ENABLED: "0",
                CATALOG_SHADOW_PROBE_TOKEN: "a".repeat(64),
                COVE_LEGACY_AUDIO_ENABLED: "1",
                COVE_LEGACY_AUDIO_DB_ID: isolatedAudio,
              }
            : {}),
          COVE_RIGHTS_OWNER_PRIMARY_ID: productionPrimaryLabel,
          COVE_LEGAL_WRITER_PRIMARY_ID: productionPrimaryLabel,
        }
      : {
          COVE_CONSOLIDATED_OWNER_QA: "1",
          COVE_QA_SCHEDULE_OWNER_ENABLED: "1",
          FORE_ENVIRONMENT: "staging",
          COVE_SSR_STAGING: "1",
          COVE_RIGHTS_OWNER_ENABLED: "1",
          COVE_RIGHTS_OWNER_PRIMARY_ID: primary,
          COVE_LEGAL_WRITER_PRIMARY_ID: primary,
          COVE_RIGHTS_OWNER_TEST_EXPIRES_AT: String(Date.now() + 840000),
        }),
    ...(isolatedReader
      ? {
          COVE_READER_STATE_DB_ID: isolatedReader,
          COVE_READER_ACTIVITY_ENABLED: "1",
        }
      : {}),
    FORE_BACKEND_TOKEN_SHA256: tokenHash,
    FORE_OFFLINE_AUDIO_SIGNING_JWK: JSON.stringify(fixtureSigningJwk),
    FORE_AUTH_MODE: "supabase",
    SUPABASE_URL: "https://native-auth.invalid",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_native_fixture",
    COVE_PUBLICATION_COMMAND_TERRITORY: "US",
    COVE_PUBLICATION_COMMAND_CURRENCY: "USD",
    COVE_RIGHTS_OWNER_SECRET: secret,
    FORE_CATALOG_PAGES_PER_TICK: "1",
    FORE_CATALOG_EPUBS_PER_TICK: "0",
    FORE_AUDIO_COMPUTE_MODE: "budgeted",
    FORE_PUBLIC_URL: "https://fixture.invalid",
    GUTENDEX_BASE_URL: "https://fixture.invalid",
    FORE_INGESTION_TRIGGER_TOKEN: "fixture-trigger-authentication-0000000000",
  };
  const owner = {
    name: "owner",
    rootPath: root,
    modules: true,
    scriptPath: join(root, "owner.mjs"),
    compatibilityDate: "2026-10-17",
    compatibilityFlags: ["nodejs_compat"],
    bindings,
    d1Databases: {
      PRIMARY_DB: primary,
      ...(production ? { LITERARY_CONTENT_DB: literary } : {}),
      ...(isolatedAudio ? { LEGACY_AUDIO_DB: isolatedAudio } : {}),
      ...(isolatedReader ? { READER_STATE_DB: isolatedReader } : {}),
    },
    ratelimits: {
      COVE_STOREFRONT_READ_LIMITER: {
        namespace_id: "991731904",
        simple: { limit: 180, period: 60 },
      },
    },
    durableObjects: { LEGAL_AUTHORITY: { className: "CoveLegalAuthority", useSQLite: true } },
    ...(quarantine
      ? { serviceBindings: { CATALOG_SHADOW_READER: "catalog-shadow-reader-fixture" } }
      : {}),
    outboundService: async (request) => {
      const provider = nativeReaderProvider(request);
      if (provider) return provider;
      upstreamCalls++;
      if (failUpstream) return new Response(null, { status: 503 });
      const url = new URL(request.url);
      if (url.origin === "https://fixture.invalid" && url.pathname === "/books/") {
        catalogUpstreamCalls++;
        if (quarantine) throw Error("quarantined_positive_catalog_must_not_fetch");
        return Response.json({ results: [], count: 0, next: null, previous: null });
      }
      if (
        url.origin === "https://fixture.invalid" &&
        /^\/api\/fore\/internal\/ingestion\/audio-(scan|discover|align|track)$/.test(url.pathname)
      )
        return Response.json({ ok: true });
      if (url.origin === "https://commons.wikimedia.org" && url.pathname === "/w/api.php")
        return Response.json({ query: { pages: {} } });
      throw Error("fixture_external_network_denied");
    },
  };
  const caller = {
    name: "caller",
    rootPath: root,
    modules: true,
    scriptPath: join(root, "caller.mjs"),
    compatibilityDate: "2026-10-17",
    compatibilityFlags: ["nodejs_compat"],
    bindings: {
      ...(production
        ? {
            COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED: "1",
            FORE_ENVIRONMENT: "production",
          }
        : {
            COVE_CONSOLIDATED_GATEWAY_QA: "1",
            FORE_ENVIRONMENT: "staging",
            COVE_SSR_STAGING: "1",
          }),
      FORE_BACKEND_TOKEN_SHA256: tokenHash,
    },
    serviceBindings: { BUSINESS_OWNER: { name: "owner", entrypoint: "CoveBusinessEntrypoint" } },
  };
  assert.equal(caller.d1Databases, undefined);
  const options = {
    workers: [
      caller,
      owner,
      ...(quarantine
        ? [
            {
              name: "shelf-client",
              modules: true,
              compatibilityDate: "2026-10-17",
              durableObjects: {
                SHELF: { className: "CoveLegalAuthority", scriptName: "owner", useSQLite: true },
              },
              script: `export default { async fetch(request,env) {
                const path = new URL(request.url).pathname.slice(1).split("/");
                if (path[0] === "clock")
                  return Response.json(await env.SHELF.getByName(path[1]).storefrontRightsClockV1(path[2]));
                return env.SHELF.getByName(path[0]).storefrontV1(await request.text())
              }}`,
            },
            {
              name: "readiness-client",
              modules: true,
              compatibilityDate: "2026-10-17",
              serviceBindings: {
                READINESS: { name: "owner", entrypoint: "CoveReleaseReadiness" },
              },
              script: `export default { async fetch(request,env) { return Response.json(await env.READINESS.inspect()) } }`,
            },
            {
              name: "catalog-shadow-reader-fixture",
              modules: true,
              script: "export default {fetch(){return new Response(null,{status:503})}}",
              compatibilityDate: "2026-10-17",
            },
          ]
        : []),
    ],
    // Miniflare 5 uses resource paths; older v4 uses the per-product paths.
    // Both are explicit so a restart really reopens the same physical files.
    resourcePersistencePath: join(root, "resources"),
    isolatedResourcePersistencePath: join(root, "isolated"),
    d1Persist: join(root, "d1"),
    durableObjectsPersist: join(root, "do"),
  };
  mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options);
  let db = await mf.getD1Database("PRIMARY_DB", "owner");
  for (const name of migrations)
    await db.exec(compactSql(readFileSync(join("drizzle", name), "utf8")));
  // Replay the original synthetic fixture statements in their original order.
  // Never disable source-controlled legal triggers or native D1 constraints.
  for (let at = 0; at < fixtureStatements.length; at += 25)
    await db.batch(
      fixtureStatements
        .slice(at, at + 25)
        .map(({ sql, params }) => db.prepare(sql).bind(...params)),
    );
  if (positive) await pinOneLocalArtifactDigest(db);
  if (isolatedAudio) {
    const audio = await mf.getD1Database("LEGACY_AUDIO_DB", "owner");
    await audio.exec(compactSql(readFileSync("infra/legacy-audio/0001_audio_domain.sql", "utf8")));
    await audio.exec(compactSql(readFileSync("infra/legacy-audio/0003_playback.sql", "utf8")));
    for (const table of [
      "audio_editions",
      "audio_jobs",
      "audio_timing",
      "audio_media_checks",
      "audio_compute_budgets",
      "playback",
    ]) {
      const rows = raw.prepare("SELECT * FROM " + table).all();
      for (const row of rows) {
        const cols = Object.keys(row);
        await audio
          .prepare(
            "INSERT INTO " +
              table +
              "(" +
              cols.join(",") +
              ") VALUES(" +
              cols.map(() => "?").join(",") +
              ")",
          )
          .bind(...cols.map((key) => row[key]))
          .run();
      }
    }
    await audio
      .prepare("INSERT INTO cove_legacy_audio_migration VALUES(1,'active',?,1,'[]')")
      .bind(productionPrimaryLabel)
      .run();
    await db.exec(
      compactSql(readFileSync("infra/legacy-audio/0002_primary_write_seal.sql", "utf8")),
    );
    await db.prepare("UPDATE cove_legacy_audio_cutover SET state='sealed'").run();
  }
  let stateDb = db;
  if (isolatedReader) {
    stateDb = await mf.getD1Database("READER_STATE_DB", "owner");
    await stateDb.exec(compactSql(readFileSync("infra/reader-state/0001_target.sql", "utf8")));
    for (const table of [
      "sync_entity_policies",
      "sync_clients",
      "sync_records",
      "sync_mutations",
      "sync_conflicts",
      "reader_settings",
      "sync_download_metadata",
    ]) {
      for (const row of raw.prepare("SELECT * FROM " + table).all()) {
        const columns = Object.keys(row);
        await stateDb
          .prepare(
            "INSERT INTO " +
              table +
              "(" +
              columns.join(",") +
              ") VALUES(" +
              columns.map(() => "?").join(",") +
              ")",
          )
          .bind(...columns.map((c) => row[c]))
          .run();
      }
    }
    await stateDb.prepare("UPDATE cove_reader_cutover SET state='active',verified_at=1").run();
    await db.exec(compactSql(readFileSync("infra/reader-state/0002_source.sql", "utf8")));
    await db.prepare("UPDATE cove_reader_source SET state='sealed'").run();
    await stateDb.exec(
      compactSql(readFileSync("infra/reader-state/0003_activity_target.sql", "utf8")),
    );
    await db.exec(compactSql(readFileSync("infra/reader-state/0004_activity_source.sql", "utf8")));
    await db.prepare("UPDATE cove_reader_activity_source SET state='held'").run();
    await stateDb
      .prepare("UPDATE cove_reader_activity_cutover SET state='active',verified_at=1")
      .run();
    await db.prepare("UPDATE cove_reader_activity_source SET state='sealed'").run();
    await db.exec(
      compactSql(readFileSync("infra/reader-state/0005_projection_source.sql", "utf8")),
    );
    await stateDb.exec(
      compactSql(readFileSync("infra/reader-state/0006_projection_target.sql", "utf8")),
    );
    const { epoch } = await db.prepare("SELECT epoch FROM cove_reader_revision").first();
    await stateDb
      .prepare("INSERT INTO cove_reader_projection VALUES(1,?,0,'active')")
      .bind(epoch)
      .run();
  }
  let client = await mf.getWorker("caller");
  let ownerClient = await mf.getWorker("owner");
  assert.equal((await client.fetch("https://fixture.invalid/__cove/health")).status, 401);
  assert.equal(
    (
      await client.fetch("https://fixture.invalid/__cove/health", {
        headers: { "x-cove-backend-token": "invalid-backend-token-0000000" },
      })
    ).status,
    401,
  );
  assert.notEqual(
    (
      await ownerClient.fetch("https://fixture.invalid/__cove/health", {
        headers: { "x-cove-backend-token": backendToken },
      })
    ).status,
    200,
    "Legal default entrypoint must not serve business routes",
  );
  if (quarantine) {
    const invoke = async (route, value) => {
      const response = await ownerClient.fetch(
        "https://legal-authority.internal/legal-baseline/" + route,
        {
          method: "POST",
          headers: { authorization: "Bearer " + secret, "content-type": "application/json" },
          body: JSON.stringify(value),
        },
      );
      assert.equal(response.status, 200, route + ": " + (await response.clone().text()));
      return response.json();
    };
    assert.equal(
      (
        await client.fetch("https://fixture.invalid/__cove/health", {
          headers: { "x-cove-backend-token": backendToken },
        })
      ).status,
      503,
      "Flags without persisted classification cannot enable business execution",
    );
    let capture = await invoke("capture", { challenge: "b".repeat(32) });
    let replayed = false;
    for (let attempts = 0; !capture.complete && attempts < 200; attempts++) {
      const input = { captureId: capture.captureId, index: capture.nextIndex };
      const next = await invoke("capture-next", input);
      if (next.page && !replayed) {
        const retry = await invoke("capture-next", input);
        assert.equal(
          retry.page.sha256,
          next.page.sha256,
          "Lost capture acknowledgement must recover the exact page",
        );
        replayed = true;
      }
      capture = next;
    }
    assert.equal(capture.complete, true, "Bounded canonical capture must finish");
    assert.ok(capture.productCount >= 24);
    assert.ok(replayed);
    const denial = await invoke("quarantine-all", { captureId: capture.captureId });
    assert.equal(denial.independentlyAuthorized, 0);
    const scope = await invoke("inspect", {
      productId: "unknown-native-product",
      territory: "US",
      format: "ebook",
      channel: "retail",
    });
    assert.equal(scope.allowed, false);
    assert.equal(scope.baselineAllowed, false);
    let blanket = await invoke("quarantine-capture", { challenge: "c".repeat(64) });
    while (!blanket.complete) {
      const input = { captureId: blanket.captureId, index: blanket.nextIndex };
      blanket = await invoke("quarantine-capture-next", input);
      if (blanket.nextIndex > input.index) {
        const replay = await invoke("quarantine-capture-next", input);
        assert.equal(replay.replayed, true);
        assert.equal(replay.productCount, blanket.productCount);
      }
    }
    assert.equal(blanket.productCount, capture.productCount);
    const blanketDenial = await invoke("quarantine-publish", { captureId: blanket.captureId });
    assert.equal(blanketDenial.independentlyAuthorized, 0);
    assert.equal(blanketDenial.allUnknownScopesDenied, true);
    assert.equal(blanketDenial.authorizing, false);
    assert.equal(
      (
        await invoke("inspect", {
          productId: "unknown-native-product",
          territory: "US",
          format: "ebook",
          channel: "retail",
        })
      ).baselineAllowed,
      false,
    );
    if (positive) {
      // Denial-only publication never makes positive mode ready.
      assert.equal(
        (
          await client.fetch("https://fixture.invalid/__cove/health", {
            headers: { "x-cove-backend-token": backendToken },
          })
        ).status,
        503,
      );
      // Release flow: prepare without sealing, then seal at activation.
      let refresh = await invoke("public-domain-refresh", { force: true, seal: false });
      for (let i = 0; refresh.state !== "ready-to-seal" && i < 50; i++)
        refresh = await invoke("public-domain-refresh", { force: false, seal: false });
      assert.equal(refresh.state, "ready-to-seal", JSON.stringify(refresh));
      assert.equal(
        (
          await client.fetch("https://fixture.invalid/__cove/health", {
            headers: { "x-cove-backend-token": backendToken },
          })
        ).status,
        503,
        "An unsealed generation never serves",
      );
      const sealed = await invoke("public-domain-seal", { generation: refresh.generation });
      assert.ok(sealed.publicDomainScopes > 0);
      refresh = { generation: sealed.generation, scopeCount: sealed.publicDomainScopes };
      assert.equal(
        (await invoke("public-domain-refresh", { force: false, seal: true })).state,
        "current",
        "A live generation needs no renewal",
      );
      // Scheduled renewal path (force) republishes end to end on its own.
      let renewed = await invoke("public-domain-refresh", { force: true, seal: true });
      for (let i = 0; renewed.state !== "sealed" && i < 50; i++)
        renewed = await invoke("public-domain-refresh", { force: false, seal: true });
      assert.equal(renewed.state, "sealed", JSON.stringify(renewed));
      assert.ok(renewed.generation > refresh.generation);
      const ready = await (
        await mf.getWorker("readiness-client")
      ).fetch("https://fixture.invalid/readiness");
      const readiness = await ready.json();
      assert.equal(readiness.quarantine, false, JSON.stringify(readiness));
      assert.equal(readiness.publicDomain?.sampleAllowed, true, JSON.stringify(readiness));
      assert.equal(readiness.positiveAuthorityReady, true, JSON.stringify(readiness));
      console.log(
        "PASS: positive production owner: self-renewing public-domain generation, serving and readiness",
        JSON.stringify({ scopes: refresh.scopeCount, generation: refresh.generation }),
      );
    }
    const shelfClient = await mf.getWorker("shelf-client");
    const readShelf = (name, digest = null) =>
      shelfClient.fetch("https://fixture.invalid/" + name, {
        method: "POST",
        body: JSON.stringify({
          country: "US",
          language: "en-US",
          ip: "192.0.2.1",
          nonce: "a".repeat(32),
          digest,
        }),
      });
    const firstShelf = await readShelf("cove-staged-legal-global-v1");
    assert.equal(firstShelf.status, 200);
    assert.equal(firstShelf.headers.get("x-cove-shelf-protocol"), "direct-v1");
    const envelope = await firstShelf.json();
    assert.equal(envelope.country, "US");
    assert.equal(JSON.parse(envelope.body).page.path, "/");
    const sameShelf = await readShelf("cove-staged-legal-global-v1", envelope.digest);
    assert.equal((await sameShelf.json()).same, true);
    assert.equal((await readShelf("wrong-object")).ok, false);
    console.log(
      "PASS: actual production all-deny baseline capture, exact page recovery, atomic publication and unknown-scope denial",
      JSON.stringify({ products: capture.productCount, scopes: capture.scopeCount }),
    );
  }
  let quarantineReaderRows;
  const apiRoutes = production
    ? [
        "/__cove/health",
        "/api/fore/health/live",
        "/api/fore/health/ready",
        "/api/fore/service-status",
      ]
    : [
        "/__cove/health",
        "/api/fore/storefront/context",
        "/api/fore/taxonomy",
        "/api/fore/catalog?currency=USD&sort=popular&page=1",
        "/api/fore/catalog?currency=USD&search=Pride&sort=relevance&page=1",
        "/api/fore/catalog?currency=USD&sort=title&limit=6&page=1",
        "/api/fore/catalog?currency=USD&sort=title&limit=6&page=2",
        "/api/fore/catalog?currency=USD&sort=price_asc&language=en&format=ebook&limit=6&page=1",
      ];
  const apiResults = [];
  const apiPayloads = new Map();
  const routeFailures = [];
  for (const route of apiRoutes) {
    const response = await client.fetch("https://fixture.invalid" + route, {
      headers: {
        "x-cove-backend-token": backendToken,
        "x-cove-client-country": "US",
      },
    });
    if (response.status !== 200) {
      routeFailures.push({ route, status: response.status });
      continue;
    }
    const payload = await response.json();
    if (route.includes("/catalog?"))
      assert.ok(
        Array.isArray(payload.results) && payload.results.length > 0,
        "Catalog must return actual fixture books",
      );
    apiResults.push({ route, status: response.status });
    apiPayloads.set(route, payload);
  }
  assert.deepEqual(routeFailures, [], "All original HTTP routes must succeed");
  let counts = null;
  if (production) {
    for (const path of [
      ...(quarantine ? [] : ["/api/fore/catalog", "/api/fore/storefront/context"]),
      "/api/fore/stripe/webhook",
      "/api/fore/library",
      "/api/fore/reader/content",
    ]) {
      const response = await client.fetch("https://fixture.invalid" + path, {
        headers: { "x-cove-backend-token": backendToken },
      });
      assert.equal(
        response.status,
        quarantine ? 451 : 503,
        "Maintenance must not grant unverified rights: " + path,
      );
    }
    if (quarantine) {
      const request = (path) =>
        client.fetch("https://fixture.invalid" + path, {
          headers: {
            "x-cove-backend-token": backendToken,
            "x-cove-client-country": "US",
          },
        });
      // Exercise the actual owner and original service authorization, not
      // just the route predicate. A fixture token never leaves local workerd.
      const serviceToken = ["fore_svc_fixture_music", "synthetic"].join(".");
      const wrongScopeToken = ["fore_svc_fixture_other", "synthetic"].join(".");
      const at = new Date().toISOString();
      for (const [id, token, scope] of [
        ["fixture-music", serviceToken, "soundtracks.review"],
        ["fixture-other", wrongScopeToken, "operations.check"],
      ]) {
        await db.batch([
          db
            .prepare(
              "INSERT INTO service_principals(id,name,owner_team,created_at,updated_at) VALUES(?,?,?,?,?)",
            )
            .bind(id, id, "fixture", at, at),
          db
            .prepare(
              "INSERT INTO service_principal_credentials(id,principal_id,token_prefix,token_sha256,created_at) VALUES(?,?,?,?,?)",
            )
            .bind(
              id,
              id,
              token.split(".")[0],
              createHash("sha256").update(token).digest("hex"),
              at,
            ),
          db
            .prepare(
              "INSERT INTO service_principal_scopes(principal_id,scope,granted_at) VALUES(?,?,?)",
            )
            .bind(id, scope, at),
        ]);
      }
      const musicRequest = (path, token, method = "GET", body) =>
        client.fetch("https://fixture.invalid" + path, {
          method,
          headers: {
            "x-cove-backend-token": backendToken,
            "x-cove-client-country": "US",
            ...(token ? { authorization: "Bearer " + token } : {}),
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      for (const path of [
        "/api/fore/admin/soundtracks?status=pending_review&automation=1&limit=8",
        "/api/fore/admin/music-profiles/status",
      ]) {
        const allowed = await musicRequest(path, serviceToken);
        assert.equal(allowed.status, 200, path + ": " + (await allowed.clone().text()));
        assert.equal((await musicRequest(path, undefined)).status, 401);
        assert.equal((await musicRequest(path, wrongScopeToken)).status, 403);
      }
      const seed = "/api/fore/admin/soundtracks/seed-commons";
      assert.equal((await musicRequest(seed, serviceToken, "POST", { titles: [] })).status, 422);
      assert.equal((await musicRequest(seed, undefined, "POST", { titles: [] })).status, 401);
      for (const path of ["/api/fore/admin/rights", "/api/fore/reader/content"]) {
        assert.equal((await musicRequest(path, serviceToken)).status, 451);
      }
      const verifier = await request("/api/fore/offline-epub/verification-key");
      assert.equal(verifier.status, 200);
      const verifierBody = await verifier.json();
      assert.deepEqual(Object.keys(verifierBody.publicKey).sort(), ["crv", "kty", "x", "y"]);
      assert.equal(verifierBody.publicKey.x, fixtureSigningJwk.x);
      assert.equal(verifierBody.publicKey.y, fixtureSigningJwk.y);
      assert.equal(typeof verifierBody.keyId, "string");
      console.log("PASS: scoped soundtrack API and public verifier survive book quarantine");
      const options = await request("/api/fore/auth/options");
      assert.equal(options.status, 200);
      assert.equal(typeof (await options.json()).available, "boolean");
      const account = await request("/api/fore/account");
      assert.equal(account.status, 200);
      assert.equal((await account.json()).user, null);
      const catalog = await request("/api/fore/catalog?limit=2");
      assert.equal(catalog.status, 200);
      const metadata = await catalog.json();
      assert.equal(metadata.search.backend, "d1-free-rights");
      assert.ok(metadata.results.length > 0);
      const approved = metadata.results.find((book) => book.offer);
      assert.ok(approved, "Existing fixture has source-backed approved public-domain evidence");
      assert.equal(approved.offer.type, "public-domain");
      assert.equal(approved.offer.amountMinor, 0);
      assert.equal(approved.sourceName, "gutenberg");
      const detailPath = "/api/fore/books/" + approved.id + "/detail";
      const detailResponse = await request(detailPath);
      assert.equal(detailResponse.status, 200, await detailResponse.clone().text());
      const detail = await detailResponse.json();
      assert.equal(detail.book.productId, approved.productId);
      assert.equal(detail.book.editionId, approved.editionId);
      assert.equal(detail.commerce.offer.type, "public-domain");
      assert.equal(detail.commerce.offer.amountMinor, 0);
      assert.equal(detail.recommendationsEnabled, true);
      // Recommendations pass the same per-book rights projection as detail.
      for (const agent of [
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      ]) {
        const recResponse = await client.fetch(
          "https://fixture.invalid/api/fore/recommendations/book?visitor=" +
            crypto.randomUUID() +
            "&bookId=" +
            encodeURIComponent(approved.id),
          {
            headers: {
              "x-cove-backend-token": backendToken,
              "x-cove-client-country": "US",
              "user-agent": agent,
            },
          },
        );
        assert.equal(recResponse.status, 200, await recResponse.clone().text());
        const recs = await recResponse.json();
        assert.ok(Array.isArray(recs.rails));
        for (const rail of recs.rails)
          for (const book of rail.books) {
            assert.equal(book.sourceName, "gutenberg");
            assert.equal(book.offer.type, "public-domain");
            assert.ok(rail.items.some((item) => item.productId === book.productId));
          }
      }
      // Crawler documents are served (not held by the rights gate): the
      // same bytes for everyone, read-only, exact paths without a query.
      const crawler = (path, init = {}) =>
        client.fetch("https://fixture.invalid" + path, {
          ...init,
          headers: { "x-cove-backend-token": backendToken, ...(init.headers || {}) },
        });
      const robots = await crawler("/robots.txt");
      assert.equal(robots.status, 200, await robots.clone().text());
      assert.match(await robots.text(), /Sitemap: .*\/sitemap\.xml/);
      const index = await crawler("/sitemap.xml");
      assert.equal(index.status, 200, await index.clone().text());
      assert.match(await index.text(), /<sitemapindex[\s\S]*\/sitemaps\/categories\//);
      for (const path of [
        "/sitemaps/pages.xml",
        "/sitemaps/categories/1.xml",
        "/sitemaps/books/1.xml",
      ]) {
        const document = await crawler(path);
        assert.equal(document.status, 200, path + ": " + (await document.clone().text()));
        assert.match(await document.text(), /<urlset/);
      }
      assert.equal((await crawler("/sitemap.xml", { method: "HEAD" })).status, 200);
      assert.notEqual((await crawler("/sitemap.xml?x=1")).status, 200, "no query strings");
      assert.notEqual((await crawler("/sitemap.xml", { method: "POST" })).status, 200);
      assert.notEqual((await crawler("/sitemaps/secret.xml")).status, 200, "exact paths only");
      // The cover CDN publisher's rights check answers through the real owner:
      // an opaque rights clock and only currently eligible stored covers.
      const sourceRef = String(approved.sourceExternalId || "").replace(/^prd_gutenberg_/, "");
      const eligibility = await crawler(
        "/api/fore/covers/eligibility?ids=" + encodeURIComponent(`${sourceRef},99999999`),
        { headers: { "x-cove-client-ip": "198.51.100.7" } },
      );
      assert.equal(eligibility.status, 200, await eligibility.clone().text());
      const eligible = await eligibility.json();
      assert.match(eligible.clock, /^[a-f0-9]{24}$/, "rights clock");
      assert.equal(typeof eligible.covers, "object");
      assert.ok(!("99999999" in eligible.covers), "unknown titles are never eligible");
      for (const hash of Object.values(eligible.covers)) assert.match(hash, /^[a-f0-9]{64}$/);
      assert.equal(
        (await crawler("/api/fore/covers/eligibility?ids=prd_gutenberg_1")).status,
        400,
        "numeric Gutenberg ids only",
      );
      const tooMany = Array.from({ length: 301 }, (_, i) => String(i + 1)).join(",");
      assert.equal((await crawler("/api/fore/covers/eligibility?ids=" + tooMany)).status, 400);
      // The edge page cache's rights clock answers through the real owner and
      // its SQLite triggers: uncacheable until the primary revision triggers
      // exist, then a stable per-territory value that any rights write moves.
      const rightsClock = async (territory) => {
        const response = await crawler("/api/fore/storefront/rights-clock", {
          headers: { "x-cove-client-country": territory, "x-cove-client-ip": "198.51.100.7" },
        });
        assert.equal(response.status, 200, await response.clone().text());
        assert.equal(response.headers.get("cache-control"), "private, no-store");
        return response.json();
      };
      assert.equal((await crawler("/api/fore/storefront/rights-clock")).status, 451);
      assert.deepEqual(await rightsClock("US"), {
        cacheable: false,
        territory: "US",
        reason: "primary_triggers",
      });
      const migrate = (file) =>
        db.batch(sqlStatements(readFileSync(file, "utf8")).map((q) => db.prepare(q)));
      await migrate("infra/catalog-query/0002_source_revision.sql");
      await migrate("infra/storefront-rights/0001_rights_revision.sql");
      const us = await rightsClock("US");
      assert.equal(us.cacheable, true, JSON.stringify(us));
      assert.match(us.clock, /^[a-f0-9]{32}$/);
      assert.equal((await rightsClock("US")).clock, us.clock, "stable while nothing changes");
      const au = await rightsClock("AU");
      assert.notEqual(au.clock, us.clock, "territories never share a clock");
      // Re-applying the rights migration (as when restoring a lost trigger)
      // moves the primary revision; every territory's clock moves with it.
      await migrate("infra/storefront-rights/0001_rights_revision.sql");
      assert.notEqual((await rightsClock("US")).clock, us.clock, "a rights revision moves US");
      assert.notEqual((await rightsClock("AU")).clock, au.clock, "a rights revision moves AU");
      // The edge's direct read of the owner object computes the same clock as
      // the owner Worker route, and only for the named production owner.
      const directClock = async (name, territory) =>
        (
          await (
            await mf.getWorker("shelf-client")
          ).fetch(`https://fixture.invalid/clock/${name}/${territory}`)
        ).json();
      for (const territory of ["US", "AU"]) {
        const viaRoute = await rightsClock(territory);
        const direct = await directClock("cove-staged-legal-global-v1", territory);
        assert.equal(direct.cacheable, true, JSON.stringify(direct));
        assert.equal(direct.clock, viaRoute.clock, "direct and route clocks agree: " + territory);
        assert.equal(direct.territory, territory);
        assert.ok(Number.isFinite(direct.primaryMs));
      }
      assert.equal(await directClock("another-object", "US"), null, "named owner only");
      for (const territory of ["us", "XX", "T1", "ZZZ"])
        assert.equal(await directClock("cove-staged-legal-global-v1", territory), null, territory);
      const noTerritory = await client.fetch(
        "https://fixture.invalid/api/fore/recommendations/home?visitor=" + crypto.randomUUID(),
        { headers: { "x-cove-backend-token": backendToken } },
      );
      assert.equal(noTerritory.status, 451, "Recommendations require a rights territory");
      assert.ok(detail.editions.every((e) => e.productId === approved.productId));
      quarantineReaderRows = await proveNativeOwnerReader({
        client,
        db,
        backendToken,
        production,
        recoveryBook: approved,
        stateDb,
        activityIsolated: !!isolatedReader,
      });
      // Revoke only in this disposable native fixture: recovery must consult
      // current evidence instead of treating its earlier response as a grant.
      await revokeLocalRecoveryRights(db, approved.editionId);
      assert.equal((await request(detailPath)).status, 451);
      const latest = await (await request("/api/fore/catalog?limit=2")).json();
      const withdrawn = latest.results.find((book) => book.id === approved.id);
      assert.ok(withdrawn && !withdrawn.offer && !withdrawn.downloadable);
      const denied = await request("/api/fore/books/" + approved.id + "/epub");
      assert.equal(denied.status, 451);
      assert.equal(typeof (await denied.json()).error, "string");
    }
    const isolated = await mf.getD1Database("LITERARY_CONTENT_DB", "owner");
    await isolated.exec(
      "CREATE TABLE isolated_sentinel(n INTEGER); INSERT INTO isolated_sentinel VALUES(1)",
    );
  } else {
    const firstPage = apiPayloads.get(apiRoutes[5]),
      secondPage = apiPayloads.get(apiRoutes[6]);
    assert.equal(firstPage.results.length, 6);
    assert.equal(secondPage.results.length, 6);
    assert.equal(firstPage.count, secondPage.count);
    assert.equal(
      new Set([...firstPage.results, ...secondPage.results].map((b) => b.productId || b.id)).size,
      12,
      "Native pagination must not duplicate books",
    );
    assert.ok(
      firstPage.facets && typeof firstPage.facets === "object",
      "Original catalog facets must be retained",
    );
    // The original HTTP functions must persist real operational state, not
    // just return HTTP 200 while writes fail. Allow owner waitUntil to drain.
    for (let attempt = 0; attempt < 40; attempt++) {
      counts = await db
        .prepare(
          "SELECT (SELECT count(*) FROM ops_http_requests) audit, (SELECT count(*) FROM search_query_events) impressions, (SELECT count(*) FROM api_cache WHERE key LIKE 'search-page:v1:%') pages, (SELECT count(*) FROM api_cache WHERE key LIKE 'search-facets:v2:%') facets, (SELECT count(*) FROM api_cache WHERE key LIKE 'taxonomy-counts:v1:%') taxonomy",
        )
        .first();
      if (
        counts.audit >= 1 &&
        counts.impressions >= 1 &&
        counts.pages >= 1 &&
        counts.facets >= 1 &&
        counts.taxonomy >= 1
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(
      counts.audit >= 1 &&
        counts.impressions >= 1 &&
        counts.pages >= 1 &&
        counts.facets >= 1 &&
        counts.taxonomy >= 1,
      "Native owner operational rows: " + JSON.stringify(counts),
    );
    console.log(
      "PASS: native gateway HTTP parity and operational row persistence",
      JSON.stringify(counts),
    );
  }
  const readerRows =
    quarantineReaderRows ||
    (await proveNativeOwnerReader({ client, db, backendToken, production }));
  const scheduledTime = Date.now();
  const tick = async (cron, time = scheduledTime) => {
    try {
      const result = await ownerClient.scheduled({ cron, scheduledTime: new Date(time) });
      if (result.outcome !== "ok") console.error("Native schedule outcome", cron, result.outcome);
      return result.outcome === "ok" ? 200 : 503;
    } catch (error) {
      // Local synthetic runtime only: retain the exception name to distinguish
      // harness/API errors from an actual scheduled handler failure.
      console.error("Native schedule rejected", cron, error?.name, error?.message);
      return 503;
    }
  };
  // D1's internal bookmark bookkeeping changes SQLite total_changes even
  // for read-only RPCs. Count actual application-table writes with local-only
  // observer triggers instead; retain every original legal trigger unchanged.
  await db.exec(
    "CREATE TABLE qa_native_schedule_mutation_count(n INTEGER NOT NULL); INSERT INTO qa_native_schedule_mutation_count VALUES(0);",
  );
  const observedTables = raw
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'",
    )
    .all()
    .filter(({ name }) => !/_fts(?:_|$)/.test(name));
  const observerDdl = observedTables.flatMap(({ name }, index) =>
    ["INSERT", "UPDATE", "DELETE"].map((op, k) =>
      db.prepare(
        "CREATE TRIGGER qa_native_observer_" +
          index +
          "_" +
          k +
          " AFTER " +
          op +
          ' ON "' +
          name +
          '" BEGIN UPDATE qa_native_schedule_mutation_count SET n=n+1; END',
      ),
    ),
  );
  for (let at = 0; at < observerDdl.length; at += 25)
    await db.batch(observerDdl.slice(at, at + 25));
  const changes = async () =>
    Number((await db.prepare("SELECT n FROM qa_native_schedule_mutation_count").first()).n);
  const heldCatalogBefore = quarantine
    ? await db.prepare("SELECT * FROM catalog_state WHERE id=1").first()
    : null;
  const heldAssetsBefore = quarantine
    ? (await db.prepare("SELECT * FROM catalog_asset_runner ORDER BY id").all()).results
    : null;
  const results = [];
  for (const cron of crons) {
    const result = await tick(cron);
    assert.equal(result, 200, cron);
    const before = await changes();
    assert.deepEqual(await tick(cron), result, "Exact native tick replay: " + cron);
    assert.equal(await changes(), before, "Replay repeated D1 work: " + cron);
    results.push({ cron, completed: true, replayRepeatedWrites: false });
  }
  if (quarantine) {
    assert.equal(
      catalogUpstreamCalls,
      0,
      "Quarantine must hold due positive ingestion before external requests",
    );
    assert.deepEqual(
      await db.prepare("SELECT * FROM catalog_state WHERE id=1").first(),
      heldCatalogBefore,
      "Held ingestion must preserve its actual retry cursor and failure history",
    );
    assert.deepEqual(
      (await db.prepare("SELECT * FROM catalog_asset_runner ORDER BY id").all()).results,
      heldAssetsBefore,
      "Held asset normalization must not acquire leases or acknowledge a failed ingestion command",
    );
    const status = JSON.parse(
      (
        await db
          .prepare("SELECT value FROM cove_runtime_config WHERE key='public_service_status'")
          .first()
      ).value,
    );
    assert.equal(status.components.find((x) => x.id === "storefront").status, "unavailable");
    assert.equal(status.components.find((x) => x.id === "downloads").status, "unavailable");
    assert.equal(status.components.find((x) => x.id === "catalog_ingestion").status, "limited");
  }
  assert.deepEqual(
    await db
      .prepare("SELECT status,attempts FROM recommendation_jobs WHERE id='qa_scheduled_rec'")
      .first(),
    { status: "done", attempts: 2 },
    "Populated expired lease must be reclaimed and completed",
  );
  if (production) {
    assert.equal(
      (
        await db
          .prepare("SELECT status FROM account_deletion_requests WHERE id='qa_maintenance_erasure'")
          .first()
      ).status,
      "blocked_legal_hold",
      "A real queued erasure must persist its publisher-ownership hold",
    );
    assert.equal(
      (
        await db
          .prepare("SELECT status FROM publisher_feed_submissions WHERE id='qa_maintenance_feed'")
          .first()
      ).status,
      "applied",
      "A real queued sandbox preview must persist application",
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT applied_entity_type FROM publisher_feed_items WHERE id='qa_maintenance_item'",
          )
          .first()
      ).applied_entity_type,
      "sandbox_preview",
    );
    await seedLocalBlockedProductionFeed(db);
    const denied = await tick("23 * * * *", scheduledTime + 60000);
    assert.equal(denied, 503, "An actual pending live feed requires positive authority");
    assert.equal(
      (
        await db
          .prepare(
            "SELECT status FROM publisher_feed_submissions WHERE id='qa_unverified_live_feed'",
          )
          .first()
      ).status,
      "accepted",
      "The unverified production feed must remain untouched",
    );
    const beforeDeniedReplay = await changes();
    assert.equal(await tick("23 * * * *", scheduledTime + 60000), 503);
    assert.equal(await changes(), beforeDeniedReplay);
  }
  await db
    .prepare(
      "UPDATE recommendation_jobs SET job_type='unsupported-fixture-job',status='running',available_at='2000-01-01',lease_until='2000-01-01' WHERE id='qa_scheduled_rec'",
    )
    .run();
  const failed = await tick("41 4 * * *", scheduledTime + 60000);
  assert.equal(failed, 503);
  const beforeFailedReplay = await changes();
  assert.deepEqual(await tick("41 4 * * *", scheduledTime + 60000), failed);
  assert.equal(await changes(), beforeFailedReplay, "Failed receipt cannot repeat side effects");
  assert.equal(
    (await db.prepare("SELECT status FROM recommendation_jobs WHERE id='qa_scheduled_rec'").first())
      .status,
    "pending",
  );
  failUpstream = true;
  const unavailable = await tick("7-57/10 * * * *", scheduledTime + 60000);
  assert.equal(unavailable, 503, "Unavailable upstream cannot acknowledge a successful tick");
  const beforeUnavailableReplay = await changes();
  assert.deepEqual(await tick("7-57/10 * * * *", scheduledTime + 60000), unavailable);
  assert.equal(await changes(), beforeUnavailableReplay);
  const beforeRestart = await changes(),
    callsBeforeRestart = upstreamCalls;
  await mf.dispose();
  mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options);
  db = await mf.getD1Database("PRIMARY_DB", "owner");
  client = await mf.getWorker("caller");
  ownerClient = await mf.getWorker("owner");
  for (const cron of crons)
    assert.equal(await tick(cron), 200, "Durable success replay after runtime restart: " + cron);
  assert.deepEqual(await tick("41 4 * * *", scheduledTime + 60000), failed);
  assert.deepEqual(await tick("7-57/10 * * * *", scheduledTime + 60000), unavailable);
  assert.equal(
    await changes(),
    beforeRestart,
    "Runtime restart must not repeat native side effects",
  );
  assert.equal(
    upstreamCalls,
    callsBeforeRestart,
    "Runtime restart replay must not repeat external work",
  );
  if (production) {
    const isolated = await mf.getD1Database("LITERARY_CONTENT_DB", "owner");
    assert.equal((await isolated.prepare("SELECT n FROM isolated_sentinel").first()).n, 1);
    // A gateway rollback to closed maintenance admission retains the same
    // owner journal and native primary. Never restore a direct writer.
    await mf.dispose();
    caller.bindings.COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED = "0";
    mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options);
    client = await mf.getWorker("caller");
    assert.equal(
      (
        await client.fetch("https://fixture.invalid/__cove/health", {
          headers: { "x-cove-backend-token": backendToken },
        })
      ).status,
      503,
    );
    await mf.dispose();
    caller.bindings.COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED = "1";
    mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options);
    db = await mf.getD1Database("PRIMARY_DB", "owner");
    ownerClient = await mf.getWorker("owner");
    for (const cron of crons) assert.equal(await tick(cron), 200);
    assert.equal(await changes(), beforeRestart);
  }
  console.log(
    JSON.stringify(
      {
        schema: production
          ? "cove.production-maintenance-native.v1"
          : "cove.consolidated-owner-native.v1",
        productionMaintenanceMode: production,
        productionQuarantineMode: quarantine,
        positiveCatalogIngestionHeld: quarantine,
        ...(production ? { positiveRightsEnrolled: false } : {}),
        closedGatewayRollbackRehearsed: production,
        nativeBusinessEntrypoint: true,
        operationalRows: counts,
        readerRows,
        ownerNativeD1Bindings: 1,
        readerActivityIsolated: !!isolatedReader,
        runtime: "workerd",
        compatibilityDate: "2026-10-17",
        migrations: migrations.length,
        callerNativeD1Bindings: 0,
        apiResults,
        results,
        populatedRecommendationRecovered: true,
        failedJobPending: true,
        failedReplayRepeatedWrites: false,
        journalRestartReplayedWithoutWrites: true,
        upstreamFailureAcknowledged: false,
        upstreamCalls,
        productionAccess: false,
        hosted: false,
        releaseCertified: false,
      },
      null,
      2,
    ),
  );
} finally {
  await mf?.dispose();
  raw.close();
  rmSync(root, { recursive: true, force: true });
}
