import {
  batchedAll,
  cachedByIds,
  chunk,
  clearRequestIdCaches,
  markRequestScoped,
} from "./d1-batched-reads";
import { discoveryRankerSchema, rankFeatures, satisfactionPrediction } from "./discovery-ranker";
import {
  DISCOVERY_VERSION,
  discoveryDimensions,
  literaryCompatibility,
  featureMatchesTag,
  satisfactionEvidence,
  parseDiscoveryIntent,
  tasteControlsSchema,
  type LiteraryFeature,
  type TasteControls,
} from "./discovery-engine";
import {
  buildLiteraryTaste,
  loadDiscoveryFeatures,
  loadTasteControls,
  literaryDiscoveryStatus,
  retrieveLiteraryCandidates,
} from "./discovery-intelligence.server";
import { z } from "zod/v3";
import type { CatalogBook } from "./client";
import { canonicalBooksByProductIds, type CatalogDB } from "./catalog-model.server";
import { ApiError, now } from "./service";
import { setWishlistItem } from "./retail.server";

export type RecommendationEnv = {
  DB: CatalogDB;
  FORE_RECOMMENDER_URL?: string;
  FORE_RECOMMENDER_API_KEY?: string;
  FORE_RECOMMENDER_MODEL?: string;
  FORE_RECOMMENDER_TIMEOUT_MS?: string;
  /** "1" for crawler renders: serve rails, record nothing (not reading behaviour). */
  COVE_RECOMMENDATIONS_UNLOGGED?: string;
};
/** "Readers also read" needs this many distinct co-readers: fewer would both
 * reveal individual reading histories and claim evidence that does not exist. */
export const MIN_CO_READERS = 3;
/** Ratings shown as "highly rated" need at least this many reviews. */
const MIN_RATED_REVIEWS = 5;

type Privacy = {
  personalizationEnabled: boolean;
  activityPersonalizationEnabled: boolean;
  personalizedSearchEnabled: boolean;
};
type ItemMeta = {
  productId: string;
  externalBookId: string;
  editionId: string;
  workId: string;
  title: string;
  format: string;
  authorIds: string[];
  authorNames: string[];
  seriesIds: string[];
  seriesNames: string[];
  seriesPositions: Record<string, number>;
  publisherId: string;
  publisherName: string;
  taxonomyPaths: string[];
  languages: string[];
  priceMinor: number;
  currency: string;
  releaseDate: string;
  popularity: number;
  trend: number;
  rating: number;
  reviewCount: number;
  readingMinutesMax: number | null;
};
type Candidate = {
  productId: string;
  score: number;
  sources: Set<string>;
  sourceScores?: Map<string, number>;
  reasonCode: string;
  reasonText: string;
  reasonScore?: number;
  meta?: ItemMeta;
  literaryFeatures?: LiteraryFeature[];
  rankFeatures?: number[];
};
type FeatureRow = { feature_type: string; feature_key: string; score: number };
export type RecommendationRail = {
  key: string;
  title: string;
  subtitle?: string;
  requestId: string;
  modelVersion: string;
  personalized: boolean;
  books: CatalogBook[];
  items: Array<{ productId: string; score: number; reasonCode: string; reason: string }>;
};

const DEFAULT_MODEL_KEY = "fore-hybrid";
const DEFAULT_MODEL_VERSION = "1";
const FEATURE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CANDIDATES = 500;
const allowedEvents = new Set([
  "loved",
  "not_for_me",
  "abandon",
  "recommend",
  "book_view",
  "sample_start",
  "read_start",
  "read_progress",
  "library_add",
  "completion",
  "rating",
  "wishlist_add",
  "wishlist_remove",
  "purchase",
  "recommendation_impression",
  "recommendation_click",
  "search_click",
]);

function parseArray(value: unknown): string[] {
  try {
    const x = JSON.parse(String(value ?? "[]"));
    return Array.isArray(x) ? x.map(String) : [];
  } catch {
    return [];
  }
}
function parseObject<T extends object>(value: unknown, fallback: T): T {
  try {
    const x = JSON.parse(String(value ?? "{}"));
    return x && typeof x === "object" && !Array.isArray(x) ? (x as T) : fallback;
  } catch {
    return fallback;
  }
}
function uniq<T>(values: T[]) {
  return [...new Set(values)];
}
function hash32(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function decay(date: string, halfLifeDays = 60) {
  const age = Math.max(0, Date.now() - Date.parse(date || new Date().toISOString()));
  return Math.pow(0.5, age / (halfLifeDays * 86400000));
}
function featureId(type: string, key: string) {
  return `${type}:${key}`;
}
function rootTaxonomy(paths: string[]) {
  return paths.map((p) => p.split("/")[0]).filter(Boolean);
}
function priceBucket(minor: number) {
  return minor <= 0
    ? "free"
    : minor < 500
      ? "under-5"
      : minor < 1500
        ? "5-15"
        : minor < 3000
          ? "15-30"
          : "30-plus";
}

type ModelRuntime = {
  key: string;
  version: string;
  algorithm: string;
  config: Record<string, unknown>;
};
/**
 * One recommendation request runs several candidate pools and rails that
 * repeat the same reads. Reads are memoized for that request only (never
 * across requests, so privacy, hides and library changes apply at once), and
 * every write drops the memoized reads of the tables it touches.
 */
type MemoStatement = ReturnType<CatalogDB["prepare"]>;
/** Tables a recommendation request writes to log itself. */
const REQUEST_LOG_TABLES = new Set([
  "recommendation_requests",
  "recommendation_impressions",
  "recommendation_user_features",
]);
/** Statements per merged read batch: inside the 100 every D1 facade accepts. */
const COALESCE_MAX = 90;
const WRITTEN_TABLE =
  /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO)\s+([a-z_][a-z0-9_]*)/i;
export function withRequestReads<E extends { DB: CatalogDB }>(env: E): E {
  const db = env.DB;
  const memo = new Map<string, { sql: string; value: Promise<unknown> }>();
  const inner = new WeakMap<object, MemoStatement>();
  const sqlOf = new WeakMap<object, string>();
  const invalidate = (sql: string) => {
    const table = sql.match(WRITTEN_TABLE)?.[1]?.toLowerCase();
    // The request's own logging never changes the catalog rows cached by id.
    if (!table || !REQUEST_LOG_TABLES.has(table)) clearRequestIdCaches(wrapped);
    if (!table) return memo.clear();
    const mentions = new RegExp(`\\b${table}\\b`, "i");
    for (const [key, entry] of memo) if (mentions.test(entry.sql)) memo.delete(key);
  };
  const remember = (key: string, sql: string, load: () => Promise<unknown>) => {
    const hit = memo.get(key);
    if (hit) return hit.value;
    const value = load();
    memo.set(key, { sql, value });
    value.catch(() => memo.delete(key));
    return value;
  };
  /**
   * Reads issued together (before the next timer tick) go to D1 as one batch:
   * independent lookups started side by side cost one round trip, not one
   * each. A lone read runs exactly as before. If a merged batch fails, each
   * read is retried on its own, so one failing read never fails another.
   * Writes first send every queued read, so no read moves past a write.
   */
  type Pending =
    | { kind: "all" | "first"; statement: MemoStatement; done: Settle<unknown> }
    | { kind: "batch"; statements: MemoStatement[]; done: Settle<unknown[]> };
  type Settle<T> = { resolve: (v: T) => void; reject: (e: unknown) => void };
  let queue: Pending[] = [];
  let scheduled = false;
  // A synchronous throw becomes this read's rejection, never another's.
  const alone = (item: Pending): Promise<unknown> =>
    Promise.resolve().then(() =>
      item.kind === "batch"
        ? db.batch(item.statements)
        : item.kind === "all"
          ? item.statement.all()
          : item.statement.first(),
    );
  const settle = (item: Pending, value: Promise<unknown>) =>
    value.then(
      (v) => (item.done as Settle<unknown>).resolve(v),
      (e) => item.done.reject(e),
    );
  const send = async (group: Pending[]) => {
    if (group.length === 1) return settle(group[0], alone(group[0]));
    const flat = group.flatMap((item) =>
      item.kind === "batch" ? item.statements : [item.statement],
    );
    let results: Array<{ results?: unknown[] }>;
    try {
      results = (await db.batch(flat)) as Array<{ results?: unknown[] }>;
    } catch {
      await Promise.all(group.map((item) => settle(item, alone(item))));
      return;
    }
    let k = 0;
    for (const item of group) {
      if (item.kind === "batch") {
        item.done.resolve(results.slice(k, k + item.statements.length));
        k += item.statements.length;
      } else if (item.kind === "all") item.done.resolve(results[k++]);
      else item.done.resolve(results[k++]?.results?.[0] ?? null);
    }
  };
  const flush = async () => {
    scheduled = false;
    const items = queue;
    queue = [];
    const groups: Pending[][] = [];
    let group: Pending[] = [],
      size = 0;
    for (const item of items) {
      const n = item.kind === "batch" ? item.statements.length : 1;
      if (group.length && size + n > COALESCE_MAX) {
        groups.push(group);
        group = [];
        size = 0;
      }
      group.push(item);
      size += n;
    }
    if (group.length) groups.push(group);
    await Promise.all(groups.map(send));
  };
  function enqueue<T>(item: (done: Settle<T>) => Pending): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(item({ resolve, reject }));
      if (!scheduled) {
        scheduled = true;
        setTimeout(() => void flush(), 0);
      }
    });
  }
  const wrap = (sql: string, statement: MemoStatement, params: unknown[]): MemoStatement => {
    const read = /^\s*(SELECT|WITH)\b/i.test(sql);
    const wrapped = {
      bind: (...next: unknown[]) => wrap(sql, statement.bind(...next), next),
      first: (...args: unknown[]) => {
        // first(column) is rare and never merged.
        const direct = () => (statement.first as (...a: unknown[]) => Promise<unknown>)(...args);
        if (!read) return flush().then(direct);
        const load = args.length
          ? direct
          : () => enqueue<unknown>((done) => ({ kind: "first", statement, done }) as Pending);
        return remember(JSON.stringify(["first", sql, params, args]), sql, load);
      },
      all: () =>
        read
          ? remember(JSON.stringify(["all", sql, params]), sql, () =>
              enqueue<unknown>((done) => ({ kind: "all", statement, done }) as Pending),
            )
          : flush().then(() => statement.all()),
      run: async () => {
        if (!read) {
          await flush();
          invalidate(sql);
        }
        return statement.run();
      },
    };
    inner.set(wrapped, statement);
    sqlOf.set(wrapped, sql);
    return wrapped as unknown as MemoStatement;
  };
  const wrapped: CatalogDB = {
    prepare: (sql: string) => wrap(sql, db.prepare(sql), []),
    batch: async (statements: MemoStatement[]) => {
      const raw = statements.map((st) => inner.get(st) ?? st);
      const reads = statements.every((st) => /^\s*(SELECT|WITH)\b/i.test(sqlOf.get(st) ?? ""));
      if (reads && raw.length <= COALESCE_MAX)
        return enqueue<unknown[]>(
          (done) => ({ kind: "batch", statements: raw, done }) as Pending,
        ) as ReturnType<CatalogDB["batch"]>;
      await flush();
      for (const st of statements) {
        const sql = sqlOf.get(st) ?? "";
        if (!/^\s*(SELECT|WITH)\b/i.test(sql)) invalidate(sql);
      }
      return db.batch(raw);
    },
  };
  markRequestScoped(wrapped);
  requestOnce.set(wrapped, new Map());
  return { ...env, DB: wrapped };
}

async function activeModel(db: CatalogDB): Promise<ModelRuntime> {
  const row = await db
    .prepare(
      "SELECT model_key,version,algorithm,config_json FROM recommendation_models WHERE status='active' ORDER BY COALESCE(activated_at,created_at) DESC LIMIT 1",
    )
    .first<any>();
  if (!row)
    return {
      key: DEFAULT_MODEL_KEY,
      version: DEFAULT_MODEL_VERSION,
      algorithm: "multi-candidate-hybrid",
      config: {},
    };
  return {
    key: String(row.model_key),
    version: String(row.version),
    algorithm: String(row.algorithm || "multi-candidate-hybrid"),
    config: parseObject<Record<string, unknown>>(row.config_json, {}),
  };
}
function modelNumber(model: ModelRuntime, key: string, fallback: number, min: number, max: number) {
  const value = Number(model.config[key]);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
function modelStringArray(model: ModelRuntime, key: string) {
  const value = model.config[key];
  return Array.isArray(value) ? value.map(String) : [];
}
function modelRecord(model: ModelRuntime, key: string) {
  const value = model.config[key];
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, number>)
    : {};
}

export async function recommendationPrivacy(
  db: CatalogDB,
  userId: string | null,
): Promise<Privacy> {
  if (!userId)
    return {
      personalizationEnabled: false,
      activityPersonalizationEnabled: false,
      personalizedSearchEnabled: false,
    };
  const row = await db
    .prepare("SELECT * FROM recommendation_privacy WHERE user_id=?")
    .bind(userId)
    .first<any>();
  return {
    personalizationEnabled: row ? !!row.personalization_enabled : true,
    activityPersonalizationEnabled: row ? !!row.activity_personalization_enabled : true,
    personalizedSearchEnabled: row ? !!row.personalized_search_enabled : true,
  };
}

export async function setRecommendationPrivacy(db: CatalogDB, userId: string, raw: unknown) {
  const input = z
    .object({
      personalizationEnabled: z.boolean(),
      activityPersonalizationEnabled: z.boolean(),
      personalizedSearchEnabled: z.boolean(),
    })
    .parse(raw);
  const at = now();
  await db
    .prepare(
      `INSERT INTO recommendation_privacy(user_id,personalization_enabled,activity_personalization_enabled,personalized_search_enabled,consent_version,updated_at)
    VALUES(?,?,?,?, '2026-09',?) ON CONFLICT(user_id) DO UPDATE SET personalization_enabled=excluded.personalization_enabled,activity_personalization_enabled=excluded.activity_personalization_enabled,personalized_search_enabled=excluded.personalized_search_enabled,consent_version=excluded.consent_version,updated_at=excluded.updated_at`,
    )
    .bind(
      userId,
      input.personalizationEnabled ? 1 : 0,
      input.activityPersonalizationEnabled ? 1 : 0,
      input.personalizedSearchEnabled ? 1 : 0,
      at,
    )
    .run();
  if (!input.activityPersonalizationEnabled) {
    await db.prepare("DELETE FROM recommendation_user_features WHERE user_id=?").bind(userId).run();
  } else await queueRecommendationJob(db, "user-features", userId);
  return { ...input, updatedAt: at };
}

export async function resetRecommendationProfile(db: CatalogDB, userId: string, raw: unknown) {
  const scope = z.object({ scope: z.enum(["learned", "all"]).default("learned") }).parse(raw).scope;
  await db
    .prepare(
      "INSERT INTO recommendation_learning_boundaries(user_id,reset_at) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET reset_at=excluded.reset_at",
    )
    .bind(userId, now())
    .run();
  await db.prepare("DELETE FROM recommendation_events WHERE user_id=?").bind(userId).run();
  await db.prepare("DELETE FROM recommendation_user_features WHERE user_id=?").bind(userId).run();
  await db.prepare("DELETE FROM recommendation_feedback WHERE user_id=?").bind(userId).run();
  await db.prepare("DELETE FROM recommendation_requests WHERE user_id=?").bind(userId).run();
  if (scope === "all") {
    await db
      .prepare("DELETE FROM recommendation_taste_controls WHERE user_id=?")
      .bind(userId)
      .run();
    await db.prepare("DELETE FROM author_follows WHERE user_id=?").bind(userId).run();
    await db.prepare("DELETE FROM wishlist_items WHERE user_id=?").bind(userId).run();
  }
  return { reset: true, scope };
}

async function queueRecommendationJob(db: CatalogDB, jobType: string, entityId?: string | null) {
  const entity = entityId || null,
    existing = await db
      .prepare(
        "SELECT id FROM recommendation_jobs WHERE job_type=? AND COALESCE(entity_id,'')=COALESCE(?,'') AND status='pending' LIMIT 1",
      )
      .bind(jobType, entity)
      .first<any>();
  if (existing) return String(existing.id);
  const id = crypto.randomUUID(),
    at = now();
  await db
    .prepare(
      "INSERT INTO recommendation_jobs(id,job_type,entity_id,status,attempts,max_attempts,last_error,queued_at,available_at) VALUES(?,?,?,'pending',0,5,'',?,?)",
    )
    .bind(id, jobType, entity, at, at)
    .run();
  return id;
}

async function productMeta(db: CatalogDB, productIds: string[]): Promise<Map<string, ItemMeta>> {
  if (!productIds.length) return new Map();
  return cachedByIds(db, "product-meta", productIds, async (missing) => {
    const parts = chunk(missing, 80);
    const rows = await batchedAll<any>(
      db,
      parts.map((part) => db.prepare(productMetaSql(part.map(() => "?").join(","))).bind(...part)),
    );
    const map = new Map<string, ItemMeta>();
    for (const r of rows.flat()) map.set(String(r.product_id), productMetaRow(r));
    return map;
  });
}
const productMetaSql = (placeholders: string) =>
  `SELECT p.id product_id,p.source_external_id,p.format,e.id edition_id,e.work_id,e.release_date,
    COALESCE(pub.id,'') publisher_id,COALESCE(pub.name,'') publisher_name,
    COALESCE(d.title,e.title) title,COALESCE(d.price_minor,0) price_minor,COALESCE(d.currency,'USD') currency,
    COALESCE(m.popularity_score,d.download_count,0) popularity_score,COALESCE(m.trend_score,d.sales_velocity,0) trend_score,
    COALESCE(m.average_rating,d.average_rating,0) average_rating,COALESCE(m.rating_count,d.review_count,0) review_count,
    CASE WHEN json_extract(lp.reading_time_json,'$.method') IN ('epub_text','publisher_word_count','publisher_page_estimate') THEN json_extract(lp.reading_time_json,'$.rangeMinutes[1]') END reading_minutes_max,
    (SELECT json_group_array(ec.contributor_id) FROM edition_contributors ec WHERE ec.edition_id=e.id AND ec.role='author') author_ids,
    (SELECT json_group_array(c.name) FROM edition_contributors ec JOIN contributors c ON c.id=ec.contributor_id WHERE ec.edition_id=e.id AND ec.role='author') author_names,
    (SELECT json_group_array(sm.series_id) FROM series_memberships sm WHERE sm.edition_id=e.id) series_ids,
    (SELECT json_group_array(s.name) FROM series_memberships sm JOIN series s ON s.id=sm.series_id WHERE sm.edition_id=e.id) series_names,
    (SELECT json_group_object(sm.series_id,COALESCE(sm.position,0)) FROM series_memberships sm WHERE sm.edition_id=e.id) series_positions,
    (SELECT json_group_array(n.path) FROM edition_taxonomy_nodes et JOIN storefront_taxonomy_nodes n ON n.id=et.taxonomy_node_id WHERE et.edition_id=e.id AND n.visible=1) taxonomy_paths,
    (SELECT json_group_array(el.language_code) FROM edition_languages el WHERE el.edition_id=e.id AND el.kind='content') languages
    FROM products p JOIN editions e ON e.id=p.edition_id LEFT JOIN publishers pub ON pub.id=e.publisher_id LEFT JOIN catalog_search_documents d ON d.product_id=p.id LEFT JOIN recommendation_item_metrics m ON m.product_id=p.id LEFT JOIN literary_profiles lp ON lp.product_id=p.id
    WHERE p.id IN (${placeholders})`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- raw D1 row, as before
