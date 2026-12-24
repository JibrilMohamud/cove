import { hasProductionQuarantineBusinessDb } from "../../storefront-strangler/production-quarantine-owner";
import { dispatchQaOperationalWrite } from "../../storefront-strangler/qa-owner-operational-protocol";
import type { CatalogDB } from "./catalog-model.server";
import { writeCatalogCache } from "./catalog-cache.server";

export type TaxonomyCountRow = { node_id: string; product_count: number };
const PREFIX = "taxonomy-counts:v1:";
const MAX_ENTRIES = 128;
const TTL_MS = 3_600_000; // Display labels only; each refresh holds primary D1 for 5-16 s.
const REFRESH_EARLY_MS = 120_000;
const MAX_STALE_MS = 3_600_000;
const LEASE_MS = 30_000;
const REFRESH_PREFIX = "taxonomy-counts-refresh:v1:";
// A cross-market mutex, not a shared counts cache. Primary D1 must never
// execute concurrent multi-second display-only recounts for different keys.
// Each territory/language still has an independent hashed counts cache key.
const GLOBAL_REFRESH_KEY = REFRESH_PREFIX + "global";

type DeferredWork = (work: Promise<unknown>) => void;

function validatedCounts(body: string): TaxonomyCountRow[] | null {
  try {
    const data: unknown = JSON.parse(body);
    return Array.isArray(data) &&
      data.length <= 300 &&
      data.every(
        (row) =>
          row &&
          typeof row === "object" &&
          typeof row.node_id === "string" &&
          row.node_id.length <= 256 &&
          Number.isSafeInteger(row.product_count) &&
          row.product_count >= 0,
      )
      ? (data as TaxonomyCountRow[])
      : null;
  } catch {
    return null;
  }
}

/**
 * D1-backed conditional lease, NOT a Worker-global Promise. Multiple
 * requests/colos cannot begin the same seconds-long presentation aggregation
 * at once. Lease state is separate from display counts and never licenses a
 * title. A crash expires the lease automatically.
 */
async function refreshPresentationCounts(
  db: CatalogDB,
  key: string,
  refreshKey: string,
  queryLive: () => Promise<TaxonomyCountRow[]>,
  nowMs: () => number,
) {
  // The shared lease budgets one expensive display recount across all markets.
  // Other cold keys remain pending and may retry on their next UI poll; they
  // never reuse another market's results or authorize any product.
  // A lease can expire while a slow rights-count aggregation is running.
  // Only its owner may publish results or remove the lease. In particular,
  // an older request may NOT delete a newer owner's lease after takeover.
  const owner = crypto.randomUUID();
  const remoteAcquire = dispatchQaOperationalWrite(db, {
    kind: "cache.lease-acquire",
    key: refreshKey,
    owner,
    expiresAt: nowMs() + LEASE_MS,
  });
  const acquired = remoteAcquire
    ? (await remoteAcquire)
      ? { body: owner }
      : null
    : await db
        .prepare(
          `INSERT INTO api_cache(key,body,expires_at) VALUES(?,?,?)
       ON CONFLICT(key) DO UPDATE SET
         body=excluded.body,expires_at=excluded.expires_at
       WHERE api_cache.expires_at<=?
       RETURNING body`,
        )
        .bind(refreshKey, owner, nowMs() + LEASE_MS, nowMs())
        .first<{ body: string }>();
  if (acquired?.body !== owner) return;

  try {
    const current = await queryLive();
    // A batch-transaction conditional UPSERT fences this result by the
    // current lease owner. If the lease expired or another request won a
    // takeover, the obsolete result cannot replace the newer count.
    await writeCatalogCache(
      db,
      key,
      JSON.stringify(current),
      nowMs() + TTL_MS,
      PREFIX,
      MAX_ENTRIES,
      { key: refreshKey, owner, nowMs: nowMs() },
    );
  } finally {
    // Protect a replacement lease from completion of an older request.
    const remoteRelease = dispatchQaOperationalWrite(db, {
      kind: "cache.lease-release",
      key: refreshKey,
      owner,
    });
    if (remoteRelease) await remoteRelease.catch(() => undefined);
    else
      await db
        .prepare("DELETE FROM api_cache WHERE key=? AND body=?")
        .bind(refreshKey, owner)
        .run()
        .catch(() => undefined);
  }
}

