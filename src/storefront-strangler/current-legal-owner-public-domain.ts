import type { AuthoritySql } from "./legal-authority-core";
import type { BaselineStorage } from "./current-legal-owner-capture";
import {
  readCurrentLegalCapture,
  startCurrentLegalCapture,
  advanceCurrentLegalCapture,
} from "./current-legal-owner-capture";
import type { CatalogDB } from "../features/fore/catalog-model.server";
import {
  baselineClock,
  baselineDigest,
  baselineExact,
  baselineInteger,
  hashLegalBaseline,
  currentPublicDomainBaseline,
  PUBLIC_DOMAIN_ENVELOPE_KIND,
} from "./current-legal-owner-baseline";

/**
 * Owner-determined public-domain publication.
 *
 * A public-domain work has no rights holder, so there is no publisher or
 * reviewer to sign anything. The owner publishes allowances ONLY for scopes
 * its own capture recorded with a territory-specific public-domain
 * determination (see public-domain-edition.ts), a pinned artifact, current
 * canonical allowance and no outstanding hold. Everything else stays at the
 * default deny. Licensed publisher/aggregator scopes are never produced here;
 * they keep the independently signed generation protocol.
 *
 * Determinations are stable legal facts, so a generation stays valid for
 * days. Serving still re-reads the live canonical facts (artifact, policy,
 * holds, withdrawals) on every request, and any withdrawal advances the
 * owner clock, which invalidates this generation immediately.
 */
export const PUBLIC_DOMAIN_VALIDITY_MS = 8 * 24 * 60 * 60 * 1000;
export const PUBLIC_DOMAIN_PAGE = 2000;
const fail = (reason: string): never => {
  throw Error("public_domain_baseline_" + reason);
};
const ELIGIBLE = `FROM cove_baseline_capture_basis b JOIN cove_baseline_capture_scopes s
  ON s.capture_id=b.capture_id AND s.product_id=b.product_id AND s.territory=b.territory
  AND s.format=b.format AND s.channel=b.channel
  WHERE b.capture_id=? AND b.basis='public-domain' AND s.format='ebook'
  AND s.canonical_allowed=1 AND s.outstanding_hold=0
  AND length(s.artifact_sha)=64 AND length(s.policy_sha)=64 AND length(b.basis_sha)=64`;
type Eligible = {
  product_id: string;
  territory: string;
  format: string;
  channel: string;
  artifact_sha: string;
  policy_sha: string;
  basis_sha: string;
};
const key = (r: Pick<Eligible, "product_id" | "territory" | "format" | "channel">) =>
  JSON.stringify([r.product_id, r.territory, r.format, r.channel]);

function header(sql: AuthoritySql, generation: number) {
  const g = sql
    .exec<{ header_json: string; envelope_json: string; state: string }>(
      "SELECT header_json,envelope_json,state FROM cove_baseline_generations WHERE generation=?",
      generation,
    )
    .toArray()[0];
  if (!g) fail("generation_missing");
  const envelope = JSON.parse(g.envelope_json);
  if (envelope?.kind !== PUBLIC_DOMAIN_ENVELOPE_KIND) fail("generation_kind");
  return { h: JSON.parse(g.header_json), state: g.state, captureId: envelope.captureId as string };
}
function assertClock(sql: AuthoritySql, h: { ownerEpoch: number; withdrawalSequence: number }) {
  const at = baselineClock(sql);
  if (at.ownerEpoch !== h.ownerEpoch || at.withdrawalSequence !== h.withdrawalSequence)
    fail("owner_clock_conflict");
}

