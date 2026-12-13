import {
  canonicalAuthorizedPreparedFirstPaintBooks,
  type CatalogDB,
  type FirstPaintD1QueryMetrics,
} from "../features/fore/catalog-model.server";

export type PrivatePresentationStore = {
  get(key: string): Promise<{ size: number; text(): Promise<string> } | null>;
};

// Only completed display bytes are retained. Never store a pending promise or
// a primary authority result; every caller still validates expiry and rights.
const completedPresentation = new WeakMap<
  PrivatePresentationStore,
  Map<string, { body: string; size: number; until: number }>
>();
const PRESENTATION_REUSE_MS = 30_000;
const MAX_REUSED_OBJECTS = 8;
const MAX_REUSED_BYTES = 512 * 1024;

/** Independent campaigns/releases must never overwrite another deployment's
 * advisory candidate set. The namespace is deployment-owned, not a header. */
export function namespacedPresentationStore(
  store: PrivatePresentationStore,
  prefix = "",
  reuseCompleted = false,
): PrivatePresentationStore {
  if (prefix && !/^[a-z0-9][a-z0-9/_-]{0,159}\/$/.test(prefix))
    throw Error("Invalid private presentation namespace");
  return {
    async get(key) {
      const scopedKey = prefix + key;
      if (!reuseCompleted) return store.get(scopedKey);
      let entries = completedPresentation.get(store);
      if (!entries) {
        entries = new Map();
        completedPresentation.set(store, entries);
      }
      const cached = entries.get(scopedKey);
      if (cached && cached.until > Date.now())
        return { size: cached.size, text: async () => cached.body };
      entries.delete(scopedKey);
      const until = Date.now() + PRESENTATION_REUSE_MS;
      const object = await store.get(scopedKey);
      if (!object || object.size < 2 || object.size > MAX_REUSED_BYTES) return object;
      const body = await object.text();
      const size = new TextEncoder().encode(body).length;
      if (size !== object.size || size > MAX_REUSED_BYTES)
        throw Error("Invalid presentation object size");
      // Bound age from the beginning of the read, so slow I/O cannot extend it.
      if (until > Date.now()) {
        if (entries.size >= MAX_REUSED_OBJECTS) entries.delete(entries.keys().next().value!);
        entries.set(scopedKey, { body, size, until });
      }
      return { size, text: async () => body };
    },
  };
}
// These are fixed, intentionally low-cardinality staging diagnostics only.
export class PreparedCatalogUnavailable extends Error {
  constructor(
    readonly code: "snapshot_read" | "snapshot_absent" | "snapshot_invalid" | "primary_rights",
  ) {
    super("Prepared catalog unavailable");
  }
}

const MODEL_VERSION = "cove.home.candidates.v1";
const MODEL_PREFIX = "private/presentation/v1/home/";
const MAX_BYTES = 16_384;
const MAX_CANDIDATES = 128;
// Candidate freshness tolerates cron propagation; rights remain primary-D1 live.
const MAX_AGE_MS = 20 * 60_000;

type CandidateSnapshot = {
  schema: typeof MODEL_VERSION;
  country: string;
  currency: string;
  createdAt: number;
  expiresAt: number;
  productIds: string[];
};

const countryCode = (country: string) => /^[A-Z]{2}$/.test(country);
const currencyCode = (currency: string) => /^[A-Z]{3}$/.test(currency);
const productId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9_-]{1,159}$/.test(id);

export function privateCandidateKey(country: string) {
  if (!countryCode(country)) throw Error("Invalid trusted market country.");
  return `${MODEL_PREFIX}${country}.json`;
}

