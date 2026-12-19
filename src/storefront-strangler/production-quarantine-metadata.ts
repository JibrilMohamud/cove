import { isShelfTerritory, rightsTerritory } from "./territory-shelf";
import {
  queryFacetsWithCount,
  defaultScope,
  categorySource,
  catalogAggregatePlan,
  type QuerySummary,
} from "./production-query-facets";
import type { AccountData, CatalogBook } from "../features/fore/client";
import type { CatalogDB } from "../features/fore/catalog-model.server";
import { parseSearchInput, buildSqlFilters, d1Sort } from "../features/fore/search.server";
import {
  recoveryTerritory,
  recoveryOwnerRows,
  recoveryAvailableBook,
  recoveryHomepageBatch,
  recoveryCatalogFromRows,
  type RecoveryEnv,
  type HomepageMetadataCache,
  type RecoveryPresentationRow,
} from "./production-existing-free-recovery";
import type { AuthoritySql } from "./legal-authority-core";
import { baselineClock } from "./current-legal-owner-baseline";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { prepareHomepageContext } from "./homepage-current-context";
import { ownerFirstPaintReadDb } from "./owner-first-paint";

export function quarantineUnavailable() {
  return Response.json(
    { error: "This service is temporarily unavailable while Cove verifies distribution rights." },
    { status: 451, headers: { "cache-control": "private, no-store" } },
  );
}
export function quarantineBookMetadata(book: CatalogBook): CatalogBook {
  return {
    id: book.id,
    productId: book.productId,
    sourceExternalId: book.sourceExternalId,
    publicProductId: book.publicProductId,
    publicEditionId: book.publicEditionId,
    title: book.title,
    authors: (book.authors || []).map((a) => ({ name: a.name })),
    languages: book.languages || [],
    subjects: [],
    bookshelves: [],
    formats: {},
    download_count: 0,
    downloadable: false,
    readingAvailability: { state: "unavailable" },
  };
}
export async function quarantineAccountResponse(
  response: Response,
  env: RecoveryEnv,
  request: Request,
) {
  if (!response.ok) return response;
  const account = (await response.json()) as AccountData;
  if (!Array.isArray(account.library) || account.library.some((row) => !row || !row.book))
    throw Error("quarantine_account_projection_invalid");
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  headers.set("cache-control", "private, no-store");
  const ids = [
    ...new Set(
      account.library
        .map((row) => row.book.productId)
        .filter(
          (id): id is string =>
            typeof id === "string" &&
            /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id),
        ),
    ),
  ];
  const territory = recoveryTerritory(request),
    byId = new Map<string, RecoveryPresentationRow>();
  // Bound recovery work; unavailable batches do not erase the private library.
  for (let i = 0; i < Math.min(ids.length, 600); i += 60) {
    try {
      for (const r of await recoveryOwnerRows(env, territory, ids.slice(i, i + 60)))
        byId.set(r.productId, r);
    } catch {
      break;
    }
  }
  return Response.json(
    {
      ...account,
      library: account.library.map((row) => {
        const allowed = byId.get(row.book.productId || "");
        if (allowed) return { ...row, book: recoveryAvailableBook(row.book, allowed) };
        return { ...row, book: quarantineBookMetadata(row.book) };
      }),
    },
    { status: response.status, headers },
  );
}
type CatalogRow = {
  public_id: string;
  edition_public_id: string | null;
  edition_id: string;
  source_external_id: string;
  title: string;
  language: string;
  cover_url: string | null;
  authors_json: string | null;
};
function sourceCover(row: CatalogRow): Record<string, string> {
  const id = row.source_external_id;
  if (!/^[1-9][0-9]{0,8}$/.test(id) || row.edition_id !== "ed_gutenberg_" + id) return {};
  const cover = row.cover_url;
  const expected = "https://www.gutenberg.org/cache/epub/" + id + "/pg" + id + ".cover.";
  if (
    typeof cover !== "string" ||
    !cover.startsWith(expected) ||
    !["small.jpg", "medium.jpg", "large.jpg"].includes(cover.slice(expected.length))
  )
    return {};
  return { "image/jpeg": cover };
}
const recoveryCatalogRowLimit = 100_000;

/**
 * Closed, anonymous bibliographic projection. Read replication is advisory:
 * the provider may choose primary or replica. Both the page and its optional
 * exact count share one D1 session for sequential consistency. Neither the
 * native handle nor arbitrary SQL is exposed to another Worker or the browser.
 * The caller must still obtain fresh owner authorization before adding rights,
 * download links or offers. Never fall back to an unbounded primary query.
 */
