import type { CatalogDB } from "../features/fore/catalog-model.server";
import { resolveProductRights, type SalesChannel } from "../features/fore/rights.server";
import {
  baselineClock,
  baselineDigest,
  hashLegalBaseline,
  type BaselineScope,
} from "./current-legal-owner-baseline";
import type { AuthoritySql } from "./legal-authority-core";
import { publicDomainEdition } from "./public-domain-edition";
export type OwnerProduct = {
  productId: string;
  editionId: string;
  format: string;
  status: string;
  sourceName: string;
  sourceItemId: string;
};
export type OwnerInventoryRow = BaselineScope & {
  source: string;
  sourceItemId: string;
  artifactSha256: string | null;
  policySha256: string | null;
  canonicalAllowed: boolean;
  outstandingHold: boolean;
  /** "public-domain" only when the owner's own determination holds for this
   * exact scope. Licensed scopes are null here: they need signed review. */
  basis: "public-domain" | null;
  basisSha256: string | null;
};
const scopeKey = (x: BaselineScope) =>
  JSON.stringify([x.productId, x.territory, x.format, x.channel]);
function source(p: OwnerProduct) {
  if (p.sourceName !== "gutenberg")
    return ["publisher", "publishing", "commercial"].includes(p.sourceName) ? "contract" : null;
  return /^pgca_/.test(p.sourceItemId)
    ? "pg_ca"
    : /^pgau_/.test(p.sourceItemId)
      ? "pg_au"
      : /^pgeu_/.test(p.sourceItemId)
        ? "pg_eu"
        : "pg_us";
}
export async function currentCanonicalLegalFacts(
  db: CatalogDB,
  sql: AuthoritySql,
  scope: BaselineScope,
  atMs = Date.now(),
) {
  const deny = {
    edition: null,
    artifactSha256: null,
    policySha256: null,
    canonicalAllowed: false,
    outstandingHold: true,
  };
  if (
    !scope ||
    typeof scope.productId !== "string" ||
    !/^[A-Z]{2}$/.test(scope.territory) ||
    !["ebook", "audiobook"].includes(scope.format) ||
    !["retail", "subscription", "library"].includes(scope.channel) ||
    !Number.isSafeInteger(atMs)
  )
    return deny;
  const clock = baselineClock(sql);
  const unchanged = () => {
    const at = baselineClock(sql);
    return at.ownerEpoch === clock.ownerEpoch && at.withdrawalSequence === clock.withdrawalSequence;
  };
  const p = await db
    .prepare(
      "SELECT id productId,edition_id editionId,format,storefront_status status,source_name sourceName,source_external_id sourceItemId FROM products WHERE id=?",
    )
    .bind(scope.productId)
    .first<OwnerProduct>();
  if (!unchanged() || !p || p.format !== scope.format || !source(p)) return deny;
  const assets = await db
    .prepare(
      "SELECT av.sha256 FROM digital_assets da JOIN asset_versions av ON av.id=da.current_version_id AND av.asset_id=da.id WHERE da.edition_id=? AND da.kind=? ORDER BY da.id",
    )
    .bind(p.editionId, scope.format === "ebook" ? "epub" : "audio")
    .all<{ sha256: string | null }>();
  if (!unchanged()) return deny;
  const a = assets.results || [],
    artifactSha256 = a.length === 1 && baselineDigest(a[0].sha256) ? a[0].sha256 : null;
  const decision = await resolveProductRights(db, scope.productId, scope.territory, {
    salesChannel: scope.channel as SalesChannel,
    at: new Date(atMs).toISOString(),
    persist: false,
  });
  if (!unchanged()) return deny;
  const edition =
    // Every Gutenberg-derived ebook gets the same territory-scoped
    // public-domain determination; no title-specific allowlist.
    scope.format === "ebook" && source(p)?.startsWith("pg_") && decision.allowed
      ? await db
          .prepare(
            `SELECT e.language, c.source_id sourceId, c.source_item_id sourceItemId,
      g.id grantId, ge.id evidenceId, e.id editionId, ge.territory_code territory,
      1 sourceApproved
      FROM editions e JOIN gutenberg_source_cache c ON c.id=?
      JOIN gutenberg_rights_evidence ge ON ge.id=c.rights_evidence_id AND ge.cache_id=c.id
      JOIN rights_grants g ON g.edition_id=e.id AND g.source_evidence_id=ge.id
      WHERE e.id=? AND g.id=? AND ge.id=? AND ge.source_id=c.source_id
      AND ge.source_item_id=c.source_item_id AND ge.status='approved' AND c.source_id=?
      AND ge.determination='public-domain' AND ge.territory_code=?
      AND c.copyright=0 AND c.rights_status='public-domain' AND c.commercial_use_status='approved'
      AND c.ingest_status='active' AND e.release_status='available'
      AND e.canonical_public_domain=1 AND e.edition_type='canonical_public_domain'
      AND EXISTS(SELECT 1 FROM catalog_search_documents WHERE product_id=? AND suppressed=0 AND availability='available')
      AND EXISTS(SELECT 1 FROM storefront_markets WHERE country_code=? AND market_status='active')
      AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) WHERE value=?)`,
          )
          .bind(
            p.sourceItemId,
            p.editionId,
            decision.grantId,
            decision.sourceEvidenceId,
            source(p),
            scope.territory,
            p.productId,
            scope.territory,
            scope.territory,
          )
          .first<Record<string, unknown>>()
      : null;
  const policySha256 = await hashLegalBaseline({ product: p, decision });
  if (!unchanged()) return deny;
  const withdrawn =
    sql
      .exec("SELECT 1 FROM cove_market_withdrawals WHERE territory=? LIMIT 1", scope.territory)
      .toArray().length > 0;
  const pending =
    sql
      .exec(
        "SELECT 1 FROM cove_publication_commands WHERE product_id=? AND state='pending' LIMIT 1",
        p.productId,
      )
      .toArray().length > 0;
  const productHold =
    p.sourceName === "gutenberg"
      ? sql
          .exec(
            "SELECT 1 FROM cove_legal_fences WHERE source_id=? AND territory IN (?,'*') AND verdict='deny' LIMIT 1",
            p.sourceItemId,
            scope.territory,
          )
          .toArray().length > 0
      : sql
          .exec(
            "SELECT 1 FROM cove_commercial_authority WHERE product_id=? AND verdict='deny' LIMIT 1",
            p.productId,
          )
          .toArray().length > 0;
  const subject =
    sql
      .exec(
        "SELECT 1 FROM cove_commercial_subject_denials WHERE (subject_kind='grant' AND subject_id=?) OR (subject_kind='contract' AND subject_id=?) LIMIT 1",
        decision.grantId,
        decision.contractId,
      )
      .toArray().length > 0;
  const retired =
    sql
      .exec(
        "SELECT 1 FROM cove_commercial_retired_evidence WHERE product_id=? AND grant_id=? AND contract_id=? AND contract_version_id=? LIMIT 1",
        p.productId,
        decision.grantId,
        decision.contractId,
        decision.contractVersionId,
      )
      .toArray().length > 0;
  return {
    edition: edition
      ? {
          ...edition,
          licenseType: decision.licenseType,
          contractId: decision.contractId,
          contractVersionId: decision.contractVersionId,
        }
      : null,
    artifactSha256,
    policySha256,
    canonicalAllowed: p.status === "active" && decision.allowed && !!artifactSha256,
    outstandingHold:
      withdrawn ||
      pending ||
      productHold ||
      subject ||
      retired ||
      (!!edition &&
        sql
          .exec(
            "SELECT 1 FROM cove_commercial_authority WHERE product_id=? AND verdict='deny' LIMIT 1",
            p.productId,
          )
          .toArray().length > 0),
  };
}
// Within one clock-fenced capture page, identical read-only statements return
// identical rows, so share them (and in-flight promises) across scopes. The
// three channels and repeated territories otherwise re-read the same rows.
function pageReadCache(db: CatalogDB): CatalogDB {
  const memo = new Map<string, Promise<unknown>>();
  const readOnly = (q: string) => /^\s*(SELECT|WITH)\b/i.test(q);
  const wrap = (q: string, args: unknown[], raw: ReturnType<CatalogDB["prepare"]>) => {
    const once = <T>(kind: string, run: () => Promise<T>): Promise<T> => {
      if (!readOnly(q)) return run();
      const key = kind + "\u0000" + q + "\u0000" + JSON.stringify(args);
      let hit = memo.get(key) as Promise<T> | undefined;
      if (!hit) {
        hit = run();
        memo.set(key, hit);
        hit.catch(() => memo.delete(key));
      }
      return hit;
    };
    const stmt: ReturnType<CatalogDB["prepare"]> = {
      bind: (...v: unknown[]) => wrap(q, v, raw.bind(...v)),
      first: <T>() => once("first", () => raw.first<T>()),
      all: <T>() => once("all", () => raw.all<T>()),
      run: () => raw.run(),
    };
    return stmt;
  };
  return { prepare: (q: string) => wrap(q, [], db.prepare(q)), batch: (x) => db.batch(x) };
}
const SCOPE_PAGE = 512;
const SCOPE_PRODUCT_WINDOW = 256;
const SCOPE_WINDOW_FIRST =
  "SELECT id FROM products WHERE id>=? AND format IN ('ebook','audiobook') ORDER BY id LIMIT ?";
