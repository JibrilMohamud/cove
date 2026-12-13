import type { StorefrontBootstrap } from "./storefront-bootstrap";
import { isPrimaryD1Overload } from "../../lib/primary-d1-overload";
import { classifyThrownStorefrontAdmission } from "./storefront-thrown-admission";

export type HedgedStorefrontPhase = "primary" | "alternate";
export type HedgedStorefrontOutcome = "ok" | "denied" | "invalid" | "unavailable" | "timeout";
export type HedgedStorefrontHttpFailure = "denied" | "throttled" | "upstream_error" | "other";

type Result = { kind: "ok"; value: string } | { kind: "denied" } | { kind: "unavailable" };

type ResultWithPhase = Result & { phase: HedgedStorefrontPhase };

/** Only quantitative, known backend phase names may cross into the SSR header. */
export function sanitizedStorefrontBackendTiming(value: string | null): string[] {
  const known = new Set([
    "auth",
    "context",
    "context_joined",
    "context_completed_hit",
    "page",
    "catalog",
    "catalog_sql",
    "catalog_rpc",
    "owner_primary",
    "owner_d1",
    "owner_sql",
    "owner_handler",
    "owner_calls",
    "owner_statements",
    "recovery_reads",
    "recovery_authority",
    "recovery_total",
    "catalog_rest_headers",
    "catalog_rest_body",
    "catalog_rest_decode",
    "catalog_display_cold",
    "catalog_display_hit",
    "catalog_display_miss",
    "markets",
    "limit",
    "lean",
    "bootstrap",
    "log_queued",
    "api",
  ]);
  const parts = (value || "").split(",").map((part) => part.trim());
  const durations = parts
    .map((part) => part.match(/^cove_([a-z0-9_]+);dur=([0-9]+(?:\.[0-9]+)?)$/))
    .filter((match): match is RegExpMatchArray => !!match)
    .filter((match) => known.has(match[1]) && Number(match[2]) <= 12_000)
    .map((match) => `cove_backend_${match[1]};dur=${match[2]}`);
  const counters = parts
    .map((part) => part.match(/^cove_(catalog_rows|catalog_attempts);desc="([0-9]{1,9})"$/))
    .filter((match): match is RegExpMatchArray => !!match)
    .filter((match) => Number(match[2]) <= (match[1] === "catalog_attempts" ? 50 : 100_000_000))
    .map((match) => `cove_backend_${match[1]};desc="${match[2]}"`);
  return [...durations, ...counters].slice(0, 24);
}

/**
 * Vercel cold invocations can stall all outbound I/O. Start a single,
 * independently authorized API probe while the original backend call is still
 * pending instead of wasting 3.5s and then retrying the same stuck transport.
 * No snapshot or stale rights data is ever accepted.
 */
