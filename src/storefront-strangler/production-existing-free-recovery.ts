/* Existing production source-backed public-domain recovery, reconciled from version 43d5f2dd. */
import { baselineClock } from "./current-legal-owner-baseline";
import { marketIsWithdrawn } from "./market-authority-core";
import { ownerUserIdPattern } from "./owner-user-id";
import { validateStoredEpub } from "../features/fore/stored-epub.server";
import { fetchGutenbergEpub } from "../features/fore/api.server";
import { EpubReadError, MAX_READER_EPUB_BYTES, readReaderEpub } from "../features/fore/epub-limits";
import { sha256Hex } from "../features/fore/gutenberg-federation.server";
import {
  PRODUCTION_OWNER_OBJECT,
  type ProductionPersistenceEnv,
} from "./production-persistence-enrollment";
import type { AuthoritySql } from "./legal-authority-core";
import { territoryExtensionCleared } from "./territory-extension";
import { isExtendedTerritory, marketCurrency, rightsTerritory } from "./territory-shelf";
import type { CatalogBook } from "../features/fore/client";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import type { CatalogDB } from "../features/fore/catalog-model.server";

export type RecoveryEnv = ProductionPersistenceEnv;
type ScopeInput = { territory: string; ids: string[] };
type RecoveryFileInput = { territory: string; productId: string; download: boolean };
type RecoveryGrantInput = { territory: string; productId: string; userId: string };
export type RecoveryDbRow = {
  productId: string;
  publicId: string | null;
  sourceId: string;
  editionId: string;
  objectKey: string | null;
  assetHash: string | null;
  downloadable: number;
  grantId: string;
  currency: string;
  versionNumber: number;
  sourceUrl: string | null;
};
type RecoveryRow = RecoveryDbRow & { readingState: "stored" | "on-demand" };
export type RecoveryPresentationRow = Omit<RecoveryRow, "objectKey" | "assetHash" | "sourceUrl">;