/**
 * These are PRESENTATION counts, not products, identities, entitlement, or
 * access decisions. Book listings, checkout and delivery must separately
 * check current territorial rights on primary D1 even when counts are cached.
 *
 * The expensive full-market rights aggregation previously ran on every
 * navigation, competing with short latency-critical authorizations.
 * Cache the bounded counts only, per territory/language, for <=10 minutes.
 * Recompute synchronously on miss (fail-closed for malformed/unavailable cache).
 */
export async function presentationTaxonomyCounts(
  db: CatalogDB,
  territory: string,
  language: string,
  queryLive: () => Promise<TaxonomyCountRow[]>,
  nowMs = () => Date.now(),
  defer?: DeferredWork,
  state?: { pending: boolean },
): Promise<TaxonomyCountRow[]> {
  // Include both rights territory and content language, but never
  // account/session/private user data. Lowercase normalization mirrors the
  // existing lower(language_code)=lower(?) SQL predicate.
  const territoryCode = territory.toUpperCase();
  const localeCode = language.toLowerCase();
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([territoryCode, localeCode])),
  );
  const hash = [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
  const key = PREFIX + hash;
  const refreshKey = GLOBAL_REFRESH_KEY;
  const now = nowMs();
  // This facade cannot acquire the durable write lease. A reader who
  // explicitly asks for taxonomy must get an exact live calculation on a
  // cold cache, not poll forever waiting for an impossible cache refresh.
  if ((db as CatalogDB & { covePrimaryOnlyReadTransport?: boolean }).covePrimaryOnlyReadTransport)
    defer = undefined;

  try {
    const cached = await db
      .prepare("SELECT body,expires_at FROM api_cache WHERE key=?")
      .bind(key)
      .first<{ body: string; expires_at: number }>();
    const counts = cached ? validatedCounts(cached.body) : null;
    const expiresAt = Number(cached?.expires_at || 0);

    if (defer) {
      // Every background task belongs to THIS request's execution context.
      // Do not share D1 promises across Cloudflare requests or isolates.
      if (!counts || expiresAt - now <= REFRESH_EARLY_MS) {
        defer(
          refreshPresentationCounts(db, key, refreshKey, queryLive, nowMs).catch(() => {
            // Raw D1/rights error messages may contain sensitive identifiers.
            console.warn("Presentation taxonomy refresh unavailable");
          }),
        );
      }
      if (counts && expiresAt + MAX_STALE_MS > now) return counts;
      // Cold-cache rendering must never block an entire catalog on a
      // multi-second display-only count aggregation. The background task
      // fills the counts; actual book rights remain checked per request.
      if (state) state.pending = true;
      return [];
    }

    // Legacy/local adapters without waitUntil retain exact synchronous
    // semantics and fail-closed legal book checks.
    if (hasProductionQuarantineBusinessDb(db)) {
      if (state) state.pending = true;
      return [];
    }
    if (counts && expiresAt > now) return counts;
  } catch {
    // A failed cache read must NOT trigger an expensive foreground
    // aggregation on a congested primary. Return a display-only pending
    // response; retry the cache lookup on the next request. Legal rights are
    // never inferred from taxonomy count labels.
    if (defer) {
      if (state) state.pending = true;
      return [];
    }
  }

  if (hasProductionQuarantineBusinessDb(db)) {
    if (state) state.pending = true;
    return [];
  }
  const live = await queryLive();
  try {
    await writeCatalogCache(db, key, JSON.stringify(live), nowMs() + TTL_MS, PREFIX, MAX_ENTRIES);
  } catch {
    // Cache write failure must not fail the actual fresh taxonomy response.
  }
  return live;
}

/**
 * A new per-miss, independent D1 read-replica session for display-count
 * aggregation ONLY. Replica lag can make a count label slightly stale but
 * MUST NEVER authorize a catalog listing, download, sale, or reading access.
 *
 * Cache hit reads and cache maintenance remain on the caller's db.
 * On local SQLite/test adapters lacking D1 Sessions, preserve exact behavior.
 */
export function taxonomyPresentationReadDb(db: CatalogDB): CatalogDB {
  const replicaCapable = db as CatalogDB & {
    withSession?: (consistency: "first-unconstrained") => CatalogDB;
    covePrimaryOnlyReadTransport?: boolean;
  };
  return replicaCapable.covePrimaryOnlyReadTransport !== true &&
    typeof replicaCapable.withSession === "function"
    ? replicaCapable.withSession("first-unconstrained")
    : db;
}