export async function hedgedStorefrontBootstrap(
  source: Request,
  primary: (request: Request) => Promise<Response>,
  alternate: (request: Request) => Promise<Response>,
  options: {
    hedgeAfterMs?: number;
    timeoutMs?: number;
    /** Never send an alternate to the same local primary/owner authority. */
    allowAlternate?: boolean;
    /** Only the in-Worker, country-verified lean primary may prove an empty shelf. */
    verifiedLocalCountry?: string;
    onPhase?: (
      phase: HedgedStorefrontPhase,
      outcome: HedgedStorefrontOutcome,
      durationMs: number,
    ) => void;
    /** Phase metrics only from a validated live-rights response, never arbitrary headers. */
    onVerifiedTimings?: (phase: HedgedStorefrontPhase, values: string[]) => void;
    /** Fixed status categories only: never expose backend URLs, responses or secrets. */
    onHttpFailure?: (phase: HedgedStorefrontPhase, category: HedgedStorefrontHttpFailure) => void;
    /** Only a fixed boolean for a proven Cloudflare 7429, never exception data. */
    onPrimaryD1Overload?: () => void;
    /** Only an exact source-controlled limiter outcome; never the thrown Error. */
    onPrimaryAdmissionFailure?: (kind: "throttled" | "limiter_unavailable") => void;
    onDeadline?: (state: {
      countryAsserted: boolean;
      primaryCompleted: boolean;
      alternateStarted: boolean;
      alternateCompleted: boolean;
    }) => void;
  } = {},
): Promise<string | null> {
  if (source.signal.aborted) return null;
  const timeoutMs = Math.max(1, Math.min(12_000, options.timeoutMs ?? 8_000));
  const hedgeAfterMs = Math.max(1, Math.min(timeoutMs, options.hedgeAfterMs ?? 1_650));
  // AbortSignal.timeout uses an unref'ed Node timer; it may never fire if
  // all outbound requests are stalled promises without active I/O handles.
  // A referenced timer is essential: cold SSR must have a real hard deadline.
  const deadlineController = new AbortController();
  const expiration = deadlineController.signal;
  const deadlineTimer = setTimeout(() => deadlineController.abort(), timeoutMs);
  const primaryCtrl = new AbortController();
  const alternateCtrl = new AbortController();
  const sourceCountry = source.headers.get("x-vercel-ip-country")?.trim().toUpperCase() || "";
  const validCountry = /^[A-Z]{2}$/.test(sourceCountry);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let primaryCompleted = false;
  let alternateStarted = false;
  let alternateCompleted = false;
  let onCallerAbort: () => void = () => {};
  const timeout = new Promise<"expired">((resolve) => {
    expiration.addEventListener("abort", () => resolve("expired"), { once: true });
    onCallerAbort = () => resolve("expired");
    source.signal.addEventListener("abort", onCallerAbort, { once: true });
  });

  async function tryRequest(
    phase: HedgedStorefrontPhase,
    api: (request: Request) => Promise<Response>,
    controller: AbortController,
  ): Promise<ResultWithPhase> {
    const started = performance.now();
    const signal = AbortSignal.any([source.signal, expiration, controller.signal]);
    let outcome: HedgedStorefrontOutcome = "unavailable";
    try {
      const url = new URL("/api/fore/storefront/bootstrap", source.url);
      const response = await api(
        new Request(url, { headers: source.headers, signal, redirect: "manual" }),
      );
      if (!response.ok) {
        const category: HedgedStorefrontHttpFailure = [401, 403, 404].includes(response.status)
          ? "denied"
          : response.status === 429
            ? "throttled"
            : response.status >= 500
              ? "upstream_error"
              : "other";
        options.onHttpFailure?.(phase, category);
        const denied = phase === "primary" && [401, 403, 404].includes(response.status);
        // A stream-cancellation failure must never reclassify a 403 denial
        // as a transient error that can be overridden by the alternate.
        if (denied) outcome = "denied";
        try {
          await response.body?.cancel();
        } catch {
          // The HTTP status remains authoritative even if cleanup fails.
        }
        return denied ? { phase, kind: "denied" } : { phase, kind: "unavailable" };
      }
      // An alternate Vercel invocation cannot supply the definitive country.
      // Require the original trusted platform country and remote backend proof.
      if (
        phase === "alternate" &&
        (!validCountry || response.headers.get("x-cove-persistence") !== "remote-d1-r2")
      ) {
        outcome = "invalid";
        await response.body?.cancel();
        return { phase, kind: "unavailable" };
      }
      const value: StorefrontBootstrap = await response.json();
      const verifiedEmpty =
        phase === "primary" &&
        /^[A-Z]{2}$/.test(options.verifiedLocalCountry || "") &&
        value?.context?.rightsCountry === options.verifiedLocalCountry &&
        /(?:^|,)\s*cove_lean;dur=0(?:\.0+)?(?:\s*,|$)/.test(
          response.headers.get("server-timing") || "",
        ) &&
        value.catalog?.preview === true &&
        value.catalog.count === 0 &&
        value.catalog.next === null;
      if (
        !value ||
        !/^[A-Z]{2}$/.test(value.context?.rightsCountry || "") ||
        !value.context.locale ||
        !value.context.currency ||
        !Array.isArray(value.context.availableMarkets) ||
        !value.page ||
        !value.page.query ||
        !Array.isArray(value.catalog?.results) ||
        (value.catalog.results.length === 0 && !verifiedEmpty) ||
        !value.catalog.results.every((book) => typeof book?.productId === "string") ||
        typeof value.catalogQuery !== "string" ||
        !Number.isFinite(value.at) ||
        (validCountry && value.context.rightsCountry !== sourceCountry) ||
        (phase === "primary" &&
          !!options.verifiedLocalCountry &&
          value.context.rightsCountry !== options.verifiedLocalCountry)
      ) {
        outcome = "invalid";
        return { phase, kind: "unavailable" };
      }
      outcome = "ok";
      options.onVerifiedTimings?.(
        phase,
        sanitizedStorefrontBackendTiming(response.headers.get("server-timing")),
      );
      return { phase, kind: "ok", value: JSON.stringify(value) };
    } catch (error) {
      if (phase === "primary") {
        if (isPrimaryD1Overload(error)) options.onPrimaryD1Overload?.();
        const admission = classifyThrownStorefrontAdmission(error);
        if (admission) options.onPrimaryAdmissionFailure?.(admission);
      }
      outcome = signal.aborted ? "timeout" : "unavailable";
      return { phase, kind: "unavailable" };
    } finally {
      // Aborted fetches may settle immediately *after* the hard deadline;
      // that is not a completed response within the serving budget.
      if (!expiration.aborted) {
        if (phase === "primary") primaryCompleted = true;
        else alternateCompleted = true;
      }
      options.onPhase?.(phase, outcome, performance.now() - started);
    }
  }

  const primaryPromise = tryRequest("primary", primary, primaryCtrl);
  try {
    const hedgeTimer = new Promise<"hedge">((resolve) => {
      timer = setTimeout(() => resolve("hedge"), hedgeAfterMs);
    });
    const first = await Promise.race<ResultWithPhase | "hedge" | "expired">([
      primaryPromise,
      hedgeTimer,
      timeout,
    ]);
    if (first === "expired") return null;
    if (first !== "hedge") {
      if (first.kind === "ok") return first.value;
      if (first.kind === "denied") return null;
    }
    if (source.signal.aborted || expiration.aborted) return null;
    if (!validCountry || options.allowAlternate === false) {
      // Without an original platform-country assertion, a second invocation
      // may have a different IP/territory. Keep waiting for the authoritative
      // first request rather than incorrectly blanking an otherwise healthy SSR.
      const unhedged = await Promise.race<ResultWithPhase | "expired">([primaryPromise, timeout]);
      return unhedged !== "expired" && unhedged.kind === "ok" ? unhedged.value : null;
    }
    alternateStarted = true;
    const alternatePromise = tryRequest("alternate", alternate, alternateCtrl);
    const next =
      first === "hedge"
        ? await Promise.race<ResultWithPhase | "expired">([
            primaryPromise,
            alternatePromise,
            timeout,
          ])
        : await Promise.race<ResultWithPhase | "expired">([alternatePromise, timeout]);
    if (next === "expired") return null;
    if (next.kind === "ok") return next.value;
    if (next.kind === "denied") return null;
    if (first !== "hedge") return null;
    const remaining = next.phase === "primary" ? alternatePromise : primaryPromise;
    const last = await Promise.race<ResultWithPhase | "expired">([remaining, timeout]);
    return last !== "expired" && last.kind === "ok" ? last.value : null;
  } finally {
    // An eight-second deadline can expire while both outbound calls are
    // unresolved; onPhase cannot report a pending request. Emit only a
    // bounded, country-free summary, including whether the safe hedge ran.
    if (expiration.aborted)
      options.onDeadline?.({
        countryAsserted: validCountry,
        primaryCompleted,
        alternateStarted,
        alternateCompleted,
      });
    if (timer) clearTimeout(timer);
    clearTimeout(deadlineTimer);
    source.signal.removeEventListener("abort", onCallerAbort);
    primaryCtrl.abort();
    alternateCtrl.abort();
  }
}
