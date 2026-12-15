import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { resolveStorefrontContext } from "../features/fore/localization.server";
import { quarantineCatalogPresentationResponse } from "./production-quarantine-metadata";
import {
  recoveryCatalog,
  recoveryOwnerHomepage,
  recoveryTerritory,
} from "./production-existing-free-recovery";
import { ownerFirstPaintReadDb, type OwnerReadMetrics } from "./owner-first-paint";
import { productionQuarantineConfigured, type QuarantineEnv } from "./production-quarantine-owner";
import { enforceFirstPaintRateLimit } from "../features/fore/storefront-read-rate-limit.server";

/** Current primary market configuration runs in parallel with the durable
 * owner's fresh, bounded metadata and authorization read. */
export async function productionRecoveryFirstPaint(
  request: Request,
  env: QuarantineEnv,
  includeUiMessages = true,
) {
  if (!productionQuarantineConfigured(env)) throw Error("recovery_first_paint_not_enrolled");
  const country = recoveryTerritory(request);
  if (!country) throw Error("recovery_first_paint_country_required");
  const began = performance.now();
  const primary = env.PRIMARY_DB;
  if (!primary || !("withSession" in primary) || typeof primary.withSession !== "function")
    throw Error("recovery_first_paint_primary_unavailable");
  await enforceFirstPaintRateLimit(
    { ...env, DB: primary },
    "search:catalog:ip:" +
      (request.headers.get("cf-connecting-ip") ||
        request.headers.get("x-cove-client-ip") ||
        "anonymous"),
    180,
  );
  const metrics: OwnerReadMetrics = { calls: 0, statements: 0, bindingMs: 0, sqlMs: 0 };
  // Keep market and payment configuration current. The bounded primary
  // hedge applies only to localization, never rights authorization.
  const db = ownerFirstPaintReadDb(
    primary as Parameters<typeof ownerFirstPaintReadDb>[0],
    metrics,
    450,
  );
  let homepageRows: Record<string, unknown>[] | null = null;
  const catalogRequest = new Request(
    new URL("/api/fore/catalog?search=&sort=popular&page=1&limit=24", request.url),
    { headers: request.headers, signal: request.signal },
  );
  // The durable owner now obtains the exact page and its fresh rights
  // together; locality/market context runs in parallel with that operation.
  const catalogStarted = performance.now();
  let catalogMs = 0;
  const catalog = (async () => {
    try {
      // This release is scoped to the measured US storefront. The AU
      // primary page plan is significantly more expensive, so preserve
      // the existing detached metadata path for that market.
      if (country === "US") return await recoveryOwnerHomepage(env, country);
      const metadata = await quarantineCatalogPresentationResponse(catalogRequest, env, true);
      return await recoveryCatalog(env, catalogRequest, metadata);
    } finally {
      catalogMs = performance.now() - catalogStarted;
    }
  })();
  const [context, authorized] = await Promise.all([
    resolveStorefrontContext(
      db,
      request,
      null,
      "US",
      true,
      (rows) => {
        homepageRows = rows;
      },
      undefined,
      includeUiMessages,
    ),
    catalog,
  ]);
  if (context.rightsCountry !== country) throw Error("recovery_first_paint_country_mismatch");
  const readMs = performance.now() - began;
  if (!authorized.ok) throw Error("recovery_first_paint_catalog_unavailable");
  const data = (await authorized.json()) as StorefrontBootstrap["catalog"];
  // Metadata stays browseable; delivery capabilities only come from owner rows.
  // Empty territories receive a complete storefront, never a generic 451 page.
  const results = data.results.filter(
    (book) =>
      book.sourceName === "gutenberg" &&
      book.offer?.type === "public-domain" &&
      book.offer.amountMinor === 0 &&
      book.offer.currency === context.currency &&
      ["stored", "on-demand"].includes(book.readingAvailability?.state || ""),
  );
  const bootstrap = {
    context,
    page: {
      path: "/",
      pageType: "home",
      title: "Bookstore",
      heading: "Bookstore",
      canonical: "/",
      query: {},
    },
    catalog: {
      ...data,
      results,
      count: results.length,
      countPending: !!data.countPending || data.count > results.length,
      next: results.length ? data.next : null,
      preview: true,
    },
    catalogQuery: new URLSearchParams({
      search: "",
      sort: "popular",
      page: "1",
      currency: context.currency,
    }).toString(),
    at: Date.now(),
  } as StorefrontBootstrap;
  return {
    bootstrap,
    metrics,
    timing: `cove_recovery_reads;dur=${readMs.toFixed(1)}, cove_recovery_authority;dur=${catalogMs.toFixed(1)}, cove_recovery_parallel;dur=0, cove_owner_d1;dur=${metrics.bindingMs.toFixed(1)}, cove_owner_sql;dur=${metrics.sqlMs.toFixed(1)}, cove_owner_calls;dur=${metrics.calls}, cove_recovery_total;dur=${(performance.now() - began).toFixed(1)}`,
  };
}