export async function handlePublicDomainPublication(
  action: string,
  raw: unknown,
  storage: BaselineStorage,
  primaryId: string,
  nowMs: number,
) {
  const sql = storage.sql;
  if (action === "public-domain-begin") {
    if (!baselineExact(raw, "captureId")) fail("input");
    const captureId = (raw as { captureId: string }).captureId;
    if (!baselineDigest(captureId)) fail("capture_identity");
    const capture = readCurrentLegalCapture(sql, captureId),
      at = baselineClock(sql);
    if (
      !capture.complete ||
      capture.ownerEpoch !== at.ownerEpoch ||
      capture.withdrawalSequence !== at.withdrawalSequence ||
      !baselineDigest(capture.inventorySha256)
    )
      fail("capture_required");
    const count = sql
      .exec<{ n: number }>("SELECT COUNT(*) n " + ELIGIBLE, captureId)
      .toArray()[0].n;
    if (!baselineInteger(count) || count < 1) fail("no_public_domain_scopes");
    const generation = at.nextGeneration;
    const h = {
      schema: "cove.owner-current-baseline.v1",
      primaryId,
      generation,
      ownerEpoch: at.ownerEpoch,
      withdrawalSequence: at.withdrawalSequence,
      inventorySha256: capture.inventorySha256,
      productCount: capture.productCount,
      scopeCount: count,
      batchSha256: [],
      observedAtMs: nowMs,
      validUntilMs: nowMs + PUBLIC_DOMAIN_VALIDITY_MS,
      defaultVerdict: "deny",
    };
    const envelope = {
      kind: PUBLIC_DOMAIN_ENVELOPE_KIND,
      captureId,
      header: h,
      rule: {
        basis: "public-domain",
        format: "ebook",
        requires: [
          "approved-source-evidence-for-territory",
          "canonical-public-domain-edition",
          "no-contract",
          "pinned-artifact",
          "canonical-allowance",
          "no-outstanding-hold",
        ],
      },
    };
    const digest = await hashLegalBaseline(envelope);
    return storage.transactionSync(() => {
      assertClock(sql, h);
      if (baselineClock(sql).nextGeneration !== generation) fail("generation_highwater");
      sql.exec(
        "INSERT INTO cove_baseline_generations VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')",
        generation,
        h.ownerEpoch,
        h.withdrawalSequence,
        h.inventorySha256,
        h.productCount,
        count,
        nowMs,
        h.validUntilMs,
        JSON.stringify(h),
        digest,
        JSON.stringify(envelope),
      );
      sql.exec(
        "INSERT INTO cove_public_domain_progress VALUES(?,?,?,0)",
        generation,
        captureId,
        "",
      );
      return { generation, scopeCount: count, authorizing: false };
    });
  }
  if (action === "public-domain-next") {
    if (!baselineExact(raw, "generation")) fail("input");
    const generation = (raw as { generation: number }).generation;
    if (!baselineInteger(generation)) fail("generation");
    const { h, state, captureId } = header(sql, generation);
    if (state !== "pending") fail("generation_not_pending");
    if (!(h.observedAtMs <= nowMs && h.validUntilMs > nowMs)) fail("clock");
    return storage.transactionSync(() => {
      assertClock(sql, h);
      const p = sql
        .exec<{ cursor: string; row_count: number }>(
          "SELECT cursor,row_count FROM cove_public_domain_progress WHERE generation=?",
          generation,
        )
        .toArray()[0];
      if (!p) fail("progress_missing");
      const after: string[] = p.cursor ? JSON.parse(p.cursor) : ["", "", "", ""];
      const rows = sql
        .exec<Eligible>(
          "SELECT s.product_id,s.territory,s.format,s.channel,s.artifact_sha,s.policy_sha,b.basis_sha " +
            ELIGIBLE +
            " AND (s.product_id,s.territory,s.format,s.channel)>(?,?,?,?) ORDER BY s.product_id,s.territory,s.format,s.channel LIMIT " +
            PUBLIC_DOMAIN_PAGE,
          captureId,
          ...after,
        )
        .toArray();
      for (const r of rows)
        sql.exec(
          "INSERT INTO cove_baseline_decisions VALUES(?,?,?,?,?,'allow',?,?,?,?)",
          generation,
          r.product_id,
          r.territory,
          r.format,
          r.channel,
          r.artifact_sha,
          r.policy_sha,
          r.basis_sha,
          h.validUntilMs,
        );
      const total = p.row_count + rows.length;
      if (total > h.scopeCount) fail("partition_overflow");
      const last = rows.at(-1);
      sql.exec(
        "UPDATE cove_public_domain_progress SET cursor=?,row_count=? WHERE generation=?",
        last ? key(last) : p.cursor,
        total,
        generation,
      );
      return {
        generation,
        saved: rows.length,
        published: total,
        scopeCount: h.scopeCount,
        done: total === h.scopeCount,
        authorizing: false,
      };
    });
  }
  if (action === "public-domain-seal") {
    if (!baselineExact(raw, "generation")) fail("input");
    const generation = (raw as { generation: number }).generation;
    if (!baselineInteger(generation)) fail("generation");
    const { h, state } = header(sql, generation);
    if (!(h.observedAtMs <= nowMs && h.validUntilMs > nowMs)) fail("clock");
    return storage.transactionSync(() => {
      assertClock(sql, h);
      if (state !== "sealed") {
        const n = sql
          .exec<{ n: number }>(
            "SELECT COUNT(*) n FROM cove_baseline_decisions WHERE generation=? AND verdict='allow'",
            generation,
          )
          .toArray()[0].n;
        if (n !== h.scopeCount || n < 1) fail("incomplete_partition");
        sql.exec(
          "UPDATE cove_baseline_generations SET state='sealed' WHERE generation=?",
          generation,
        );
      }
      const head = sql
        .exec<{ generation: number }>(
          "SELECT generation FROM cove_public_domain_head WHERE singleton=1",
        )
        .toArray()[0];
      if (head && head.generation > generation) fail("superseded");
      sql.exec(
        "INSERT INTO cove_public_domain_head VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET generation=excluded.generation",
        generation,
      );
      return {
        generation,
        publicDomainScopes: h.scopeCount,
        validUntilMs: h.validUntilMs,
        defaultVerdict: "deny" as const,
        authorizing: false,
      };
    });
  }
  if (action === "public-domain-withdraw") {
    // Rollback only: removes the head so denial-only mode is admissible
    // again. It never grants anything and keeps the sealed history.
    if (!baselineExact(raw, "generation")) fail("input");
    const generation = (raw as { generation: number }).generation;
    if (!baselineInteger(generation)) fail("generation");
    return storage.transactionSync(() => {
      const head = sql
        .exec<{ generation: number }>(
          "SELECT generation FROM cove_public_domain_head WHERE singleton=1",
        )
        .toArray()[0];
      if (head && head.generation !== generation) fail("withdraw_generation");
      sql.exec("DELETE FROM cove_public_domain_head WHERE singleton=1");
      return { generation, withdrawn: true, authorizing: false };
    });
  }
  return fail("unknown_action");
}

