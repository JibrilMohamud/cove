import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Owner-determined public-domain publication against real SQLite: no
// signatures, territory-exact allowances, composition with the licensed
// (signed) head, fail-closed withdrawal and denial-only mode shutdown.
const folder = mkdtempSync(join(tmpdir(), "cove-legal-public-domain-"));
let db;
try {
  const entry = join(folder, "entry.ts");
  writeFileSync(
    entry,
    `export * from ${JSON.stringify(process.cwd() + "/src/storefront-strangler/current-legal-owner-baseline.ts")};
export * from ${JSON.stringify(process.cwd() + "/src/storefront-strangler/current-legal-owner-capture.ts")};
export * from ${JSON.stringify(process.cwd() + "/src/storefront-strangler/current-legal-owner-public-domain.ts")};`,
  );
  const artifact = join(folder, "legal.mjs");
  await build({
    entryPoints: [entry],
    outfile: artifact,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const legal = await import(pathToFileURL(artifact).href);
  db = new DatabaseSync(join(folder, "owner.sqlite"));
  const sql = {
    exec(statement, ...args) {
      const prepared = db.prepare(statement);
      const rows = /^\s*SELECT\b/i.test(statement)
        ? prepared.all(...args)
        : (prepared.run(...args), []);
      return { toArray: () => rows };
    },
  };
  const storage = {
    sql,
    transactionSync(f) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const r = f();
        db.exec("COMMIT");
        return r;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  legal.createCurrentLegalBaselineSchema(sql);
  legal.createCurrentLegalCaptureSchema(sql);
  const now = Date.now(),
    primaryId = "4bd657ac-8789-403e-a28c-93aba8d0a989";
  const digest = (n) => createHash("sha256").update(String(n)).digest("hex");
  const capture = "c".repeat(64);
  sql.exec(
    "INSERT INTO cove_baseline_captures VALUES(?,0,0,'sealed','',10,3,0,?,?,?)",
    capture,
    now - 1000,
    digest("r"),
    digest("i"),
  );
  const scopes = [
    // product, territory, format, channel, allowed, hold, public-domain basis
    ["prd_gutenberg_1", "US", "ebook", "retail", 1, 0, true],
    ["prd_gutenberg_1", "US", "ebook", "library", 1, 0, true],
    ["prd_gutenberg_1", "AU", "ebook", "retail", 1, 0, false], // no AU determination
    ["prd_gutenberg_2", "US", "ebook", "retail", 1, 1, true], // held
    ["prd_gutenberg_3", "US", "ebook", "retail", 0, 0, true], // not canonically allowed
    ["prd_gutenberg_4", "US", "audiobook", "retail", 1, 0, true], // recording
    ["prd_publisher_9", "US", "ebook", "retail", 1, 0, false], // licensed: needs signed review
  ];
  for (const [p, t, f, c, allowed, hold, pd] of scopes) {
    sql.exec(
      "INSERT INTO cove_baseline_capture_scopes VALUES(?,?,?,?,?,?,?,?,?)",
      capture,
      p,
      t,
      f,
      c,
      digest("a"),
      digest("b"),
      allowed,
      hold,
    );
    if (pd)
      sql.exec(
        "INSERT INTO cove_baseline_capture_basis VALUES(?,?,?,?,?,'public-domain',?)",
        capture,
        p,
        t,
        f,
        c,
        digest("d"),
      );
  }
  sql.exec(
    "UPDATE cove_baseline_captures SET scope_count=? WHERE capture_id=?",
    scopes.length,
    capture,
  );
  const facts = {
    artifactSha256: digest("a"),
    policySha256: digest("b"),
    canonicalAllowed: true,
    outstandingHold: false,
  };
  const allowed = (
    productId,
    territory,
    channel = "retail",
    format = "ebook",
    f = facts,
    at = now + 1,
  ) => legal.readCurrentLegalBaseline(sql, { productId, territory, format, channel }, f, at);

  // A completed denial-only (quarantine) head exists first.
  sql.exec(
    "INSERT INTO cove_baseline_generations VALUES(1,0,0,?,3,0,?,?,?,?,?,'sealed')",
    digest("i"),
    now - 1000,
    now + 900000,
    JSON.stringify({ generation: 1, defaultVerdict: "deny", inventorySha256: digest("i") }),
    digest("e"),
    JSON.stringify({ kind: "owner-denial-only" }),
  );
  sql.exec("INSERT INTO cove_baseline_head VALUES(1,1)");
  assert.ok(legal.currentLegalBaselineQuarantineReady(sql), "denial-only mode before publication");
  assert.equal(allowed("prd_gutenberg_1", "US"), false);

  await assert.rejects(
    legal.handlePublicDomainPublication(
      "public-domain-begin",
      { captureId: "x" },
      storage,
      primaryId,
      now,
    ),
    /capture_identity/,
  );
  const begun = await legal.handlePublicDomainPublication(
    "public-domain-begin",
    { captureId: capture },
    storage,
    primaryId,
    now,
  );
  assert.deepEqual(begun, { generation: 2, scopeCount: 2, authorizing: false });
  await assert.rejects(
    legal.handlePublicDomainPublication(
      "public-domain-seal",
      { generation: 2 },
      storage,
      primaryId,
      now,
    ),
    /incomplete_partition/,
  );
  const page = await legal.handlePublicDomainPublication(
    "public-domain-next",
    { generation: 2 },
    storage,
    primaryId,
    now,
  );
  assert.equal(page.done, true);
  assert.equal(page.published, 2);
  const again = await legal.handlePublicDomainPublication(
    "public-domain-next",
    { generation: 2 },
    storage,
    primaryId,
    now,
  );
  assert.equal(again.saved, 0, "pagination is resumable and never duplicates rows");
  // Pending generations never authorize.
  assert.equal(allowed("prd_gutenberg_1", "US"), false);
  const sealed = await legal.handlePublicDomainPublication(
    "public-domain-seal",
    { generation: 2 },
    storage,
    primaryId,
    now,
  );
  assert.equal(sealed.publicDomainScopes, 2);
  assert.equal(sealed.validUntilMs - now, legal.PUBLIC_DOMAIN_VALIDITY_MS);

  // Exactly the determined scopes are allowed; everything else stays denied.
  assert.equal(allowed("prd_gutenberg_1", "US"), true);
  assert.equal(allowed("prd_gutenberg_1", "US", "library"), true);
  assert.equal(allowed("prd_gutenberg_1", "US", "subscription"), false, "not captured");
  assert.equal(allowed("prd_gutenberg_1", "AU"), false, "no AU determination");
  assert.equal(allowed("prd_gutenberg_2", "US"), false, "hold");
  assert.equal(allowed("prd_gutenberg_3", "US"), false, "not canonical");
  assert.equal(allowed("prd_gutenberg_4", "US", "retail", "audiobook"), false, "recording");
  assert.equal(allowed("prd_publisher_9", "US"), false, "licensed needs signed review");
  // Live facts are rechecked on every read.
  assert.equal(
    allowed("prd_gutenberg_1", "US", "retail", "ebook", { ...facts, artifactSha256: digest("z") }),
    false,
  );
  assert.equal(
    allowed("prd_gutenberg_1", "US", "retail", "ebook", { ...facts, outstandingHold: true }),
    false,
  );
  assert.equal(
    allowed(
      "prd_gutenberg_1",
      "US",
      "retail",
      "ebook",
      facts,
      now + legal.PUBLIC_DOMAIN_VALIDITY_MS + 1,
    ),
    false,
    "expiry",
  );
  // Denial-only mode ends as soon as a positive public-domain head is live.
  assert.equal(legal.currentLegalBaselineQuarantineReady(sql), null);

  // A licensed (signed) head composes with the public-domain head.
  sql.exec(
    "INSERT INTO cove_baseline_generations VALUES(3,0,0,?,3,1,?,?,?,?,?,'sealed')",
    digest("i"),
    now - 1000,
    now + 900000,
    JSON.stringify({ generation: 3 }),
    digest("f"),
    JSON.stringify({ header: {}, publisherSignature: "p", reviewerSignature: "r" }),
  );
  sql.exec(
    "INSERT INTO cove_baseline_decisions VALUES(3,'prd_publisher_9','US','ebook','retail','allow',?,?,?,?)",
    digest("a"),
    digest("b"),
    digest("s"),
    now + 900000,
  );
  sql.exec("UPDATE cove_baseline_head SET generation=3");
  assert.equal(allowed("prd_publisher_9", "US"), true, "licensed via signed head");
  assert.equal(allowed("prd_gutenberg_1", "US"), true, "public domain unaffected");

  // A fresh, live generation needs no renewal work (and touches no catalog).
  const current = await legal.refreshPublicDomainBaseline(storage, null, primaryId, {
    now: () => now + 1,
  });
  assert.deepEqual(current, { state: "current", generation: 2, scopeCount: 2 });

  // Any withdrawal invalidates both heads' allowances immediately.
  legal.invalidateCurrentLegalBaseline(sql, "withdraw-us-1");
  assert.equal(allowed("prd_gutenberg_1", "US"), false);
  assert.equal(allowed("prd_publisher_9", "US"), false);
  assert.equal(legal.currentPublicDomainBaseline(sql, now + 1), null);
  await assert.rejects(
    legal.handlePublicDomainPublication(
      "public-domain-begin",
      { captureId: capture },
      storage,
      primaryId,
      now,
    ),
    /capture_required/,
    "a stale capture cannot republish after a withdrawal",
  );
  // ...but one title's withdrawal does not take the whole catalog offline:
  // the serving gate stays up until the scheduled refresh republishes.
  assert.equal(legal.currentPublicDomainServing(sql, now + 1)?.generation, 2);
  assert.equal(legal.currentLegalBaselineQuarantineReady(sql), null);
  // Rollback withdraw removes the head (exact generation only).
  await assert.rejects(
    legal.handlePublicDomainPublication(
      "public-domain-withdraw",
      { generation: 7 },
      storage,
      primaryId,
      now,
    ),
    /withdraw_generation/,
  );
  await legal.handlePublicDomainPublication(
    "public-domain-withdraw",
    { generation: 2 },
    storage,
    primaryId,
    now,
  );
  assert.equal(legal.currentPublicDomainServing(sql, now + 1), null);
  console.log(
    "PASS: owner-determined public-domain publication (no signatures, territory-exact, composable, fail-closed)",
  );
} finally {
  db?.close();
  rmSync(folder, { recursive: true, force: true });
}
