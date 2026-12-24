import type { CatalogDB } from "./catalog-model.server";
import { batchedAll, cachedByIds, chunk } from "./d1-batched-reads";
import {
  tasteControlsSchema,
  literaryKey,
  featureMatchesTag,
  satisfactionEvidence,
  type LiteraryFeature,
  type ReaderTaste,
} from "./discovery-engine";

export async function loadTasteControls(db: CatalogDB, userId: string | null) {
  if (!userId) return tasteControlsSchema.parse({});
  const row = await db
    .prepare("SELECT preferences_json FROM recommendation_taste_controls WHERE user_id=?")
    .bind(userId)
    .first<{ preferences_json: string }>();
  return tasteControlsSchema.parse(row ? JSON.parse(row.preferences_json) : {});
}
export async function saveTasteControls(db: CatalogDB, userId: string, raw: unknown) {
  const controls = tasteControlsSchema.parse(raw);
  await db
    .prepare(
      `INSERT INTO recommendation_taste_controls(user_id,preferences_json,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET preferences_json=excluded.preferences_json,revision=revision+1,updated_at=excluded.updated_at`,
    )
    .bind(userId, JSON.stringify(controls), new Date().toISOString())
    .run();
  return controls;
}
const literaryFeatureSql = (ids: string[]) =>
  `SELECT product_id,dimension,feature,confidence FROM recommendation_book_features WHERE product_id IN (${ids.map(() => "?").join(",")})`;
const genreFeatureSql = (ids: string[]) =>
  `SELECT p.id product_id,lower(n.name) feature,MIN(0.5,e.confidence) confidence FROM products p JOIN edition_taxonomy_nodes e ON e.edition_id=p.edition_id JOIN storefront_taxonomy_nodes n ON n.id=e.taxonomy_node_id WHERE p.id IN (${ids.map(() => "?").join(",")}) AND n.visible=1 AND e.confidence>=0.25`;
type FeatureRow = LiteraryFeature & { product_id: string };
type GenreRow = { product_id: string; feature: string; confidence: number };

