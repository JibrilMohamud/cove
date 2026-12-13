import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod/v3";
import {
  currentCoveRequestEnvironment,
  currentCoveRequestExecutionContext,
} from "@/lib/cove-request-env.server";
import { hedgedStorefrontBootstrap } from "./storefront-hedged-fetch";
import { bootstrapFailureKind } from "../../storefront-strangler/failure";

// Only parameters that change catalog selection, ordering, pagination or the
// rights/locale context may suppress the verified first-page SSR shelf.
// Unknown query keys are inert to StorePage, so blocking SSR for them makes
// infrastructure and marketing links render needless placeholders.
function hasCatalogChangingQuery(search: string): boolean {
  const catalogKeys = new Set([
    "q",
    "search",
    "sort",
    "page",
    "taxonomy",
    "category",
    "language",
    "format",
    "publisher",
    "series",
    "authorid",
    "seriesid",
    "publisherid",
    "imprintid",
    "deals",
    "preorder",
    "newrelease",
    "subscription",
    "library",
    "minrating",
    "minprice",
    "maxprice",
    "publishedafter",
    "publishedbefore",
    "currency",
    "territory",
    "country",
    "market",
    "locale",
    "lang",
  ]);
  return [...new URLSearchParams(search).keys()].some((key) => catalogKeys.has(key.toLowerCase()));
}