function recoveryDb(env: RecoveryEnv) {
  if (!env.PRIMARY_DB) throw Error("existing_free_primary_unavailable");
  return env.PRIMARY_DB;
}
async function ownerCall(env: RecoveryEnv, path: string, value: unknown): Promise<Response> {
  if (!env.LEGAL_AUTHORITY || !env.COVE_RIGHTS_OWNER_SECRET)
    throw Error("existing_free_owner_unavailable");
  return env.LEGAL_AUTHORITY.getByName(PRODUCTION_OWNER_OBJECT).fetch(
    new Request("https://legal-authority.internal" + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.COVE_RIGHTS_OWNER_SECRET,
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      body: JSON.stringify(value),
    }),
  );
}
export const recoveryFreePath = "/production/existing-free-authorizations";
export const recoveryHomepagePath = "/production/existing-free-homepage";
export const recoveryFilePath = "/production/existing-free-epub";
export const recoveryGrantPath = "/catalog/private-grant-free-library";
export const recoveryFreeSql =
  "SELECT p.id productId,p.public_id publicId,p.source_external_id sourceId,e.id editionId,av.object_key objectKey,av.sha256 assetHash,da.downloadable downloadable,g.id grantId,sm.default_currency currency,av.version_number versionNumber,av.source_url sourceUrl\nFROM products p INDEXED BY sqlite_autoindex_products_1 CROSS JOIN editions e ON e.id=p.edition_id CROSS JOIN gutenberg_source_cache c ON c.id=p.source_external_id\nCROSS JOIN rights_grants g ON g.edition_id=e.id JOIN rights_grant_territories gt ON gt.grant_id=g.id\nCROSS JOIN gutenberg_rights_evidence ge ON ge.id=g.source_evidence_id AND ge.cache_id=c.id AND ge.source_id=c.source_id AND ge.source_item_id=c.source_item_id\nCROSS JOIN digital_assets da ON da.edition_id=e.id AND da.kind='epub' JOIN asset_versions av ON av.id=da.current_version_id AND av.asset_id=da.id\nCROSS JOIN storefront_markets sm ON sm.country_code=gt.territory_code\nWHERE p.id IN (__IDS__) AND EXISTS(SELECT 1 FROM catalog_search_documents visible WHERE visible.product_id=p.id AND visible.suppressed=0 AND visible.availability='available') AND p.source_name='gutenberg' AND p.id='prd_gutenberg_'||c.id AND e.id='ed_gutenberg_'||c.id AND p.format='ebook' AND p.storefront_status='active' AND e.release_status='available'\nAND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.copyright=0 AND ((c.source_id='pg_us' AND gt.territory_code='US') OR (c.source_id='pg_au' AND gt.territory_code='AU' AND c.canonicalization_version='regional-gutenberg-v2'))\nAND c.rights_evidence_id=ge.id AND ge.status='approved' AND ge.determination='public-domain' AND ge.territory_code=gt.territory_code AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=gt.territory_code)\nAND gt.territory_code=? AND sm.market_status='active' AND g.status='active' AND g.decision='allow' AND g.license_type='public-domain' AND g.source='gutenberg-'||c.source_id||'-public-domain' AND g.format='ebook' AND g.sales_channel='retail' AND g.contract_id IS NULL AND g.contract_version_id IS NULL AND g.drm_requirement='none' AND (g.starts_at IS NULL OR g.starts_at<=?) AND (g.ends_at IS NULL OR g.ends_at>?)\nAND NOT EXISTS(SELECT 1 FROM rights_grants other CROSS JOIN rights_grant_territories ot ON ot.grant_id=other.id WHERE other.edition_id=e.id AND other.format='ebook' AND other.sales_channel='retail' AND ot.territory_code=gt.territory_code AND other.status='active' AND (other.starts_at IS NULL OR other.starts_at<=?) AND (other.ends_at IS NULL OR other.ends_at>?) AND (other.decision='deny' OR other.contract_id IS NOT NULL OR other.license_type<>'public-domain'))\nAND EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1 AND o.sales_channel='retail' AND o.offer_type='public-domain' AND o.amount_minor=0 AND (o.starts_at IS NULL OR o.starts_at<=?) AND (o.ends_at IS NULL OR o.ends_at>?))\nAND NOT EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1 AND o.sales_channel='retail' AND o.amount_minor<>0 AND (o.starts_at IS NULL OR o.starts_at<=?) AND (o.ends_at IS NULL OR o.ends_at>?))\nAND ((av.object_key IS NOT NULL AND length(av.sha256)=64) OR (c.source_id='pg_us' AND gt.territory_code='US' AND av.object_key IS NULL AND av.sha256 IS NULL AND av.source_url='https://www.gutenberg.org/ebooks/'||c.id||'.epub3.images')) AND da.drm_status='none' AND e.drm_status='none'";
export function recoveryTerritory(request: Request) {
  const territory = (request.headers.get("x-cove-client-country") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(territory) && !["ZZ", "XX", "T1"].includes(territory) ? territory : null;
}
export function recoveryJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}
export async function recoveryFreeRows(env: RecoveryEnv, sql: AuthoritySql, raw: unknown) {
  const input = raw as ScopeInput;
  if (
    !input ||
    !/^[A-Z]{2}$/.test(input.territory || "") ||
    !Array.isArray(input.ids) ||
    input.ids.length > 60 ||
    input.ids.some(
      (id) =>
        typeof id !== "string" ||
        !/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id),
    )
  )
    throw Error("free_scope_invalid");
  const ids = [...new Set(input.ids)];
  const rights = rightsTerritory(input.territory);
  if (!ids.length || !rights || marketIsWithdrawn(sql, input.territory)) return [];
  const clock = baselineClock(sql);
  const at = new Date().toISOString();
  const result = await recoveryDb(env)
    .prepare(recoveryFreeSql.replace("__IDS__", ids.map(() => "?").join(",")))
    .bind(...ids, rights, at, at, at, at, at, at, at, at)
    .all<RecoveryDbRow>();
  return filterCurrentRecoveryRows(sql, input.territory, clock, result.results);
}

/** Fresh durable vetoes shared by the original delivery/grant path and the
 * bounded homepage-only read. No authority result survives an epoch change. */