export async function loadLiteraryFeatures(db: CatalogDB, ids: string[]) {
  const result = new Map<string, LiteraryFeature[]>();
  // D1 has a small bind parameter budget: 80 ids per statement, all sent in one batch.
  const parts = chunk(ids.filter(Boolean), 80);
  const rows = await batchedAll<FeatureRow>(
    db,
    parts.map((part) => db.prepare(literaryFeatureSql(part)).bind(...part)),
  );
  for (const row of rows.flat())
    result.set(row.product_id, [...(result.get(row.product_id) || []), row]);
  return result;
}
/** Catalog genres are metadata evidence, never substitutes for inferred themes or style. */
export async function loadDiscoveryFeatures(db: CatalogDB, ids: string[]) {
  return cachedByIds(db, "discovery-features", ids, async (missing) => {
    const parts = chunk(missing, 80);
    // Inferred features and catalog genres for every chunk in one round trip.
    const rows = await batchedAll<FeatureRow | GenreRow>(db, [
      ...parts.map((part) => db.prepare(literaryFeatureSql(part)).bind(...part)),
      ...parts.map((part) => db.prepare(genreFeatureSql(part)).bind(...part)),
    ]);
    const features = new Map<string, LiteraryFeature[]>();
    for (const row of rows.slice(0, parts.length).flat() as FeatureRow[])
      features.set(row.product_id, [...(features.get(row.product_id) || []), row]);
    for (const row of rows.slice(parts.length).flat() as GenreRow[])
      features.set(row.product_id, [
        ...(features.get(row.product_id) || []),
        { dimension: "genres", feature: row.feature, confidence: row.confidence },
      ]);
    return features;
  });
}
export async function buildLiteraryTaste(
  db: CatalogDB,
  userId: string | null,
  features?: Map<string, LiteraryFeature[]>,
) {
  const taste: ReaderTaste = new Map();
  if (!userId) return taste;
  const rows = await db
    .prepare(
      `SELECT product_id,event_type,value,occurred_at FROM recommendation_events WHERE user_id=? AND occurred_at>=datetime('now','-365 days') AND occurred_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=recommendation_events.user_id),'') ORDER BY occurred_at DESC LIMIT 1000`,
    )
    .bind(userId)
    .all<{ product_id: string; event_type: string; value: number | null; occurred_at: string }>();
  const states = await db
    .prepare(
      `SELECT s.product_id,s.status,s.progress,s.updated_at,r.rating_steps FROM reading_states s LEFT JOIN reviews r ON r.user_id=s.user_id AND r.book_id=s.external_book_id WHERE s.user_id=? AND s.updated_at>COALESCE((SELECT reset_at FROM recommendation_learning_boundaries WHERE user_id=s.user_id),'') ORDER BY s.updated_at DESC LIMIT 300`,
    )
    .bind(userId)
    .all<{
      product_id: string;
      status: string;
      progress: number;
      updated_at: string;
      rating_steps: number | null;
    }>();
  const observed = new Set(rows.results.map((r) => r.product_id));
  for (const state of states.results) {
    if (observed.has(state.product_id)) continue;
    const type =
      state.rating_steps != null
        ? "rating"
        : state.status === "finished"
          ? "completion"
          : state.progress > 0.1
            ? "read_progress"
            : "read_start";
    rows.results.push({
      product_id: state.product_id,
      event_type: type,
      value: state.rating_steps == null ? null : state.rating_steps / 2,
      occurred_at: state.updated_at,
    });
  }
  const bookFeatures =
    features ||
    (await loadDiscoveryFeatures(db, [...new Set(rows.results.map((x) => x.product_id))]));
  const books = new Map<string, { long: number; recent: number; explicit: boolean }>();
  // Latest explicit satisfaction wins over earlier behavior, including an earlier rating.
  for (const row of rows.results) {
    const state = books.get(row.product_id) || { long: 0, recent: 0, explicit: false };
    if (state.explicit) continue;
    const value = satisfactionEvidence(row.event_type, row.value);
    if (!value) continue;
    const age = Math.max(0, (Date.now() - Date.parse(row.occurred_at)) / 86400000);
    if (!Number.isFinite(age)) continue;
    const explicit = ["rating", "loved", "not_for_me", "recommend", "abandon"].includes(
      row.event_type,
    );
    if (explicit) {
      state.long = 0;
      state.recent = 0;
      state.explicit = true;
    }
    state.long = Math.max(
      -8,
      Math.min(explicit ? 8 : 3, state.long + value * Math.pow(0.5, age / 180)),
    );
    state.recent = Math.max(
      -8,
      Math.min(explicit ? 8 : 3, state.recent + value * Math.pow(0.5, age / 14)),
    );
    books.set(row.product_id, state);
  }
  for (const [id, state] of books)
    for (const f of bookFeatures.get(id) || []) {
      const key = literaryKey(f),
        old = taste.get(key) || { long: 0, recent: 0, observations: 0 };
      old.long += state.long * f.confidence;
      old.recent += state.recent * f.confidence;
      old.observations++;
      taste.set(key, old);
    }
  return taste;
}
const TAXONOMY_PAGE = 200;
const TAXONOMY_WALK_LIMIT = 3000;
/**
 * Large markets: walk each genre's (taxonomy_node_id, edition_id) index in
 * bounded pages instead of collecting the whole genre (tens of thousands of
 * rows for broad genres). Every page is checked against the CURRENT live
 * rights view. An unread member of a genre sorts after that genre's last read
 * edition, so the 60 lowest eligible editions are final once they sit at or
 * below every open boundary; an exhausted genre was read completely. Product
 * ids mirror edition ids (prd_x / ed_x), so this is the first 60 by product id.
 */