function productMetaRow(r: any): ItemMeta {
  return {
    productId: String(r.product_id),
    externalBookId: String(r.source_external_id),
    editionId: String(r.edition_id),
    workId: String(r.work_id),
    title: String(r.title || ""),
    format: String(r.format || "ebook"),
    authorIds: parseArray(r.author_ids),
    authorNames: parseArray(r.author_names),
    seriesIds: parseArray(r.series_ids),
    seriesNames: parseArray(r.series_names),
    seriesPositions: parseObject<Record<string, number>>(r.series_positions, {}),
    publisherId: String(r.publisher_id || ""),
    publisherName: String(r.publisher_name || ""),
    taxonomyPaths: parseArray(r.taxonomy_paths),
    languages: parseArray(r.languages),
    priceMinor: Number(r.price_minor || 0),
    currency: String(r.currency || "USD"),
    releaseDate: String(r.release_date || ""),
    popularity: Number(r.popularity_score || 0),
    trend: Number(r.trend_score || 0),
    rating: Number(r.average_rating || 0),
    reviewCount: Number(r.review_count || 0),
    readingMinutesMax: r.reading_minutes_max == null ? null : Number(r.reading_minutes_max),
  };
}

/** Ranked candidate selection preserves exact current rights, with bounded work.
 * The pre-rights shortlist may be used ONLY when it contains a full page of
 * rights-approved books. Otherwise the complete live-rights query runs, so an
 * out-of-territory, revoked or unlicensed item can never displace a valid one.
 * Rights are checked at read time; no grants or eligibility are cached.
 */
type RankKey = { t: number; p: number };
type RankedRow = { id: string; t: number; pop: number; u: string };
/** A candidate source read in its own index order: (trend DESC, popularity DESC). */
type RankSource = {
  table: string;
  id: string;
  trend: string;
  pop: string;
  where: string;
  params: unknown[];
};
const RANK_WALK_LIMIT = 4000;
const byRank = (a: RankedRow, b: RankedRow) =>
  b.t - a.t || b.pop - a.pop || (a.u < b.u ? 1 : a.u > b.u ? -1 : 0) || (a.id < b.id ? -1 : 1);
const keyAbove = (a: RankKey, b: RankKey) => a.t > b.t || (a.t === b.t && a.p > b.p);

/**
 * The live catalog ranking (territory metrics, then global metrics, then
 * search documents) without scanning the catalog. Each source is walked from
 * the top of its index in tie-complete pages; the union is ranked by the same
 * composite key with the CURRENT primary rights check. A book not yet read
 * from any source ranks strictly below that source's last key, so the result
 * is exact once enough eligible books sit at or above every open boundary.
 */
async function rankedCandidateIds(db: CatalogDB, territory: string, wanted: number) {
  const sources: RankSource[] = [
    {
      table: "recommendation_regional_item_metrics",
      id: "product_id",
      trend: "trend_score",
      pop: "popularity_score",
      where: "territory_code=upper(?)",
      params: [territory],
    },
    {
      table: "recommendation_item_metrics",
      id: "product_id",
      trend: "trend_score",
      pop: "popularity_score",
      where: "1=1",
      params: [],
    },
    {
      table: "catalog_search_documents",
      id: "product_id",
      trend: "sales_velocity",
      pop: "download_count",
      where: "1=1",
      params: [],
    },
  ];
  const page = Math.min(1000, Math.max(wanted + 100, Math.ceil(wanted * 1.375)));
  const boundary: Array<RankKey | null> = sources.map(() => null); // null: not started
  const done = sources.map(() => false);
  const seen = new Set<string>();
  const ranked = new Map<string, RankedRow>();
  const readPage = async (i: number) => {
    const s = sources[i],
      last = boundary[i];
    const cols = `${s.id} id,${s.trend} t,${s.pop} p`;
    const below = last ? `AND (${s.trend},${s.pop})<(?,?)` : "";
    const rows = await db
      .prepare(
        `SELECT ${cols} FROM ${s.table} WHERE ${s.where} ${below} ORDER BY ${s.trend} DESC,${s.pop} DESC LIMIT ?`,
      )
      .bind(...s.params, ...(last ? [last.t, last.p] : []), page)
      .all<{ id: string; t: number; p: number }>();
    const found = rows.results.map((r) => ({ id: String(r.id), t: Number(r.t), p: Number(r.p) }));
    if (found.length < page) {
      done[i] = true;
    } else {
      // Complete the tie group at the page edge so the next page starts strictly below it.
      const edge = found[found.length - 1];
      const ties = await db
        .prepare(
          `SELECT ${s.id} id FROM ${s.table} WHERE ${s.where} AND ${s.trend}=? AND ${s.pop}=?`,
        )
        .bind(...s.params, edge.t, edge.p)
        .all<{ id: string }>();
      for (const r of ties.results) found.push({ id: String(r.id), t: edge.t, p: edge.p });
    }
    if (found.length) boundary[i] = found[found.length - 1];
    const fresh = [...new Set(found.map((r) => r.id))].filter((id) => !seen.has(id));
    for (const id of fresh) seen.add(id);
    // CURRENT primary rights check and the true composite key, in bounded
    // chunks read together (one round trip when merged).
    const checks = [];
    for (let at = 0; at < fresh.length; at += 400) {
      const chunk = fresh.slice(at, at + 400);
      checks.push(
        db
          .prepare(
            `SELECT p.id,COALESCE(rm.trend_score,m.trend_score,d.sales_velocity,0) t,
            COALESCE(rm.popularity_score,m.popularity_score,d.download_count,0) pop,p.updated_at u
          FROM json_each(?) j JOIN products p ON p.id=j.value JOIN editions e ON e.id=p.edition_id
            LEFT JOIN recommendation_item_metrics m ON m.product_id=p.id
            LEFT JOIN recommendation_regional_item_metrics rm
              ON rm.product_id=p.id AND rm.territory_code=upper(?)
            LEFT JOIN catalog_search_documents d ON d.product_id=p.id
          WHERE p.storefront_status='active' AND p.source_name<>'upload'
            AND e.release_status IN ('available','preorder')
            AND EXISTS(SELECT 1 FROM retail_product_availability_rows rpa
              WHERE rpa.product_id=p.id AND rpa.territory_code=upper(?))`,
          )
          .bind(JSON.stringify(chunk), territory, territory)
          .all<{ id: string; t: number; pop: number; u: string }>(),
      );
    }
    for (const live of await Promise.all(checks))
      for (const r of live.results)
        ranked.set(String(r.id), {
          id: String(r.id),
          t: Number(r.t),
          pop: Number(r.pop),
          u: String(r.u ?? ""),
        });
  };
  for (;;) {
    // The first page of every source is read together: the reads are
    // independent, and the ranked result is a set ordered by byRank, so the
    // order the pages arrive in does not change it.
    await Promise.all(
      sources.map((_, i) => (boundary[i] === null && !done[i] ? readPage(i) : null)),
    );
    const open = sources.map((_, i) => i).filter((i) => !done[i] && boundary[i]);
    const sorted = [...ranked.values()].sort(byRank);
    // Highest key any unread book could still have (strictly below its source's boundary).
    const ceiling = open.reduce<RankKey | null>(
      (top, i) => (!top || keyAbove(boundary[i]!, top) ? boundary[i] : top),
      null,
    );
    const safe = ceiling ? sorted.filter((r) => !keyAbove(ceiling, { t: r.t, p: r.pop })) : sorted;
    if (safe.length >= wanted || !open.length) return safe.slice(0, wanted).map((r) => r.id);
    // Pathological markets (nearly everything near the top unavailable): best
    // effort from the books already checked, never a per-request catalog scan.
    if (seen.size >= RANK_WALK_LIMIT) return sorted.slice(0, wanted).map((r) => r.id);
    // Read further down the source whose boundary limits the answer.
    const next = open.find((i) => boundary[i] === ceiling) ?? open[0];
    await readPage(next);
  }
}

async function activeCandidateIds(db: CatalogDB, territory: string, limit = 400) {
  const wanted = Math.max(0, Math.min(MAX_CANDIDATES, Math.floor(limit)));
  if (!wanted) return [];
  // Bounded index probe counts at most 1001 grants. Large markets walk the
  // ranked indexes; small markets seed directly from their territorial grants.
  const grantCount = await db
    .prepare(
      "SELECT COUNT(*) grant_count FROM (SELECT 1 FROM rights_grant_territories WHERE territory_code=upper(?) LIMIT 1001)",
    )
    .bind(territory)
    .first<{ grant_count: number }>();
  if (Number(grantCount?.grant_count || 0) > 1000) return rankedCandidateIds(db, territory, wanted);

  // No truncation when a market has sparse live grants. The territory/grant
  // seed is only a superset; the full live rights view still makes the final
  // contract, date, language, DRM and distribution eligibility decisions.
  const complete = await db
    .prepare(
      `SELECT p.id FROM products p JOIN editions e ON e.id=p.edition_id
      LEFT JOIN recommendation_item_metrics m ON m.product_id=p.id
      LEFT JOIN recommendation_regional_item_metrics rm
        ON rm.product_id=p.id AND rm.territory_code=upper(?)
      LEFT JOIN catalog_search_documents d ON d.product_id=p.id
      WHERE p.storefront_status='active' AND e.release_status IN ('available','preorder')
        AND p.source_name<>'upload'
        AND p.id IN (
          SELECT DISTINCT seeded.id FROM rights_grant_territories rgt
          JOIN rights_grants grant_row ON grant_row.id=rgt.grant_id
          JOIN products seeded ON seeded.edition_id=grant_row.edition_id
          WHERE rgt.territory_code=upper(?) AND grant_row.sales_channel='retail'
        )
        AND EXISTS(
          SELECT 1 FROM retail_product_availability_rows rpa
          WHERE rpa.product_id=p.id AND rpa.territory_code=upper(?)
        )
      ORDER BY COALESCE(rm.trend_score,m.trend_score,d.sales_velocity,0) DESC,
        COALESCE(rm.popularity_score,m.popularity_score,d.download_count,0) DESC,
        p.updated_at DESC,p.id ASC LIMIT ?`,
    )
    .bind(territory, territory, territory, wanted)
    .all<{ id: string }>();
  return complete.results.map((x) => String(x.id));
}

function addFeature(
  target: Map<string, { score: number; positive: number; negative: number; last: string }>,
  type: string,
  key: string,
  value: number,
  date: string,
) {
  if (!key || !Number.isFinite(value) || Math.abs(value) < 0.001) return;
  const id = featureId(type, key),
    old = target.get(id) || { score: 0, positive: 0, negative: 0, last: date };
  old.score += value;
  if (value > 0) old.positive++;
  else old.negative++;
  if (date > old.last) old.last = date;
  target.set(id, old);
}
function applyMetaFeatures(
  target: Map<string, { score: number; positive: number; negative: number; last: string }>,
  meta: ItemMeta,
  base: number,
  date: string,
) {
  for (const path of meta.taxonomyPaths)
    addFeature(
      target,
      "taxonomy",
      path,
      base * (1 + Math.min(3, path.split("/").length - 1) * 0.18),
      date,
    );
  for (const id of meta.authorIds) addFeature(target, "author", id, base * 1.3, date);
  for (const id of meta.seriesIds) addFeature(target, "series", id, base * 1.8, date);
  if (meta.publisherId) addFeature(target, "publisher", meta.publisherId, base * 0.45, date);
  for (const lang of meta.languages) addFeature(target, "language", lang, base * 0.15, date);
  addFeature(target, "format", meta.format, base * 0.12, date);
  addFeature(target, "price", priceBucket(meta.priceMinor), base * 0.18, date);
}

export async function rebuildUserFeatures(db: CatalogDB, userId: string) {
  const privacy = await recommendationPrivacy(db, userId);
  await db.prepare("DELETE FROM recommendation_user_features WHERE user_id=?").bind(userId).run();
  if (!privacy.activityPersonalizationEnabled) return { userId, features: 0, disabled: true };
  const states = await db
    .prepare(
      `SELECT rs.product_id,rs.status,rs.progress,rs.updated_at,r.rating_steps,
    EXISTS(SELECT 1 FROM completion_events c WHERE c.user_id=rs.user_id AND c.product_id=rs.product_id) completed
    FROM reading_states rs LEFT JOIN reviews r ON r.user_id=rs.user_id AND r.book_id=rs.external_book_id
    WHERE rs.user_id=? AND rs.updated_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=rs.user_id),'') ORDER BY rs.updated_at DESC LIMIT 400`,
    )
    .bind(userId)
    .all<any>();
  const events = await db
    .prepare(
      "SELECT product_id,event_type,value,occurred_at FROM recommendation_events WHERE user_id=? AND occurred_at>=datetime('now','-365 days') AND occurred_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=recommendation_events.user_id),'') ORDER BY occurred_at DESC LIMIT 1500",
    )
    .bind(userId)
    .all<any>();
  const feedback = await db
    .prepare(
      "SELECT entity_type,entity_id,updated_at FROM recommendation_feedback WHERE user_id=? AND action IN ('not_interested','hide') ORDER BY updated_at DESC LIMIT 500",
    )
    .bind(userId)
    .all<any>();
  const feedbackProducts = feedback.results
    .filter((x: any) => String(x.entity_type) === "product")
    .map((x: any) => String(x.entity_id));
  const ids = uniq([
    ...states.results.map((x) => String(x.product_id)),
    ...events.results.map((x) => String(x.product_id)),
    ...feedbackProducts,
  ]);
  const meta = await productMeta(db, ids),
    features = new Map<
      string,
      { score: number; positive: number; negative: number; last: string }
    >();
  for (const s of states.results) {
    const m = meta.get(String(s.product_id));
    if (!m) continue;
    let base = 0.8;
    if (s.status === "reading") base += 2.2;
    if (s.status === "finished" || s.completed) base += 5.5;
    base += Math.max(0, Math.min(1, Number(s.progress || 0))) * 1.5;
    if (s.rating_steps != null) base = satisfactionEvidence("rating", Number(s.rating_steps) / 2);
    applyMetaFeatures(features, m, base * decay(String(s.updated_at), 120), String(s.updated_at));
  }
  const behavioral = new Map<string, { value: number; date: string; explicit: boolean }>();
  for (const e of events.results) {
    const id = String(e.product_id),
      old = behavioral.get(id) || { value: 0, date: String(e.occurred_at), explicit: false };
    if (old.explicit) continue;
    const explicit = ["rating", "loved", "not_for_me", "recommend", "abandon"].includes(
      String(e.event_type),
    );
    const weight = satisfactionEvidence(
      String(e.event_type),
      e.value == null ? null : Number(e.value),
    );
    if (explicit) {
      old.value = 0;
      old.explicit = true;
    }
    old.value = Math.max(
      -8,
      Math.min(explicit ? 8 : 3, old.value + weight * decay(String(e.occurred_at), 45)),
    );
    behavioral.set(id, old);
  }
  for (const [id, evidence] of behavioral) {
    const m = meta.get(id);
    if (m) applyMetaFeatures(features, m, evidence.value, evidence.date);
  }
  // Explicit negative feedback must teach the profile, not merely suppress one SKU.
  for (const f of feedback.results) {
    const type = String(f.entity_type),
      id = String(f.entity_id),
      date = String(f.updated_at || now());
    if (type === "product") {
      const m = meta.get(id);
      // Product rejection hides this book; do not infer a dislike of every shared attribute.
      if (m) addFeature(features, "product", id, -4.5 * decay(date, 180), date);
    } else if (type === "author") addFeature(features, "author", id, -7 * decay(date, 240), date);
    else if (type === "series") addFeature(features, "series", id, -8 * decay(date, 240), date);
  }
  const rows = [...features.entries()]
    .map(([id, v]) => {
      const [type, ...rest] = id.split(":");
      return { type, key: rest.join(":"), ...v };
    })
    .filter((x) => Math.abs(x.score) >= 0.05)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, 350);
  const at = now(),
    model = await activeModel(db);
  const inserts = rows.map((r) =>
    db
      .prepare(
        "INSERT INTO recommendation_user_features(user_id,feature_type,feature_key,score,positive_events,negative_events,last_event_at,model_version,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .bind(userId, r.type, r.key, r.score, r.positive, r.negative, r.last, model.version, at),
  );
  for (let i = 0; i < inserts.length; i += 50) await db.batch(inserts.slice(i, i + 50));
  return { userId, features: rows.length, disabled: false };
}

/**
 * One load per request for work that writes (a feature rebuild): requests
 * that start it side by side share it instead of each rebuilding. Outside a
 * request (a long-lived binding) it simply runs.
 */
const requestOnce = new WeakMap<object, Map<string, Promise<unknown>>>();
function oncePerRequest<T>(db: CatalogDB, key: string, load: () => Promise<T>): Promise<T> {
  const shared = requestOnce.get(db);
  if (!shared) return load();
  const known = shared.get(key) as Promise<T> | undefined;
  if (known) return known;
  const started = load();
  shared.set(key, started);
  started.catch(() => shared.delete(key));
  return started;
}

function userFeatures(db: CatalogDB, userId: string | null): Promise<FeatureRow[]> {
  if (!userId) return Promise.resolve([] as FeatureRow[]);
  return oncePerRequest(db, `userFeatures:${userId}`, () => loadUserFeatures(db, userId));
}

async function loadUserFeatures(db: CatalogDB, userId: string) {
  const privacy = await recommendationPrivacy(db, userId);
  if (!privacy.personalizationEnabled || !privacy.activityPersonalizationEnabled) return [];
  let rows = await db
    .prepare(
      "SELECT feature_type,feature_key,score,updated_at FROM recommendation_user_features WHERE user_id=? ORDER BY ABS(score) DESC LIMIT 250",
    )
    .bind(userId)
    .all<any>();
  const newest = rows.results[0]?.updated_at;
  if (!rows.results.length || !newest || Date.now() - Date.parse(String(newest)) > FEATURE_TTL_MS) {
    await rebuildUserFeatures(db, userId);
    rows = await db
      .prepare(
        "SELECT feature_type,feature_key,score FROM recommendation_user_features WHERE user_id=? ORDER BY ABS(score) DESC LIMIT 250",
      )
      .bind(userId)
      .all<any>();
  }
  return rows.results.map((x) => ({
    feature_type: String(x.feature_type),
    feature_key: String(x.feature_key),
    score: Number(x.score || 0),
  }));
}