/** Renew before expiry so serving never lapses. */
export const PUBLIC_DOMAIN_RENEW_BEFORE_MS = 2 * 24 * 60 * 60 * 1000;
const REFRESH_CAPTURE_MAX_AGE_MS = 20 * 60 * 60 * 1000;
function refreshState(sql: AuthoritySql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS cove_public_domain_refresh(singleton INTEGER PRIMARY KEY CHECK(singleton=1),capture_id TEXT NOT NULL,generation INTEGER,started_ms INTEGER NOT NULL)",
  );
  return sql
    .exec<{ capture_id: string; generation: number | null; started_ms: number }>(
      "SELECT capture_id,generation,started_ms FROM cove_public_domain_refresh WHERE singleton=1",
    )
    .toArray()[0];
}
const d1Overloaded = (e: unknown) =>
  /overloaded|too many resources|D1_ERROR.*(?:reset|timeout)|storage operation exceeded|network connection lost/i.test(
    String((e as Error)?.message),
  );
/** Progress for operators: phase, products, rights scopes checked so far,
 * the current product position and an approximate completion percentage
 * (scopes are roughly three sales channels per product and territory). */
function captureProgress(sql: AuthoritySql, captureId: string) {
  const c = readCurrentLegalCapture(sql, captureId);
  const row = sql
    .exec<{ cursor: string }>(
      "SELECT cursor FROM cove_baseline_captures WHERE capture_id=?",
      captureId,
    )
    .toArray()[0];
  let position: string | null = null;
  try {
    position = c.phase === "scopes" && row?.cursor ? JSON.parse(row.cursor)[0] : null;
  } catch {
    position = null;
  }
  const expected = c.productCount * 3;
  return {
    captureComplete: c.complete,
    capturePhase: c.phase,
    captureProducts: c.productCount,
    captureScopes: c.scopeCount,
    capturePosition: position,
    approxPercent:
      c.phase === "products"
        ? 0
        : c.complete
          ? 100
          : Math.min(99, Math.round((c.scopeCount / Math.max(1, expected)) * 100)),
  };
}
const restartable = (e: unknown) =>
  /baseline_capture_(stale|clock|concurrent)|public_domain_baseline_(capture_required|owner_clock_conflict|generation_highwater|clock|generation_not_pending|superseded)/.test(
    String((e as Error)?.message),
  );