/** Strictly informational; nothing in this object can authorize delivery. */
export function validateCandidateSnapshot(
  raw: unknown,
  country: string,
  now = Date.now(),
): CandidateSnapshot {
  if (!raw || typeof raw !== "object") throw Error("Missing candidate projection.");
  const doc = raw as Partial<CandidateSnapshot>;
  if (
    doc.schema !== MODEL_VERSION ||
    !countryCode(country) ||
    doc.country !== country ||
    !currencyCode(doc.currency || "") ||
    !Number.isSafeInteger(doc.createdAt) ||
    !Number.isSafeInteger(doc.expiresAt) ||
    doc.createdAt! > now + 5_000 ||
    now - doc.createdAt! > MAX_AGE_MS ||
    doc.expiresAt! <= now ||
    doc.expiresAt! > doc.createdAt! + MAX_AGE_MS ||
    !Array.isArray(doc.productIds) ||
    doc.productIds.length > MAX_CANDIDATES ||
    !doc.productIds.every((id) => typeof id === "string" && productId(id)) ||
    new Set(doc.productIds).size !== doc.productIds.length
  )
    throw Error("Invalid or expired private candidate projection.");
  return doc as CandidateSnapshot;
}

/**
 * The existing territory index has BINARY collation. Never wrap its indexed
 * column in UPPER() (that forces a broad grant scan). For a trusted two-letter
 * ASCII country, these four spellings are EXACTLY the possible values whose
 * SQLite UPPER() equals that country. This only gates a NECESSARY retail allow
 * grant; legal denies, term windows, DRM and contracts remain enforced by
 * the unchanged live retail_product_availability_rows view.
 */
export function indexedCountrySpellings(country: string): [string, string, string, string] {
  if (!countryCode(country)) throw Error("Invalid candidate market.");
  return [
    country,
    country[0] + country[1].toLowerCase(),
    country[0].toLowerCase() + country[1],
    country.toLowerCase(),
  ];
}

/** A no-possible-grant market returns zero WITHOUT walking the 82k ranked
 * catalog. This source runs only in the isolated candidate producer, not a
 * public request and never as a rights/entitlement authority.
 *
 * The indexed grant and currency existence gates execute before ranking.
 * Materialize the limited ranked query separately: joining a gate directly
 * to the ranked scan loses the ORDER BY index's early LIMIT termination.
 * The outer sort handles at most MAX_CANDIDATES rows. All original legal,
 * availability, suppression and ranking predicates remain unchanged.
 */
export const producerRankedCandidateSql = `WITH possible_country_allow AS MATERIALIZED (
  SELECT 1 allowed_candidate
  FROM rights_grant_territories rgt INDEXED BY idx_rights_grant_territories_lookup
  JOIN rights_grants rg ON rg.id=rgt.grant_id
  WHERE rgt.territory_code IN (?,?,?,?)
    AND rg.sales_channel='retail' AND rg.status='active' AND rg.decision='allow'
  LIMIT 1
), possible_currency AS MATERIALIZED (
  SELECT 1 available_currency FROM catalog_search_documents INDEXED BY idx_search_price
  WHERE currency=? LIMIT 1
), ranked AS MATERIALIZED (
  SELECT d.product_id,d.fore_bestseller_score,d.external_book_id
  FROM catalog_search_documents d INDEXED BY idx_search_popular_stable
  CROSS JOIN products p ON p.id=d.product_id CROSS JOIN editions e ON e.id=p.edition_id
  WHERE d.currency=? AND d.availability='available' AND d.suppressed=0
    AND p.storefront_status='active' AND p.source_name<>'upload'
    AND e.release_status IN ('available','preorder')
    AND EXISTS (
      SELECT 1 FROM retail_product_availability_rows rpa
      WHERE rpa.product_id=p.id AND rpa.territory_code=?
    )
  ORDER BY d.fore_bestseller_score DESC,d.external_book_id ASC,d.product_id ASC LIMIT ?
)
SELECT ranked.product_id FROM possible_country_allow gate
CROSS JOIN possible_currency currency_gate
CROSS JOIN ranked
ORDER BY ranked.fore_bestseller_score DESC,ranked.external_book_id ASC,ranked.product_id ASC`;

/** Producer side. Runs outside the critical request in a future isolated job.
 * It reads catalog order/market metadata, never rights or entitlement grants.
 */