function affinityScore(meta: ItemMeta, features: FeatureRow[]) {
  const map = new Map(features.map((x) => [featureId(x.feature_type, x.feature_key), x.score]));
  let score = 0;
  for (const p of meta.taxonomyPaths) score += (map.get(featureId("taxonomy", p)) || 0) * 0.9;
  for (const a of meta.authorIds) score += (map.get(featureId("author", a)) || 0) * 1.15;
  for (const s of meta.seriesIds) score += (map.get(featureId("series", s)) || 0) * 1.25;
  if (meta.publisherId) score += (map.get(featureId("publisher", meta.publisherId)) || 0) * 0.4;
  for (const l of meta.languages) score += (map.get(featureId("language", l)) || 0) * 0.1;
  score += (map.get(featureId("format", meta.format)) || 0) * 0.08;
  score += (map.get(featureId("price", priceBucket(meta.priceMinor))) || 0) * 0.12;
  return score;
}
function contentSimilarity(a: ItemMeta, b: ItemMeta) {
  let score = 0;
  const sharedSeries = b.seriesIds.filter((x) => a.seriesIds.includes(x));
  if (sharedSeries.length) score += 18 * sharedSeries.length;
  const sharedAuthors = b.authorIds.filter((x) => a.authorIds.includes(x));
  if (sharedAuthors.length) score += 8 * sharedAuthors.length;
  const sharedTax = b.taxonomyPaths.filter((x) => a.taxonomyPaths.includes(x));
  score += sharedTax.reduce((s, p) => s + 2.5 + p.split("/").length * 0.8, 0);
  if (a.publisherId && a.publisherId === b.publisherId) score += 1.2;
  if (a.languages.some((x) => b.languages.includes(x))) score += 0.4;
  return score;
}

export type BookSignal = {
  shelved: number;
  finished: number;
  ratingCount: number;
  ratingBayes: number | null;
  neighbors: Array<[string, number, number]>;
};
const MIN_OPEN_LIBRARY_RATINGS = 20;
const MIN_OPEN_LIBRARY_SHELVED = 50;
const formatCount = (n: number) => Math.round(n).toLocaleString("en-US");
/** Say only what the quality evidence actually is. */
export function qualityReason(
  m: {
    productId: string;
    rating: number;
    reviewCount: number;
    popularity: number;
    releaseDate: string;
  },
  signal?: BookSignal,
): [string, string] {
  if (m.rating >= 4 && m.reviewCount >= MIN_RATED_REVIEWS)
    return ["highly-rated", "Highly rated by Cove readers"];
  if (signal && signal.ratingCount >= MIN_OPEN_LIBRARY_RATINGS && (signal.ratingBayes ?? 0) >= 4)
    return [
      "highly-rated",
      `Rated ${(signal.ratingBayes as number).toFixed(1)}/5 by ${formatCount(signal.ratingCount)} Open Library readers`,
    ];
  if (signal && signal.shelved >= MIN_OPEN_LIBRARY_SHELVED)
    return ["widely-read", `On ${formatCount(signal.shelved)} Open Library readers' shelves`];
  if (m.productId.startsWith("prd_gutenberg_") && m.popularity > 0)
    return ["widely-read", "Widely read on Project Gutenberg"];
  if (m.releaseDate && decay(m.releaseDate, 180) > 0.5) return ["new", "New to Cove"];
  return ["catalog", "From the Cove catalog"];
}
export type BookFacets = {
  y?: number | null;
  ys?: string;
  f?: string;
  m?: string[];
  s?: string[];
  l?: string;
};
type BookProfile = { neighbors: Array<[string, number]>; facets: BookFacets };
/** Offline book profiles (migration 0097); absent rows simply contribute nothing. */
async function bookProfiles(db: CatalogDB, ids: string[]) {
  return cachedByIds(db, "book-profiles", ids, async (missing) => {
    const out = new Map<string, BookProfile>();
    type Row = { product_id: string; neighbors_json: string; facets_json: string };
    const parts = chunk(missing, 80);
    const rows = await batchedAll<Row>(
      db,
      parts.map((part) =>
        db
          .prepare(
            `SELECT product_id,neighbors_json,facets_json FROM recommendation_book_profiles WHERE product_id IN (${part.map(() => "?").join(",")})`,
          )
          .bind(...part),
      ),
    ).catch(() => [] as Row[][]);
    {
      for (const r of rows.flat()) {
        let neighbors: unknown = [];
        try {
          neighbors = JSON.parse(String(r.neighbors_json ?? "[]"));
        } catch {
          neighbors = [];
        }
        out.set(String(r.product_id), {
          neighbors: Array.isArray(neighbors)
            ? (neighbors.filter(
                (n) => Array.isArray(n) && typeof n[0] === "string" && Number.isFinite(n[1]),
              ) as Array<[string, number]>)
            : [],
          facets: parseObject<BookFacets>(r.facets_json, {}),
        });
      }
    }
    return out;
  });
}
const MOOD_PHRASES: Record<string, string> = {
  menacing: "same sense of menace",
  tense: "same tension",
  romantic: "same romance",
  playful: "same playful tone",
  heroic: "same heroic sweep",
  melancholic: "same melancholy",
  brooding: "same brooding mood",
};
function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
// "Holmes, Sherlock" -> "Sherlock Holmes"; "Whaling" stays.
function readableTerm(term: string) {
  const parts = term.split(", ");
  const named =
    parts.length === 2 && parts[1].split(" ").length <= 2 && !/\b(and|of|in)\b/i.test(term);
  return named ? `${parts[1]} ${parts[0]}` : term;
}
/** Why two books are similar, from facets both actually share. Never invents
 * a theme: with nothing specific in common it says so plainly. */
export function profileReason(anchorTitle: string, a: BookFacets, b: BookFacets) {
  const parts: string[] = [];
  const theirs = new Set((b.s || []).map((t) => t.toLowerCase()));
  const shared = (a.s || []).filter((t) => theirs.has(t.toLowerCase())).slice(0, 2);
  if (shared.length) parts.push(`In common: ${shared.map(readableTerm).join(" and ")}`);
  const mood = (a.m || []).find((m) => (b.m || []).includes(m) && MOOD_PHRASES[m]);
  if (mood) parts.push(MOOD_PHRASES[mood]);
  const dated = (f: BookFacets) => f.y != null && (f.ys === "date" || f.ys === "summary");
  if (parts.length < 2 && dated(a) && dated(b) && Math.abs(Number(a.y) - Number(b.y)) <= 15)
    parts.push(`also from the ${Math.floor(Number(b.y) / 10) * 10}s`);
  if (!parts.length) return `Similar story and themes to ${anchorTitle}`;
  const text = parts.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** Open Library signals (migration 0098); absent rows simply contribute nothing. */
async function bookSignals(db: CatalogDB, ids: string[]) {
  return cachedByIds(db, "book-signals", ids, async (missing) => {
    const out = new Map<string, BookSignal>();
    type Row = {
      product_id: string;
      shelved: number;
      finished: number;
      rating_count: number;
      rating_bayes: number | null;
      neighbors_json: string;
    };
    const parts = chunk(missing, 80);
    const rows = await batchedAll<Row>(
      db,
      parts.map((part) =>
        db
          .prepare(
            `SELECT product_id,shelved,finished,rating_count,rating_bayes,neighbors_json FROM recommendation_book_signals WHERE product_id IN (${part.map(() => "?").join(",")})`,
          )
          .bind(...part),
      ),
    ).catch(() => [] as Row[][]);
    {
      for (const r of rows.flat()) {
        let neighbors: unknown = [];
        try {
          neighbors = JSON.parse(String(r.neighbors_json ?? "[]"));
        } catch {
          neighbors = [];
        }
        out.set(String(r.product_id), {
          shelved: Number(r.shelved || 0),
          finished: Number(r.finished || 0),
          ratingCount: Number(r.rating_count || 0),
          ratingBayes: r.rating_bayes == null ? null : Number(r.rating_bayes),
          neighbors: Array.isArray(neighbors)
            ? (neighbors.filter(
                (n) => Array.isArray(n) && typeof n[0] === "string" && Number.isFinite(n[1]),
              ) as Array<[string, number, number]>)
            : [],
        });
      }
    }
    return out;
  });
}
/** Books Open Library readers shelve most (indexed; a few dozen rows read). */
async function widelyShelvedIds(db: CatalogDB, limit: number) {
  const rows = await db
    .prepare(
      "SELECT product_id FROM recommendation_book_signals WHERE shelved>0 ORDER BY shelved DESC LIMIT ?",
    )
    .bind(limit)
    .all<{ product_id: string }>()
    .catch(() => ({ results: [] as { product_id: string }[] }));
  return rows.results.map((r) => String(r.product_id));
}
/** Readership and smoothed rating from Open Library, on the quality scale. */
export function openLibraryQuality(signal?: BookSignal) {
  if (!signal) return 0;
  const shelved = Math.log1p(Math.max(0, signal.shelved)) * 0.12;
  const rated =
    signal.ratingBayes != null && signal.ratingCount > 0
      ? Math.max(-0.4, Math.min(0.8, (signal.ratingBayes - 3.6) * 0.8))
      : 0;
  return shelved + rated;
}
/** Scales Open Library co-listing (about 0-1) into candidate scores. */
const CO_LIST_WEIGHT = 26;
/** Scales profile similarity (about 0-1) into the engine's candidate scores. */
const PROFILE_WEIGHT = 30;
async function ownedSet(db: CatalogDB, userId: string | null): Promise<Set<string>> {
  if (!userId) return new Set<string>();
  const r = await db
    // Books in the library, being read or finished: never recommend them back.
    .prepare(
      "SELECT product_id FROM reading_states WHERE user_id=? AND (in_library=1 OR status IN ('reading','finished') OR progress>=0.05)",
    )
    .bind(userId)
    .all<any>();
  return new Set<string>(r.results.map((x: any) => String(x.product_id)));
}
async function hiddenSet(db: CatalogDB, userId: string | null) {
  if (!userId)
    return { products: new Set<string>(), authors: new Set<string>(), series: new Set<string>() };
  const r = await db
    .prepare(
      "SELECT entity_type,entity_id FROM recommendation_feedback WHERE user_id=? AND action IN ('not_interested','hide')",
    )
    .bind(userId)
    .all<any>();
  return {
    products: new Set(
      r.results.filter((x) => x.entity_type === "product").map((x) => String(x.entity_id)),
    ),
    authors: new Set(
      r.results.filter((x) => x.entity_type === "author").map((x) => String(x.entity_id)),
    ),
    series: new Set(
      r.results.filter((x) => x.entity_type === "series").map((x) => String(x.entity_id)),
    ),
  };
}

async function collaborativeScores(
  db: CatalogDB,
  userId: string | null,
  seedIds: string[],
  limit = 120,
) {
  if (!seedIds.length) return new Map<string, number>();
  const seeds = seedIds.slice(0, 20),
    ph = seeds.map(() => "?").join(",");
  const exclude = userId ? " AND a.user_id<>?" : "";
  const bindings = userId ? [...seeds, userId, limit] : [...seeds, limit];
  const rows = await db
    .prepare(
      `SELECT b.product_id,COUNT(DISTINCT b.user_id) score FROM reading_states a JOIN reading_states b ON b.user_id=a.user_id AND b.product_id<>a.product_id
    LEFT JOIN recommendation_privacy rp ON rp.user_id=a.user_id
    JOIN products p ON p.id=b.product_id
    LEFT JOIN reviews ra ON ra.user_id=a.user_id AND ra.book_id=a.external_book_id
    LEFT JOIN reviews rb ON rb.user_id=b.user_id AND rb.book_id=b.external_book_id
    WHERE a.product_id IN (${ph}) AND a.in_library=1 AND b.in_library=1 AND (a.status='finished' OR a.progress>=0.5) AND (b.status='finished' OR b.progress>=0.5) AND (ra.rating_steps IS NULL OR ra.rating_steps>=8) AND (rb.rating_steps IS NULL OR rb.rating_steps>=8) AND p.storefront_status='active' AND COALESCE(rp.activity_personalization_enabled,1)=1${exclude}
    GROUP BY b.product_id HAVING score>=${MIN_CO_READERS} ORDER BY score DESC LIMIT ?`,
    )
    .bind(...bindings)
    .all<any>();
  return new Map<string, number>(
    rows.results.map((x) => [String(x.product_id), Number(x.score || 0)]),
  );
}

async function seedProducts(db: CatalogDB, userId: string | null) {
  if (!userId) return [] as string[];
  const r = await db
    .prepare(
      `SELECT product_id FROM reading_states WHERE user_id=? AND updated_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=reading_states.user_id),'') AND (status IN ('reading','finished') OR progress>0.1) ORDER BY CASE status WHEN 'reading' THEN 0 ELSE 1 END,updated_at DESC LIMIT 20`,
    )
    .bind(userId)
    .all<any>();
  return r.results.map((x) => String(x.product_id));
}

function mergeCandidate(
  map: Map<string, Candidate>,
  id: string,
  score: number,
  source: string,
  reasonCode: string,
  reasonText: string,
) {
  if (!id || !Number.isFinite(score)) return;
  const old = map.get(id) || {
    productId: id,
    score: 0,
    sources: new Set<string>(),
    sourceScores: new Map<string, number>(),
    reasonCode,
    reasonText,
    reasonScore: -Infinity,
  };
  old.score += score;
  old.sources.add(source);
  const sourceScores = old.sourceScores || (old.sourceScores = new Map<string, number>());
  sourceScores.set(source, (sourceScores.get(source) || 0) + score);
  if (score > (old.reasonScore ?? -Infinity)) {
    old.reasonCode = reasonCode;
    old.reasonText = reasonText;
    old.reasonScore = score;
  }
  map.set(id, old);
}

async function externalCandidates(
  env: RecommendationEnv,
  model: ModelRuntime,
  opts: {
    surface: string;
    features: FeatureRow[];
    seedIds: string[];
    anchorProductId?: string | null;
    territory: string;
  },
) {
  if (!env.FORE_RECOMMENDER_URL || !env.FORE_RECOMMENDER_API_KEY)
    return { scores: new Map<string, number>(), status: "disabled" as const, reason: "" };
  const timeout = Math.max(150, Math.min(2500, Number(env.FORE_RECOMMENDER_TIMEOUT_MS || 700)));
  try {
    const response = await fetch(
      String(env.FORE_RECOMMENDER_URL).replace(/\/+$/, "") + "/candidates",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.FORE_RECOMMENDER_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.FORE_RECOMMENDER_MODEL || model.key,
          modelVersion: model.version,
          surface: opts.surface,
          territory: opts.territory,
          anchorProductId: opts.anchorProductId || null,
          seedProductIds: opts.seedIds.slice(0, 30),
          userFeatures: opts.features.slice(0, 160),
          limit: 200,
        }),
        signal: AbortSignal.timeout(timeout),
      },
    );
    if (response.status === 404)
      return {
        scores: new Map<string, number>(),
        status: "unsupported" as const,
        reason: "candidate endpoint unavailable",
      };
    if (!response.ok)
      return {
        scores: new Map<string, number>(),
        status: "failed" as const,
        reason: `candidate service ${response.status}`,
      };
    const payload = (await response.json()) as any;
    if (!Array.isArray(payload?.candidates))
      return {
        scores: new Map<string, number>(),
        status: "failed" as const,
        reason: "invalid candidate payload",
      };
    const scores = new Map<string, number>();
    for (const row of payload.candidates.slice(0, 300)) {
      const id = String(row?.id || "");
      const score = Number(row?.score);
      if (id && Number.isFinite(score)) scores.set(id, score);
    }
    return { scores, status: "external" as const, reason: "" };
  } catch (error) {
    return {
      scores: new Map<string, number>(),
      status: "failed" as const,
      reason: error instanceof Error ? error.message.slice(0, 160) : "candidate service failed",
    };
  }
}

function normalizedExternalScores(values: Map<string, number>) {
  const entries = [...values]
    .filter(([, score]: [string, number]) => Number.isFinite(score))
    .sort((a, b) => b[1] - a[1]);
  const out = new Map<string, number>();
  const n = Math.max(1, entries.length - 1);
  entries.forEach(([id], index) => out.set(id, 20 * (1 - index / n)));
  return out;
}

async function externalRank(
  env: RecommendationEnv,
  model: ModelRuntime,
  surface: string,
  features: FeatureRow[],
  candidates: Candidate[],
  metas: Map<string, ItemMeta>,
) {
  if (!env.FORE_RECOMMENDER_URL || !env.FORE_RECOMMENDER_API_KEY)
    return { scores: null as Map<string, number> | null, status: "disabled", reason: "" };
  const timeout = Math.max(150, Math.min(2500, Number(env.FORE_RECOMMENDER_TIMEOUT_MS || 700)));
  try {
    const response = await fetch(String(env.FORE_RECOMMENDER_URL).replace(/\/+$/, "") + "/rank", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.FORE_RECOMMENDER_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.FORE_RECOMMENDER_MODEL || model.key,
        modelVersion: model.version,
        surface,
        userFeatures: features.slice(0, 160),
        candidates: candidates
          .slice(0, 350)
          .map((c) => ({ id: c.productId, baseScore: c.score, features: metas.get(c.productId) })),
      }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok)
      return { scores: null, status: "failed", reason: `rank service ${response.status}` };
    const payload = (await response.json()) as any;
    if (!Array.isArray(payload?.scores))
      return { scores: null, status: "failed", reason: "invalid rank payload" };
    const raw = new Map<string, number>(
      payload.scores
        .map((x: any) => [String(x.id), Number(x.score)] as [string, number])
        .filter(([, score]: [string, number]) => Number.isFinite(score)),
    );
    return { scores: normalizedExternalScores(raw), status: "external", reason: "" };
  } catch (error) {
    return {
      scores: null,
      status: "failed",
      reason: error instanceof Error ? error.message.slice(0, 160) : "rank service failed",
    };
  }
}

type RankingControls = {
  explorationRate?: number;
  diversityStrength?: number;
  sourceWeights?: Record<string, number>;
};
/** A book with unknown language, or no scope, always passes. */
export function readableInScope(languages: string[], scope: string[]) {
  if (!languages.length || !scope.length) return true;
  const wanted = new Set(scope.map((l) => l.toLowerCase()));
  return languages.some((l) => wanted.has(l.toLowerCase()));
}
/** Separate ebooks of one book (e.g. two Gutenberg "Sense and Sensibility"):
 * same core title and first author. Volumes and subtitles stay distinct only
 * when the core title differs. */