async function taxonomyWalk(db: CatalogDB, nodeIds: string[], territory: string) {
  const nodes = [...new Set(nodeIds)].slice(0, 20);
  const last = new Map<string, string>(nodes.map((n) => [n, ""]));
  const open = new Set(nodes);
  const eligible = new Map<string, string>(); // product id -> edition_id
  const byEdition = (a: [string, string], b: [string, string]) =>
    a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : 1;
  const ids = (rows: Array<[string, string]>) =>
    rows
      .slice(0, 60)
      .map(([id]) => id)
      .sort();
  let read = 0;
  // One round reads the next page of several genres in one batch, then checks
  // every edition of the round against live rights in one query: two calls
  // per round instead of two per genre page. The result does not depend on
  // read order (it is the first 60 eligible editions below every open
  // boundary), so reading more genres per round never changes it.
  const readRound = async (round: string[]) => {
    const pages = await batchedAll<{ edition_id: string }>(
      db,
      round.map((node) =>
        db
          .prepare(
            "SELECT edition_id FROM edition_taxonomy_nodes WHERE taxonomy_node_id=? AND edition_id>? AND confidence>=0.25 ORDER BY edition_id LIMIT ?",
          )
          .bind(node, last.get(node) || "", TAXONOMY_PAGE),
      ),
    );
    const editions = new Set<string>();
    round.forEach((node, i) => {
      const page = pages[i].map((r) => String(r.edition_id));
      read += page.length;
      if (page.length < TAXONOMY_PAGE) open.delete(node);
      if (page.length) last.set(node, page[page.length - 1]);
      for (const edition of page) editions.add(edition);
    });
    if (!editions.size) return;
    const live = await db
      .prepare(
        `SELECT p.id,p.edition_id FROM json_each(?) j JOIN products p ON p.edition_id=j.value
        WHERE p.storefront_status='active' AND EXISTS(
          SELECT 1 FROM retail_product_availability_rows live
          WHERE live.product_id=p.id AND live.territory_code=upper(?))`,
      )
      .bind(JSON.stringify([...editions]), territory)
      .all<{ id: string; edition_id: string }>();
    for (const r of live.results) eligible.set(String(r.id), String(r.edition_id));
  };
  await readRound(nodes);
  for (;;) {
    const boundary = [...open].reduce<string | null>(
      (low, n) => (low === null || last.get(n)! < low ? last.get(n)! : low),
      null,
    );
    const all = [...eligible.entries()].sort(byEdition);
    const settled = boundary === null ? all : all.filter(([, edition]) => edition <= boundary);
    if (settled.length >= 60 || !open.size) return ids(settled);
    // Pathological genre (nearly everything unavailable): best effort, bounded.
    if (read >= TAXONOMY_WALK_LIMIT) return ids(all);
    // Advance the open genres from the lowest boundary up, within the read budget.
    const next = [...open].sort((a, b) =>
      last.get(a)! < last.get(b)! ? -1 : last.get(a)! > last.get(b)! ? 1 : a < b ? -1 : 1,
    );
    const budget = Math.max(1, Math.floor((TAXONOMY_WALK_LIMIT - read) / TAXONOMY_PAGE));
    await readRound(next.slice(0, budget));
  }
}

/**
 * An exact, live-rights selection of the first 60 taxonomy candidates.
 *
 * Large markets walk each genre's index in bounded pages (taxonomyWalk). In
 * markets with <=1000 live grant rows, the territory-seeded query is already
 * bounded by those grants. Neither reads a whole genre or the whole catalog.
 */
async function rightsExactTaxonomyCandidates(
  db: CatalogDB,
  nodeIds: string[],
  territory: string,
): Promise<string[]> {
  if (!nodeIds.length) return [];
  const marks = nodeIds.map(() => "?").join(",");
  const threshold = await db
    .prepare(
      "SELECT COUNT(*) grant_count FROM (SELECT 1 FROM rights_grant_territories WHERE territory_code=upper(?) LIMIT 1001)",
    )
    .bind(territory)
    .first<{ grant_count: number }>();
  if (Number(threshold?.grant_count || 0) > 1000) return taxonomyWalk(db, nodeIds, territory);

  // Grant rows are a superset for the territory, never authorization.
  // All contract dates/languages, format, status, revocation and evidence
  // restrictions are still enforced by the live view before release.
  const complete = await db
    .prepare(
      `SELECT DISTINCT p.id FROM rights_grant_territories rgt
      JOIN rights_grants rg ON rg.id=rgt.grant_id
      JOIN products p ON p.edition_id=rg.edition_id
      JOIN edition_taxonomy_nodes e ON e.edition_id=p.edition_id
      WHERE rgt.territory_code=upper(?) AND rg.sales_channel='retail'
        AND e.taxonomy_node_id IN (${marks}) AND e.confidence>=0.25
        AND p.storefront_status='active'
        AND EXISTS(
          SELECT 1 FROM retail_product_availability_rows live
          WHERE live.product_id=p.id AND live.territory_code=upper(?)
        ) ORDER BY p.id LIMIT 60`,
    )
    .bind(territory, ...nodeIds, territory)
    .all<{ id: string }>();
  return complete.results.map((r) => r.id);
}

