import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { isShelfTerritory } from "./territory-shelf";
import {
  resolveStorefrontContext,
  type StorefrontContext,
} from "../features/fore/localization.server";
import { quarantineCatalogPresentationResponse } from "./production-quarantine-metadata";
import {
  recoveryCatalog,
  recoveryOwnerHomepage,
  recoveryTerritory,
} from "./production-existing-free-recovery";
import { ownerFirstPaintReadDb, type OwnerReadMetrics } from "./owner-first-paint";
import { productionQuarantineConfigured, type QuarantineEnv } from "./production-quarantine-owner";
import { enforceFirstPaintRateLimit } from "../features/fore/storefront-read-rate-limit.server";

/** Current market configuration and rights share a primary batch in US/AU. */
export async function productionRecoveryFirstPaint(
  request: Request,
  env: QuarantineEnv,
  includeUiMessages = true,
  correlation?: string,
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
  // Keep current market/payment configuration. Do not amplify a slow primary.
  const db = ownerFirstPaintReadDb(
    primary as Parameters<typeof ownerFirstPaintReadDb>[0],
    metrics,
    true,
    "localization",
    correlation,
  );
  const catalogRequest = new Request(
    new URL("/api/fore/catalog?search=&sort=popular&page=1&limit=24", request.url),
    { headers: request.headers, signal: request.signal },
  );
  // US/AU use one private authority operation. The same primary transaction
  // obtains current localization generation, metadata and rights. Other
  // territories retain the previous exact read path; no fallback on overload.
  const catalogStarted = performance.now();
  let context: StorefrontContext;
  let data: StorefrontBootstrap["catalog"];
  const combined = isShelfTerritory(country) && /^[a-f0-9]{32}$/.test(correlation || "");
  if (combined) {
    const authorized = await recoveryOwnerHomepage(env, country, {
      language: request.headers.get("accept-language") || "",
      includeUiMessages,
      trace: correlation!,
    });
    if (!authorized.ok) {
      const error = (await authorized.json().catch(() => null)) as { failure?: unknown } | null;
      const kind = error?.failure;
      if (
        typeof kind === "string" &&
        [
          "d1-resource-window",
          "d1-queue-full",
          "d1-queue-wait",
          "service-overloaded",
          "transient-service",
          "database",
        ].includes(kind)
      )
        throw Error("owner_first_paint:" + kind);
      throw Error("recovery_first_paint_catalog_unavailable");
    }
    const envelope = (await authorized.json()) as {
      context: StorefrontBootstrap["context"];
      catalog: StorefrontBootstrap["catalog"];
      metrics: OwnerReadMetrics;
    };
    if (!envelope.context || !Array.isArray(envelope.catalog?.results) || !envelope.metrics)
      throw Error("recovery_first_paint_context_receipt_invalid");
    context = envelope.context;
    data = envelope.catalog;
    Object.assign(metrics, envelope.metrics);
  } else {
    const [current, authorized] = await Promise.all([
      resolveStorefrontContext(
        db,
        request,
        null,
        "US",
        true,
        undefined,
        undefined,
        includeUiMessages,
      ),
      (async () => {
        if (isShelfTerritory(country)) return recoveryOwnerHomepage(env, country);
        const metadata = await quarantineCatalogPresentationResponse(catalogRequest, env, true);
        return recoveryCatalog(env, catalogRequest, metadata);
      })(),
    ]);
    if (!authorized.ok) throw Error("recovery_first_paint_catalog_unavailable");
    context = current;
    data = (await authorized.json()) as StorefrontBootstrap["catalog"];
  }
  const catalogMs = performance.now() - catalogStarted;
  if (!Array.isArray(context.availableMarkets))
    throw Error("recovery_first_paint_market_receipt_invalid");
  if (context.rightsCountry !== country) throw Error("recovery_first_paint_country_mismatch");
  const readMs = performance.now() - began;
  const bootstrap = homepageBootstrap(context, data);
  return {
    bootstrap,
    metrics,
    timing: `cove_recovery_reads;dur=${readMs.toFixed(1)}, cove_recovery_authority;dur=${catalogMs.toFixed(1)}, ${combined ? "cove_recovery_combined" : "cove_recovery_parallel"};dur=0, cove_owner_d1;dur=${metrics.bindingMs.toFixed(1)}, cove_owner_sql;dur=${metrics.sqlMs.toFixed(1)}, cove_owner_calls;dur=${metrics.calls}, cove_recovery_total;dur=${(performance.now() - began).toFixed(1)}`,
  };
}

export function homepageBootstrap(
  context: StorefrontContext,
  data: StorefrontBootstrap["catalog"],
) {
  // Metadata stays browseable; delivery capabilities only come from owner rows.
  // Empty territories receive a complete storefront, never a generic 451 page.
  const results = data.results
    .filter(
      (book) =>
        book.sourceName === "gutenberg" &&
        book.offer?.type === "public-domain" &&
        book.offer.amountMinor === 0 &&
        ["stored", "on-demand"].includes(book.readingAvailability?.state || ""),
    )
    // A public-domain offer is free in every market: show it in the visitor's
    // storefront currency rather than hiding it on a currency mismatch.
    .map((book) => ({ ...book, offer: { ...book.offer!, currency: context.currency } }));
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
  return bootstrap;
}