export async function produceCandidateSnapshot(
  db: CatalogDB,
  country: string,
  store: {
    put(
      key: string,
      value: string,
      opts: { httpMetadata: { contentType: string } },
    ): Promise<unknown>;
  },
  now = Date.now(),
) {
  if (!countryCode(country)) throw Error("Invalid candidate market.");
  const selected = await db
    .prepare(
      `SELECT COALESCE(
        (SELECT default_currency FROM storefront_markets
         WHERE country_code=? AND market_status='active'),
        (SELECT default_currency FROM storefront_markets
         WHERE country_code='US' AND market_status='active')
      ) currency`,
    )
    .bind(country)
    .first<{ currency: string }>();
  const currency = String(selected?.currency || "");
  if (!currencyCode(currency)) throw Error("Active currency is unavailable.");
  // Territorial eligibility here is only a producer-side ranking hint.
  // Every served ID is reauthorized against current PRIMARY-D1 retail rights.
  // It avoids losing sparse-market books outside the globally ranked top 128.
  const result = await db
    .prepare(producerRankedCandidateSql)
    .bind(...indexedCountrySpellings(country), currency, currency, country, MAX_CANDIDATES)
    .all<{ product_id: string }>();
  const snapshot: CandidateSnapshot = {
    schema: MODEL_VERSION,
    country,
    currency,
    createdAt: now,
    expiresAt: now + MAX_AGE_MS,
    productIds: result.results.map((row) => String(row.product_id)),
  };
  validateCandidateSnapshot(snapshot, country, now);
  const body = JSON.stringify(snapshot);
  if (new TextEncoder().encode(body).length > MAX_BYTES)
    throw Error("Candidate projection exceeds size limit.");
  await store.put(privateCandidateKey(country), body, {
    httpMetadata: { contentType: "application/json" },
  });
  return { country, candidates: snapshot.productIds.length, expiresAt: snapshot.expiresAt };
}

/** A private R2 read reduces ranking work on primary but NEVER bypasses it.
 * Missing/old/corrupt data fails closed. No automatic heavy-query fallback.
 */
export async function servePreparedCatalog(
  db: CatalogDB,
  store: PrivatePresentationStore,
  country: string,
  now = Date.now(),
  diagnostics?: FirstPaintD1QueryMetrics,
) {
  let object: Awaited<ReturnType<PrivatePresentationStore["get"]>>;
  try {
    object = await store.get(privateCandidateKey(country));
  } catch {
    throw new PreparedCatalogUnavailable("snapshot_read");
  }
  if (!object) throw new PreparedCatalogUnavailable("snapshot_absent");
  if (!Number.isFinite(object.size) || object.size > MAX_BYTES || object.size < 2)
    throw new PreparedCatalogUnavailable("snapshot_invalid");
  let doc: CandidateSnapshot;
  try {
    doc = validateCandidateSnapshot(JSON.parse(await object.text()), country, now);
  } catch {
    throw new PreparedCatalogUnavailable("snapshot_invalid");
  }
  return authorizePreparedCatalog(db, doc, diagnostics);
}

export async function authorizePreparedCatalog(
  db: CatalogDB,
  doc: ReturnType<typeof validateCandidateSnapshot>,
  diagnostics?: FirstPaintD1QueryMetrics,
) {
  let authorized: Awaited<ReturnType<typeof canonicalAuthorizedPreparedFirstPaintBooks>>;
  try {
    authorized = await canonicalAuthorizedPreparedFirstPaintBooks(
      db,
      doc.productIds,
      doc.country,
      doc.currency,
      24,
      diagnostics,
    );
  } catch {
    throw new PreparedCatalogUnavailable("primary_rights");
  }
  const { books, hasMore } = authorized;
  // Unknown channel eligibility is never represented as granted.
  for (const book of books) {
    delete book.subscriptionEligible;
    delete book.libraryEligible;
  }
  return {
    results: books,
    count: books.length,
    next: hasMore ? "/api/fore/catalog?search=&sort=popular&page=2&currency=" + doc.currency : null,
    preview: true as const,
    search: {
      queryId: null,
      backend: "d1-fts5" as const,
      processingTimeMs: 0,
      pageSize: 24,
    },
  };
}
