import {
  canonicalReadonlyD1,
  canonicalReadonlyFetchTransport,
  type CanonicalReadService,
} from "./canonical-readonly-d1.server";
import { trustedWorkerCountry } from "./cloudflare-country.server";
import { nativeAppConfigured } from "./native-app-api";

// A stable isolate-local identity, never a binding, promise, statement or query.
// Only the exact live-read native SSR staging Worker may reuse completed
// public display/market data across its request-local read facades.
const nativeStagePresentationScope = Object.freeze({});
const phaseStagePresentationScope = Object.freeze({});
const presentationScopes = new WeakMap<object, object>();
export function readonlyPresentationScope(db: object): object {
  return presentationScopes.get(db) ?? db;
}

/**
 * Nitro's Cloudflare preset can pass a Node-compatible process.env object
 * into the application SSR entry instead of the native Worker binding object.
 * Never mistake successful configuration-variable access for access to D1.
 *
 * Cloudflare documents 'cloudflare:workers' as the request-local authority
 * for bindings. Load it only in a Cloudflare request that actually needs it;
 * never create a process-global catalog, market, or user-scoped cache.
 */
export async function resolveNativeWorkerBindings(
  request: Request,
  provided: unknown,
  loadBindings: () => Promise<unknown> = async () => {
    const moduleName = "cloudflare:workers";
    const module = await import(/* @vite-ignore */ moduleName);
    return module.env;
  },
): Promise<Record<string, unknown>> {
  const current =
    provided && typeof provided === "object" ? (provided as Record<string, unknown>) : {};
  function readonly(worker: Record<string, unknown>) {
    const scope = (db: object) => {
      if (worker.COVE_SSR_STAGING === "1") {
        const origin = new URL(request.url).origin;
        if (origin === "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev")
          presentationScopes.set(db, nativeStagePresentationScope);
        else if (origin === "https://cove-storefront-phase-staging.cove-jibrilmohamud.workers.dev")
          presentationScopes.set(db, phaseStagePresentationScope);
      }
      return db;
    };
    const stageFetch = worker.COVE_CANONICAL_READONLY_FETCH === "1";
    const rpc = worker.COVE_CANONICAL_READONLY_RPC === "1";
    if (!stageFetch && !rpc) return worker;
    const service = worker.COVE_CANONICAL_READONLY as
      (CanonicalReadService & { fetch(request: Request): Promise<Response> }) | undefined;
    // A mixed native/read-only topology is a deployment error, never fallback.
    if (worker.DB || (stageFetch && rpc)) throw new Error("Invalid canonical read-only bindings");
    if (stageFetch) {
      // No production route may enable the experiment. The normal RPC
      // credential and provider-primary-only checks are unchanged.
      if (worker.COVE_SSR_STAGING !== "1" || typeof service?.fetch !== "function")
        throw new Error("Invalid staging fetch read bindings");
      return {
        ...worker,
        DB: scope(canonicalReadonlyD1(canonicalReadonlyFetchTransport(service))),
      };
    }
    if (typeof service?.query !== "function")
      throw new Error("Invalid canonical read-only bindings");
    const db = scope(canonicalReadonlyD1(service));
    return { ...worker, DB: db };
  }
  if (
    (current.COVE_CANONICAL_READONLY_RPC === "1" ||
      current.COVE_CANONICAL_READONLY_FETCH === "1") &&
    current.DB
  )
    throw new Error("Mixed canonical database privileges");
  if (
    (current.COVE_CANONICAL_READONLY_RPC === "1" ||
      current.COVE_CANONICAL_READONLY_FETCH === "1") &&
    current.COVE_CANONICAL_READONLY
  )
    return readonly(current);
  if (nativeAppConfigured(current)) return current;
  const existingDb = current.DB as { prepare?: unknown } | undefined;
  if (typeof existingDb?.prepare === "function") return current;

  // A Vercel response or spoofable HTTP country header is not permission to
  // load Worker bindings. The staging flag can also identify our own Worker
  // when a framework wrapper has reconstructed the original Request.
  const cloudflareRequest = trustedWorkerCountry(request) !== null;
  if (
    !cloudflareRequest &&
    current.COVE_SSR_STAGING !== "1" &&
    current.COVE_NATIVE_FRONTEND !== "1"
  )
    return current;

  try {
    const bindings = await loadBindings();
    if (!bindings || typeof bindings !== "object") return current;
    const worker = readonly(bindings as Record<string, unknown>);
    if (nativeAppConfigured(worker)) return { ...current, ...worker };
    const db = worker.DB as { prepare?: unknown } | undefined;
    if (typeof db?.prepare !== "function") return current;
    // Preserve the native binding object's variables, especially the
    // staging authentication secret; do not overwrite them with a stale
    // Node process.env value or user-controlled request header.
    return { ...current, ...worker };
  } catch {
    // Strict fail-closed behavior: absence of D1 will produce the existing
    // controlled 503. Never fall back to a seeded or cached public catalog.
    return current;
  }
}
