import type { CatalogDB } from "../features/fore/catalog-model.server";
import {
  buildSqlFilters,
  parseSearchInput,
  type SearchInput,
  type SearchFacets,
} from "../features/fore/search.server";

export type QuerySummary = {
  total: number;
  source_epoch?: string;
  source_revision?: number;
} & Record<keyof SearchFacets, string | null>;
const baseline = buildSqlFilters({
  ...parseSearchInput(new URL("https://catalog.invalid/")),
  territory: "",
  currency: "",
});
export function defaultScope(filters: ReturnType<typeof buildSqlFilters>) {
  return JSON.stringify(filters) === JSON.stringify(baseline);
}
// Filter from the matching edition index instead of probing every product
// when a selected category has few or no members.
export function categorySource(input: SearchInput) {
  return (
    " FROM (SELECT DISTINCT ec.edition_id FROM categories c JOIN edition_categories ec ON ec.category_id=c.id WHERE c.name IN (" +
    input.categories.map(() => "?").join(",") +
    ")) selected CROSS JOIN products p ON p.edition_id=selected.edition_id CROSS JOIN catalog_search_documents d ON d.product_id=p.id CROSS JOIN editions e ON e.id=p.edition_id"
  );
}
// Exact aggregates should start from a selected relation, not scan every
// catalog document and execute a correlated membership lookup for each row.
// FTS must retain its match-driven plan. Removing the consumed predicate
// from the shared parser also removes exactly its corresponding bind values.
export function catalogAggregatePlan(input: SearchInput, joins: string) {
  if (!joins.includes("catalog_search_fts")) {
    if (input.taxonomy.length) {
      const source =
        " FROM (SELECT DISTINCT et.edition_id FROM storefront_taxonomy_nodes tn JOIN edition_taxonomy_nodes et ON et.taxonomy_node_id=tn.id WHERE tn.path IN (" +
        input.taxonomy.map(() => "?").join(",") +
        ")) selected CROSS JOIN products p ON p.edition_id=selected.edition_id CROSS JOIN catalog_search_documents d ON d.product_id=p.id CROSS JOIN editions e ON e.id=p.edition_id";
      const filters = buildSqlFilters({ ...input, taxonomy: [] });
      return { source, where: filters.where, binds: [...input.taxonomy, ...filters.binds] };
    }
    if (input.categories.length) {
      const filters = buildSqlFilters({ ...input, categories: [] });
      return {
        source: categorySource(input),
        where: filters.where,
        binds: [...input.categories, ...filters.binds],
      };
    }
  }
  const filters = buildSqlFilters(input);
  return { source: joins, ...filters };
}
// Share one scan across dimensions with identical predicates. An active facet
// excludes its own selection while retaining territory, FTS and all other filters.
export async function queryFacetsWithCount(
  db: CatalogDB,
  input: SearchInput,
  joins: string,
  scope: string[],
  params: unknown[],
  summary?: QuerySummary,
): Promise<{ facets: SearchFacets; total: number }> {
  // Start from the already materialized matching editions. Otherwise SQLite
  // can scan every category/language membership before probing the candidate.
  const specs = {
    categories:
      "SELECT c.name value,count(DISTINCT x.product_id) count FROM candidate x CROSS JOIN edition_categories ec ON ec.edition_id=x.edition_id CROSS JOIN categories c ON c.id=ec.category_id GROUP BY c.name ORDER BY count DESC,value LIMIT 40",
    languages:
      "SELECT el.language_code value,count(DISTINCT x.product_id) count FROM candidate x CROSS JOIN edition_languages el ON el.edition_id=x.edition_id AND el.kind='content' GROUP BY el.language_code ORDER BY count DESC,value LIMIT 30",
    publishers:
      "SELECT publisher value,count(*) count FROM candidate WHERE publisher<>'' GROUP BY publisher ORDER BY count DESC,value LIMIT 30",
    series:
      "SELECT s.name value,count(DISTINCT x.product_id) count FROM candidate x CROSS JOIN series_memberships sm ON sm.edition_id=x.edition_id CROSS JOIN series s ON s.id=sm.series_id GROUP BY s.name ORDER BY count DESC,value LIMIT 30",
    formats:
      "SELECT format value,count(*) count FROM candidate GROUP BY format ORDER BY count DESC,value LIMIT 20",
    availability:
      "SELECT availability value,count(*) count FROM candidate GROUP BY availability ORDER BY count DESC,value LIMIT 10",
    price:
      "SELECT json_object('min',min(price_minor),'max',max(price_minor),'currency',max(currency)) FROM candidate HAVING count(*)>0",
  };
  const result: Record<string, unknown> = {};
  const full = buildSqlFilters(input);
  const fullId = JSON.stringify([full.where, full.binds]);
  let total: number | undefined;
  const groups = new Map<
    string,
    { where: string[]; binds: unknown[]; fields: string[]; source: string }
  >();
  for (const key of Object.keys(specs) as (keyof typeof specs)[]) {
    const selected =
      key === "price"
        ? { ...input, minPrice: undefined, maxPrice: undefined }
        : key === "availability"
          ? input
          : { ...input, [key]: [] };
    const filters = buildSqlFilters(selected);
    const id = JSON.stringify([filters.where, filters.binds]);
    if (summary && defaultScope(filters)) {
      if (id === fullId) total = summary.total;
      const value = summary[key];
      result[key] = value === null ? null : JSON.parse(value);
      continue;
    }
    // The verified US generation can supply the expensive self-excluding
    // category facet when precisely one language is selected and every other
    // predicate matches the default summary. Do not sum multi-language counts:
    // editions can belong to multiple languages. FTS/other filters fall back.
    if (
      key === "categories" &&
      summary?.source_epoch &&
      Number.isSafeInteger(summary.source_revision) &&
      selected.languages.length === 1 &&
      defaultScope(buildSqlFilters({ ...selected, languages: [] }))
    ) {
      try {
        const cached = await db
          .prepare(
            "SELECT categories FROM cove_query_language_categories WHERE language=? AND source_epoch=? AND source_revision=?",
          )
          .bind(selected.languages[0].toLowerCase(), summary.source_epoch, summary.source_revision)
          .first<{ categories: string }>();
        if (cached) {
          const parsed: unknown = JSON.parse(cached.categories);
          if (
            Array.isArray(parsed) &&
            parsed.length <= 40 &&
            parsed.every(
              (x) =>
                x && typeof x.value === "string" && Number.isSafeInteger(x.count) && x.count > 0,
            )
          ) {
            result[key] = parsed;
            continue;
          }
        }
      } catch {
        // The optional migration may not yet be installed; keep the original
        // exact query rather than making a partial rollout break catalog reads.
        console.warn("recovery_language_category_summary_unavailable");
      }
    }
    const plan = catalogAggregatePlan(selected, joins);
    const group = groups.get(id) ?? {
      ...plan,
      fields: id === fullId ? ["(SELECT COUNT(*) FROM candidate) total"] : [],
    };
    group.fields.push(
      key === "price"
        ? "(" + specs.price + ") price"
        : `(SELECT json_group_array(json_object('value',value,'count',count)) FROM (${specs[key]})) ${key}`,
    );
    groups.set(id, group);
  }
  // Each distinct self-exclusion is one statement. Submit the independent
  // statements together and validate the entire transaction before use.
  const statements = Array.from(groups.values(), ({ where, binds, fields, source }) =>
    db
      .prepare(
        "WITH candidate AS MATERIALIZED (SELECT d.product_id,e.id edition_id,p.format,pub.name publisher,d.availability,d.price_minor,d.currency" +
          source +
          " LEFT JOIN publishers pub ON pub.id=e.publisher_id WHERE " +
          [...where, ...scope].join(" AND ") +
          ") SELECT " +
          fields.join(","),
      )
      .bind(...binds, ...params),
  );
  type Aggregate = Record<string, string | number | null>;
  if (statements.length > 7) throw Error("catalog_facets_unbounded");
  const rows: (Aggregate | null)[] = [];
  if (statements.length > 1 && typeof db.batch === "function") {
    const receipts = (await db.batch(statements)) as {
      success: boolean;
      results: Aggregate[];
      meta?: { rows_written?: number; changes?: number };
    }[];
    if (!Array.isArray(receipts) || receipts.length !== statements.length)
      throw Error("catalog_facets_incomplete");
    for (const r of receipts) {
      if (
        !r.success ||
        r.meta?.rows_written ||
        r.meta?.changes ||
        !Array.isArray(r.results) ||
        r.results.length !== 1
      )
        throw Error("catalog_facets_invalid");
      rows.push(r.results[0]);
    }
  } else {
    for (const statement of statements) rows.push(await statement.first<Aggregate>());
  }
  for (const row of rows) {
    if (!row) throw Error("catalog_facet_missing");
    for (const [name, value] of Object.entries(row)) {
      if (name === "total") {
        if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
          throw Error("catalog_count_unavailable");
        total = value;
      } else {
        if (value !== null && typeof value !== "string") throw Error("catalog_facet_invalid");
        result[name] = value === null ? null : JSON.parse(value);
      }
    }
  }
  if (total === undefined || !Number.isSafeInteger(total) || total < 0)
    throw Error("catalog_count_unavailable");
  return { facets: result as SearchFacets, total };
}

// Retain the standalone facets contract for callers that do not need totals.
export async function queryFacets(
  db: CatalogDB,
  input: SearchInput,
  joins: string,
  scope: string[],
  params: unknown[],
  summary?: QuerySummary,
): Promise<SearchFacets> {
  return (await queryFacetsWithCount(db, input, joins, scope, params, summary)).facets;
}