const SCOPE_WINDOW_NEXT =
  "SELECT id FROM products WHERE id>? AND format IN ('ebook','audiobook') ORDER BY id LIMIT ?";
// The scope inventory page: the first 512 (product, territory, format,
// channel) scopes after the cursor, in that order. A single query keyed only
// by the four-column cursor could use no index, so every page joined and
// sorted the whole catalog (~700k rows read per page). The same join is now run
// over consecutive windows of product ids taken from the primary key, so each
// page reads only the products it returns. Rows, order and page boundaries are
// unchanged; scripts/check-legal-inventory-scope-pages.mjs compares both forms.
const SCOPE_ROWS = `SELECT DISTINCT p.id productId,p.edition_id editionId,p.format,p.storefront_status status,p.source_name sourceName,p.source_external_id sourceItemId,t.territory_code territory,c.channel
    FROM products p JOIN rights_grants g ON g.edition_id=p.edition_id AND g.format=p.format JOIN rights_grant_territories t ON t.grant_id=g.id
    CROSS JOIN (SELECT 'retail' channel UNION ALL SELECT 'subscription' UNION ALL SELECT 'library') c
    WHERE p.id BETWEEN ? AND ? AND p.format IN ('ebook','audiobook') AND length(t.territory_code)=2 AND t.territory_code<>'ZZ' AND (p.id,t.territory_code,p.format,c.channel)>(?,?,?,?)
    ORDER BY p.id,t.territory_code,p.format,c.channel LIMIT ?`;