export function sameBookKey(m?: { title: string; authorNames: string[] } | null) {
  if (!m) return "";
  const title = m.title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[:;([]| -- /)[0]
    .replace(/^(the|a|an)\s+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const author = (m.authorNames[0] || "").toLowerCase().split(",")[0].trim();
  return `${title}|${author}`;
}
function diversitySelect(
  candidates: Candidate[],
  limit: number,
  seed: string,
  controls: RankingControls = {},
) {
  const chosen: Candidate[] = [],
    authorCount = new Map<string, number>(),
    seriesCount = new Map<string, number>(),
    rootCount = new Map<string, number>();
  const remaining = [...candidates],
    diversity = Math.max(0, Math.min(3, Number(controls.diversityStrength ?? 1))),
    exploration = Math.max(0, Math.min(0.5, Number(controls.explorationRate ?? 0.08)));
  while (chosen.length < limit && remaining.length) {
    let bestIndex = 0,
      best = -Infinity;
    const explore =
      chosen.length === Math.min(3, Math.max(0, limit - 1)) &&
      remaining.length > 8 &&
      hash32(`${seed}:explore`) % 10000 < exploration * 10000;
    if (explore)
      bestIndex = 5 + (hash32(`${seed}:explore-item`) % Math.min(20, remaining.length - 5));
    if (!explore)
      for (let i = 0; i < remaining.length; i++) {
        const c = remaining[i],
          m = c.meta;
        if (!m) continue;
        let penalty = 0;
        for (const a of m.authorIds) penalty += (authorCount.get(a) || 0) * 1.9;
        for (const s of m.seriesIds) penalty += (seriesCount.get(s) || 0) * 2.4;
        for (const r of rootTaxonomy(m.taxonomyPaths)) penalty += (rootCount.get(r) || 0) * 0.45;
        const jitter = (hash32(`${seed}:${c.productId}`) % 1000) / 100000;
        const overlap = Math.max(
          0,
          ...chosen.map((p) => {
            const a = new Set((p.literaryFeatures || []).map((f) => `${f.dimension}:${f.feature}`));
            const b = c.literaryFeatures || [];
            return b.length
              ? b.filter((f) => a.has(`${f.dimension}:${f.feature}`)).length /
                  Math.max(a.size, b.length)
              : 0;
          }),
        );
        const value = c.score - (penalty + overlap * 2) * diversity + jitter;
        if (value > best) {
          best = value;
          bestIndex = i;
        }
      }
    const [pick] = remaining.splice(bestIndex, 1);
    if (!pick?.meta) continue;
    // Logged so outcomes on exploration picks can be weighted by their known
    // selection chance, instead of re-learning the ranker's own past choices.
    if (explore) pick.sources = new Set([...pick.sources, "exploration"]);
    if (
      chosen.some(
        (c) =>
          c.meta?.workId === pick.meta?.workId || sameBookKey(c.meta) === sameBookKey(pick.meta),
      )
    )
      continue;
    chosen.push(pick);
    for (const a of pick.meta.authorIds) authorCount.set(a, (authorCount.get(a) || 0) + 1);
    for (const s of pick.meta.seriesIds) seriesCount.set(s, (seriesCount.get(s) || 0) + 1);
    for (const r of rootTaxonomy(pick.meta.taxonomyPaths))
      rootCount.set(r, (rootCount.get(r) || 0) + 1);
  }
  return chosen;
}
function applyRankingControls(candidates: Candidate[], controls: RankingControls = {}) {
  const weights = controls.sourceWeights || {};
  return candidates
    .map((candidate) => {
      const sourceScores = candidate.sourceScores || new Map<string, number>();
      const hasConfigured = [...candidate.sources].some((source) =>
        Number.isFinite(Number(weights[source])),
      );
      let score = candidate.score;
      if (hasConfigured && sourceScores.size) {
        score = 0;
        for (const [source, value] of sourceScores) {
          const weight = Number.isFinite(Number(weights[source]))
            ? Math.max(0, Math.min(5, Number(weights[source])))
            : 1;
          score += value * weight;
        }
      }
      return {
        ...candidate,
        sources: new Set(candidate.sources),
        sourceScores: new Map(sourceScores),
        score,
      };
    })
    .sort((a, b) => b.score - a.score);
}

async function candidatePool(
  env: RecommendationEnv,
  opts: {
    userId: string | null;
    territory: string;
    anchorProductId?: string | null;
    mode: string;
    includeOwned?: boolean;
    model?: ModelRuntime;
    intent?: TasteControls;
  },
) {
  const started = Date.now(),
    db = env.DB,
    model = opts.model || (await activeModel(db)),
    privacy = await recommendationPrivacy(db, opts.userId),
    personalizationUserId = opts.userId && privacy.personalizationEnabled ? opts.userId : null;
  const generators = modelStringArray(model, "candidateGenerators"),
    enabled = (name: string) => !generators.length || generators.includes(name);
  const anchorId = opts.anchorProductId || null,
    seeds = await seedProducts(
      db,
      privacy.activityPersonalizationEnabled ? personalizationUserId : null,
    ),
    features = await userFeatures(db, personalizationUserId);
  const controls = opts.intent || (await loadTasteControls(db, personalizationUserId));
  const taste = await buildLiteraryTaste(
    db,
    privacy.activityPersonalizationEnabled ? personalizationUserId : null,
  );
  const anchorFeatures = anchorId
    ? (await loadDiscoveryFeatures(db, [anchorId])).get(anchorId) || []
    : [];
  const learnedTerms = [...taste.entries()]
    .filter(([, v]) => v.long > 0)
    .sort((a, b) => b[1].long - a[1].long)
    .slice(0, 6)
    .map(([key]) => {
      const [dimension, ...parts] = key.split(":");
      return { dimension, feature: parts.join(":"), confidence: 1 };
    });
  const explicitTerms = controls.likes.flatMap((feature) =>
    discoveryDimensions.map((dimension) => ({ feature, dimension, confidence: 1 })),
  );
  // The candidate sources below are independent, so they start together and
  // their reads share round trips (withRequestReads merges reads issued
  // together). Results are still applied in the original order.
  const seedList = anchorId ? [] : seeds.slice(0, 3);
  const [literaryIds, fallbackIds, shelvedIds, collab, neighborRows, anchorProfiles, fromSignals] =
    await Promise.all([
      retrieveLiteraryCandidates(
        db,
        [...explicitTerms, ...anchorFeatures, ...learnedTerms],
        opts.territory,
      ),
      activeCandidateIds(
        db,
        opts.territory,
        Math.min(MAX_CANDIDATES, Math.max(100, Number(model.config.maxCandidates || 450))),
      ),
      anchorId ? Promise.resolve([] as string[]) : widelyShelvedIds(db, 60),
      enabled("collaborative") && (!opts.userId || privacy.activityPersonalizationEnabled)
        ? collaborativeScores(db, personalizationUserId, anchorId ? [anchorId] : seeds)
        : Promise.resolve(new Map<string, number>()),
      anchorId && enabled("content")
        ? db
            .prepare(
              "SELECT neighbor_product_id,strategy,score FROM recommendation_item_neighbors WHERE product_id=? AND strategy IN ('content','co-read') ORDER BY score DESC LIMIT 220",
            )
            .bind(anchorId)
            .all<any>()
            .then((r) => r.results)
        : Promise.resolve(null),
      bookProfiles(db, anchorId ? [anchorId] : seedList),
      enabled("collaborative")
        ? bookSignals(db, anchorId ? [anchorId] : seedList)
        : Promise.resolve(null),
    ]);
  const ids = [...new Set([...literaryIds, ...fallbackIds, ...shelvedIds])].slice(0, 450);
  if (anchorId && !ids.includes(anchorId)) ids.unshift(anchorId);
  for (const id of collab.keys()) if (!ids.includes(id)) ids.push(id);
  const neighborScores = new Map<string, number>(),
    coReadNeighborScores = new Map<string, number>();
  if (neighborRows) {
    for (const row of neighborRows) {
      const id = String(row.neighbor_product_id),
        score = Number(row.score || 0);
      if (String(row.strategy) === "co-read") coReadNeighborScores.set(id, score);
      else neighborScores.set(id, score);
      if (!ids.includes(id)) ids.push(id);
    }
  }
  // Book profiles: similar books for the anchor, and for the reader's recent books.
  const profileScores = new Map<string, { score: number; from: string }>();
  for (const [from, profile] of anchorProfiles) {
    const discount = anchorId ? 1 : 0.8 - seedList.indexOf(from) * 0.15;
    for (const [id, score] of profile.neighbors) {
      const value = score * PROFILE_WEIGHT * discount;
      if ((profileScores.get(id)?.score ?? -Infinity) < value)
        profileScores.set(id, { score: value, from });
      if (!ids.includes(id)) ids.push(id);
    }
  }
  // Open Library co-listing: books the same people put on their lists.
  const coListScores = new Map<string, { score: number; from: string; accounts: number }>();
  if (fromSignals) {
    for (const [from, signal] of fromSignals) {
      const discount = anchorId ? 1 : 0.8 - seedList.indexOf(from) * 0.15;
      for (const [id, score, accounts] of signal.neighbors) {
        const value = score * CO_LIST_WEIGHT * discount;
        if ((coListScores.get(id)?.score ?? -Infinity) < value)
          coListScores.set(id, { score: value, from, accounts: Number(accounts) || 0 });
        if (!ids.includes(id)) ids.push(id);
      }
    }
  }
  // Titles of the reader's own books, for "Because you read"; never candidates.
  const seedMetas = seedList.length ? await productMeta(db, seedList) : new Map<string, ItemMeta>();
  const externalCandidate = await externalCandidates(env, model, {
    surface: opts.mode,
    features,
    seedIds: anchorId ? [anchorId, ...seeds] : seeds,
    anchorProductId: anchorId,
    territory: opts.territory,
  });
  for (const id of externalCandidate.scores.keys())
    if (!ids.includes(id) && ids.length < MAX_CANDIDATES) ids.push(id);
  // Everything known about the candidates, read together.
  const [literaryFeatures, signals, metas, owned, hidden, profileFacets] = await Promise.all([
    loadDiscoveryFeatures(db, ids),
    bookSignals(db, ids),
    productMeta(db, ids),
    ownedSet(db, personalizationUserId),
    hiddenSet(db, opts.userId),
    bookProfiles(db, [...profileScores.keys()]),
  ]);
  const anchor = anchorId ? metas.get(anchorId) : undefined,
    map = new Map<string, Candidate>();
  // Readers see books in the language of the book they're looking at (or of
  // their recent reading), so translations don't crowd out the original.
  // An explicit language choice in taste controls takes precedence.
  const anchorKey = anchor ? sameBookKey(anchor) : "";
  // Other editions of books the reader has, is reading or finished.
  const ownedKeys = opts.includeOwned
    ? new Set<string>()
    : new Set([...(await productMeta(db, [...owned].slice(0, 300))).values()].map(sameBookKey));
  const languageScope = controls.languages.length
    ? []
    : anchor
      ? anchor.languages
      : [...new Set([...seedMetas.values()].flatMap((x) => x.languages))];
  for (const [id, m] of metas) {
    if (
      id === anchorId ||
      hidden.products.has(id) ||
      m.authorIds.some((x) => hidden.authors.has(x)) ||
      m.seriesIds.some((x) => hidden.series.has(x))
    )
      continue;
    if (!opts.includeOwned && owned.has(id)) continue;
    // Another edition of the book being viewed is not a recommendation.
    if (anchorKey && sameBookKey(m) === anchorKey) continue;
    if (ownedKeys.size && ownedKeys.has(sameBookKey(m))) continue;
    if (!readableInScope(m.languages, languageScope)) continue;
    const lf = literaryFeatures.get(id) || [];
    if (
      controls.maxMinutes !== null &&
      (m.readingMinutesMax === null || m.readingMinutesMax > controls.maxMinutes)
    )
      continue;
    if (
      controls.languages.length &&
      !m.languages.some((l) =>
        controls.languages.some((wanted) => l.toLowerCase() === wanted.toLowerCase()),
      )
    )
      continue;
    if (lf.some((f) => controls.dislikes.some((t) => featureMatchesTag(f, t)))) continue;
    const literary = literaryCompatibility(lf, taste, controls);
    if (literary.score !== 0)
      mergeCandidate(
        map,
        id,
        literary.score,
        "literary-taste",
        "literary-taste",
        literary.matches.length
          ? `Matches your interest in ${literary.matches.join(", ")}`
          : "Literary taste compatibility",
      );
    const shared = lf.filter((f) =>
      anchorFeatures.some((a) => a.dimension === f.dimension && a.feature === f.feature),
    );
    if (shared.length)
      mergeCandidate(
        map,
        id,
        Math.min(
          12,
          shared.reduce((v, f) => v + f.confidence * 2, 0),
        ),
        "literary-neighbor",
        "literary-similar",
        `Shares ${[...new Set(shared.map((f) => f.feature))].slice(0, 3).join(", ")} with this book`,
      );
    const affinity = features.length ? Math.max(-6, Math.min(6, affinityScore(m, features))) : 0;
    const recency = m.releaseDate ? decay(m.releaseDate, 180) : 0;
    const quality =
      Math.log1p(Math.max(0, m.popularity)) * 0.09 +
      Math.log1p(Math.max(0, m.trend)) * 0.35 +
      (m.rating >= 4 ? Math.min(2, m.rating - 3.5) * 0.6 : 0) +
      recency * 0.65 +
      openLibraryQuality(signals.get(id));
    if (enabled("trending") || enabled("quality"))
      mergeCandidate(map, id, quality, "quality", ...qualityReason(m, signals.get(id)));
    if (enabled("affinity") && Math.abs(affinity) > 0.05)
      mergeCandidate(
        map,
        id,
        affinity,
        "affinity",
        "taste",
        affinity > 0
          ? "Matches your reading tastes"
          : "Lower compatibility with your reading tastes",
      );
    if (anchor && enabled("content")) {
      // Shared catalog categories are a weak signal once a profile exists.
      const sim = contentSimilarity(anchor, m) * (anchorProfiles.size ? 0.5 : 1);
      if (sim > 0) mergeCandidate(map, id, sim, "content", "similar", `Similar to ${anchor.title}`);
    }
    const profiled = profileScores.get(id);
    if (profiled && enabled("content")) {
      const fromMeta = metas.get(profiled.from) || seedMetas.get(profiled.from);
      const fromFacets = anchorProfiles.get(profiled.from)?.facets || {};
      const reason = profileReason(
        fromMeta?.title || "this book",
        fromFacets,
        profileFacets.get(id)?.facets || {},
      );
      mergeCandidate(
        map,
        id,
        profiled.score,
        anchorId ? "profile-neighbor" : "profile-seed",
        anchorId ? "similar" : "because-read",
        anchorId || !fromMeta
          ? reason
          : `Because you read ${fromMeta.title}: ${lowerFirst(reason)}`,
      );
    }
    const coListed = coListScores.get(id);
    if (coListed) {
      const fromTitle = (metas.get(coListed.from) || seedMetas.get(coListed.from))?.title;
      mergeCandidate(
        map,
        id,
        coListed.score,
        "co-listed",
        anchorId ? "readers-also" : "because-read",
        anchorId || !fromTitle
          ? `Often on the same reading lists as ${fromTitle || "this book"} (Open Library readers)`
          : `Because you read ${fromTitle}: often on the same reading lists`,
      );
    }
    const precomputed = neighborScores.get(id) || 0;
    if (precomputed > 0)
      mergeCandidate(
        map,
        id,
        precomputed * 0.9,
        "item-neighbor",
        "similar",
        `Similar to ${anchor?.title || "this book"}`,
      );
    const coRead = coReadNeighborScores.get(id) || 0;
    if (coRead > 0)
      mergeCandidate(
        map,
        id,
        coRead,
        "collaborative-item",
        "also-enjoyed",
        "Readers of this book also read this",
      );
    const co = collab.get(id) || 0;
    if (co > 0)
      mergeCandidate(
        map,
        id,
        Math.log1p(co) * 5,
        "collaborative",
        "also-enjoyed",
        "Readers with overlapping reading histories also read this",
      );
  }
  const extCandidates = normalizedExternalScores(externalCandidate.scores);
  for (const [id, score] of extCandidates) {
    if (metas.has(id))
      mergeCandidate(
        map,
        id,
        score * 0.7,
        "external-candidate",
        "modeled-match",
        "Recommended by Cove's retrieval model",
      );
  }
  const localCandidates = [...map.values()];
  const external = await externalRank(env, model, opts.mode, features, localCandidates, metas);
  if (external.scores)
    for (const [id, score] of external.scores) {
      const c = map.get(id);
      if (c) {
        c.score = c.score * 0.45 + score * 0.55;
        c.sources.add("external-ranker");
        (c.sourceScores || (c.sourceScores = new Map<string, number>())).set(
          "external-ranker",
          score * 0.55,
        );
      }
    }
  const learnedRanker = discoveryRankerSchema.safeParse(model.config.discoveryRanker);
  for (const c of map.values()) {
    const lf = literaryFeatures.get(c.productId) || [];
    const evidence = literaryCompatibility(lf, taste, controls);
    c.rankFeatures = rankFeatures(c.sourceScores || new Map(), evidence.confidence);
    if (learnedRanker.success) {
      const predicted = satisfactionPrediction(learnedRanker.data, c.rankFeatures);
      c.score = predicted * 20;
      c.sources.add("satisfaction-ranker");
      c.sourceScores = new Map([["satisfaction-ranker", c.score]]);
    }
    c.meta = metas.get(c.productId);
    c.literaryFeatures = literaryFeatures.get(c.productId);
  }
  const scorerMode =
    external.status === "external"
      ? "external-rank"
      : externalCandidate.status === "external"
        ? "external-candidates"
        : "local";
  const fallbackReason = [
    externalCandidate.status === "failed" ? externalCandidate.reason : "",
    external.status === "failed" ? external.reason : "",
  ]
    .filter(Boolean)
    .join("; ");
  const candidateCounts: Record<string, number> = {};
  for (const c of map.values())
    for (const source of c.sources) candidateCounts[source] = (candidateCounts[source] || 0) + 1;
  return {
    candidates: [...map.values()]
      .filter((c) => {
        const m = metas.get(c.productId);
        return (
          !!m &&
          !hidden.products.has(c.productId) &&
          !m.authorIds.some((id) => hidden.authors.has(id)) &&
          !m.seriesIds.some((id) => hidden.series.has(id)) &&
          (opts.includeOwned || !owned.has(c.productId)) &&
          (controls.maxMinutes === null ||
            (m.readingMinutesMax !== null && m.readingMinutesMax <= controls.maxMinutes)) &&
          !(literaryFeatures.get(c.productId) || []).some((f) =>
            controls.dislikes.some((t) => featureMatchesTag(f, t)),
          ) &&
          (!controls.languages.length || m.languages.some((l) => controls.languages.includes(l)))
        );
      })
      .sort((a, b) => b.score - a.score),
    metas,
    features,
    personalized: features.length > 0 || taste.size > 0 || controls.likes.length > 0,
    model,
    telemetry: {
      candidateCount: map.size,
      candidateCounts,
      scorerMode,
      fallbackReason,
      latencyMs: Date.now() - started,
    },
  };
}

async function activeRecommendationExperiment(db: CatalogDB, surface: string, identity: string) {
  // All live experiments in one (request-memoized) read; rails differ only by surface.
  const live = await db
    .prepare(
      `SELECT * FROM recommendation_experiments WHERE status='published' AND (starts_at IS NULL OR starts_at<=datetime('now')) AND (ends_at IS NULL OR ends_at>datetime('now')) ORDER BY updated_at DESC LIMIT 200`,
    )
    .all<Record<string, unknown> & { surface: string }>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- same row shape as before
  const row = live.results.find((x) => String(x.surface) === surface) as any;
  if (!row) return null;
  let parsed: any[];
  try {
    parsed = JSON.parse(String(row.variants_json || "[]"));
  } catch {
    parsed = [];
  }
  const valid = parsed.filter((x) => x && x.key && Number(x.weight) > 0),
    total = valid.reduce((n, x) => n + Number(x.weight), 0);
  if (!total) return null;
  let bucket = hash32(`${identity}:${row.experiment_key}`) % total,
    chosen = valid[0];
  for (const v of valid) {
    if (bucket < Number(v.weight)) {
      chosen = v;
      break;
    }
    bucket -= Number(v.weight);
  }
  const config =
    chosen?.config && typeof chosen.config === "object" && !Array.isArray(chosen.config)
      ? chosen.config
      : {};
  return {
    id: String(row.id),
    key: String(row.experiment_key),
    variant: String(chosen.key),
    config: {
      explorationRate: Number.isFinite(Number(config.explorationRate))
        ? Number(config.explorationRate)
        : undefined,
      diversityStrength: Number.isFinite(Number(config.diversityStrength))
        ? Number(config.diversityStrength)
        : undefined,
      sourceWeights:
        config.sourceWeights &&
        typeof config.sourceWeights === "object" &&
        !Array.isArray(config.sourceWeights)
          ? config.sourceWeights
          : undefined,
    } as RankingControls,
  };
}

async function requestRecord(
  db: CatalogDB,
  opts: {
    userId: string | null;
    visitorId: string;
    surface: string;
    anchorProductId?: string | null;
    territory: string;
    personalized: boolean;
    context?: Record<string, unknown>;
    experiment?: Awaited<ReturnType<typeof activeRecommendationExperiment>>;
    model: ModelRuntime;
    telemetry?: {
      candidateCount: number;
      candidateCounts?: Record<string, number>;
      latencyMs: number;
      scorerMode: string;
      fallbackReason: string;
    };
  },
  candidates: Candidate[],
) {
  const id = crypto.randomUUID(),
    at = now(),
    privacy = opts.userId ? await recommendationPrivacy(db, opts.userId) : null;
  const consentMode = !opts.userId
    ? "anonymous"
    : privacy?.personalizationEnabled
      ? "personalized"
      : "contextual";
  const experiment =
    opts.experiment === undefined
      ? await activeRecommendationExperiment(db, opts.surface, opts.userId || opts.visitorId || id)
      : opts.experiment;
  const telemetry = opts.telemetry || {
    candidateCount: candidates.length,
    latencyMs: 0,
    scorerMode: "local",
    fallbackReason: "",
  };
  const statements = [
    db
      .prepare(
        "INSERT INTO recommendation_requests(id,user_id,visitor_id,surface,anchor_product_id,model_key,model_version,experiment_id,experiment_variant,algorithm,consent_mode,territory_code,context_json,candidate_count,latency_ms,scorer_mode,fallback_reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id,
        opts.userId,
        opts.visitorId || null,
        opts.surface,
        opts.anchorProductId || null,
        opts.model.key,
        opts.model.version,
        experiment?.id || null,
        experiment?.variant || null,
        opts.model.algorithm,
        consentMode,
        opts.territory,
        JSON.stringify({
          ...opts.context,
          experimentKey: experiment?.key || null,
          candidateSources: telemetry.candidateCounts || {},
        }),
        telemetry.candidateCount,
        telemetry.latencyMs,
        telemetry.scorerMode,
        telemetry.fallbackReason,
        at,
      ),
    ...candidates.map((c, i) =>
      db
        .prepare(
          "INSERT INTO recommendation_impressions(request_id,product_id,position,score,reason_code,reason_text,candidate_sources_json,feature_snapshot_json) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          c.productId,
          i + 1,
          c.score,
          c.reasonCode,
          c.reasonText,
          JSON.stringify([...c.sources]),
          JSON.stringify(c.rankFeatures || []),
        ),
    ),
  ];
  // One transactional round trip for the request and all its impressions,
  // or, on a page that logs several rails, one write for the whole page.
  const deferred = deferredRequestLogs.get(db);
  if (deferred) deferred.push(statements);
  else await db.batch(statements);
  return id;
}

/**
 * A page with several rails logs each rail's request and impressions. Writing
 * them as each rail is built costs one round trip per rail; the page instead
 * collects them and writes once at the end (flushRequestLogs). A rail's
 * request and impressions always stay in the same batch.
 */
const deferredRequestLogs = new WeakMap<object, MemoStatement[][]>();
const LOG_BATCH = 90;
function deferRequestLogs(db: CatalogDB) {
  deferredRequestLogs.set(db, []);
}
async function flushRequestLogs(db: CatalogDB) {
  const groups = deferredRequestLogs.get(db) || [];
  deferredRequestLogs.delete(db);
  let batch: MemoStatement[] = [];
  for (const group of groups) {
    if (batch.length && batch.length + group.length > LOG_BATCH) {
      await db.batch(batch);
      batch = [];
    }
    batch.push(...group);
  }
  if (batch.length) await db.batch(batch);
}

async function eligibleRecommendationIds(
  db: CatalogDB,
  ids: string[],
  territory: string,
  userId: string | null,
) {
  if (!ids.length) return new Set<string>();
  // Current rights and series order for every chunk in one round trip (read
  // now, never cached).
  const parts = chunk(uniq(ids), 80);
  const results = await batchedAll<{ id?: string; edition_id?: string }>(db, [
    ...parts.map((part) =>
      db
        .prepare(
          `SELECT p.id FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id IN (${part.map(() => "?").join(",")}) AND p.storefront_status='active' AND p.source_name<>'upload' AND e.release_status IN ('available','preorder') AND EXISTS(SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.product_id=p.id AND rpa.territory_code=upper(?))`,
        )
        .bind(...part, territory),
    ),
    ...parts.map((part) =>
      db
        .prepare(
          `SELECT sm.edition_id FROM series_memberships sm JOIN products p ON p.edition_id=sm.edition_id WHERE p.id IN (${part.map(() => "?").join(",")}) AND sm.position>1 AND EXISTS(SELECT 1 FROM series_memberships previous WHERE previous.series_id=sm.series_id AND previous.position<sm.position AND NOT EXISTS(SELECT 1 FROM reading_states rs JOIN products rp ON rp.id=rs.product_id WHERE rs.user_id=? AND rp.edition_id=previous.edition_id AND rs.status='finished'))`,
        )
        .bind(...part, userId || ""),
    ),
  ]);
  const allowed = new Set<string>(
      results
        .slice(0, parts.length)
        .flat()
        .map((x) => String(x.id)),
    ),
    hidden = await hiddenSet(db, userId),
    metas = await productMeta(db, [...allowed]);
  for (const id of [...allowed]) {
    const meta = metas.get(id);
    if (
      hidden.products.has(id) ||
      meta?.authorIds.some((x) => hidden.authors.has(x)) ||
      meta?.seriesIds.some((x) => hidden.series.has(x))
    )
      allowed.delete(id);
  }
  const blockedEditions = new Set(
    results
      .slice(parts.length)
      .flat()
      .map((r) => String(r.edition_id)),
  );
  for (const id of allowed)
    if (blockedEditions.has(metas.get(id)?.editionId || "")) allowed.delete(id);
  return allowed;
}

async function makeRail(
  env: RecommendationEnv,
  opts: {
    key: string;
    title: string;
    subtitle?: string;
    surface: string;
    userId: string | null;
    visitorId: string;
    territory: string;
    anchorProductId?: string | null;
    candidates: Candidate[];
    limit: number;
    personalized: boolean;
    model?: ModelRuntime;
    telemetry?: {
      candidateCount: number;
      candidateCounts?: Record<string, number>;
      latencyMs: number;
      scorerMode: string;
      fallbackReason: string;
    };
    excludeProductIds?: Set<string>;
    excludeOwned?: boolean;
    explorationRate?: number;
    /** Rights already checked for every candidate of the page. */
    allowed?: Set<string>;
    /** Leave books empty; the page loads every rail's books in one read. */
    deferBooks?: boolean;
  },
): Promise<RecommendationRail | null> {
  const model = opts.model || (await activeModel(env.DB)),
    filtered = opts.excludeProductIds?.size
      ? opts.candidates.filter((x) => !opts.excludeProductIds!.has(x.productId))
      : opts.candidates;
  // Eligibility is per book, so a page-wide check restricted to this rail's
  // candidates equals checking the rail alone.
  const allowed = opts.allowed
    ? new Set(filtered.map((x) => x.productId).filter((id) => opts.allowed!.has(id)))
    : await eligibleRecommendationIds(
        env.DB,
        filtered.map((x) => x.productId),
        opts.territory,
        opts.userId,
      );
  if (opts.excludeOwned && opts.userId) {
    const owned = await ownedSet(env.DB, opts.userId);
    for (const id of owned) allowed.delete(id);
  }
  const hydrated = await augmentMeta(
    env.DB,
    filtered.filter((x) => allowed.has(x.productId)),
  );
  const experiment = await activeRecommendationExperiment(
    env.DB,
    opts.surface,
    opts.userId || opts.visitorId || crypto.randomUUID(),
  );
  const modelControls: RankingControls = {
    explorationRate: modelNumber(model, "explorationRate", 0.08, 0, 0.5),
    diversityStrength: modelNumber(model, "diversityStrength", 1, 0, 3),
    sourceWeights: modelRecord(model, "sourceWeights"),
  };
  const controls = {
    ...modelControls,
    ...(opts.explorationRate === undefined ? {} : { explorationRate: opts.explorationRate }),
    ...(experiment?.config || {}),
    sourceWeights: {
      ...(modelControls.sourceWeights || {}),
      ...(experiment?.config?.sourceWeights || {}),
    },
  };
  const ranked = applyRankingControls(hydrated, controls);
  const selected = diversitySelect(
    ranked,
    opts.limit,
    `${opts.visitorId}:${opts.surface}:${opts.key}`,
    controls,
  );
  if (!selected.length) return null;
  const unlogged = env.COVE_RECOMMENDATIONS_UNLOGGED === "1";
  const requestId = unlogged
    ? ""
    : await requestRecord(
        env.DB,
        {
          userId: opts.userId,
          visitorId: opts.visitorId,
          surface: opts.surface,
          anchorProductId: opts.anchorProductId,
          territory: opts.territory,
          personalized: opts.personalized,
          context: {
            rail: opts.key,
            discoveryVersion: DISCOVERY_VERSION,
            explorationRate: Number(controls.explorationRate ?? 0),
          },
          experiment,
          model,
          telemetry: opts.telemetry,
        },
        selected,
      );
  const books = opts.deferBooks
    ? []
    : await canonicalBooksByProductIds(
        env.DB,
        selected.map((x) => x.productId),
      );
  const byId = new Map(books.map((b) => [String(b.productId), b]));
  const ordered = opts.deferBooks
    ? []
    : (selected.map((c) => byId.get(c.productId)).filter(Boolean) as CatalogBook[]);
  return {
    key: opts.key,
    title: opts.title,
    subtitle: opts.subtitle,
    requestId,
    modelVersion: model.version,
    personalized: opts.personalized,
    books: ordered,
    items: selected.map((c) => ({
      productId: c.productId,
      score: Number(c.score.toFixed(4)),
      reasonCode: c.reasonCode,
      reason: c.reasonText,
    })),
  };
}

async function recentAnchor(db: CatalogDB, userId: string | null) {
  if (!userId) return null;
  const r = await db
    .prepare(
      "SELECT product_id FROM reading_states WHERE user_id=? AND updated_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=reading_states.user_id),'') AND (progress>0.05 OR status IN ('reading','finished')) ORDER BY updated_at DESC LIMIT 1",
    )
    .bind(userId)
    .first<any>();
  return r ? String(r.product_id) : null;
}
async function ratedAnchor(db: CatalogDB, userId: string | null) {
  if (!userId) return null;
  const r = await db
    .prepare(
      `SELECT rs.product_id FROM reviews v JOIN reading_states rs ON rs.user_id=v.user_id AND rs.external_book_id=v.book_id WHERE v.user_id=? AND v.updated_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=v.user_id),'') AND v.rating_steps>=8 ORDER BY v.updated_at DESC LIMIT 1`,
    )
    .bind(userId)
    .first<any>();
  return r ? String(r.product_id) : null;
}

async function continueSeriesCandidates(
  db: CatalogDB,
  userId: string | null,
  anchorProductId?: string | null,
) {
  const seed = anchorProductId || (await recentAnchor(db, userId));
  if (!seed) return [] as Candidate[];
  // The book's series memberships in one read (product -> edition -> series).
  const seriesRows = await db
    .prepare(
      "SELECT sm.series_id,sm.position FROM products p JOIN editions e ON e.id=p.edition_id JOIN series_memberships sm ON sm.edition_id=e.id WHERE p.id=? ORDER BY sm.position",
    )
    .bind(seed)
    .all<any>();
  const out: Candidate[] = [];
  const perSeries = await Promise.all(
    seriesRows.results.map((sr) =>
      db
        .prepare(
          `SELECT p.id,s.name,sm.position FROM series_memberships sm JOIN series s ON s.id=sm.series_id JOIN products p ON p.edition_id=sm.edition_id
      WHERE sm.series_id=? AND p.storefront_status='active' AND p.id<>? AND COALESCE(sm.position,9999)>COALESCE(?,0) ORDER BY sm.position LIMIT 5`,
        )
        .bind(sr.series_id, seed, sr.position)
        .all<any>(),
    ),
  );
  for (const [i, sr] of seriesRows.results.entries()) {
    const rows = perSeries[i];
    for (const x of rows.results)
      out.push({
        productId: String(x.id),
        score: 30 - Math.max(0, Number(x.position || 0) - Number(sr.position || 0)),
        sources: new Set(["series"]),
        reasonCode: "continue-series",
        reasonText: `Continue ${String(x.name)}`,
      });
  }
  return out;
}

async function followedAuthorCandidates(db: CatalogDB, userId: string | null) {
  if (!userId) return [] as Candidate[];
  const rows = await db
    .prepare(
      `SELECT DISTINCT p.id,c.name FROM author_follows f JOIN contributors c ON c.id=f.contributor_id JOIN edition_contributors ec ON ec.contributor_id=f.contributor_id AND ec.role='author' JOIN products p ON p.edition_id=ec.edition_id JOIN editions e ON e.id=p.edition_id WHERE f.user_id=? AND p.storefront_status='active' ORDER BY COALESCE(e.release_date,e.publication_date,p.created_at) DESC LIMIT 80`,
    )
    .bind(userId)
    .all<any>();
  return rows.results.map((x: any, i) => ({
    productId: String(x.id),
    score: 25 - i * 0.05,
    sources: new Set(["followed-author"]),
    reasonCode: "followed-author",
    reasonText: `New from ${String(x.name)}`,
  }));
}
async function wishlistDropCandidates(db: CatalogDB, userId: string | null) {
  if (!userId) return [] as Candidate[];
  const rows = await db
    .prepare(
      `SELECT w.product_id,w.baseline_price_minor,COALESCE((SELECT MIN(o.amount_minor) FROM offers o WHERE o.product_id=w.product_id AND o.active=1 AND (o.starts_at IS NULL OR o.starts_at<=datetime('now')) AND (o.ends_at IS NULL OR o.ends_at>datetime('now'))),d.price_minor,0) current_price,d.title FROM wishlist_items w LEFT JOIN catalog_search_documents d ON d.product_id=w.product_id WHERE w.user_id=? AND w.baseline_price_minor IS NOT NULL AND COALESCE((SELECT MIN(o.amount_minor) FROM offers o WHERE o.product_id=w.product_id AND o.active=1 AND (o.starts_at IS NULL OR o.starts_at<=datetime('now')) AND (o.ends_at IS NULL OR o.ends_at>datetime('now'))),d.price_minor,0)<w.baseline_price_minor ORDER BY (w.baseline_price_minor-current_price) DESC LIMIT 50`,
    )
    .bind(userId)
    .all<any>();
  return rows.results.map((x: any) => ({
    productId: String(x.product_id),
    score: 20 + (Number(x.baseline_price_minor) - Number(x.current_price)) / 100,
    sources: new Set(["wishlist-price-drop"]),
    reasonCode: "price-drop",
    reasonText: "Price dropped since you wishlisted it",
  }));
}
async function rereadCandidates(db: CatalogDB, userId: string | null) {
  if (!userId) return [] as Candidate[];
  const rows = await db
    .prepare(
      `SELECT c.product_id,MAX(c.finished_at) finished_at,d.title FROM completion_events c LEFT JOIN catalog_search_documents d ON d.product_id=c.product_id WHERE c.user_id=? AND c.finished_at<datetime('now','-120 days') GROUP BY c.product_id ORDER BY finished_at ASC LIMIT 30`,
    )
    .bind(userId)
    .all<any>();
  return rows.results.map((x: any, i) => ({
    productId: String(x.product_id),
    score: 12 - i * 0.1,
    sources: new Set(["reread"]),
    reasonCode: "reread",
    reasonText: "A book you finished a while ago",
  }));
}
async function editorialCandidates(db: CatalogDB, limit = 24) {
  const rows = await db
    .prepare(
      `SELECT i.product_id,c.title FROM merch_collections c JOIN merch_collection_items i ON i.collection_id=c.id WHERE c.status='published' AND c.mode='manual' AND (c.starts_at IS NULL OR c.starts_at<=datetime('now')) AND (c.ends_at IS NULL OR c.ends_at>datetime('now')) AND (i.starts_at IS NULL OR i.starts_at<=datetime('now')) AND (i.ends_at IS NULL OR i.ends_at>datetime('now')) ORDER BY c.updated_at DESC,i.sort_order LIMIT ?`,
    )
    .bind(limit)
    .all<any>();
  return rows.results.map((x: any, i) => ({
    productId: String(x.product_id),
    score: 10 - i * 0.1,
    sources: new Set(["editorial"]),
    reasonCode: "editorial",
    reasonText: `Selected by Cove editors${x.title ? ` · ${String(x.title)}` : ""}`,
  }));
}

async function augmentMeta(db: CatalogDB, candidates: Candidate[]) {
  const metas = await productMeta(
    db,
    candidates.map((x) => x.productId),
  );
  return candidates
    .filter((x) => metas.has(x.productId))
    .map((x) => ({
      ...x,
      sources: x.sources || new Set<string>(),
      sourceScores:
        x.sourceScores ||
        new Map<string, number>(
          [...((x.sources || new Set<string>()) as Set<string>)].map((source) => [source, x.score]),
        ),
      reasonScore: Number.isFinite(Number(x.reasonScore)) ? Number(x.reasonScore) : x.score,
      meta: metas.get(x.productId),
    }));
}

/** Loads every rail's books together, after the rails are chosen. */
async function hydrateRailBooks(db: CatalogDB, rails: RecommendationRail[]) {
  const productIds = uniq(rails.flatMap((r) => r.items.map((x) => String(x.productId))));
  const books = (
    await Promise.all(chunk(productIds, 100).map((ids) => canonicalBooksByProductIds(db, ids)))
  ).flat();
  const byId = new Map(books.map((b) => [String(b.productId), b]));
  for (const rail of rails)
    rail.books = rail.items
      .map((x) => byId.get(String(x.productId)))
      .filter(Boolean) as CatalogBook[];
}

export async function homeRecommendations(
  requestEnv: RecommendationEnv,
  opts: { userId: string | null; visitorId: string; territory: string; limit?: number },
) {
  const env = withRequestReads(requestEnv);
  deferRequestLogs(env.DB);
  const limit = Math.max(4, Math.min(20, opts.limit || 12));
  // Lookups that do not depend on each other start together, so their reads
  // share round trips (withRequestReads merges reads issued together).
  const editorialPending = editorialCandidates(env.DB).then((c) => augmentMeta(env.DB, c));
  editorialPending.catch(() => undefined);
  // Warms the request's experiment read; every rail reuses it.
  activeRecommendationExperiment(env.DB, "home:recommended", opts.userId || opts.visitorId).catch(
    () => undefined,
  );
  const [privacy, model] = await Promise.all([
    recommendationPrivacy(env.DB, opts.userId),
    activeModel(env.DB),
  ]);
  const personalized = !!opts.userId && privacy.personalizationEnabled;
  // Reader-only sources are read only once personalization is known to be on.
  const personal = <T>(load: () => Promise<T>, empty: T) =>
    personalized ? load() : Promise.resolve(empty);
  const noCandidates = [] as Candidate[];
  const anchorPending = personal(() => recentAnchor(env.DB, opts.userId), null);
  const ratingPending = personal(() => ratedAnchor(env.DB, opts.userId), null);
  const relatedTo = async (anchor: string | null, mode: "because-read" | "because-rated") => {
    if (!anchor) return null;
    const [pool, metas] = await Promise.all([
      candidatePool(env, {
        userId: opts.userId,
        territory: opts.territory,
        anchorProductId: anchor,
        mode,
        model,
      }),
      productMeta(env.DB, [anchor]),
    ]);
    return { anchor, pool, meta: metas.get(anchor) };
  };
  const [base, read, rated, series, followed, drops, reread, editorial] = await Promise.all([
    candidatePool(env, {
      userId: personalized ? opts.userId : null,
      territory: opts.territory,
      mode: "home",
      model,
    }),
    anchorPending.then((anchor) => relatedTo(anchor, "because-read")),
    Promise.all([anchorPending, ratingPending]).then(([anchor, rating]) =>
      rating && rating !== anchor ? relatedTo(rating, "because-rated") : null,
    ),
    personal(
      () => continueSeriesCandidates(env.DB, opts.userId).then((c) => augmentMeta(env.DB, c)),
      noCandidates,
    ),
    personal(
      () => followedAuthorCandidates(env.DB, opts.userId).then((c) => augmentMeta(env.DB, c)),
      noCandidates,
    ),
    personal(
      () => wishlistDropCandidates(env.DB, opts.userId).then((c) => augmentMeta(env.DB, c)),
      noCandidates,
    ),
    personal(
      () => rereadCandidates(env.DB, opts.userId).then((c) => augmentMeta(env.DB, c)),
      noCandidates,
    ),
    editorialPending,
  ]);
  const becauseCandidates = (pool: { candidates: Candidate[] }) =>
    pool.candidates.filter(
      (x) =>
        x.sources.has("content") ||
        x.sources.has("profile-neighbor") ||
        x.sources.has("collaborative") ||
        x.sources.has("co-listed") ||
        x.sources.has("external-candidate"),
    );
  const readCandidates = read ? becauseCandidates(read.pool) : noCandidates,
    ratedCandidates = rated ? becauseCandidates(rated.pool) : noCandidates,
    favorite = base.candidates.filter((x) => x.sources.has("affinity")),
    trendingRanked = base.candidates
      .filter((x) => x.meta?.trend && x.meta.trend > 0)
      .sort((a, b) => (b.meta?.trend || 0) - (a.meta?.trend || 0)),
    trending = trendingRanked.length ? trendingRanked : base.candidates;
  // Rights for every rail's candidates in one check (eligibility is per book).
  const allowed = await eligibleRecommendationIds(
    env.DB,
    [
      ...base.candidates,
      ...readCandidates,
      ...ratedCandidates,
      ...series,
      ...followed,
      ...drops,
      ...reread,
      ...editorial,
    ].map((c) => c.productId),
    opts.territory,
    opts.userId,
  );
  const rails: RecommendationRail[] = [],
    used = new Set<string>();
  const add = async (promise: Promise<RecommendationRail | null>) => {
    const rail = await promise;
    if (!rail) return;
    rails.push(rail);
    for (const item of rail.items) used.add(String(item.productId));
  };
  const shared = {
    userId: opts.userId,
    visitorId: opts.visitorId,
    territory: opts.territory,
    model,
    excludeProductIds: used,
    allowed,
    deferBooks: true,
  };
  await add(
    makeRail(env, {
      ...shared,
      key: "recommended-for-you",
      title: personalized ? "Recommended for you" : "Widely read classics",
      subtitle: personalized
        ? "Blended from your reading, ratings, series and authors, and books like them"
        : "Ranked by Project Gutenberg readership and catalog quality",
      surface: "home:recommended",
      candidates: base.candidates,
      limit,
      personalized,
      telemetry: base.telemetry,
    }),
  );
  if (read)
    await add(
      makeRail(env, {
        ...shared,
        key: "because-you-read",
        title: read.meta ? `Because you read ${read.meta.title}` : "Because of your recent reading",
        surface: "home:because-read",
        anchorProductId: read.anchor,
        candidates: readCandidates,
        limit,
        personalized: true,
        telemetry: read.pool.telemetry,
      }),
    );
  if (rated)
    await add(
      makeRail(env, {
        ...shared,
        key: "because-you-rated",
        title: rated.meta
          ? `Because you rated ${rated.meta.title} highly`
          : "Because of a book you rated highly",
        surface: "home:because-rated",
        anchorProductId: rated.anchor,
        candidates: ratedCandidates,
        limit,
        personalized: true,
        telemetry: rated.pool.telemetry,
      }),
    );
  if (personalized) {
    await add(
      makeRail(env, {
        ...shared,
        key: "continue-series",
        title: "Continue a series",
        surface: "home:series",
        candidates: series,
        limit: Math.min(8, limit),
        personalized: true,
        excludeOwned: true,
      }),
    );
    await add(
      makeRail(env, {
        ...shared,
        key: "followed-authors",
        title: "New from authors you follow",
        surface: "home:followed",
        candidates: followed,
        limit,
        personalized: true,
        excludeOwned: true,
      }),
    );
    await add(
      makeRail(env, {
        ...shared,
        key: "wishlist-price-drops",
        title: "Price drops from your wishlist",
        surface: "home:wishlist-drops",
        candidates: drops,
        limit,
        personalized: true,
      }),
    );
    await add(
      makeRail(env, {
        ...shared,
        key: "reread",
        title: "Worth reading again",
        surface: "home:reread",
        candidates: reread,
        limit: Math.min(8, limit),
        personalized: true,
      }),
    );
    await add(
      makeRail(env, {
        ...shared,
        key: "favorite-genres",
        title: "Popular in your favorite genres",
        surface: "home:favorites",
        candidates: favorite,
        limit,
        personalized: true,
        telemetry: base.telemetry,
      }),
    );
  }
  await add(
    makeRail(env, {
      ...shared,
      key: "trending",
      title: "Trending now",
      surface: "home:trending",
      candidates: trending,
      limit,
      personalized: false,
      telemetry: base.telemetry,
    }),
  );
  await add(
    makeRail(env, {
      ...shared,
      key: "editors-picks",
      title: "Cove editors recommend",
      surface: "home:editorial",
      candidates: editorial,
      limit,
      personalized: false,
      excludeOwned: true,
    }),
  );
  // Every rail's books in one read (at most 100 ids per read).
  await hydrateRailBooks(env.DB, rails);
  await flushRequestLogs(env.DB);
  return {
    rails,
    personalization: {
      enabled: personalized,
      activityLearning: privacy.activityPersonalizationEnabled,
      personalizedSearch: privacy.personalizedSearchEnabled,
    },
    model: {
      key: model.key,
      version: model.version,
      algorithm: model.algorithm,
      externalScorer: !!env.FORE_RECOMMENDER_URL,
    },
  };
}

export async function bookRecommendations(
  requestEnv: RecommendationEnv,
  opts: {
    userId: string | null;
    visitorId: string;
    territory: string;
    anchorProductId: string;
    limit?: number;
  },
) {
  const env = withRequestReads(requestEnv);
  deferRequestLogs(env.DB);
  // Lookups that do not depend on the candidate pool start now, so their
  // reads share round trips with the model read (withRequestReads merges them).
  const seriesPending = continueSeriesCandidates(env.DB, opts.userId, opts.anchorProductId).then(
    (candidates) => augmentMeta(env.DB, candidates),
  );
  seriesPending.catch(() => undefined);
  // Warms the request's experiment read; every rail reuses it.
  activeRecommendationExperiment(env.DB, "book:similar", opts.userId || opts.visitorId).catch(
    () => undefined,
  );
  const limit = Math.max(4, Math.min(20, opts.limit || 10)),
    model = await activeModel(env.DB),
    base = await candidatePool(env, {
      userId: opts.userId,
      territory: opts.territory,
      anchorProductId: opts.anchorProductId,
      mode: "book-related",
      model,
    }),
    anchor = base.metas.get(opts.anchorProductId);
  if (!anchor) throw new ApiError(404, "This product is not available for recommendations.");
  const series = await seriesPending;
  // Rights for every rail's candidates in one check (eligibility is per book).
  const allowed = await eligibleRecommendationIds(
    env.DB,
    [...base.candidates, ...series].map((c) => c.productId),
    opts.territory,
    opts.userId,
  );
  const rails: RecommendationRail[] = [],
    used = new Set<string>();
  const add = async (promise: Promise<RecommendationRail | null>) => {
    const rail = await promise;
    if (!rail) return;
    rails.push(rail);
    for (const item of rail.items) used.add(String(item.productId));
  };
  await add(
    makeRail(env, {
      key: "more-like-this",
      title: "More like this",
      surface: "book:similar",
      userId: opts.userId,
      visitorId: opts.visitorId,
      territory: opts.territory,
      anchorProductId: opts.anchorProductId,
      candidates: base.candidates.filter(
        (x) =>
          x.sources.has("content") ||
          x.sources.has("profile-neighbor") ||
          x.sources.has("item-neighbor") ||
          x.sources.has("external-candidate"),
      ),
      limit,
      personalized: base.personalized,
      model,
      telemetry: base.telemetry,
      excludeProductIds: used,
      allowed,
      deferBooks: true,
    }),
  );
  await add(
    makeRail(env, {
      key: "readers-also-enjoyed",
      title: "Readers also enjoyed",
      surface: "book:collaborative",
      userId: opts.userId,
      visitorId: opts.visitorId,
      territory: opts.territory,
      anchorProductId: opts.anchorProductId,
      candidates: base.candidates.filter(
        (x) => x.sources.has("collaborative") || x.sources.has("co-listed"),
      ),
      limit,
      personalized: base.personalized,
      model,
      telemetry: base.telemetry,
      excludeProductIds: used,
      allowed,
      deferBooks: true,
    }),
  );
  await add(
    makeRail(env, {
      key: "continue-series",
      title: anchor.seriesNames[0] ? `Continue ${anchor.seriesNames[0]}` : "Continue the series",
      surface: "book:series",
      userId: opts.userId,
      visitorId: opts.visitorId,
      territory: opts.territory,
      anchorProductId: opts.anchorProductId,
      candidates: series,
      limit: Math.min(8, limit),
      personalized: base.personalized,
      model,
      excludeProductIds: used,
      allowed,
      deferBooks: true,
      excludeOwned: true,
    }),
  );
  const authorCandidates = base.candidates.filter((c) =>
    c.meta?.authorIds.some((a) => anchor.authorIds.includes(a)),
  );
  await add(
    makeRail(env, {
      key: "more-by-author",
      title: anchor.authorNames[0] ? `More by ${anchor.authorNames[0]}` : "More by this author",
      surface: "book:author",
      userId: opts.userId,
      visitorId: opts.visitorId,
      territory: opts.territory,
      anchorProductId: opts.anchorProductId,
      candidates: authorCandidates,
      limit,
      personalized: false,
      model,
      excludeProductIds: used,
      allowed,
      deferBooks: true,
    }),
  );
  if (anchor.publisherId) {
    const pubCandidates = base.candidates.filter((c) => c.meta?.publisherId === anchor.publisherId);
    await add(
      makeRail(env, {
        key: "more-from-publisher",
        title: `More from ${anchor.publisherName || "this publisher"}`,
        surface: "book:publisher",
        userId: opts.userId,
        visitorId: opts.visitorId,
        territory: opts.territory,
        anchorProductId: opts.anchorProductId,
        candidates: pubCandidates,
        limit,
        personalized: false,
        model,
        excludeProductIds: used,
        allowed,
        deferBooks: true,
      }),
    );
  }
  // Every rail's books in one read (at most 100 ids per read).
  await hydrateRailBooks(env.DB, rails);
  await flushRequestLogs(env.DB);
  return { rails, model: { key: model.key, version: model.version, algorithm: model.algorithm } };
}

const interactionInput = z.object({
  type: z.string().min(1).max(50),
  productId: z.string().min(1).max(160),
  eventId: z.string().uuid().nullable().optional(),
  visitorId: z.string().uuid().nullable().optional(),
  sessionId: z.string().max(160).nullable().optional(),
  requestId: z.string().uuid().nullable().optional(),
  position: z.number().int().min(1).max(500).nullable().optional(),
  value: z.number().finite().min(-1000000).max(1000000).nullable().optional(),
  surface: z.string().max(100).default(""),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
function recommendationEventKey(userId: string | null, x: z.infer<typeof interactionInput>) {
  if (x.eventId) return `client:${x.eventId}`;
  if (x.type === "recommendation_impression" || x.type === "recommendation_click")
    return x.requestId ? `rec:${x.requestId}:${x.productId}:${x.type}` : null;
  const identity = userId || x.visitorId || "anonymous",
    minute = Math.floor(Date.now() / 300000),
    day = new Date().toISOString().slice(0, 10);
  if (x.type === "read_progress") {
    const bucket = String(
      x.metadata?.progressBucket ??
        Math.max(0, Math.min(20, Math.floor(Number(x.value || 0) * 20))),
    );
    return `progress:${identity}:${x.productId}:${x.sessionId || day}:${bucket}`;
  }
  if (["book_view", "sample_start", "read_start", "search_click"].includes(x.type))
    return `view:${identity}:${x.productId}:${x.type}:${x.surface}:${minute}`;
  if (["library_add", "completion", "wishlist_add", "wishlist_remove", "purchase"].includes(x.type))
    return `state:${identity}:${x.productId}:${x.type}:${day}`;
  if (["loved", "not_for_me", "abandon", "recommend"].includes(x.type))
    return `satisfaction:${identity}:${x.productId}:${x.type}:${day}`;
  if (x.type === "rating")
    return `rating:${identity}:${x.productId}:${String(x.value ?? "")}:${day}`;
  return null;
}
export async function recordRecommendationEvent(
  db: CatalogDB,
  userId: string | null,
  raw: unknown,
) {
  const x = interactionInput.parse(raw);
  if (x.type === "rating" && (x.value == null || x.value < 1 || x.value > 5))
    throw new ApiError(400, "Ratings must be between 1 and 5.");
  if (!allowedEvents.has(x.type)) throw new ApiError(400, "Unsupported recommendation event.");
  const product = await db
    .prepare("SELECT id FROM products WHERE id=? AND storefront_status='active'")
    .bind(x.productId)
    .first<any>();
  if (!product) {
    // A user's private EPUB import is not a retail/recommendation product.
    // Its library and completion progress must work without publishing private
    // reading history to storefront recommendation signals. Only the owning
    // account may take this inert path; all other unknown/inactive products
    // still fail closed as before.
    if (
      userId &&
      ["library_add", "completion", "rating", "read_progress", "read_start"].includes(x.type)
    ) {
      const privateOwnedImport = await db
        .prepare(
          "SELECT 1 ok FROM personal_imports pi JOIN products p ON p.id=pi.product_id WHERE pi.user_id=? AND p.id=? AND p.source_name='upload' AND p.storefront_status='private' LIMIT 1",
        )
        .bind(userId, x.productId)
        .first<any>();
      if (privateOwnedImport) return { recorded: false, deduplicated: false, learned: false };
    }
    throw new ApiError(400, "Unknown storefront product.");
  }
  if (x.requestId || x.type === "recommendation_impression" || x.type === "recommendation_click") {
    if (!x.requestId) throw new ApiError(400, "Recommendation attribution requires a request ID.");
    const imp = await db
      .prepare(
        `SELECT i.*,r.user_id,r.visitor_id,r.created_at FROM recommendation_impressions i JOIN recommendation_requests r ON r.id=i.request_id WHERE i.request_id=? AND i.product_id=? AND r.created_at>=datetime('now','-30 days')`,
      )
      .bind(x.requestId, x.productId)
      .first<any>();
    if (!imp) throw new ApiError(400, "This recommendation was not served by Cove.");
    if (imp.user_id && imp.user_id !== userId)
      throw new ApiError(403, "Recommendation attribution does not match this account.");
    if (!imp.user_id && imp.visitor_id && x.visitorId !== imp.visitor_id)
      throw new ApiError(403, "Recommendation attribution does not match this visitor.");
    if (x.type === "recommendation_click" && !imp.impressed_at)
      throw new ApiError(409, "A recommendation click requires a preceding visible impression.");
    if (x.type === "recommendation_impression" || x.type === "recommendation_click")
      await db
        .prepare(
          `UPDATE recommendation_impressions SET ${x.type === "recommendation_impression" ? "impressed_at=COALESCE(impressed_at,?)" : "clicked_at=COALESCE(clicked_at,?)"} WHERE request_id=? AND product_id=?`,
        )
        .bind(now(), x.requestId, x.productId)
        .run();
  }
  const privacy = await recommendationPrivacy(db, userId),
    learnedUser = userId && privacy.activityPersonalizationEnabled ? userId : null,
    eventKey = recommendationEventKey(userId, x);
  const inserted = await db
    .prepare(
      "INSERT OR IGNORE INTO recommendation_events(id,user_id,visitor_id,session_id,product_id,event_type,source_surface,recommendation_request_id,position,value,metadata_json,occurred_at,event_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      crypto.randomUUID(),
      learnedUser,
      x.visitorId || null,
      x.sessionId || null,
      x.productId,
      x.type,
      x.surface,
      x.requestId || null,
      x.position || null,
      x.value ?? null,
      JSON.stringify(x.metadata).slice(0, 4000),
      now(),
      eventKey,
    )
    .run();
  const changed = Number((inserted as any)?.meta?.changes ?? 1) > 0;
  if (!changed) return { recorded: false, deduplicated: true, learned: !!learnedUser };
  // Clicks are weak signals and are intentionally learned; visible impressions are not.
  if (learnedUser && x.type !== "recommendation_impression")
    await queueRecommendationJob(db, "user-features", learnedUser);
  await queueRecommendationJob(db, "product-metrics", x.productId);
  return { recorded: true, deduplicated: false, learned: !!learnedUser };
}

export async function recommendationFeedback(db: CatalogDB, userId: string, raw: unknown) {
  const x = z
      .object({
        entityType: z.enum(["product", "author", "series"]),
        entityId: z.string().min(1).max(180),
        action: z.enum(["not_interested", "hide"]),
        reason: z.string().max(300).default(""),
      })
      .parse(raw),
    at = now();
  await db
    .prepare(
      "INSERT INTO recommendation_feedback(user_id,entity_type,entity_id,action,reason,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,entity_type,entity_id,action) DO UPDATE SET reason=excluded.reason,updated_at=excluded.updated_at",
    )
    .bind(userId, x.entityType, x.entityId, x.action, x.reason, at, at)
    .run();
  await queueRecommendationJob(db, "user-features", userId);
  return { saved: true };
}

export async function followAuthor(db: CatalogDB, userId: string, raw: unknown) {
  const x = z.object({ contributorId: z.string().min(1).max(180), follow: z.boolean() }).parse(raw);
  const author = await db
    .prepare("SELECT id FROM contributors WHERE id=?")
    .bind(x.contributorId)
    .first<any>();
  if (!author) throw new ApiError(404, "Author not found.");
  if (x.follow)
    await db
      .prepare(
        "INSERT OR IGNORE INTO author_follows(user_id,contributor_id,created_at) VALUES(?,?,?)",
      )
      .bind(userId, x.contributorId, now())
      .run();
  else
    await db
      .prepare("DELETE FROM author_follows WHERE user_id=? AND contributor_id=?")
      .bind(userId, x.contributorId)
      .run();
  return { following: x.follow };
}
export async function wishlistProduct(db: CatalogDB, userId: string, raw: unknown) {
  const x = z
    .object({
      productId: z.string().min(1).max(180),
      saved: z.boolean(),
      alerts: z
        .object({
          priceDrop: z.boolean().default(true),
          sale: z.boolean().default(true),
          release: z.boolean().default(true),
          preorder: z.boolean().default(true),
        })
        .optional(),
      sourceSurface: z.string().max(100).default("wishlist"),
      sourceRequestId: z.string().max(180).nullable().optional(),
      territory: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .default("US"),
    })
    .parse(raw);
  const result = await setWishlistItem(db, userId, x);
  await recordRecommendationEvent(db, userId, {
    type: x.saved ? "wishlist_add" : "wishlist_remove",
    productId: x.productId,
    surface: x.sourceSurface,
  });
  return result;
}
export async function recommendationAccountState(db: CatalogDB, userId: string) {
  const [privacy, follows, wishlist] = await Promise.all([
    recommendationPrivacy(db, userId),
    db.prepare("SELECT contributor_id FROM author_follows WHERE user_id=?").bind(userId).all<any>(),
    db
      .prepare("SELECT product_id FROM wishlist_items WHERE user_id=? ORDER BY added_at DESC")
      .bind(userId)
      .all<any>(),
  ]);
  return {
    privacy,
    following: follows.results.map((x) => String(x.contributor_id)),
    wishlist: wishlist.results.map((x) => String(x.product_id)),
  };
}

export async function personalizedSearchEnabled(db: CatalogDB, userId: string | null) {
  if (!userId) return false;
  const privacy = await recommendationPrivacy(db, userId);
  return privacy.personalizationEnabled && privacy.personalizedSearchEnabled;
}

export async function personalizeSearchBooks(
  db: CatalogDB,
  userId: string | null,
  books: CatalogBook[],
) {
  if (!userId || books.length < 2) return { books, applied: false };
  const privacy = await recommendationPrivacy(db, userId);
  if (!privacy.personalizationEnabled || !privacy.personalizedSearchEnabled)
    return { books, applied: false };
  const features = await userFeatures(db, userId);
  if (!features.length) return { books, applied: false };
  const ids = books.map((b) => String(b.productId || "")).filter(Boolean),
    metas = await productMeta(db, ids),
    basePos = new Map(ids.map((id, i) => [id, i]));
  const scored = books
    .map((book) => {
      const id = String(book.productId || ""),
        m = metas.get(id),
        aff = m ? affinityScore(m, features) : 0;
      const base = 1 / (1 + (basePos.get(id) || 0));
      return { book, score: base + Math.tanh(Math.max(-8, Math.min(8, aff)) / 8) * 0.18 };
    })
    .sort((a, b) => b.score - a.score);
  return { books: scored.map((x) => x.book), applied: true };
}

async function refreshRecommendationMetricForProduct(db: CatalogDB, id: string) {
  const m = await db
    .prepare(
      `SELECT
    (SELECT COUNT(*) FROM recommendation_events WHERE product_id=? AND event_type='book_view' AND occurred_at>=datetime('now','-7 days')) views,
    (SELECT COUNT(*) FROM recommendation_events WHERE product_id=? AND event_type IN ('recommendation_click','search_click') AND occurred_at>=datetime('now','-7 days')) clicks,
    (SELECT COUNT(*) FROM recommendation_events WHERE product_id=? AND event_type='library_add' AND occurred_at>=datetime('now','-30 days')) adds,
    (SELECT COUNT(*) FROM completion_events WHERE product_id=? AND finished_at>=datetime('now','-90 days')) completions,
    (SELECT COUNT(*) FROM wishlist_items WHERE product_id=?) wishlists,
    COALESCE((SELECT average_rating FROM catalog_search_documents WHERE product_id=?),0) avg_rating,
    COALESCE((SELECT review_count FROM catalog_search_documents WHERE product_id=?),0) rating_count,
    COALESCE((SELECT download_count FROM catalog_search_documents WHERE product_id=?),0) legacy_pop`,
    )
    .bind(id, id, id, id, id, id, id, id)
    .first<any>();
  const trend =
    Number(m?.views || 0) * 0.15 +
    Number(m?.clicks || 0) * 1.1 +
    Number(m?.adds || 0) * 2.5 +
    Number(m?.completions || 0) * 4 +
    Number(m?.wishlists || 0) * 0.8;
  const pop =
      Math.log1p(Number(m?.legacy_pop || 0)) * 2 +
      Number(m?.completions || 0) +
      Number(m?.rating_count || 0) * 0.35 +
      Number(m?.avg_rating || 0) * 2,
    at = now();
  await db
    .prepare(
      `INSERT INTO recommendation_item_metrics(product_id,views_7d,clicks_7d,library_adds_30d,completions_90d,wishlists,average_rating,rating_count,popularity_score,trend_score,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET views_7d=excluded.views_7d,clicks_7d=excluded.clicks_7d,library_adds_30d=excluded.library_adds_30d,completions_90d=excluded.completions_90d,wishlists=excluded.wishlists,average_rating=excluded.average_rating,rating_count=excluded.rating_count,popularity_score=excluded.popularity_score,trend_score=excluded.trend_score,updated_at=excluded.updated_at`,
    )
    .bind(
      id,
      m?.views || 0,
      m?.clicks || 0,
      m?.adds || 0,
      m?.completions || 0,
      m?.wishlists || 0,
      m?.avg_rating || 0,
      m?.rating_count || 0,
      pop,
      trend,
      at,
    )
    .run();
}
export async function refreshRecommendationMetrics(db: CatalogDB) {
  const at = now(),
    ids = await db
      .prepare("SELECT id FROM products WHERE storefront_status='active' AND source_name<>'upload'")
      .all<any>();
  for (const row of ids.results) await refreshRecommendationMetricForProduct(db, String(row.id));
  await db
    .prepare(
      `INSERT INTO recommendation_regional_item_metrics(territory_code,product_id,views_7d,clicks_7d,library_adds_30d,purchases_30d,completions_90d,trend_score,popularity_score,updated_at)
    SELECT upper(r.territory_code),r.product_id,
      SUM(CASE WHEN r.event_type='product_viewed' AND r.occurred_at>=datetime('now','-7 days') THEN 1 ELSE 0 END),
      SUM(CASE WHEN r.event_type IN ('search_result_clicked','promotion_clicked') AND r.occurred_at>=datetime('now','-7 days') THEN 1 ELSE 0 END),
      SUM(CASE WHEN r.event_type='wishlist_added' AND r.occurred_at>=datetime('now','-30 days') THEN 1 ELSE 0 END),
      SUM(CASE WHEN r.event_type='purchase_completed' AND r.occurred_at>=datetime('now','-30 days') THEN MAX(1,r.quantity) ELSE 0 END),
      SUM(CASE WHEN r.event_type='book_finished' AND r.occurred_at>=datetime('now','-90 days') THEN 1 ELSE 0 END),
      SUM(CASE WHEN r.ranking_eligible=1 THEN r.ranking_weight*(CASE r.event_type WHEN 'product_viewed' THEN .15 WHEN 'search_result_clicked' THEN 1.1 WHEN 'wishlist_added' THEN 2.5 WHEN 'purchase_completed' THEN 5 WHEN 'book_finished' THEN 4 ELSE 0 END) ELSE 0 END),
      SUM(CASE WHEN r.ranking_eligible=1 THEN r.ranking_weight*(CASE r.event_type WHEN 'product_viewed' THEN .05 WHEN 'search_result_clicked' THEN .5 WHEN 'wishlist_added' THEN 1.2 WHEN 'purchase_completed' THEN 3 WHEN 'book_finished' THEN 2 ELSE 0 END) ELSE 0 END),?
    FROM retail_events r WHERE r.product_id IS NOT NULL AND r.occurred_at>=datetime('now','-90 days') GROUP BY upper(r.territory_code),r.product_id
    ON CONFLICT(territory_code,product_id) DO UPDATE SET views_7d=excluded.views_7d,clicks_7d=excluded.clicks_7d,library_adds_30d=excluded.library_adds_30d,purchases_30d=excluded.purchases_30d,completions_90d=excluded.completions_90d,trend_score=excluded.trend_score,popularity_score=excluded.popularity_score,updated_at=excluded.updated_at`,
    )
    .bind(at)
    .run();
  return { products: ids.results.length, updatedAt: at, regional: true };
}

async function neighborCandidateIds(db: CatalogDB, productId: string) {
  const ids = new Set<string>();
  const queries = [
    `SELECT DISTINCT p2.id FROM products p0 JOIN edition_contributors e0 ON e0.edition_id=p0.edition_id AND e0.role='author' JOIN edition_contributors e2 ON e2.contributor_id=e0.contributor_id AND e2.role='author' JOIN products p2 ON p2.edition_id=e2.edition_id WHERE p0.id=? AND p2.id<>? AND p2.storefront_status='active' AND p2.source_name<>'upload' LIMIT 350`,
    `SELECT DISTINCT p2.id FROM products p0 JOIN series_memberships s0 ON s0.edition_id=p0.edition_id JOIN series_memberships s2 ON s2.series_id=s0.series_id JOIN products p2 ON p2.edition_id=s2.edition_id WHERE p0.id=? AND p2.id<>? AND p2.storefront_status='active' AND p2.source_name<>'upload' LIMIT 250`,
    `SELECT DISTINCT p2.id FROM products p0 JOIN edition_taxonomy_nodes t0 ON t0.edition_id=p0.edition_id JOIN edition_taxonomy_nodes t2 ON t2.taxonomy_node_id=t0.taxonomy_node_id JOIN products p2 ON p2.edition_id=t2.edition_id WHERE p0.id=? AND p2.id<>? AND p2.storefront_status='active' AND p2.source_name<>'upload' LIMIT 700`,
  ];
  for (const sql of queries) {
    const rows = await db.prepare(sql).bind(productId, productId).all<any>();
    for (const row of rows.results) if (ids.size < 900) ids.add(String(row.id));
  }
  if (ids.size < 100) {
    const fallback = await db
      .prepare(
        "SELECT product_id id FROM recommendation_item_metrics WHERE product_id<>? ORDER BY trend_score DESC,popularity_score DESC LIMIT 150",
      )
      .bind(productId)
      .all<any>();
    for (const row of fallback.results) if (ids.size < 900) ids.add(String(row.id));
  }
  return [...ids];
}

export async function rebuildItemNeighbors(db: CatalogDB, limit = 100, afterProductId = "") {
  const rows = await db
    .prepare(
      "SELECT id FROM products WHERE storefront_status='active' AND source_name<>'upload' AND id>? ORDER BY id LIMIT ?",
    )
    .bind(afterProductId, Math.min(500, Math.max(1, limit)))
    .all<any>();
  const model = await activeModel(db);
  let written = 0;
  for (const row of rows.results) {
    const id = String(row.id),
      meta = (await productMeta(db, [id])).get(id);
    if (!meta) continue;
    const candidateIds = await neighborCandidateIds(db, id),
      candidateMeta = await productMeta(db, candidateIds);
    const neighbors = [...candidateMeta.values()]
      .filter((m) => m.productId !== id)
      .map((m) => ({ m, score: contentSimilarity(meta, m) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 60);
    const coRead = await db
      .prepare(
        `SELECT b.product_id,COUNT(DISTINCT b.user_id) readers FROM reading_states a JOIN reading_states b ON b.user_id=a.user_id AND b.product_id<>a.product_id LEFT JOIN recommendation_privacy rp ON rp.user_id=a.user_id JOIN products p ON p.id=b.product_id WHERE a.product_id=? AND a.in_library=1 AND b.in_library=1 AND p.storefront_status='active' AND p.source_name<>'upload' AND COALESCE(rp.activity_personalization_enabled,1)=1 GROUP BY b.product_id ORDER BY readers DESC LIMIT 60`,
      )
      .bind(id)
      .all<any>();
    await db
      .prepare(
        "DELETE FROM recommendation_item_neighbors WHERE product_id=? AND strategy IN ('content','co-read')",
      )
      .bind(id)
      .run();
    for (const n of neighbors) {
      await db
        .prepare(
          "INSERT INTO recommendation_item_neighbors(product_id,neighbor_product_id,strategy,score,reason_json,model_version,updated_at) VALUES(?,?,'content',?,?,?,?)",
        )
        .bind(
          id,
          n.m.productId,
          n.score,
          JSON.stringify({
            sharedTaxonomy: n.m.taxonomyPaths.filter((p) => meta.taxonomyPaths.includes(p)),
            sharedAuthors: n.m.authorIds.filter((a) => meta.authorIds.includes(a)),
            sharedSeries: n.m.seriesIds.filter((s) => meta.seriesIds.includes(s)),
          }),
          model.version,
          now(),
        )
        .run();
      written++;
    }
    for (const n of coRead.results) {
      const readers = Number(n.readers || 0);
      if (readers < MIN_CO_READERS) continue;
      await db
        .prepare(
          "INSERT OR REPLACE INTO recommendation_item_neighbors(product_id,neighbor_product_id,strategy,score,reason_json,model_version,updated_at) VALUES(?,?,'co-read',?,?,?,?)",
        )
        .bind(
          id,
          String(n.product_id),
          Math.log1p(readers) * 5,
          JSON.stringify({ coReaders: readers }),
          model.version,
          now(),
        )
        .run();
      written++;
    }
  }
  return {
    processed: rows.results.length,
    neighbors: written,
    nextAfter: rows.results.length ? String(rows.results.at(-1)?.id || "") : null,
    done: rows.results.length < limit,
  };
}

export async function processRecommendationJobs(db: CatalogDB, limit = 25) {
  const batch = Math.min(100, Math.max(1, limit)),
    at = now();
  await db
    .prepare(
      "UPDATE recommendation_jobs SET status='pending',locked_at=NULL,lease_until=NULL,available_at=? WHERE status='running' AND lease_until IS NOT NULL AND lease_until<=?",
    )
    .bind(at, at)
    .run();
  const jobs = await db
    .prepare(
      "SELECT * FROM recommendation_jobs WHERE status='pending' AND available_at<=? ORDER BY available_at,queued_at LIMIT ?",
    )
    .bind(at, batch)
    .all<any>();
  let done = 0,
    failed = 0,
    dead = 0;
  for (const job of jobs.results) {
    const started = now(),
      lease = new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      claim = await db
        .prepare(
          "UPDATE recommendation_jobs SET status='running',started_at=?,locked_at=?,lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending'",
        )
        .bind(started, started, lease, job.id)
        .run();
    if (Number((claim as any)?.meta?.changes ?? 1) === 0) continue;
    try {
      if (job.job_type === "user-features" && job.entity_id)
        await rebuildUserFeatures(db, String(job.entity_id));
      else if (job.job_type === "product-metrics" && job.entity_id)
        await refreshRecommendationMetricForProduct(db, String(job.entity_id));
      else if (job.job_type === "metrics") await refreshRecommendationMetrics(db);
      else throw new Error(`Unsupported recommendation job: ${String(job.job_type)}`);
      await db
        .prepare(
          "UPDATE recommendation_jobs SET status='done',finished_at=?,locked_at=NULL,lease_until=NULL,last_error='' WHERE id=?",
        )
        .bind(now(), job.id)
        .run();
      done++;
    } catch (e) {
      const attempts = Number(job.attempts || 0) + 1,
        maxAttempts = Math.max(1, Number(job.max_attempts || 5)),
        isDead = attempts >= maxAttempts,
        backoffMinutes = Math.min(60, Math.pow(2, Math.max(0, attempts - 1)));
      const available = new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();
      await db
        .prepare(
          "UPDATE recommendation_jobs SET status=?,available_at=?,locked_at=NULL,lease_until=NULL,last_error=? WHERE id=?",
        )
        .bind(
          isDead ? "dead" : "pending",
          available,
          e instanceof Error ? e.message.slice(0, 500) : String(e).slice(0, 500),
          job.id,
        )
        .run();
      if (isDead) dead++;
      else failed++;
    }
  }
  return { processed: jobs.results.length, done, failed, dead };
}
export async function refreshRecommendationEvaluations(db: CatalogDB, windowDays = 30) {
  const days = Math.max(1, Math.min(180, Math.floor(windowDays))),
    catalog = await db
      .prepare(
        "SELECT COUNT(*) count FROM products WHERE storefront_status='active' AND source_name<>'upload'",
      )
      .first<any>(),
    catalogProducts = Number(catalog?.count || 0);
  const rows = await db
    .prepare(
      `SELECT r.model_key,r.model_version,r.surface,COUNT(DISTINCT r.id) requests,SUM(CASE WHEN i.impressed_at IS NOT NULL THEN 1 ELSE 0 END) impressions,SUM(CASE WHEN i.clicked_at IS NOT NULL THEN 1 ELSE 0 END) clicks,COUNT(DISTINCT CASE WHEN i.impressed_at IS NOT NULL THEN i.product_id END) unique_products,AVG(CASE WHEN i.clicked_at IS NOT NULL THEN i.position END) mean_position_clicked FROM recommendation_requests r LEFT JOIN recommendation_impressions i ON i.request_id=r.id WHERE r.created_at>=datetime('now',?) GROUP BY r.model_key,r.model_version,r.surface`,
    )
    .bind(`-${days} days`)
    .all<any>();
  const sourceRows = await db
    .prepare(
      `SELECT r.model_key,r.model_version,r.surface,j.value source,COUNT(*) count FROM recommendation_requests r JOIN recommendation_impressions i ON i.request_id=r.id JOIN json_each(i.candidate_sources_json) j WHERE r.created_at>=datetime('now',?) AND i.impressed_at IS NOT NULL GROUP BY r.model_key,r.model_version,r.surface,j.value`,
    )
    .bind(`-${days} days`)
    .all<any>();
  const sourceMap = new Map<string, number[]>();
  for (const row of sourceRows.results) {
    const key = `${row.model_key}\u0000${row.model_version}\u0000${row.surface}`,
      values = sourceMap.get(key) || [];
    values.push(Number(row.count || 0));
    sourceMap.set(key, values);
  }
  const at = now();
  for (const row of rows.results) {
    const key = `${row.model_key}\u0000${row.model_version}\u0000${row.surface}`,
      counts = sourceMap.get(key) || [],
      total = counts.reduce((a, b) => a + b, 0),
      entropy =
        total > 0
          ? -counts.reduce((sum, count) => {
              const p = count / total;
              return sum + (p > 0 ? p * Math.log2(p) : 0);
            }, 0)
          : 0,
      impressions = Number(row.impressions || 0),
      clicks = Number(row.clicks || 0),
      unique = Number(row.unique_products || 0);
    await db
      .prepare(
        `INSERT INTO recommendation_model_evaluations(id,model_key,model_version,surface,window_days,requests,visible_impressions,clicks,unique_products,catalog_products,ctr,catalog_coverage,mean_position_clicked,source_entropy,generated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(model_key,model_version,surface,window_days) DO UPDATE SET requests=excluded.requests,visible_impressions=excluded.visible_impressions,clicks=excluded.clicks,unique_products=excluded.unique_products,catalog_products=excluded.catalog_products,ctr=excluded.ctr,catalog_coverage=excluded.catalog_coverage,mean_position_clicked=excluded.mean_position_clicked,source_entropy=excluded.source_entropy,generated_at=excluded.generated_at`,
      )
      .bind(
        `eval_${crypto.randomUUID()}`,
        String(row.model_key),
        String(row.model_version),
        String(row.surface),
        days,
        Number(row.requests || 0),
        impressions,
        clicks,
        unique,
        catalogProducts,
        impressions ? clicks / impressions : 0,
        catalogProducts ? unique / catalogProducts : 0,
        row.mean_position_clicked == null ? null : Number(row.mean_position_clicked),
        entropy,
        at,
      )
      .run();
  }
  return { windowDays: days, surfaces: rows.results.length, catalogProducts, generatedAt: at };
}

export async function runRecommendationMaintenance(db: CatalogDB) {
  const jobs = await processRecommendationJobs(db, 75),
    at = now();
  const retention = { eventsDays: 365, requestsDays: 180, jobsDays: 30, evaluationsDays: 365 };
  const lastEval = await db
    .prepare("SELECT MAX(generated_at) generated_at FROM recommendation_model_evaluations")
    .first<any>();
  let evaluation: null | Awaited<ReturnType<typeof refreshRecommendationEvaluations>> = null;
  if (
    !lastEval?.generated_at ||
    Date.now() - Date.parse(String(lastEval.generated_at)) > 6 * 60 * 60 * 1000
  )
    evaluation = await refreshRecommendationEvaluations(db, 30);
  await db.prepare("DELETE FROM recommendation_cache WHERE expires_at<=?").bind(at).run();
  await db
    .prepare("DELETE FROM recommendation_events WHERE occurred_at<datetime('now','-365 days')")
    .run();
  await db
    .prepare("DELETE FROM recommendation_requests WHERE created_at<datetime('now','-180 days')")
    .run();
  await db
    .prepare(
      "DELETE FROM recommendation_jobs WHERE status IN ('done','dead') AND COALESCE(finished_at,queued_at)<datetime('now','-30 days')",
    )
    .run();
  await db
    .prepare("DELETE FROM recommendation_model_audit WHERE created_at<datetime('now','-365 days')")
    .run();
  return { jobs, evaluation, retention, completedAt: at };
}

export async function recommendationStatus(db: CatalogDB) {
  const [
    models,
    events,
    features,
    neighbors,
    requests,
    jobs,
    surfaces,
    experiments,
    evaluations,
    scorers,
    staleFeatures,
    deadJobs,
    audit,
  ] = await Promise.all([
    db
      .prepare(
        "SELECT * FROM recommendation_models ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END,created_at DESC",
      )
      .all<any>(),
    db
      .prepare(
        "SELECT COUNT(*) count FROM recommendation_events WHERE occurred_at>=datetime('now','-24 hours')",
      )
      .first<any>(),
    db.prepare("SELECT COUNT(*) count FROM recommendation_user_features").first<any>(),
    db.prepare("SELECT COUNT(*) count FROM recommendation_item_neighbors").first<any>(),
    db
      .prepare(
        "SELECT COUNT(*) count FROM recommendation_requests WHERE created_at>=datetime('now','-24 hours')",
      )
      .first<any>(),
    db.prepare("SELECT status,COUNT(*) count FROM recommendation_jobs GROUP BY status").all<any>(),
    db
      .prepare(
        `SELECT r.surface,COUNT(i.impressed_at) impressions,COUNT(i.clicked_at) clicks,AVG(CASE WHEN i.clicked_at IS NOT NULL THEN 1.0 ELSE 0.0 END) ctr,AVG(r.latency_ms) avg_latency_ms,AVG(r.candidate_count) avg_candidates FROM recommendation_requests r JOIN recommendation_impressions i ON i.request_id=r.id WHERE r.created_at>=datetime('now','-30 days') GROUP BY r.surface ORDER BY impressions DESC`,
      )
      .all<any>(),
    db.prepare("SELECT * FROM recommendation_experiments ORDER BY updated_at DESC").all<any>(),
    db
      .prepare(
        "SELECT * FROM recommendation_model_evaluations ORDER BY generated_at DESC,surface LIMIT 100",
      )
      .all<any>(),
    db
      .prepare(
        "SELECT scorer_mode,COUNT(*) count,AVG(latency_ms) avg_latency_ms FROM recommendation_requests WHERE created_at>=datetime('now','-24 hours') GROUP BY scorer_mode",
      )
      .all<any>(),
    db
      .prepare(
        "SELECT COUNT(DISTINCT user_id) count FROM recommendation_user_features WHERE updated_at<datetime('now','-24 hours')",
      )
      .first<any>(),
    db.prepare("SELECT COUNT(*) count FROM recommendation_jobs WHERE status='dead'").first<any>(),
    db
      .prepare("SELECT * FROM recommendation_model_audit ORDER BY created_at DESC LIMIT 50")
      .all<any>(),
  ]);
  const model = await activeModel(db);
  return {
    discovery: await literaryDiscoveryStatus(db),
    activeModel: model,
    models: models.results,
    events24h: Number(events?.count || 0),
    features: Number(features?.count || 0),
    neighbors: Number(neighbors?.count || 0),
    requests24h: Number(requests?.count || 0),
    staleFeatureUsers: Number(staleFeatures?.count || 0),
    deadJobs: Number(deadJobs?.count || 0),
    jobs: jobs.results,
    surfaces: surfaces.results,
    experiments: experiments.results,
    evaluations: evaluations.results,
    scorers: scorers.results,
    modelAudit: audit.results,
  };
}

export async function upsertRecommendationModel(db: CatalogDB, raw: unknown) {
  const configSchema = z
    .object({
      candidateGenerators: z.array(z.string().min(1).max(60)).max(30).optional(),
      explorationRate: z.number().min(0).max(0.5).optional(),
      diversityStrength: z.number().min(0).max(3).optional(),
      sourceWeights: z.record(z.string(), z.number().min(0).max(5)).optional(),
      maxCandidates: z.number().int().min(50).max(MAX_CANDIDATES).optional(),
      discoveryRanker: discoveryRankerSchema.optional(),
    })
    .passthrough();
  const x = z
      .object({
        modelKey: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
        version: z.string().min(1).max(40),
        status: z.enum(["draft", "active", "retired"]),
        algorithm: z.string().min(1).max(100).default("multi-candidate-hybrid"),
        config: configSchema.default({}),
      })
      .parse(raw),
    at = now(),
    existing = await db
      .prepare("SELECT status FROM recommendation_models WHERE model_key=? AND version=?")
      .bind(x.modelKey, x.version)
      .first<any>(),
    id = `rec_model_${x.modelKey}_${x.version}`;
  if (existing?.status === "active" && x.status !== "active") {
    const other = await db
      .prepare(
        "SELECT id FROM recommendation_models WHERE status='active' AND NOT (model_key=? AND version=?) LIMIT 1",
      )
      .bind(x.modelKey, x.version)
      .first<any>();
    if (!other)
      throw new ApiError(
        409,
        "Activate another recommendation model before retiring the only active model.",
      );
  }
  if (x.status === "active")
    await db
      .prepare(
        "UPDATE recommendation_models SET status='retired' WHERE status='active' AND NOT (model_key=? AND version=?)",
      )
      .bind(x.modelKey, x.version)
      .run();
  await db
    .prepare(
      `INSERT INTO recommendation_models(id,model_key,version,status,algorithm,config_json,trained_at,activated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(model_key,version) DO UPDATE SET status=excluded.status,algorithm=excluded.algorithm,config_json=excluded.config_json,activated_at=excluded.activated_at`,
    )
    .bind(
      id,
      x.modelKey,
      x.version,
      x.status,
      x.algorithm,
      JSON.stringify(x.config),
      at,
      x.status === "active" ? at : null,
      at,
    )
    .run();
  await db
    .prepare(
      "INSERT INTO recommendation_model_audit(id,model_key,version,action,previous_status,next_status,config_json,created_at) VALUES(?,?,?,?,?,?,?,?)",
    )
    .bind(
      crypto.randomUUID(),
      x.modelKey,
      x.version,
      x.status === "active" ? "activate" : "upsert",
      existing?.status || null,
      x.status,
      JSON.stringify(x.config),
      at,
    )
    .run();
  if (x.status === "active")
    await db
      .prepare("UPDATE recommendation_user_features SET updated_at='1970-01-01T00:00:00.000Z'")
      .run();
  return { id, ...x, activatedAt: x.status === "active" ? at : null };
}

export async function upsertRecommendationExperiment(db: CatalogDB, raw: unknown) {
  const rankingConfig = z
    .object({
      explorationRate: z.number().min(0).max(0.5).optional(),
      diversityStrength: z.number().min(0).max(3).optional(),
      sourceWeights: z.record(z.string(), z.number().min(0).max(5)).optional(),
    })
    .strict();
  const x = z
    .object({
      id: z.string().max(160).optional(),
      experimentKey: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
      surface: z.string().min(1).max(100),
      status: z.enum(["draft", "published", "paused", "completed"]),
      variants: z
        .array(
          z.object({
            key: z.string().min(1).max(50),
            weight: z.number().int().min(1).max(10000),
            config: rankingConfig.optional(),
          }),
        )
        .min(1)
        .max(10),
      startsAt: z.string().datetime().nullable().optional(),
      endsAt: z.string().datetime().nullable().optional(),
    })
    .parse(raw);
  if (x.startsAt && x.endsAt && Date.parse(x.startsAt) >= Date.parse(x.endsAt))
    throw new ApiError(400, "Experiment end must be after start.");
  const id = x.id || `rec_exp_${crypto.randomUUID()}`,
    at = now();
  await db
    .prepare(
      `INSERT INTO recommendation_experiments(id,experiment_key,surface,status,variants_json,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET experiment_key=excluded.experiment_key,surface=excluded.surface,status=excluded.status,variants_json=excluded.variants_json,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=excluded.updated_at`,
    )
    .bind(
      id,
      x.experimentKey,
      x.surface,
      x.status,
      JSON.stringify(x.variants),
      x.startsAt || null,
      x.endsAt || null,
      at,
      at,
    )
    .run();
  return { id, ...x };
}

/** Resolve a CMS "personalized" placement through the same recommendation ranker used by the storefront. */
export async function recommendationPlacementBooks(
  env: RecommendationEnv,
  options: {
    userId: string | null;
    visitorId: string;
    territory: string;
    strategy?: string;
    limit: number;
  },
) {
  const privacy = await recommendationPrivacy(env.DB, options.userId);
  if (!options.userId || !privacy.personalizationEnabled) return [] as CatalogBook[];
  const strategy = String(options.strategy || "recommended-for-you"),
    model = await activeModel(env.DB);
  let candidates: Candidate[];
  if (strategy === "followed-authors")
    candidates = await augmentMeta(env.DB, await followedAuthorCandidates(env.DB, options.userId));
  else if (strategy === "continue-series")
    candidates = await augmentMeta(env.DB, await continueSeriesCandidates(env.DB, options.userId));
  else {
    const pool = await candidatePool(env, {
      userId: options.userId,
      territory: options.territory,
      mode: `placement:${strategy}`,
      model,
    });
    candidates =
      strategy === "favorite-genres"
        ? pool.candidates.filter((x) => x.sources.has("affinity"))
        : pool.candidates;
  }
  const allowed = await eligibleRecommendationIds(
      env.DB,
      candidates.map((x) => x.productId),
      options.territory,
      options.userId,
    ),
    owned = await ownedSet(env.DB, options.userId);
  for (const id of owned) allowed.delete(id);
  const eligible = await augmentMeta(
      env.DB,
      candidates.filter((x) => allowed.has(x.productId)),
    ),
    controls: RankingControls = {
      explorationRate: modelNumber(model, "explorationRate", 0.08, 0, 0.5),
      diversityStrength: modelNumber(model, "diversityStrength", 1, 0, 3),
      sourceWeights: modelRecord(model, "sourceWeights"),
    };
  return canonicalBooksByProductIds(
    env.DB,
    diversitySelect(
      applyRankingControls(eligible, controls),
      options.limit,
      `${options.visitorId}:placement:${strategy}`,
      controls,
    ).map((x) => x.productId),
  );
}

/** Session intent uses the same candidates, eligibility, attribution, experiments and UI rails. */
export async function literaryDiscovery(
  requestEnv: RecommendationEnv,
  opts: { userId: string | null; visitorId: string; territory: string },
  raw: unknown,
) {
  const env = withRequestReads(requestEnv);
  const input = z
    .object({
      query: z.string().trim().max(500).default(""),
      limit: z.number().int().min(4).max(20).default(12),
      controls: tasteControlsSchema.optional(),
    })
    .strict()
    .parse(raw);
  const privacy = await recommendationPrivacy(env.DB, opts.userId);
  const saved = await loadTasteControls(
    env.DB,
    privacy.personalizationEnabled ? opts.userId : null,
  );
  const intent = parseDiscoveryIntent(input.query);
  const baseControls = input.controls || saved;
  const controls = tasteControlsSchema.parse({
    ...baseControls,
    likes: [...new Set([...baseControls.likes, ...intent.likes])].slice(0, 20),
    dislikes: [...new Set([...baseControls.dislikes, ...intent.avoids])].slice(0, 20),
    maxMinutes: intent.maxMinutes ?? baseControls.maxMinutes,
  });
  const pool = await candidatePool(env, { ...opts, mode: "discovery", intent: controls });
  let candidates = pool.candidates;
  if (controls.maxMinutes !== null) {
    const allowed = new Set<string>();
    for (let i = 0; i < candidates.length; i += 80) {
      const ids = candidates.slice(i, i + 80).map((c) => c.productId);
      const rows = await env.DB.prepare(
        `SELECT product_id FROM literary_profiles WHERE product_id IN (${ids.map(() => "?").join(",")}) AND json_extract(reading_time_json,'$.method') IN ('epub_text','publisher_word_count','publisher_page_estimate') AND json_extract(reading_time_json,'$.rangeMinutes[1]')<=?`,
      )
        .bind(...ids, controls.maxMinutes)
        .all<{ product_id: string }>();
      rows.results.forEach((r) => allowed.add(r.product_id));
    }
    candidates = candidates.filter((c) => allowed.has(c.productId));
  }
  // Require verified exact intent matches; never quietly replace an empty result with popularity.
  if (controls.likes.length)
    candidates = candidates.filter((c) =>
      (c.literaryFeatures || []).some((f) => controls.likes.some((t) => featureMatchesTag(f, t))),
    );
  const rail = await makeRail(env, {
    ...opts,
    key: "literary-discovery",
    title: "Find your next great read",
    surface: "discovery",
    candidates,
    limit: input.limit,
    personalized: pool.personalized,
    model: pool.model,
    telemetry: pool.telemetry,
    excludeOwned: true,
    explorationRate: controls.adventurousness * 0.3,
  });
  return {
    rails: rail ? [rail] : [],
    intent,
    controls,
    version: DISCOVERY_VERSION,
    evidence: "Evidence-weighted baseline scores; enjoyment probabilities are not yet calibrated.",
    emptyReason: rail
      ? null
      : "No eligible books with enough evidence match these preferences. Try fewer constraints.",
  };
}

export async function discoveryTrainingDataset(db: CatalogDB, limit = 5000) {
  const rows = await db
    .prepare(
      `SELECT r.id request_id,r.user_id,i.product_id,r.created_at served_at,i.feature_snapshot_json,e.event_type,e.value,e.occurred_at observed_at FROM recommendation_requests r JOIN recommendation_impressions i ON i.request_id=r.id JOIN recommendation_events e ON e.recommendation_request_id=r.id AND e.product_id=i.product_id AND e.user_id=r.user_id LEFT JOIN recommendation_privacy p ON p.user_id=r.user_id WHERE r.user_id IS NOT NULL AND i.impressed_at IS NOT NULL AND COALESCE(p.activity_personalization_enabled,1)=1 AND COALESCE(p.personalization_enabled,1)=1 AND e.occurred_at>r.created_at AND e.event_type IN ('rating','loved','not_for_me','recommend') AND json_array_length(i.feature_snapshot_json)=6 ORDER BY r.created_at DESC,e.occurred_at DESC LIMIT ?`,
    )
    .bind(Math.min(10000, Math.max(1, limit)))
    .all<{
      request_id: string;
      user_id: string;
      product_id: string;
      served_at: string;
      feature_snapshot_json: string;
      event_type: string;
      value: number | null;
      observed_at: string;
    }>();
  const salt = crypto.randomUUID();
  const readerKeys = new Map<string, string>();
  const result = [];
  for (const row of rows.results) {
    if (!readerKeys.has(row.user_id)) {
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`${salt}:${row.user_id}`),
      );
      readerKeys.set(
        row.user_id,
        Array.from(new Uint8Array(hash))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join(""),
      );
    }
    const label =
      row.event_type === "not_for_me" || (row.event_type === "rating" && Number(row.value) <= 2)
        ? 0
        : row.event_type === "rating" && Number(row.value) < 4
          ? null
          : 1;
    if (label !== null)
      result.push({
        requestId: row.request_id,
        readerKey: readerKeys.get(row.user_id),
        productId: row.product_id,
        features: JSON.parse(row.feature_snapshot_json),
        servedAt: row.served_at,
        observedAt: row.observed_at,
        label,
      });
  }
  return {
    schema: "cove-discovery-dataset-v1",
    rows: result,
    notes:
      "Explicit, visible, account-attributed outcomes only. Missing outcomes are unlabelled. Pseudonyms rotate per export; exports are sensitive and must be deleted when no longer needed.",
  };
}