export async function retrieveLiteraryCandidates(
  db: CatalogDB,
  terms: LiteraryFeature[],
  territory: string,
) {
  const ids = new Set<string>();
  // Each lookup uses the inverted index, rather than scanning catalog JSON at serve time.
  const dimensions = [...new Set(terms.map((t) => t.dimension))].slice(0, 6);
  // Every dimension's lookup (and the genre names) goes in one batch; the
  // candidates are still added in dimension order.
  const statements: ReturnType<CatalogDB["prepare"]>[] = [];
  const slot = new Map<string, number>();
  for (const dimension of dimensions) {
    slot.set(dimension, statements.length);
    if (dimension === "genres") {
      statements.push(
        db.prepare("SELECT id,lower(name) name FROM storefront_taxonomy_nodes WHERE visible=1"),
      );
      continue;
    }
    const features = [
      ...new Set(terms.filter((t) => t.dimension === dimension).map((t) => t.feature)),
    ].slice(0, 20);
    // Each feature reads at most its 80 most confident books from the index, so
    // a common feature never pulls thousands of rows (and rights checks) per request.
    // The rights check uses the _rows view: the DISTINCT retail_product_availability
    // view cannot be filtered first and materializes every availability row.
    const perFeature = features
      .map(
        () =>
          "SELECT * FROM (SELECT product_id,confidence FROM recommendation_book_features WHERE dimension=? AND feature=? ORDER BY confidence DESC LIMIT 80)",
      )
      .join(" UNION ALL ");
    statements.push(
      db
        .prepare(
          `SELECT f.product_id,MAX(f.confidence) confidence FROM (${perFeature}) f JOIN products p ON p.id=f.product_id WHERE p.storefront_status='active' AND EXISTS(SELECT 1 FROM retail_product_availability_rows a WHERE a.product_id=f.product_id AND a.territory_code=upper(?)) GROUP BY f.product_id ORDER BY confidence DESC,f.product_id LIMIT 40`,
        )
        .bind(...features.flatMap((feature) => [dimension, feature]), territory),
    );
  }
  const results = await batchedAll<Record<string, unknown>>(db, statements);
  for (const dimension of dimensions) {
    const rows = results[slot.get(dimension)!];
    if (dimension === "genres") {
      const tags = terms
        .filter((t) => t.dimension === "genres")
        .map((t) => t.feature)
        .slice(0, 20);
      const nodes = rows
        .map((n) => ({ id: String(n.id), name: String(n.name) }))
        .filter((n) =>
          tags.some((t) =>
            featureMatchesTag({ dimension: "genres", feature: n.name, confidence: 1 }, t),
          ),
        )
        .slice(0, 20);
      if (nodes.length) {
        const candidates = await rightsExactTaxonomyCandidates(
          db,
          nodes.map((n) => n.id),
          territory,
        );
        candidates.forEach((id) => ids.add(id));
      }
      continue;
    }
    for (const row of rows) ids.add(String(row.product_id));
  }
  return [...ids].slice(0, 200);
}

export async function literaryDiscoveryStatus(db: CatalogDB) {
  const [profiles, indexed, signals] = await Promise.all([
    db
      .prepare(
        "SELECT status,coverage,COUNT(*) count FROM literary_profiles GROUP BY status,coverage",
      )
      .all(),
    db
      .prepare(
        "SELECT COUNT(DISTINCT product_id) books,COUNT(*) features FROM recommendation_book_features",
      )
      .first(),
    db
      .prepare(
        "SELECT event_type,COUNT(*) count FROM recommendation_events WHERE occurred_at>=datetime('now','-30 days') AND event_type IN ('rating','loved','not_for_me','abandon','recommend','completion') GROUP BY event_type",
      )
      .all(),
  ]);
  return {
    version: "cove-discovery-v1",
    profiles: profiles.results,
    indexed,
    signals30d: signals.results,
    calibration:
      "Uncalibrated baseline unless an evaluated discoveryRanker is explicitly activated",
    intentMode:
      "Exact evidence tags and reading-time clauses; arbitrary conversation is not yet supported",
  };
}