export const loadStorefrontBootstrap = createServerFn({ method: "GET" })
  .validator((value: string) => z.string().max(2000).parse(value))
  .handler(async ({ data }): Promise<string | null> => {
    if (hasCatalogChangingQuery(data)) {
      setResponseHeader("Server-Timing", "cove_ssr_query_filtered;dur=0");
      return null;
    }
    const request = getRequest();
    const source = new Request(new URL("/api/fore/storefront/bootstrap", request.url), {
      headers: request.headers,
      signal: request.signal,
    });
    const { proxyPersistenceApi } = await import("@/lib/persistence-backend");
    const localEnvironment = currentCoveRequestEnvironment();
    const env: Parameters<typeof proxyPersistenceApi>[1] =
      localEnvironment?.COVE_NATIVE_FRONTEND === "1"
        ? (localEnvironment as Parameters<typeof proxyPersistenceApi>[1])
        : typeof process === "undefined"
          ? {}
          : process.env;
    const remoteRequired =
      env.COVE_NATIVE_FRONTEND === "1" ||
      Boolean(env.FORE_BACKEND_URL && env.FORE_BACKEND_TOKEN) ||
      env.VERCEL_ENV === "production";
    const localDatabase = localEnvironment?.DB as { prepare?: unknown } | undefined;
    const localRightsAuthority = typeof localDatabase?.prepare === "function";
    const localReadFailure = { phase: "", kind: "" };
    const primary = async (forwarded: Request): Promise<Response> => {
      if (localRightsAuthority) {
        // A public, cookie-free Worker homepage can use the much smaller
        // read-only bootstrap without dynamically loading account, commerce,
        // ingest, audio and other API modules on the first SSR.
        // Any hint of a login/session or missing trusted country/IP falls
        // straight back to the exact existing full authenticated adapter.
        if (
          !forwarded.headers.has("authorization") &&
          !forwarded.headers.has("cookie") &&
          forwarded.headers.get("cf-connecting-ip") &&
          forwarded.headers.get("x-cove-client-country")
        ) {
          const { canUseLeanAnonymousBootstrap, serveLeanAnonymousBootstrap } =
            await import("./storefront-anonymous-bootstrap.server");
          if (
            canUseLeanAnonymousBootstrap(
              forwarded,
              localEnvironment as Parameters<typeof canUseLeanAnonymousBootstrap>[1],
            )
          )
            return serveLeanAnonymousBootstrap(
              forwarded,
              localEnvironment as Parameters<typeof serveLeanAnonymousBootstrap>[1],
              undefined,
              (name, error) => {
                if (localEnvironment?.COVE_SSR_STAGING !== "1" || localReadFailure.phase) return;
                localReadFailure.phase = name;
                const kinds: Record<string, string> = {
                  "limiter-unavailable": "limiter_unavailable",
                  "rate-limited": "throttled",
                  "service-overloaded": "service_overloaded",
                  "d1-resource-window": "d1_resource_window",
                  "d1-queue-full": "d1_queue_full",
                  "d1-queue-wait": "d1_queue_wait",
                  "transient-service": "transient_service",
                  database: "database",
                  "territory-mismatch": "territory_mismatch",
                  "market-projection": "market_projection",
                };
                localReadFailure.kind = kinds[bootstrapFailureKind(error)] || "unclassified";
              },
            );
        }
        // Cloudflare SSR and the live rights database share one Worker invocation.
        // Authenticated and fallback paths always retain their full adapter.
        const { handleCoveApi } = await import("./api.server");
        const response = await handleCoveApi(
          forwarded,
          localEnvironment as Parameters<typeof handleCoveApi>[1],
          // Cloudflare can finish bounded request telemetry after the HTML
          // becomes available. Live book rights and D1 reads remain awaited.
          currentCoveRequestExecutionContext(),
        );
        return response ?? new Response(null, { status: 503 });
      }
      const response = await proxyPersistenceApi(forwarded, env);
      if (response) return response;
      // Never use an unverified seed when Vercel-to-D1 is unreachable.
      if (remoteRequired) return new Response(null, { status: 503 });
      return fetch(forwarded);
    };
    const alternate = (forwarded: Request) =>
      env.COVE_NATIVE_FRONTEND === "1"
        ? primary(forwarded)
        : fetch(new Request(forwarded, { redirect: "manual", cache: "no-store" }));

    const started = performance.now();
    const phase: {
      primaryFailureMs: number | null;
      primaryFailureKind: "denied" | "invalid" | "unavailable" | "timeout" | null;
      primaryHttpFailure: "denied" | "throttled" | "upstream_error" | "other" | null;
      primaryD1Overloaded: boolean;
      primaryAdmissionFailure: "throttled" | "limiter_unavailable" | null;
      alternateMs: number | null;
      alternateSucceeded: boolean;
    } = {
      primaryFailureMs: null,
      primaryFailureKind: null,
      primaryHttpFailure: null,
      primaryD1Overloaded: false,
      primaryAdmissionFailure: null,
      alternateMs: null,
      alternateSucceeded: false,
    };
    const backendTimings: string[] = [];
    const deadline = {
      expired: null as {
        countryAsserted: boolean;
        primaryCompleted: boolean;
        alternateStarted: boolean;
        alternateCompleted: boolean;
      } | null,
    };
    const result = await hedgedStorefrontBootstrap(source, primary, alternate, {
      // Cold remote bootstrap stalls can exceed the entire 800ms SSR gate.
      // Start at most one independently rights-verified backup after 325ms
      // when the trusted platform-country assertion is available. The hedge
      // implementation still denies mismatched/unauthorized responses.
      hedgeAfterMs: 325,
      allowAlternate: !localRightsAuthority && env.COVE_NATIVE_FRONTEND !== "1",
      verifiedLocalCountry:
        env.COVE_NATIVE_FRONTEND === "1"
          ? env.COVE_NATIVE_CLIENT?.country
          : localRightsAuthority
            ? source.headers.get("x-cove-client-country") || undefined
            : undefined,
      timeoutMs: 8_000,
      onDeadline: (state) => {
        deadline.expired = state;
      },
      onVerifiedTimings: (_phase, values) => {
        // Never expose raw backend headers. Only hardcoded numeric D1 phase
        // names from a territory-validated result reach Server-Timing.
        backendTimings.splice(0, backendTimings.length, ...values);
      },
      onHttpFailure: (channel, category) => {
        // Pure allowlisted categories; no upstream status text, body, headers or identity.
        if (channel === "primary") phase.primaryHttpFailure = category;
      },
      onPrimaryD1Overload: () => {
        phase.primaryD1Overloaded = true;
      },
      onPrimaryAdmissionFailure: (kind) => {
        phase.primaryAdmissionFailure = kind;
      },
      onPhase: (channel, outcome, durationMs) => {
        // Aggregate timings/status ONLY: no locale, location, cookies, book data or IP.
        if (channel === "primary" && outcome !== "ok") {
          phase.primaryFailureMs = durationMs;
          phase.primaryFailureKind = outcome;
        }
        if (channel === "alternate") {
          phase.alternateMs = durationMs;
          phase.alternateSucceeded = outcome === "ok";
        }
      },
    });
    const timing = [`cove_ssr_bootstrap;dur=${(performance.now() - started).toFixed(1)}`];
    if (localRightsAuthority) timing.push("cove_ssr_local_rights;dur=0");
    // Proven D1 service code only, never exception text, SQL or user context.
    if (phase.primaryD1Overloaded) timing.push("cove_ssr_primary_d1_overload;dur=0");
    if (phase.primaryFailureMs !== null) {
      timing.push(`cove_ssr_primary_failure;dur=${phase.primaryFailureMs.toFixed(1)}`);
      // Keep public diagnostics category-only; never carry upstream URLs, bodies,
      // tokens or country into Server-Timing.
      const reason =
        phase.primaryAdmissionFailure ||
        phase.primaryHttpFailure ||
        (phase.primaryFailureKind === "timeout"
          ? "timeout"
          : phase.primaryFailureKind === "invalid"
            ? "invalid_bootstrap"
            : "transport_or_invalid");
      timing.push(`cove_ssr_primary_${reason};dur=0`);
    }
    if (phase.alternateMs !== null) {
      timing.push(`cove_ssr_split;dur=${phase.alternateMs.toFixed(1)}`);
      if (phase.alternateSucceeded) timing.push("cove_ssr_split_success;dur=0");
    }
    if (deadline.expired) {
      timing.push("cove_ssr_deadline;dur=0");
      if (!deadline.expired.countryAsserted) timing.push("cove_ssr_country_unasserted;dur=0");
      if (!deadline.expired.primaryCompleted) timing.push("cove_ssr_primary_pending;dur=0");
      if (!deadline.expired.alternateStarted) timing.push("cove_ssr_alternate_not_started;dur=0");
      else if (!deadline.expired.alternateCompleted)
        timing.push("cove_ssr_alternate_pending;dur=0");
    }
    if (result === null && localReadFailure.phase) {
      timing.push(`cove_ssr_read_${localReadFailure.phase};dur=0`);
      timing.push(`cove_ssr_read_${localReadFailure.kind};dur=0`);
    }
    if (result !== null) timing.push(...backendTimings);
    if (result === null) timing.push("cove_ssr_empty;dur=0");
    setResponseHeader("Server-Timing", timing.join(", "));
    return result;
  });