export function filterCurrentRecoveryRows(
  sql: AuthoritySql,
  territory: string,
  clock: ReturnType<typeof baselineClock>,
  rows: RecoveryDbRow[],
  compact = false,
) {
  const now = baselineClock(sql);
  const rights = rightsTerritory(territory);
  if (
    !rights ||
    now.ownerEpoch !== clock.ownerEpoch ||
    now.withdrawalSequence !== clock.withdrawalSequence ||
    marketIsWithdrawn(sql, territory)
  )
    return [];
  // An extended country is served only through the US determination, and
  // only for titles whose owner-held term determination includes it. A
  // fence on either the country or the underlying US determination denies.
  const extended = isExtendedTerritory(territory);
  const cleared = extended
    ? territoryExtensionCleared(
        sql,
        territory,
        rows.map((row) => row.sourceId),
      )
    : null;
  const currency = extended ? marketCurrency(territory) : null;
  // One synchronous DO read instead of four separate local SQL calls per
  // candidate. These are the identical deny-first predicates; no positive
  // authority is retained and no async boundary separates clock and veto.
  const denied =
    compact && rows.length
      ? new Set(
          sql
            .exec(
              "SELECT CAST(j.key AS INTEGER) idx FROM json_each(?) j WHERE " +
                "EXISTS(SELECT 1 FROM cove_legal_fences WHERE source_id=json_extract(j.value,'$.sourceId') AND territory IN (?,?,'*') AND verdict='deny') OR " +
                "EXISTS(SELECT 1 FROM cove_publication_commands WHERE product_id=json_extract(j.value,'$.productId') AND state='pending') OR " +
                "EXISTS(SELECT 1 FROM cove_commercial_subject_denials WHERE subject_kind='grant' AND subject_id=json_extract(j.value,'$.grantId')) OR " +
                "EXISTS(SELECT 1 FROM cove_commercial_authority WHERE product_id=json_extract(j.value,'$.productId') AND verdict='deny')",
              JSON.stringify(
                rows.map(({ sourceId, productId, grantId }) => ({ sourceId, productId, grantId })),
              ),
              territory,
              rights,
            )
            .toArray()
            .map((row) => Number(row.idx)),
        )
      : null;
  const allowed: RecoveryRow[] = [];
  for (const [index, row] of rows.entries()) {
    if (denied?.has(index)) continue;
    if (cleared && !cleared.has(row.sourceId)) continue;
    const stored =
      /^[a-f0-9]{64}$/.test(row.assetHash || "") &&
      row.objectKey === "epubs/" + row.sourceId + ".epub";
    const onDemand =
      rights === "US" &&
      /^[1-9][0-9]{0,9}$/.test(row.sourceId) &&
      row.objectKey === null &&
      row.assetHash === null &&
      row.sourceUrl === "https://www.gutenberg.org/ebooks/" + row.sourceId + ".epub3.images";
    if (!stored && !onDemand) continue;

    if (
      !denied &&
      sql
        .exec(
          "SELECT 1 FROM cove_legal_fences WHERE source_id=? AND territory IN (?,?,'*') AND verdict='deny' LIMIT 1",
          row.sourceId,
          territory,
          rights,
        )
        .toArray().length
    )
      continue;
    if (
      !denied &&
      sql
        .exec(
          "SELECT 1 FROM cove_publication_commands WHERE product_id=? AND state='pending' LIMIT 1",
          row.productId,
        )
        .toArray().length
    )
      continue;
    if (
      !denied &&
      sql
        .exec(
          "SELECT 1 FROM cove_commercial_subject_denials WHERE subject_kind='grant' AND subject_id=? LIMIT 1",
          row.grantId,
        )
        .toArray().length
    )
      continue;
    if (
      !denied &&
      sql
        .exec(
          "SELECT 1 FROM cove_commercial_authority WHERE product_id=? AND verdict='deny' LIMIT 1",
          row.productId,
        )
        .toArray().length
    )
      continue;
    allowed.push({
      ...row,
      ...(currency ? { currency } : {}),
      readingState: stored ? "stored" : "on-demand",
    });
  }
  return allowed.filter((row, i) => allowed.findIndex((x) => x.productId === row.productId) === i);
}
type HomepageRevision = { epoch: string; revision: number };
type HomepageMetadata = { source_external_id: string };
export type HomepageMetadataCache<T extends HomepageMetadata> = Map<
  string,
  {
    scope: string;
    revision: HomepageRevision;
    rows: T[];
  }