/**
 * Resumable owner-side renewal of the public-domain generation: capture the
 * canonical inventory, derive determinations, publish, seal. Each call does
 * bounded work and persists progress, so the scheduler (or a release) simply
 * calls it until it reports "current". A withdrawal mid-way restarts it.
 */
export async function refreshPublicDomainBaseline(
  storage: BaselineStorage,
  db: CatalogDB,
  primaryId: string,
  { budgetMs = 15000, force = false, seal = true, now = () => Date.now() } = {},
) {
  const sql = storage.sql,
    started = now();
  let x: ReturnType<typeof refreshState> | undefined = refreshState(sql);
  const live = currentPublicDomainBaseline(sql, started);
  // A release may seal the prepared generation itself; that finishes it.
  if (x && x.generation !== null && live && live.generation >= x.generation) {
    sql.exec("DELETE FROM cove_public_domain_refresh WHERE singleton=1");
    x = undefined;
  }
  if (!x && !force && live && live.validUntilMs - started > PUBLIC_DOMAIN_RENEW_BEFORE_MS)
    return { state: "current" as const, generation: live.generation, scopeCount: live.scopeCount };
  const clear = () => sql.exec("DELETE FROM cove_public_domain_refresh WHERE singleton=1");
  if (x && started - x.started_ms > REFRESH_CAPTURE_MAX_AGE_MS) {
    clear();
    x = undefined;
  }
  try {
    if (!x) {
      const challenge = await hashLegalBaseline({
        schema: "cove.public-domain-refresh.v1",
        primaryId,
        started,
      });
      const c = await startCurrentLegalCapture(storage, challenge, started);
      sql.exec("INSERT INTO cove_public_domain_refresh VALUES(1,?,NULL,?)", c.captureId, started);
      x = refreshState(sql)!;
    }
    while (now() - started < budgetMs) {
      if (x.generation === null) {
        const c = readCurrentLegalCapture(sql, x.capture_id);
        if (!c.complete) {
          try {
            await advanceCurrentLegalCapture(storage, db, x.capture_id, c.nextIndex, now());
          } catch (error) {
            // Shared production D1 is protecting live traffic: yield and
            // resume later from the persisted page instead of failing.
            if (!d1Overloaded(error)) throw error;
            return {
              state: "in-progress" as const,
              throttled: true,
              ...captureProgress(sql, x.capture_id),
              generation: x.generation,
            };
          }
          continue;
        }
        const b = await handlePublicDomainPublication(
          "public-domain-begin",
          { captureId: x.capture_id },
          storage,
          primaryId,
          now(),
        );
        sql.exec(
          "UPDATE cove_public_domain_refresh SET generation=? WHERE singleton=1",
          (b as { generation: number }).generation,
        );
        x = refreshState(sql)!;
        continue;
      }
      // A generation already sealed (then withdrawn by a release rollback) is
      // complete and verified; re-sealing it is idempotent, so reuse it
      // instead of recapturing the whole catalog.
      if (header(sql, x.generation).state === "sealed") {
        if (!seal) return { state: "ready-to-seal" as const, generation: x.generation };
        const again = (await handlePublicDomainPublication(
          "public-domain-seal",
          { generation: x.generation },
          storage,
          primaryId,
          now(),
        )) as { generation: number; publicDomainScopes: number };
        clear();
        return {
          state: "sealed" as const,
          generation: again.generation,
          scopeCount: again.publicDomainScopes,
        };
      }
      const n = (await handlePublicDomainPublication(
        "public-domain-next",
        { generation: x.generation },
        storage,
        primaryId,
        now(),
      )) as { done?: boolean };
      if (!n.done) continue;
      // A release seals separately, in the same moment it activates the
      // positive owner, so denial-only serving never lapses beforehand.
      if (!seal) return { state: "ready-to-seal" as const, generation: x.generation };
      const sealed = (await handlePublicDomainPublication(
        "public-domain-seal",
        { generation: x.generation },
        storage,
        primaryId,
        now(),
      )) as { generation: number; publicDomainScopes: number };
      clear();
      return {
        state: "sealed" as const,
        generation: sealed.generation,
        scopeCount: sealed.publicDomainScopes,
      };
    }
    return {
      state: "in-progress" as const,
      ...captureProgress(sql, x.capture_id),
      generation: x.generation,
    };
  } catch (error) {
    if (!restartable(error)) throw error;
    clear();
    return { state: "restarted" as const, reason: String((error as Error).message) };
  }
}