export async function quarantineCatalogReplicaResponse(
  request: Request,
  primary: CatalogDB | undefined,
  preview = false,
) {
  const native = primary as
    (CatalogDB & { withSession?: (mode: "first-unconstrained") => CatalogDB }) | undefined;
  if (typeof native?.withSession !== "function")
    throw Error("recovery_catalog_replica_session_unavailable");
  const session = native.withSession("first-unconstrained");
  let reads = 0,
    replicaReads = 0;
  const started = performance.now();
  type Statement = ReturnType<CatalogDB["prepare"]>;
  const wrap = (statement: Statement): Statement => {
    const all = async <T>() => {
      const result = (await statement.all<T>()) as {
        success?: boolean;
        results: T[];
        meta?: { served_by_primary?: boolean; changes?: number; rows_written?: number };
      };
      if (
        result.success !== true ||
        !Array.isArray(result.results) ||
        typeof result.meta?.served_by_primary !== "boolean" ||
        (result.meta.changes !== undefined && result.meta.changes !== 0) ||
        (result.meta.rows_written !== undefined && result.meta.rows_written !== 0)
      )
        throw Error("recovery_catalog_read_receipt_unverified");
      reads++;
      if (!result.meta.served_by_primary) replicaReads++;
      return result;
    };
    return {
      bind: (...args) => wrap(statement.bind(...args)),
      all,
      first: async <T>() => (await all<T>()).results[0] ?? null,
      run: async () => {
        throw Error("recovery_catalog_write_denied");
      },
    };
  };
  const presentation: CatalogDB = {
    prepare(sql) {
      if (
        (!sql.startsWith("SELECT COALESCE(p.public_id,p.id) public_id,") &&
          !sql.startsWith("SELECT COUNT(*) AS total")) ||
        !sql.includes("catalog_search_documents") ||
        /;|--|\/\*/.test(sql) ||
        /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|PRAGMA|ATTACH|DETACH|LOAD_EXTENSION)\b/i.test(
          sql,
        )
      )
        throw Error("recovery_catalog_statement_denied");
      return wrap(session.prepare(sql));
    },
    batch: async () => {
      throw Error("recovery_catalog_batch_denied");
    },
  };
  const response = await quarantineCatalogResponse(request, presentation, preview);
  console.info(
    JSON.stringify({
      event: "recovery_catalog_presentation_read",
      reads,
      replicaReads,
      clockMs: performance.now() - started,
    }),
  );
  return response;
}
export async function quarantineCatalogResponse(
  request: Request,
  db: CatalogDB,
  preview = false,
  includeFacets = false,
  summary?: QuerySummary,
  readPage?: (sql: string, args: unknown[]) => Promise<{ results: CatalogRow[] }>,
) {
  const p = new URL(request.url).searchParams;
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
  const page = Number(p.get("page") || 1),
    limit = Number(p.get("limit") || 24);
  const q = (p.get("q") || p.get("search") || "").trim().toLowerCase();
  const sort = p.get("sort") || (q ? "relevance" : "popular");
  const languages = p
    .getAll("language")
    .flatMap((v) => v.split(","))
    .filter((v) => v && v !== "all");
  const formats = p
    .getAll("format")
    .flatMap((v) => v.split(","))
    .filter((v) => v && v !== "all");
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    (page - 1) * limit >= recoveryCatalogRowLimit ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 60 ||
    q.length > 160 ||
    languages.length > 12 ||
    languages.some((v) => !/^[a-zA-Z0-9-]{2,16}$/.test(v)) ||
    formats.length > 6
  )
    return reply({ error: "Invalid catalog search." }, 400);
  let input;
  try {
    // Only filter and ordering fields belong to the shared parser. This
    // read-only projection validates its own offset and limit above.
    const filtersUrl = new URL(request.url);
    filtersUrl.searchParams.delete("page");
    input = parseSearchInput(filtersUrl);
  } catch {
    return reply({ error: "Invalid catalog filters." }, 400);
  }
  // Metadata only: an extended country lists the US determination's catalog;
  // per-country availability is authorized separately by the owner.
  const territory = rightsTerritory(recoveryTerritory(request));
  const empty = () =>
    reply({
      results: [],
      count: 0,
      countPending: false,
      next: null,
      cached: false,
      search: { queryId: null, backend: "d1-free-rights", processingTimeMs: 0, pageSize: limit },
    });
  if (!territory) return empty();
  if (
    input.deals ||
    input.preorder ||
    input.subscription ||
    input.library ||
    (input.minPrice || 0) > 0 ||
    input.sort === "coming_soon" ||
    (input.formats.length && !input.formats.includes("ebook"))
  )
    return empty();
  const projection = {
    ...input,
    territory: "",
    currency: "",
    subscription: undefined,
    library: undefined,
    deals: undefined,
  };
  const filters = buildSqlFilters(projection);
  const where = [
    ...filters.where,
    "p.source_name='gutenberg'",
    "p.format='ebook'",
    "e.release_status='available'",
  ];
  const values = [...filters.binds];
  if (territory === "AU") where.push("p.id>='prd_gutenberg_pgau_' AND p.id<'prd_gutenberg_pgau`'");
  if (territory === "US") where.push("p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:'");
  if (q) {
    const words = q.match(/[\p{L}\p{N}]+/gu) || [];
    if (!words.length || words.length > 12) return reply({ error: "Invalid catalog search." }, 400);
    where.push("catalog_search_fts MATCH ?");
    values.push(
      "{title contributors_text isbn13} : (" +
        words.map((word) => '"' + word + '"').join(" AND ") +
        ")",
    );
  }
  const indexes: Record<string, string> = {
    popular: "idx_search_popular_stable",
    bestselling: "idx_search_popular_stable",
    added: "idx_search_added_effective_stable",
    trending: "idx_search_fore_trending",
    most_read: "idx_search_fore_read",
    most_wishlisted: "idx_search_fore_wishlist",
    rating: "idx_search_fore_rating",
    top_rated: "idx_search_fore_rating",
  };
  const index = indexes[input.sort] || "";
  const base = q
    ? "catalog_search_fts CROSS JOIN catalog_search_documents d ON d.product_id=catalog_search_fts.product_id"
    : "catalog_search_documents d" + (index ? " INDEXED BY " + index : "");
  const joins =
    !q && territory === "AU"
      ? " FROM products p INDEXED BY sqlite_autoindex_products_1 CROSS JOIN catalog_search_documents d ON d.product_id=p.id CROSS JOIN editions e ON e.id=p.edition_id"
      : " FROM " +
        base +
        " CROSS JOIN products p ON p.id=d.product_id CROSS JOIN editions e ON e.id=p.edition_id";
  const categoryIndex = includeFacets && !q && territory === "US" && input.categories.length > 0;
  // categorySource already enforces the selected categories with an exact
  // distinct-edition relation. Do not probe membership a second time per row.
  const pageFilters = categoryIndex ? buildSqlFilters({ ...projection, categories: [] }) : filters;
  const args = categoryIndex
    ? [...input.categories, ...pageFilters.binds, ...values.slice(filters.binds.length)]
    : values;
  const from =
    (categoryIndex ? categorySource(input) : joins) +
    " LEFT JOIN publishers pub ON pub.id=e.publisher_id WHERE " +
    (categoryIndex ? [...pageFilters.where, ...where.slice(filters.where.length)] : where).join(
      " AND ",
    );
  const order =
    input.sort === "relevance" && q
      ? "rank,d.product_id"
      : input.sort === "price_asc" || input.sort === "price_desc"
        ? "d.title COLLATE NOCASE,d.product_id"
        : d1Sort(input, false) + ",d.product_id";
  const pageSql =
    "SELECT COALESCE(p.public_id,p.id) public_id,e.public_id edition_public_id,e.title,e.language,e.id edition_id,p.source_external_id,(SELECT av.source_url FROM digital_assets da JOIN asset_versions av ON av.id=da.current_version_id WHERE da.edition_id=e.id AND da.kind='cover' LIMIT 1) cover_url,(SELECT json_group_array(c.name) FROM edition_contributors ec JOIN contributors c ON c.id=ec.contributor_id WHERE ec.edition_id=e.id AND ec.role='author') authors_json" +
    from +
    " ORDER BY " +
    order +
    " LIMIT ? OFFSET ?";
  const pageArgs = [...args, limit + 1, (page - 1) * limit];
  const result = readPage
    ? await readPage(pageSql, pageArgs)
    : await db
        .prepare(pageSql)
        .bind(...pageArgs)
        .all<CatalogRow>();
  const hasNext = result.results.length > limit;
  const defer = preview || p.get("deferCount") === "1";
  // Return a lower bound only on explicit preview requests. A pending full page
  // triggers unending client polling. Reuse the exact market and filters,
  // without forcing the page's ordering index for an unordered aggregate.
  let count = (page - 1) * limit + Math.min(result.results.length, limit);
  const defaults = territory === "US" && !q ? summary : undefined;
  // The availability facet retains every selected predicate. Its materialized
  // candidate is also the exact count set: never scan the same set twice.
  const aggregates =
    includeFacets && !defer
      ? await queryFacetsWithCount(
          db,
          projection,
          index && !q && territory !== "AU" ? joins.replace(" INDEXED BY " + index, "") : joins,
          where.slice(filters.where.length),
          values.slice(filters.binds.length),
          defaults,
        )
      : null;
  if (aggregates) count = aggregates.total;
  else if (defer && hasNext) count++;
  else if (defaults && defaultScope(filters)) count = defaults.total;
  else if (hasNext || (page > 1 && !result.results.length)) {
    const countJoins =
      index && territory !== "AU" && !q ? joins.replace(" INDEXED BY " + index, "") : joins;
    const plan = catalogAggregatePlan(projection, countJoins);
    const countFrom =
      plan.source +
      " LEFT JOIN publishers pub ON pub.id=e.publisher_id WHERE " +
      [...plan.where, ...where.slice(filters.where.length)].join(" AND ");
    const total = await db
      .prepare("SELECT COUNT(*) AS total" + countFrom)
      .bind(...plan.binds, ...values.slice(filters.binds.length))
      .first<{ total: number }>();
    if (!total || !Number.isSafeInteger(total.total) || total.total < 0)
      throw Error("catalog_count_unavailable");
    count = total.total;
  }
  const results: CatalogBook[] = result.results.slice(0, limit).map((r) => ({
    id: r.public_id,
    publicProductId: r.public_id,
    publicEditionId: r.edition_public_id || undefined,
    editionId: r.edition_id,
    sourceExternalId: r.source_external_id,
    sourceName: "gutenberg",
    title: r.title,
    authors: (JSON.parse(r.authors_json || "[]") as string[]).map((name) => ({ name })),
    languages: [r.language],
    subjects: [],
    bookshelves: [],
    formats: sourceCover(r),
    download_count: 0,
    downloadable: false,
    readingAvailability: { state: "unavailable" },
  }));
  p.delete("_vercel_share");
  p.delete("deferCount");
  p.set("page", String(page + 1));
  return reply({
    ...(aggregates ? { facets: aggregates.facets, facetsPending: false } : {}),
    results,
    count,
    countPending: defer && hasNext,
    next:
      hasNext && page * limit < recoveryCatalogRowLimit
        ? "/api/fore/catalog?" + p.toString()
        : null,
    cached: false,
    warning:
      "Catalog metadata only. Reading, downloads and purchases are unavailable while distribution rights are verified.",
    search: { queryId: null, backend: "metadata-only", processingTimeMs: 0, pageSize: limit },
  });
}