>;
const homepageRevisionSql = "SELECT epoch,revision FROM cove_query_revision WHERE singleton=1";
function checkedHomepageRevision(raw: unknown): HomepageRevision | null {
  const row = raw as HomepageRevision;
  return row &&
    /^[a-f0-9]{32}$/.test(row.epoch) &&
    Number.isSafeInteger(row.revision) &&
    row.revision >= 0
    ? row
    : null;
}
function homepageIds(rows: HomepageMetadata[]) {
  return [
    ...new Set(
      rows
        .slice(0, 24)
        .map((row) => "prd_gutenberg_" + row.source_external_id)
        .filter((id) => /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id)),
    ),
  ];
}
type HomepageBatchReceipt<T> = { results: T[]; meta?: { rows_written?: number } };
function homepageReceipt(raw: unknown, length: number) {
  const rows = raw as HomepageBatchReceipt<unknown>[];
  if (
    !Array.isArray(rows) ||
    rows.length !== length ||
    rows.some((row) => !row || !Array.isArray(row.results) || (row.meta?.rows_written ?? 0) !== 0)
  )
    throw Error("recovery_homepage_batch_invalid");
  return rows;
}

/** Cache only exact nonauthorizing metadata, never rights or availability.
 * On a hit one primary batch reads the current source revision and computes
 * current rights for the previously selected IDs. No positive receipt is
 * retained. An unchanged source revision proves page ordering and metadata
 * are unchanged; all rights, time windows and durable vetoes are re-read.
 * The primary revision triggers cover every relation in the fixed page plan.
 * On a generation change, execute the original exact page/rights batch.
 */
export async function recoveryHomepageBatch<T extends HomepageMetadata>(
  db: CatalogDB,
  sql: AuthoritySql,
  territory: string,
  pageSql: string,
  pageArgs: unknown[],
  cache?: HomepageMetadataCache<T>,
  trace?: string,
) {
  const rightsScope = rightsTerritory(territory);
  if (
    !rightsScope ||
    !pageSql.startsWith("SELECT COALESCE(p.public_id,p.id) public_id,") ||
    !pageSql.endsWith(" LIMIT ? OFFSET ?") ||
    pageArgs.at(-2) !== 25 ||
    pageArgs.at(-1) !== 0
  )
    throw Error("recovery_homepage_scope_invalid");
  const page = db.prepare(pageSql).bind(...pageArgs);
  if (marketIsWithdrawn(sql, territory))
    return { metadata: await page.all<T>(), allowed: [] as RecoveryRow[] };
  const scope = JSON.stringify([pageSql, pageArgs]);
  // Metadata is nonauthorizing and identical for every country served by the
  // same determination, so it is keyed by that determination (bounded to US
  // and AU). Rights, fences and withdrawals below remain per `territory`.
  const cached = cache?.get(rightsScope);
  if (cached && cached.scope === scope) {
    const clock = baselineClock(sql);
    const at = new Date().toISOString();
    const ids = homepageIds(cached.rows);
    // Revision and rights are evaluated in the same primary transaction.
    // A changed revision suppresses the speculative rights query itself.
    const authority = db
      .prepare(
        recoveryFreeSql.replace("__IDS__", ids.length ? ids.map(() => "?").join(",") : "NULL") +
          " AND EXISTS(SELECT 1 FROM cove_query_revision WHERE singleton=1 AND epoch=? AND revision=?)",
      )
      .bind(
        ...ids,
        rightsScope,
        at,
        at,
        at,
        at,
        at,
        at,
        at,
        at,
        cached.revision.epoch,
        cached.revision.revision,
      );
    const rows = homepageReceipt(
      await db.batch([db.prepare(homepageRevisionSql).bind(), authority]),
      2,
    );
    const revision =
      rows[0].results.length === 1 ? checkedHomepageRevision(rows[0].results[0]) : null;
    if (
      revision?.epoch === cached.revision.epoch &&
      revision.revision === cached.revision.revision
    ) {
      const allowed = rows[1].results as RecoveryDbRow[];
      if (allowed.some((row) => !ids.includes(row.productId)))
        throw Error("recovery_homepage_batch_scope_mismatch");
      console.info(
        JSON.stringify({
          event: "cove_homepage_metadata_v1",
          trace,
          cache: "hit",
          epoch: revision.epoch,
          revision: revision.revision,
        }),
      );
      return {
        revision,
        ids,
        metadata: { results: cached.rows },
        allowed: filterCurrentRecoveryRows(sql, territory, clock, allowed, true),
      };
    }
    // Never return stale metadata or authority. Retire only the entry this
    // invocation inspected; an interleaved request may already replace it.
    if (cache?.get(rightsScope) === cached) cache.delete(rightsScope);
  }
  const clock = baselineClock(sql);
  const at = new Date().toISOString();
  const candidateSql = "SELECT 'prd_gutenberg_'||source_external_id FROM (" + pageSql + ")";
  const authority = db
    .prepare(recoveryFreeSql.replace("__IDS__", candidateSql))
    .bind(...pageArgs.slice(0, -2), 24, 0, rightsScope, at, at, at, at, at, at, at, at);
  const results = homepageReceipt(
    await db.batch(
      cache ? [page, authority, db.prepare(homepageRevisionSql).bind()] : [page, authority],
    ),
    cache ? 3 : 2,
  );
  const metadata = results[0] as HomepageBatchReceipt<T>;
  const rights = results[1].results as RecoveryDbRow[];
  if (metadata.results.length > 25) throw Error("recovery_homepage_batch_invalid");
  const ids = homepageIds(metadata.results);
  if (rights.some((row) => !ids.includes(row.productId)))
    throw Error("recovery_homepage_batch_scope_mismatch");
  const revision =
    results[2]?.results.length === 1 ? checkedHomepageRevision(results[2].results[0]) : null;
  if (
    cache &&
    revision &&
    new TextEncoder().encode(JSON.stringify(metadata.results)).length <= 131072
  )
    cache.set(rightsScope, { scope, revision, rows: metadata.results });
  console.info(
    JSON.stringify({
      event: "cove_homepage_metadata_v1",
      trace,
      cache: cache ? "miss" : "disabled",
      epoch: revision?.epoch,
      revision: revision?.revision,
    }),
  );
  return {
    revision,
    ids,
    metadata,
    allowed: filterCurrentRecoveryRows(sql, territory, clock, rights, true),
  };
}