type ScopeRow = OwnerProduct & { territory: string; channel: string };
export async function canonicalScopeRows(
  db: CatalogDB,
  cursor: string[],
  window = SCOPE_PRODUCT_WINDOW,
): Promise<ScopeRow[]> {
  const found: ScopeRow[] = [];
  let after: string | null = null;
  while (found.length < SCOPE_PAGE) {
    const ids: { id: string }[] =
      (
        await db
          .prepare(after === null ? SCOPE_WINDOW_FIRST : SCOPE_WINDOW_NEXT)
          .bind(after === null ? cursor[0] : after, window)
          .all<{ id: string }>()
      ).results || [];
    if (!ids.length) break;
    const first: string = ids[0].id,
      last: string = ids[ids.length - 1].id;
    const page = await db
      .prepare(SCOPE_ROWS)
      .bind(first, last, ...cursor, SCOPE_PAGE - found.length)
      .all<ScopeRow>();
    found.push(...(page.results || []));
    if (ids.length < window) break;
    after = last;
  }
  return found;
}
export async function captureCanonicalLegalInventoryPage(
  db: CatalogDB,
  sql: AuthoritySql,
  input: {
    phase: "products" | "scopes";
    cursor: string;
    ownerEpoch: number;
    withdrawalSequence: number;
    atMs: number;
  },
) {
  const check = () => {
    const c = baselineClock(sql);
    if (c.ownerEpoch !== input.ownerEpoch || c.withdrawalSequence !== input.withdrawalSequence)
      throw Error("owner_inventory_clock_changed");
  };
  check();
  if (input.phase === "products") {
    const result = await db
      .prepare(
        "SELECT id productId,edition_id editionId,format,storefront_status status,source_name sourceName,source_external_id sourceItemId FROM products WHERE id>? ORDER BY id LIMIT 128",
      )
      .bind(input.cursor)
      .all<OwnerProduct>();
    check();
    const rows = result.results || [];
    return {
      kind: "products" as const,
      rows,
      nextCursor: rows.at(-1)?.productId || input.cursor,
      done: rows.length === 0,
    };
  }
  let cursor: string[];
  try {
    cursor = input.cursor ? JSON.parse(input.cursor) : ["", "", "", ""];
  } catch {
    throw Error("owner_inventory_cursor");
  }
  if (!Array.isArray(cursor) || cursor.length !== 4 || cursor.some((x) => typeof x !== "string"))
    throw Error("owner_inventory_cursor");
  const found = await canonicalScopeRows(db, cursor);
  check();
  const rows: OwnerInventoryRow[] = [];
  // Bounded parallel fact reads: same per-scope checks and clock fence, in
  // the original deterministic order. The caller yields on D1 overload.
  const SCOPE_CONCURRENCY = 64;
  const cached = pageReadCache(db);
  const built: OwnerInventoryRow[] = new Array(found.length);
  let next = 0;
  const worker = async () => {
    while (next < found.length) {
      const i = next++;
      const p = found[i];
      const s = {
        productId: p.productId,
        territory: p.territory,
        format: p.format,
        channel: p.channel,
      };
      const facts = await currentCanonicalLegalFacts(cached, sql, s, input.atMs);
      check();
      const determination = publicDomainEdition(s, facts);
      built[i] = {
        ...s,
        source: source(p) || "contract",
        sourceItemId: p.sourceItemId,
        artifactSha256: facts.artifactSha256,
        policySha256: facts.policySha256,
        canonicalAllowed: facts.canonicalAllowed,
        outstandingHold: facts.outstandingHold,
        basis: determination ? determination.basis : null,
        basisSha256: determination ? await hashLegalBaseline(determination) : null,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(SCOPE_CONCURRENCY, found.length) }, worker));
  check();
  rows.push(...built);
  const last = found.at(-1);
  return {
    kind: "scopes" as const,
    rows,
    nextCursor: last ? scopeKey(last) : input.cursor,
    done: found.length === 0,
  };
}
