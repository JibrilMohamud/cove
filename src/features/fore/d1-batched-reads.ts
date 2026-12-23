import type { CatalogDB } from "./catalog-model.server";

type Statement = ReturnType<CatalogDB["prepare"]>;

/** Statements per D1 batch: well inside the 100 every D1 facade accepts. */
const MAX_BATCH = 40;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Runs read statements in as few round trips as possible. Each D1 call costs
 * ~50-60 ms of network time in production, so N chunked lookups sent one after
 * another cost N round trips; sent as one batch they cost one. Results come
 * back in statement order.
 */
export async function batchedAll<R = Record<string, unknown>>(
  db: CatalogDB,
  statements: Statement[],
): Promise<R[][]> {
  if (!statements.length) return [];
  if (statements.length === 1) return [(await statements[0].all<R>()).results];
  const out: R[][] = [];
  for (const group of chunk(statements, MAX_BATCH)) {
    const results = (await db.batch(group)) as Array<{ results?: R[] }>;
    for (const r of results) out.push(r?.results ?? []);
  }
  return out;
}

/**
 * Per-request lookups by id. A recommendation request loads the same books
 * for its candidate pool and again for each rail; within that one request the
 * catalog rows do not change, so each id is read once. Only databases marked
 * request-scoped (by withRequestReads) are cached, so a long-lived binding
 * never keeps data between requests. Rights are never cached here.
 */
const requestScoped = new WeakMap<object, Map<string, Map<string, unknown>>>();

export function markRequestScoped(db: CatalogDB) {
  requestScoped.set(db, new Map());
}

export function clearRequestIdCaches(db: CatalogDB) {
  requestScoped.get(db)?.clear();
}

export async function cachedByIds<V>(
  db: CatalogDB,
  name: string,
  ids: readonly string[],
  load: (missing: string[]) => Promise<Map<string, V>>,
): Promise<Map<string, V>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const caches = requestScoped.get(db);
  if (!caches) return load(unique);
  let cache = caches.get(name) as Map<string, V | null> | undefined;
  if (!cache) {
    cache = new Map();
    caches.set(name, cache as Map<string, unknown>);
  }
  const missing = unique.filter((id) => !cache!.has(id));
  if (missing.length) {
    const loaded = await load(missing);
    for (const id of missing) cache.set(id, loaded.has(id) ? (loaded.get(id) as V) : null);
  }
  const out = new Map<string, V>();
  for (const id of unique) {
    const value = cache.get(id);
    if (value != null) out.set(id, value);
  }
  return out;
}