export function recoveryOwnerHomepage(
  env: RecoveryEnv,
  territory: string,
  context?: { language: string; includeUiMessages: boolean; trace: string },
) {
  return ownerCall(env, recoveryHomepagePath, { territory, ...context });
}

export async function recoveryOwnerRows(env: RecoveryEnv, territory: string | null, ids: string[]) {
  if (!territory || !ids.length) return [];
  const response = await ownerCall(env, recoveryFreePath, { territory, ids });
  if (!response.ok) throw Error("existing_free_owner_unavailable");
  const data = (await response.json()) as { rows?: RecoveryPresentationRow[] };
  if (!Array.isArray(data.rows)) throw Error("existing_free_owner_invalid");
  return data.rows;
}
export function recoveryProductLookup(ref: string): [string, string[]] {
  if (/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(ref))
    return [
      "SELECT id FROM products INDEXED BY sqlite_autoindex_products_1 WHERE id=? AND source_name='gutenberg'",
      [ref],
    ];
  if (/^prd_[A-Za-z0-9_-]{1,150}$/.test(ref))
    return [
      "SELECT id FROM products INDEXED BY idx_products_public_id WHERE public_id=? AND public_id IS NOT NULL AND source_name='gutenberg'",
      [ref],
    ];
  return [
    "SELECT id FROM products INDEXED BY idx_products_source WHERE source_name='gutenberg' AND source_external_id=?",
    [ref],
  ];
}
export async function recoveryProduct(env: RecoveryEnv, ref: string) {
  if (!/^(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90}|prd_[A-Za-z0-9_-]{1,150})$/.test(ref)) return null;
  const [sql, binds] = recoveryProductLookup(ref);
  const row = await recoveryDb(env)
    .prepare(sql)
    .bind(...binds)
    .first<{ id: string }>();
  return row && /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(row.id)
    ? row.id
    : null;
}
export function recoveryAvailableBook(
  book: CatalogBook,
  row: RecoveryPresentationRow,
): CatalogBook {
  return {
    ...book,
    productId: row.productId,
    editionId: row.editionId,
    sourceExternalId: row.sourceId,
    sourceName: "gutenberg",
    copyright: false,
    offer: { type: "public-domain", amountMinor: 0, currency: row.currency },
    downloadable: !!row.downloadable,
    readingAvailability: { state: row.readingState },
    formats: {
      ...book.formats,
      ...(row.readingState === "stored" && !book.formats?.["image/webp"]
        ? {
            "image/webp":
              "/api/fore/books/" + encodeURIComponent(row.publicId || row.productId) + "/cover",
          }
        : {}),
      "application/epub+zip":
        "/api/fore/books/" + encodeURIComponent(row.publicId || row.productId) + "/epub",
    },
  };
}
export async function recoveryCatalog(env: RecoveryEnv, request: Request, response: Response) {
  if (!response.ok) return response;
  const data = (await response.json()) as StorefrontBootstrap["catalog"];
  if (!data.results.length) {
    delete data.warning;
    return recoveryJson(data);
  }
  const ids = data.results
    .map((b) => "prd_gutenberg_" + b.sourceExternalId)
    .filter((id) => /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id));
  const allowed = await recoveryOwnerRows(env, recoveryTerritory(request), ids);
  return recoveryCatalogFromRows(data, allowed);
}

