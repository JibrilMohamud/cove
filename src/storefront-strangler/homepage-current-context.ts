import type { CatalogDB } from "../features/fore/catalog-model.server";
import { resolveStorefrontContext } from "../features/fore/localization.server";

type Statement = ReturnType<CatalogDB["prepare"]>;
type Revision = { epoch: string; revision: number };
type Raw = { results: Record<string, unknown>[] };
type Entry = { revision: Revision; result: Raw; bytes: number };
type Pending = {
  sql: string;
  args: unknown[];
  resolve: (result: Raw) => void;
  reject: (error: unknown) => void;
};
const revisionSql =
  "SELECT epoch,revision FROM cove_homepage_localization_revision WHERE singleton=1";
const marketScope = "WHERE country_code=? AND market_status='active'";
const caches = new WeakMap<object, Map<string, Entry>>();
const MAX_BYTES = 2 * 1024 * 1024;
function revisionOf(result: Raw): Revision {
  const x = result.results[0] as Revision | undefined;
  if (
    result.results.length !== 1 ||
    !x ||
    !/^[a-f0-9]{32}$/.test(x.epoch) ||
    !Number.isSafeInteger(x.revision) ||
    x.revision < 0
  )
    throw Error("homepage_localization_revision_unverified");
  return x;
}

/**
 * Reuse the actual anonymous resolver, not a separately maintained DTO.
 * Its first fixed statement is admitted to the same current primary batch
 * as catalog revision and rights. On a generation hit only a one-row
 * revision check and an empty guarded CTE execute. Never cache an allow,
 * market withdrawal decision, time-dependent page, cookie or user state.
 * Fallback for absent/inactive markets is the existing live resolver, never
 * an overload retry. No storage or service operation is initiated by cache.
 */
export async function prepareHomepageContext(
  db: CatalogDB,
  binding: object,
  request: Request,
  includeUiMessages: boolean,
  revisionEnabled: boolean,
  trace: string,
) {
  let pending: Pending | undefined;
  let latest: Raw | undefined;
  let capturedRevision: Revision | undefined;
  let fallback = false;
  let signalReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    signalReady = resolve;
  });
  let captured = false;
  const context = resolveStorefrontContext(
    db,
    request,
    null,
    "US",
    true,
    undefined,
    undefined,
    includeUiMessages,
    (sql, args) => {
      if (captured) {
        fallback = true;
        return db
          .prepare(sql)
          .bind(...args)
          .all();
      }
      captured = true;
      return new Promise<Raw>((resolve, reject) => {
        pending = { sql, args, resolve, reject };
        signalReady();
      });
    },
  );
  // Handle rejection even when catalog fails before we await context.
  void context.catch(() => {});
  await Promise.race([
    ready,
    context.then(() => {
      throw Error("homepage_context_capture_missing");
    }),
  ]);
  let cache = caches.get(binding);
  if (!cache) {
    cache = new Map();
    caches.set(binding, cache);
  }
  const run = async (statements: Statement[]) => {
    const work = pending;
    if (!work) return db.batch(statements);
    const { sql, args } = work;
    try {
      if (
        !sql.includes("active_market AS MATERIALIZED") ||
        !sql.includes(marketScope) ||
        sql.includes("homepage_presentation_json") ||
        args.length !== 2
      )
        throw Error("homepage_context_query_unrecognized");
      const key = JSON.stringify([sql, args]);
      const entry = revisionEnabled ? cache!.get(key) : undefined;
      const guarded = entry
        ? sql.replace(
            marketScope,
            marketScope +
              " AND NOT EXISTS(SELECT 1 FROM cove_homepage_localization_revision WHERE singleton=1 AND epoch=? AND revision=?)",
          )
        : sql;
      const values = entry
        ? [args[0], entry.revision.epoch, entry.revision.revision, args[1]]
        : args;
      const extra = [
        ...(revisionEnabled ? [db.prepare(revisionSql).bind()] : []),
        db.prepare(guarded).bind(...values),
      ];
      const results = (await db.batch([...statements, ...extra])) as Raw[];
      if (!Array.isArray(results) || results.length !== statements.length + extra.length)
        throw Error("homepage_context_batch_incomplete");
      const raw = results.at(-1)!;
      if (!Array.isArray(raw.results) || raw.results.length > 1)
        throw Error("homepage_context_batch_invalid");
      const revision = revisionEnabled ? revisionOf(results[statements.length]) : undefined;
      const same = !!(
        entry &&
        revision &&
        entry.revision.epoch === revision.epoch &&
        entry.revision.revision === revision.revision
      );
      if (same && raw.results.length !== 0) throw Error("homepage_context_guard_inconsistent");
      // Only use raw localization rows. All primary/rights receipts and
      // durable vetoes are checked independently, even on a cache hit.
      let resolved = same ? entry!.result : raw;
      cache!.delete(key);
      if (same) {
        cache!.set(key, entry!); // No repeated serialization on a revision hit.
      } else if (revision && resolved.results.length === 1) {
        const bytes = new TextEncoder().encode(JSON.stringify(resolved.results)).length;
        if (bytes <= 131072) {
          resolved = { results: structuredClone(resolved.results) };
          cache!.set(key, { revision, result: resolved, bytes });
          while (
            cache!.size > 32 ||
            [...cache!.values()].reduce((sum, x) => sum + x.bytes, 0) > MAX_BYTES
          )
            cache!.delete(cache!.keys().next().value!);
        }
      }
      console.info(
        JSON.stringify({
          event: "cove_homepage_context_v1",
          trace,
          cache: revisionEnabled ? (same ? "hit" : "miss") : "disabled",
          epoch: revision?.epoch,
          revision: revision?.revision,
          combinedStatements: statements.length + extra.length,
        }),
      );
      // If a catalog generation miss requires a second primary batch,
      // validate context again in that final transaction before releasing it.
      capturedRevision = resolved.results.length === 1 ? revision : undefined;
      latest = resolved;
      return results.slice(0, statements.length);
    } catch (error) {
      pending = undefined;
      work.reject(error);
      throw error;
    }
  };
  return {
    db: { prepare: (sql: string) => db.prepare(sql), batch: run } as CatalogDB,
    // A fully withdrawn market may bypass the catalog batch. The resolver
    // still reads current presentation without ever receiving an old allow.
    revision: () => (fallback ? undefined : capturedRevision),
    async finish() {
      if (pending && !latest) await run([]);
      if (pending && latest) {
        const work = pending;
        pending = undefined;
        work.resolve(latest);
      }
      return context;
    },
    fail(error: unknown) {
      pending?.reject(error);
      pending = undefined;
    },
  };
}