// The existing independently verified catalog generation is the enrollment
// for this optimization. Only the physical primary binding owns its cache;
// no database or owner credential is added to the public frontend.
const homepageMetadata = new WeakMap<object, HomepageMetadataCache<CatalogRow>>();
/** Private durable-owner homepage query. Reuse the canonical page planner
 * and the unchanged rights predicate in a verified, non-hedged primary batch.
 * Other catalog routes retain their independent replica/query serving paths.
 */
export type ShelfSource = {
  catalog: { epoch: string; revision: number };
  locale: { epoch: string; revision: number };
  ids: string[];
  allowed: RecoveryPresentationRow[];
};
export async function recoveryHomepageCatalog(
  env: RecoveryEnv,
  sql: AuthoritySql,
  raw: unknown,
  capture?: (source: ShelfSource) => void,
) {
  const input = raw as {
    territory?: unknown;
    language?: unknown;
    includeUiMessages?: unknown;
    trace?: unknown;
  };
  if (
    !input ||
    typeof input !== "object" ||
    !["territory", "includeUiMessages|language|territory|trace"].includes(
      Object.keys(input).sort().join("|"),
    ) ||
    typeof input.territory !== "string" ||
    !isShelfTerritory(input.territory)
  )
    throw Error("recovery_homepage_scope_invalid");
  const territory = input.territory;
  const withContext = Object.keys(input).length === 4;
  if (
    withContext &&
    (typeof input.language !== "string" ||
      input.language.length > 512 ||
      !/^[A-Za-z0-9,;=*. _-]*$/.test(input.language) ||
      typeof input.includeUiMessages !== "boolean" ||
      typeof input.trace !== "string" ||
      !/^[a-f0-9]{32}$/.test(input.trace))
  )
    throw Error("recovery_homepage_context_invalid");
  const primary = env.PRIMARY_DB;
  if (!primary || typeof (primary as { withSession?: unknown }).withSession !== "function")
    throw Error("recovery_homepage_primary_unavailable");
  // Explicit batch statements must not be wrapped by the automatic grouping
  // proxy, and a rights-bearing batch must never hedge or reuse a receipt.
  const metrics = { calls: 0, statements: 0, bindingMs: 0, sqlMs: 0 };
  const started = performance.now();
  const db = ownerFirstPaintReadDb(
    primary as Parameters<typeof ownerFirstPaintReadDb>[0],
    metrics,
    false,
    "homepage-authority",
    withContext ? (input.trace as string) : undefined,
  );
  // Metadata page of the serving determination; rights use `territory`.
  const request = new Request(
    "https://owner.internal/api/fore/catalog?search=&sort=popular&page=1&limit=24",
    { headers: { "x-cove-client-country": rightsTerritory(territory)! } },
  );
  let allowed: RecoveryPresentationRow[] = [];
  let generation: Pick<ShelfSource, "catalog" | "ids"> | undefined;
  let cache: HomepageMetadataCache<CatalogRow> | undefined;
  if (
    env.CATALOG_QUERY_DB &&
    env.COVE_CATALOG_QUERY_DB_ID === "bbcc3141-9d92-4799-b30d-9b99d6e5529d"
  ) {
    cache = homepageMetadata.get(primary);
    if (!cache) {
      cache = new Map();
      homepageMetadata.set(primary, cache);
    }
  }
  const initialClock = withContext ? baselineClock(sql) : undefined;
  const contextReader = withContext
    ? await prepareHomepageContext(
        db,
        primary,
        new Request("https://owner.internal/api/fore/storefront/bootstrap", {
          headers: {
            "x-cove-client-country": territory,
            "accept-language": input.language as string,
          },
        }),
        input.includeUiMessages as boolean,
        env.COVE_HOMEPAGE_LOCALIZATION_REVISION_ENABLED === "1",
        input.trace as string,
      )
    : undefined;
  try {
    const response = await quarantineCatalogResponse(
      request,
      db,
      true,
      false,
      undefined,
      async (pageSql, args) => {
        const batch = await recoveryHomepageBatch<CatalogRow>(
          contextReader?.db || db,
          sql,
          territory,
          pageSql,
          args,
          cache,
          withContext ? (input.trace as string) : undefined,
        );
        if ("revision" in batch && batch.revision && batch.ids)
          generation = { catalog: batch.revision, ids: batch.ids };
        allowed = batch.allowed;
        return batch.metadata;
      },
    );
    const context = contextReader ? await contextReader.finish() : undefined;
    console.info(
      JSON.stringify({
        event: "recovery_durable_homepage",
        territory,
        trace: withContext ? input.trace : undefined,
        ...metrics,
        wallMs: performance.now() - started,
      }),
    );
    if (!response.ok) return response;
    const catalog = recoveryCatalogFromRows(
      (await response.json()) as StorefrontBootstrap["catalog"],
      allowed,
    );
    if (!withContext) return catalog;
    const catalogBody = await catalog.json();
    const finalClock = baselineClock(sql);
    if (
      !initialClock ||
      initialClock.ownerEpoch !== finalClock.ownerEpoch ||
      initialClock.withdrawalSequence !== finalClock.withdrawalSequence
    )
      throw Error("recovery_homepage_authority_changed");
    const locale = contextReader?.revision();
    if (capture && generation && locale && metrics.calls <= 2)
      capture({ ...generation, locale, allowed });
    return Response.json(
      { context, catalog: catalogBody, metrics },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    contextReader?.fail(error);
    throw error;
  }
}

// Independent presentation is intentionally enrolled only for the exact
// currently verified popular catalog contract. Every other request keeps the
// unchanged canonical query. The shadow never issues rights or asset grants.
type ShadowCatalogEnv = RecoveryEnv & {
  CATALOG_QUERY_DB?: CatalogDB;
  COVE_CATALOG_QUERY_DB_ID?: string;
  COVE_CATALOG_SHADOW_SERVING_ENABLED?: string;
  CATALOG_SHADOW_READER?: { fetch(request: Request): Promise<Response> };
  CATALOG_SHADOW_PROBE_TOKEN?: string;
};
type ShadowRevisionDb = {
  withSession(mode: "first-primary"): CatalogDB;
};
type ShadowPageReceipt = {
  generation: string;
  sourceEpoch: string;
  sourceRevision: number;
  checkedAt: number;
  count: number;
  next: number | null;
  results: CatalogBook[];
};
const shadowCatalogKeys = new Set([
  "q",
  "search",
  "sort",
  "page",
  "limit",
  "currency",
  "territory",
  "availability",
  "deferCount",
  "_vercel_share",
]);
async function independentPopularMetadata(
  request: Request,
  env: ShadowCatalogEnv,
  preview: boolean,
): Promise<Response | null> {
  const p = new URL(request.url).searchParams;
  const market = recoveryTerritory(request);
  const page = Number(p.get("page") || 1);
  const limit = Number(p.get("limit") || 24);
  if (
    request.method !== "GET" ||
    !rightsTerritory(market) ||
    [...p.keys()].some((key) => !shadowCatalogKeys.has(key) || p.getAll(key).length !== 1) ||
    !!p.get("q")?.trim() ||
    !!p.get("search")?.trim() ||
    !["popular", "bestselling"].includes(p.get("sort") || "popular") ||
    (p.get("availability") || "available") !== "available" ||
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 60 ||
    (page - 1) * limit >= recoveryCatalogRowLimit ||
    !env.CATALOG_SHADOW_READER ||
    !/^[a-f0-9]{64}$/.test(env.CATALOG_SHADOW_PROBE_TOKEN || "")
  )
    return null;
  // Use exactly the shared parser, including its whitespace and alias rules.
  // Page offsets are independently validated above, as in the canonical route.
  const filtersUrl = new URL(request.url);
  filtersUrl.searchParams.delete("page");
  const input = parseSearchInput(filtersUrl);
  if (!["popular", "bestselling"].includes(input.sort) || input.availability !== "available")
    return null;
  const primary = env.PRIMARY_DB as unknown as ShadowRevisionDb | undefined;
  if (typeof primary?.withSession !== "function") return null;
  const endpoint = new URL("https://catalog-shadow.internal/popular-revision");
  endpoint.search = new URLSearchParams({
    market: rightsTerritory(market)!,
    page: String(page),
    limit: String(limit),
  }).toString();
  const response = await env.CATALOG_SHADOW_READER.fetch(
    new Request(endpoint, {
      headers: { authorization: "Bearer " + env.CATALOG_SHADOW_PROBE_TOKEN },
      signal: AbortSignal.timeout(350),
    }),
  );
  if (!response.ok || response.headers.get("cache-control") !== "no-store") return null;
  const data = (await response.json()) as ShadowPageReceipt;
  const offset = (page - 1) * limit;
  const age = Date.now() - data.checkedAt;
  if (
    !/^[A-Za-z0-9_-]{1,80}$/.test(data.generation || "") ||
    !/^[a-f0-9]{32}$/.test(data.sourceEpoch || "") ||
    !Number.isSafeInteger(data.sourceRevision) ||
    data.sourceRevision < 0 ||
    !Number.isSafeInteger(data.checkedAt) ||
    age < 0 ||
    data.checkedAt <= 0 ||
    !Number.isSafeInteger(data.count) ||
    data.count < 0 ||
    !Array.isArray(data.results) ||
    data.results.length !== Math.min(limit, Math.max(0, data.count - offset)) ||
    data.next !== (offset + limit < data.count ? page + 1 : null)
  )
    return null;

  // A heartbeat is diagnostic, not a suppression receipt. The separate
  // revision-pinned port can return an older verified heartbeat; require an
  // exact live-primary revision match before any metadata reaches users.
  const receipt = (await primary
    .withSession("first-primary")
    .prepare("SELECT epoch,revision FROM cove_catalog_shadow_revision WHERE singleton=1")
    .bind()
    .all<{ epoch: string; revision: number }>()) as {
    success?: boolean;
    results: { epoch: string; revision: number }[];
    meta?: { served_by_primary?: boolean; rows_written?: number; changes?: number };
  };
  if (
    receipt.success !== true ||
    receipt.meta?.served_by_primary !== true ||
    (receipt.meta.rows_written ?? 0) !== 0 ||
    (receipt.meta.changes ?? 0) !== 0 ||
    receipt.results?.length !== 1 ||
    receipt.results[0].epoch !== data.sourceEpoch ||
    receipt.results[0].revision !== data.sourceRevision
  )
    return null;

  const results: CatalogBook[] = data.results.map((book) => {
    const id = book.sourceExternalId;
    if (
      typeof id !== "string" ||
      !/^(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id) ||
      book.productId !== "prd_gutenberg_" + id ||
      typeof book.id !== "string" ||
      book.publicProductId !== book.id ||
      typeof book.editionId !== "string" ||
      typeof book.title !== "string" ||
      !Array.isArray(book.languages) ||
      book.languages.length !== 1 ||
      typeof book.languages[0] !== "string" ||
      !Array.isArray(book.authors) ||
      book.authors.some((author) => typeof author.name !== "string")
    )
      throw Error("shadow_catalog_metadata_invalid");
    return {
      id: book.id,
      publicProductId: book.publicProductId,
      publicEditionId: book.publicEditionId || undefined,
      editionId: book.editionId,
      sourceExternalId: id,
      sourceName: "gutenberg",
      title: book.title,
      authors: book.authors.map((author) => ({ name: author.name })),
      languages: book.languages,
      subjects: [],
      bookshelves: [],
      formats: sourceCover({
        public_id: book.id,
        edition_public_id: book.publicEditionId || null,
        edition_id: book.editionId,
        source_external_id: id,
        title: book.title,
        language: book.languages[0],
        cover_url: book.formats?.["image/jpeg"] || null,
        authors_json: null,
      }),
      download_count: 0,
      downloadable: false,
      readingAvailability: { state: "unavailable" },
    };
  });
  const hasNext = data.next !== null;
  const defer = preview || p.get("deferCount") === "1";
  p.delete("_vercel_share");
  p.delete("deferCount");
  p.set("page", String(page + 1));
  return Response.json(
    {
      results,
      count: defer && hasNext ? offset + limit + 1 : data.count,
      countPending: defer && hasNext,
      next:
        hasNext && page * limit < recoveryCatalogRowLimit
          ? "/api/fore/catalog?" + p.toString()
          : null,
      cached: false,
      warning:
        "Catalog metadata only. Reading, downloads and purchases are unavailable while distribution rights are verified.",
      search: { queryId: null, backend: "metadata-only", processingTimeMs: 0, pageSize: limit },
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

// Only anonymous, non-search metadata can enter this isolate-local cache.
// Every reuse checks the canonical revision, then the caller obtains fresh
// Durable Object authorization. Never store the enriched response.
type Generation = { source_epoch: string; source_revision: number };
const pages = new Map<string, Generation & { body: string; expires: number }>();
function presentationKey(request: Request) {
  const country = recoveryTerritory(request);
  if (
    request.method !== "GET" ||
    !country ||
    !isShelfTerritory(country) ||
    request.headers.has("authorization") ||
    request.headers.has("cookie")
  )
    return null;
  const url = new URL(request.url);
  if (url.search.length > 320 || url.pathname !== "/api/fore/catalog") return null;
  for (const [field, value] of url.searchParams) {
    if ((field === "search" || field === "q") && value === "") continue;
    if (
      !["page", "limit", "sort", "language", "currency", "deferCount", "format"].includes(field) ||
      !/^[a-z0-9_-]{1,24}$/i.test(value)
    )
      return null;
  }
  return JSON.stringify(["metadata-v1", country, url.search]);
}
async function currentGeneration(env: ShadowCatalogEnv, generation: Generation) {
  const live = await (env.PRIMARY_DB as unknown as ShadowRevisionDb)
    .withSession("first-primary")
    .prepare("SELECT epoch,revision FROM cove_query_revision WHERE singleton=1")
    .first<{ epoch: string; revision: number }>();
  return live?.epoch === generation.source_epoch && live.revision === generation.source_revision;
}

/** Feature-gated customer integration. Unavailable, stale, mismatched and
 * unsupported independent reads retain the previous replica-eligible path.
 * Callers still run the original durable owner's fresh rights authorization. */
export async function quarantineCatalogPresentationResponse(
  request: Request,
  env: ShadowCatalogEnv,
  preview = false,
) {
  if (
    env.CATALOG_QUERY_DB &&
    env.COVE_CATALOG_QUERY_DB_ID === "bbcc3141-9d92-4799-b30d-9b99d6e5529d" &&
    !preview
  ) {
    let stage = "cache";
    const started = performance.now();
    try {
      const key = presentationKey(request);
      const cached = key ? pages.get(key) : undefined;
      if (cached && key) {
        if (cached.expires > Date.now() && (await currentGeneration(env, cached))) {
          console.info(
            JSON.stringify({
              event: "recovery_catalog_query_hit",
              cache: "hit",
              ms: performance.now() - started,
            }),
          );
          return new Response(cached.body, {
            headers: { "content-type": "application/json", "cache-control": "private, no-store" },
          });
        }
        pages.delete(key);
      }
      stage = "summary";
      // Reuse this session for summary, page and facets so D1 advances
      // its bookmark monotonically. Never transfer it across databases.
      const db = (
        env.CATALOG_QUERY_DB as unknown as {
          withSession(mode: "first-unconstrained"): CatalogDB;
        }
      ).withSession("first-unconstrained");
      const summary = (await db
        .prepare(
          "SELECT source_epoch,source_revision,s.* FROM cove_query_build CROSS JOIN cove_query_summary s WHERE singleton=1 AND state='verified' AND verified_at>0",
        )
        .all<QuerySummary & Generation>()) as {
        results: (QuerySummary & Generation)[];
        success: boolean;
        meta?: { served_by_primary?: boolean; rows_written?: number; changes?: number };
      };
      const receipt = summary.results[0];
      if (
        summary.success === true &&
        summary.results.length === 1 &&
        typeof summary.meta?.served_by_primary === "boolean" &&
        !summary.meta.rows_written &&
        !summary.meta.changes &&
        receipt &&
        /^[a-f0-9]{32}$/.test(receipt.source_epoch) &&
        Number.isSafeInteger(receipt.source_revision)
      ) {
        stage = "page";
        const response = await quarantineCatalogResponse(request, db, preview, true, receipt);
        stage = "generation";
        if (await currentGeneration(env, receipt)) {
          if (key && response.ok) {
            const body = await response.text();
            if (body.length <= 65536) {
              if (pages.size >= 64) pages.delete(pages.keys().next().value!);
              pages.set(key, {
                body,
                source_epoch: receipt.source_epoch,
                source_revision: receipt.source_revision,
                expires: Date.now() + 30000,
              });
            }
            console.info(
              JSON.stringify({
                event: "recovery_catalog_query_hit",
                cache: "miss",
                summaryPrimary: summary.meta.served_by_primary,
                ms: performance.now() - started,
              }),
            );
            return new Response(body, { headers: response.headers });
          }
          console.info(
            JSON.stringify({
              event: "recovery_catalog_query_hit",
              cache: "bypass",
              summaryPrimary: summary.meta.served_by_primary,
              ms: performance.now() - started,
            }),
          );
          return response;
        }
      }
    } catch (error) {
      reportCatalogFailure(stage, error, started);
    }
    // Stale snapshots may include suppressed titles. Re-read on the primary.
    // Emit an explicit fallback event even when a revision differs normally;
    // an isolated-query hit is not evidence that every request is isolated.
    console.warn(JSON.stringify({ event: "recovery_catalog_query_fallback" }));
    try {
      return await quarantineCatalogResponse(
        request,
        (env.PRIMARY_DB as unknown as ShadowRevisionDb).withSession("first-primary"),
        preview,
        true,
      );
    } catch (error) {
      reportCatalogFailure("primary_fallback", error, started);
      throw error;
    }
  }
  if (env.COVE_CATALOG_SHADOW_SERVING_ENABLED === "1") {
    try {
      const result = await independentPopularMetadata(request, env, preview);
      if (result) {
        console.info(JSON.stringify({ event: "recovery_catalog_independent_hit" }));
        return result;
      }
    } catch {
      console.warn(JSON.stringify({ event: "recovery_catalog_independent_fallback" }));
    }
  }
  return quarantineCatalogReplicaResponse(request, env.PRIMARY_DB, preview);
}

function reportCatalogFailure(stage: string, error: unknown, started: number) {
  // Never serialize D1 messages, SQL, search terms or account identifiers.
  const message = error instanceof Error ? error.message : "";
  const category = /overload|too many resources/i.test(message)
    ? "capacity"
    : /timeout|timed out/i.test(message)
      ? "timeout"
      : /no such (table|column|index)/i.test(message)
        ? "schema"
        : /D1_ERROR/i.test(message)
          ? "database"
          : "other";
  console.warn(
    JSON.stringify({
      event: "recovery_catalog_query_error",
      stage,
      category,
      ms: performance.now() - started,
    }),
  );
}