export function recoveryCatalogFromRows(
  data: StorefrontBootstrap["catalog"],
  allowed: RecoveryPresentationRow[],
) {
  if (!data.results.length) {
    delete data.warning;
    return recoveryJson(data);
  }
  const byId = new Map(allowed.map((r) => [r.productId, r]));
  data.results = data.results.map((b) => {
    const r = byId.get("prd_gutenberg_" + b.sourceExternalId);
    return r ? recoveryAvailableBook(b, r) : b;
  });
  delete data.warning;
  if (data.search) data.search.backend = allowed.length ? "d1-free-rights" : "metadata-only";
  return recoveryJson(data);
}
// Complete only an interrupted, previously validated US ingestion. The caller
// is the existing physical legal owner, not a new SQL or storage credential.
// Both the earlier source digest and the current asset linkage must agree.
async function reconcileStoredUsEpub(
  env: RecoveryEnv,
  sql: AuthoritySql,
  scope: ScopeInput,
  row: RecoveryRow,
  actualHash: string,
  size: number,
) {
  if (
    scope.territory !== "US" ||
    !/^[1-9][0-9]{0,9}$/.test(row.sourceId) ||
    row.versionNumber !== 1 ||
    row.productId !== "prd_gutenberg_" + row.sourceId ||
    row.editionId !== "ed_gutenberg_" + row.sourceId ||
    row.objectKey !== "epubs/" + row.sourceId + ".epub" ||
    !/^[a-f0-9]{64}$/.test(actualHash) ||
    !/^[a-f0-9]{64}$/.test(row.assetHash || "") ||
    actualHash === row.assetHash
  )
    return false;
  const current = (await recoveryFreeRows(env, sql, scope))[0];
  if (
    !current ||
    current.assetHash !== row.assetHash ||
    current.objectKey !== row.objectKey ||
    current.versionNumber !== row.versionNumber
  )
    return false;
  const db = recoveryDb(env);
  const versionId = "assetver_epub_gutenberg_" + row.sourceId;
  const guard = `SELECT 1 FROM gutenberg_source_cache c
    JOIN products p ON p.source_external_id=c.id AND p.source_name='gutenberg'
    JOIN digital_assets da ON da.edition_id=p.edition_id AND da.kind='epub'
    JOIN gutenberg_rights_evidence ge ON ge.id=c.rights_evidence_id AND ge.cache_id=c.id
    WHERE c.id=? AND p.id=? AND p.edition_id=? AND da.current_version_id=?
      AND c.source_id='pg_us' AND c.copyright=0 AND c.rights_status='public-domain'
      AND c.commercial_use_status='approved' AND c.ingest_status='active'
      AND c.rights_territories_json='["US"]' AND c.canonicalization_version='pgus-upstream-v1'
      AND c.epub_cached_at IS NOT NULL AND c.content_hash=?
      AND (c.epub_status='completed' OR
        (c.epub_status='failed' AND c.epub_last_error='Catalog normalization requires private authority.'))
      AND ge.status='approved' AND ge.determination='public-domain' AND ge.territory_code='US'`;
  const args = [row.sourceId, row.productId, row.editionId, versionId, actualHash];
  await db.batch([
    db
      .prepare(
        "UPDATE asset_versions SET sha256=?,size_bytes=? WHERE id=? AND version_number=1 AND object_key=? AND sha256=? AND EXISTS(" +
          guard +
          ")",
      )
      .bind(actualHash, size, versionId, row.objectKey, row.assetHash, ...args),
    db
      .prepare(
        "UPDATE gutenberg_source_cache SET epub_status='completed',epub_last_error='',epub_next_attempt_at='' WHERE id=? AND content_hash=? AND EXISTS(" +
          guard +
          ") AND EXISTS(SELECT 1 FROM asset_versions av WHERE av.id=? AND av.object_key=? AND av.sha256=?)",
      )
      .bind(row.sourceId, actualHash, ...args, versionId, row.objectKey, actualHash),
  ]);
  const repaired = (await recoveryFreeRows(env, sql, scope))[0];
  return (
    !!repaired &&
    repaired.assetHash === actualHash &&
    repaired.objectKey === row.objectKey &&
    repaired.versionNumber === row.versionNumber
  );
}

export async function recoveryFile(env: RecoveryEnv, sql: AuthoritySql, raw: unknown) {
  const input = raw as RecoveryFileInput;
  if (!input || typeof input.productId !== "string" || typeof input.download !== "boolean")
    return recoveryJson({ error: "Invalid book." }, 400);
  const scope = { territory: input.territory, ids: [input.productId] };
  const rows = await recoveryFreeRows(env, sql, scope),
    row = rows[0];
  if (!row || (input.download && !row.downloadable))
    return recoveryJson({ error: "This edition is unavailable in your storefront." }, 451);
  let bytes;
  let expectedHash = row.assetHash;
  if (row.readingState === "stored") {
    if (!env.BUCKET || !row.objectKey) throw Error("existing_free_storage_unavailable");
    const object = await env.BUCKET.get(row.objectKey);
    if (!object) return recoveryJson({ error: "This EPUB is not currently stored." }, 404);
    if (object.size > MAX_READER_EPUB_BYTES)
      return recoveryJson({ error: "EPUB exceeds the file size limit." }, 413);
    bytes = await readReaderEpub(new Response(object.body), object.size);
    await validateStoredEpub(bytes);
    const actualHash = await sha256Hex(bytes);
    if (actualHash !== row.assetHash) {
      if (!(await reconcileStoredUsEpub(env, sql, scope, row, actualHash, bytes.byteLength)))
        return recoveryJson({ error: "Stored EPUB integrity verification failed." }, 503);
      expectedHash = actualHash;
    }
  } else {
    // Existing vetted US public-domain source only. No regional or paid fallback.
    if (!row.sourceUrl) throw Error("existing_free_source_unavailable");
    const upstream = await fetchGutenbergEpub(
      row.sourceUrl,
      { ...env, DB: recoveryDb(env) },
      "pg_us",
    );
    if (!upstream.ok) {
      await upstream.body?.cancel();
      return recoveryJson(
        { error: "The original public-domain EPUB source is temporarily unavailable." },
        502,
      );
    }
    try {
      bytes = await readReaderEpub(upstream);
    } catch (error) {
      if (error instanceof EpubReadError)
        return recoveryJson({ error: error.message }, error.status);
      throw error;
    }
    await validateStoredEpub(bytes);
  }
  const latest = (await recoveryFreeRows(env, sql, scope))[0];
  if (
    !latest ||
    latest.assetHash !== expectedHash ||
    latest.objectKey !== row.objectKey ||
    latest.sourceUrl !== row.sourceUrl ||
    (input.download && !latest.downloadable)
  )
    return recoveryJson({ error: "This edition is no longer available." }, 451);
  return new Response(bytes, {
    headers: {
      "content-type": "application/epub+zip",
      "content-length": String(bytes.length),
      "cache-control": "private, no-store",
      "content-disposition":
        (input.download ? "attachment" : "inline") + '; filename="fore-' + row.sourceId + '.epub"',
      "x-cove-asset-version": String(row.versionNumber),
      "x-content-type-options": "nosniff",
    },
  });
}
export async function recoveryGrant(env: RecoveryEnv, sql: AuthoritySql, raw: unknown) {
  const input = raw as RecoveryGrantInput;
  if (
    !input ||
    !ownerUserIdPattern.test(input.userId || "") ||
    !/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(input.productId || "")
  )
    return recoveryJson({ error: "Invalid library acquisition." }, 400);
  const scope = { territory: input.territory, ids: [input.productId] };
  const row = (await recoveryFreeRows(env, sql, scope))[0];
  if (!row) return recoveryJson({ error: "Public-domain access unavailable." }, 451);
  const at = new Date().toISOString();
  const result = await recoveryDb(env)
    .prepare(
      "INSERT INTO entitlements(id,user_id,product_id,entitlement_type,status,source,granted_at,updated_at) SELECT ?,?,p.id,'public-domain','active','gutenberg',?,? FROM products p JOIN gutenberg_source_cache c ON c.id=? WHERE p.id=? AND p.source_name='gutenberg' AND c.id=p.source_external_id AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.rights_evidence_id IS NOT NULL AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) j WHERE upper(j.value)=?) AND NOT EXISTS(SELECT 1 FROM entitlements prior WHERE prior.user_id=? AND prior.product_id=p.id AND prior.entitlement_type='public-domain' AND prior.status='revoked') ON CONFLICT(user_id,product_id,entitlement_type) WHERE status='active' DO NOTHING",
    )
    .bind(
      crypto.randomUUID(),
      input.userId,
      at,
      at,
      row.sourceId,
      row.productId,
      rightsTerritory(input.territory),
      input.userId,
    )
    .run();
  const live = await recoveryDb(env)
    .prepare(
      "SELECT 1 ok FROM entitlements WHERE user_id=? AND product_id=? AND entitlement_type='public-domain' AND status='active' LIMIT 1",
    )
    .bind(input.userId, row.productId)
    .first();
  if (!live || !(await recoveryFreeRows(env, sql, scope)).length)
    return recoveryJson({ error: "Library acquisition denied." }, 451);
  return recoveryJson({
    schema: "cove.owner-free-library-entitlement.v1",
    ownerFirst: true,
    userId: input.userId,
    productId: row.productId,
    saved: true,
    applied: Number((result as { meta?: { changes?: number } }).meta?.changes || 0) === 1,
  });
}

// Existing Gutenberg audiobook rights are independent of the linked ebook.
// The private owner checks current source/market vetoes on every delivery.
export const recoveryAudioPath = "/production/existing-us-audio";
export async function recoveryAudioIds(env: RecoveryEnv, sql: AuthoritySql, raw: unknown) {
  const input = raw as { territory?: string; editionId?: string; bookId?: string; text?: boolean };
  if (!input || input.territory !== "US" || marketIsWithdrawn(sql, "US")) return [];
  const clock = baselineClock(sql);
  const { results } = await recoveryDb(env)
    .prepare(
      "SELECT id,gutenberg_id,book_id,source_url FROM audio_editions WHERE rights=? AND (? IS NULL OR id=?) AND (? IS NULL OR book_id=?) LIMIT 501",
    )
    .bind(
      "Public domain in the USA.",
      input.editionId || null,
      input.editionId || null,
      input.bookId || null,
      input.bookId || null,
    )
    .all<{ id: string; gutenberg_id: string; book_id: string | null; source_url: string }>();
  if (results.length > 500) throw Error("audio_recovery_inventory_bound");
  const allowed: string[] = [];
  for (const row of results) {
    if (!/^[1-9][0-9]{0,8}$/.test(row.gutenberg_id) || row.id !== "pg-" + row.gutenberg_id)
      continue;
    let url: URL;
    try {
      url = new URL(row.source_url);
    } catch {
      continue;
    }
    if (
      url.origin !== "https://www.gutenberg.org" ||
      !url.pathname.endsWith("/" + row.gutenberg_id)
    )
      continue;
    if (
      sql
        .exec(
          "SELECT 1 FROM cove_legal_fences WHERE source_id=? AND territory IN ('US','*') AND verdict='deny' LIMIT 1",
          row.gutenberg_id,
        )
        .toArray().length
    )
      continue;
    if (input.text) {
      if (!row.book_id || !/^[1-9][0-9]{0,8}$/.test(row.book_id)) continue;
      if (
        !(
          await recoveryFreeRows(env, sql, {
            territory: "US",
            ids: ["prd_gutenberg_" + row.book_id],
          })
        ).length
      )
        continue;
    }
    allowed.push(row.id);
  }
  const latest = baselineClock(sql);
  return latest.ownerEpoch === clock.ownerEpoch &&
    latest.withdrawalSequence === clock.withdrawalSequence &&
    !marketIsWithdrawn(sql, "US")
    ? allowed
    : [];
}
