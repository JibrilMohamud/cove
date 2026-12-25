import {
  maintenanceBusinessRoute,
  productionPersistenceEnrolled,
  type ProductionPersistenceEnv,
} from "./production-persistence-enrollment";
import {
  currentLegalBaselineQuarantineReady,
  currentLegalBaselineReady,
  currentPublicDomainServing,
} from "./current-legal-owner-baseline";
import type { AuthoritySql } from "./legal-authority-core";
import { hasPublicationOwner } from "./publication-owner-routing.server";

export const QUARANTINE_STATUS = "/production/quarantine-status";
const businessDatabases = new WeakSet<object>();
const audioScopes = new WeakMap<object, readonly string[]>();
export function bindRecoveryAudioScope<T extends object>(db: T, ids: string[]): T {
  if (!hasProductionQuarantineBusinessDb(db) || ids.some((id) => !/^pg-[1-9][0-9]{0,8}$/.test(id)))
    throw Error("production_audio_scope_invalid");
  audioScopes.set(db, Object.freeze([...new Set(ids)]));
  return db;
}
export function recoveryAudioScope(db: object): readonly string[] | undefined {
  return audioScopes.get(db);
}
/** Public legacy media only. Pipeline, preparation, commercial grants and admin stay closed. */
export function quarantineLegacyAudioRoute(request: Request) {
  const url = new URL(request.url),
    path = url.pathname,
    method = request.method;
  if (path === "/api/fore/audiobooks")
    return (
      method === "GET" &&
      [...url.searchParams.keys()].every((k) =>
        ["bookId", "search", "narration", "page", "sort"].includes(k),
      )
    );
  if (/^\/api\/fore\/audio\/pg-[1-9][0-9]{0,8}\/alignment\/[A-Za-z0-9_-]{1,100}$/.test(path))
    return (
      ["GET", "HEAD"].includes(method) &&
      [...url.searchParams.keys()].every((k) => k === "sha") &&
      (!url.search || /^[a-f0-9]{64}$/.test(url.searchParams.get("sha") || ""))
    );
  if (url.search) return false;
  if (/^\/api\/fore\/audio\/pg-[1-9][0-9]{0,8}$/.test(path)) return method === "GET";
  if (/^\/api\/fore\/audio\/pg-[1-9][0-9]{0,8}\/(?:tracks\/[A-Za-z0-9_-]{1,100}|text)$/.test(path))
    return ["GET", "HEAD"].includes(method);
  return (
    ["GET", "PUT"].includes(method) &&
    /^\/api\/fore\/(?:audio\/pg-[1-9][0-9]{0,8}\/playback|biosync\/[1-9][0-9]{0,8})$/.test(path)
  );
}
export function bindProductionQuarantineBusinessDb<T extends object>(db: T, env: QuarantineEnv): T {
  if (
    !productionServingConfigured(env) ||
    db === env.PRIMARY_DB ||
    db === env.LITERARY_CONTENT_DB ||
    !hasPublicationOwner(db)
  )
    throw Error("production_quarantine_private_business_context_required");
  businessDatabases.add(db);
  return db;
}
export function hasProductionQuarantineBusinessDb(db: unknown): boolean {
  return !!db && typeof db === "object" && businessDatabases.has(db);
}
export type QuarantineEnv = ProductionPersistenceEnv & {
  COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED?: string;
  COVE_PRODUCTION_POSITIVE_OWNER_ENABLED?: string;
  COVE_CATALOG_SHADOW_SERVING_ENABLED?: string;
  CATALOG_SHADOW_READER?: { fetch(request: Request): Promise<Response> };
  CATALOG_SHADOW_PROBE_TOKEN?: string;
};

// Reuse every physical enrollment check. The original maintenance enrollment
// still accepts ONLY disabled positive authority. A separate mode must also
// prove the persisted all-deny head inside the actual owner before dispatch.
export function productionQuarantineConfigured(env: QuarantineEnv) {
  return (
    env.COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED === "1" &&
    env.COVE_RIGHTS_OWNER_ENABLED === "1" &&
    productionPersistenceEnrolled({ ...env, COVE_RIGHTS_OWNER_ENABLED: "0" })
  );
}
/** Positive production mode: the same physical enrollment, with positive
 * rights authority and commerce admitted. Exactly one of quarantine or
 * positive may be selected; both flags are explicit. */
export function productionPositiveConfigured(env: QuarantineEnv) {
  return (
    env.COVE_PRODUCTION_POSITIVE_OWNER_ENABLED === "1" &&
    env.COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED === "0" &&
    env.COVE_RIGHTS_OWNER_ENABLED === "1" &&
    productionPersistenceEnrolled({ ...env, COVE_RIGHTS_OWNER_ENABLED: "0" })
  );
}
export function productionOwnerConfigured(env: QuarantineEnv) {
  if (env.COVE_PRODUCTION_POSITIVE_OWNER_ENABLED === "1") return productionPositiveConfigured(env);
  return [undefined, "0"].includes(env.COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED)
    ? productionPersistenceEnrolled(env)
    : productionQuarantineConfigured(env);
}
export function productionQuarantineReady(env: QuarantineEnv, sql: AuthoritySql) {
  return productionQuarantineConfigured(env) ? currentLegalBaselineQuarantineReady(sql) : null;
}
/** Positive authority is live when a public-domain determination head or an
 * independently signed head with at least one allowance is current. */
export function productionPositiveReady(env: QuarantineEnv, sql: AuthoritySql) {
  if (!productionPositiveConfigured(env)) return null;
  const pd = currentPublicDomainServing(sql);
  if (pd && pd.scopeCount > 0) return { kind: "public-domain" as const, generation: pd.generation };
  const signed = currentLegalBaselineReady(sql);
  if (
    signed &&
    sql
      .exec(
        "SELECT 1 FROM cove_baseline_decisions WHERE generation=? AND verdict='allow' AND valid_until_ms>? LIMIT 1",
        signed.generation,
        Date.now(),
      )
      .toArray().length
  )
    return { kind: "licensed" as const, generation: signed.generation };
  return null;
}
/** The production storefront serving path (catalog, presentation, reader,
 * account recovery) is shared by quarantine and positive modes. */
export function productionServingConfigured(env: QuarantineEnv) {
  return productionQuarantineConfigured(env) || productionPositiveConfigured(env);
}
export function productionServingReady(env: QuarantineEnv, sql: AuthoritySql) {
  return productionQuarantineConfigured(env)
    ? productionQuarantineReady(env, sql)
    : productionPositiveReady(env, sql);
}
// These exact commands can remove access or reconcile an already authorized
// financial refund. Their original schemas, provider checks and durable vetoes
// still run. No grant, settlement, recovery, raw SQL or generic action RPC.
const negativeCommands = new Set([
  "/commercial/order/revoke",
  "/commercial/refund/reserve",
  "/commercial/refund/record-provider",
  "/commercial/refund/post-accounting",
]);
export function quarantineNegativeCommand(request: Request) {
  const url = new URL(request.url);
  return (
    url.origin === "https://legal-authority.internal" &&
    !url.search &&
    request.method === "POST" &&
    request.headers.get("content-type")?.split(";")[0]?.trim() === "application/json" &&
    !request.headers.has("cookie") &&
    negativeCommands.has(url.pathname)
  );
}
const customerRecoveryRoutes = new Set([
  "GET /api/fore/account",
  "GET /api/fore/auth/options",
  "GET /api/fore/auth/security",
  "GET /api/fore/auth/google",
  "GET /api/fore/auth/callback",
  "GET /api/fore/storefront/context",
  "GET /api/fore/health/live",
  "GET /api/fore/health/ready",
  "GET /api/fore/service-status",
  ...[
    "signup",
    "login",
    "verify",
    "resend",
    "reset",
    "email",
    "change-password",
    "mfa/enroll",
    "mfa/verify",
    "mfa/unenroll",
    "passkey/registration/start",
    "passkey/registration/verify",
    "passkey/authentication/start",
    "passkey/authentication/verify",
    "passkey/update",
    "passkey/delete",
    "sessions/signout-others",
    "logout",
    "password",
    "username",
  ].map((route) => "POST /api/fore/auth/" + route),
]);
export function quarantineCustomerRecoveryRoute(request: Request) {
  const url = new URL(request.url);
  return (
    customerRecoveryRoutes.has(request.method + " " + url.pathname) &&
    (request.method === "GET" || !url.search)
  );
}
/** Ordinary customer data is independently authenticated and privacy-scoped by
 * its existing handler. It does not publish distribution grants or assets. */
export function quarantineCustomerFeatureRoute(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/fore/, "");
  // Personal backup operations retain the original identity and entitlement checks.
  if (
    !url.search &&
    ((request.method === "GET" && path === "/account/export") ||
      (request.method === "POST" && path === "/account/restore"))
  )
    return true;
  if (request.method === "GET")
    return (
      [
        "/wishlist",
        "/cart",
        "/orders",
        "/shelves",
        "/stats",
        "/notifications",
        "/storefront/page",
        "/soundtracks/recordings",
        "/matching/preferences",
        "/matching/listening",
        "/bookmarks",
        "/account/collection",
        "/preview/state",
        "/sync/clients",
        "/sync/bootstrap",
        "/sync/conflicts",
        "/recommendations/taste",
        "/recommendations/account",
      ].includes(path) ||
      /^\/social\/highlights\/[a-f0-9-]{36}\/share$/i.test(path) ||
      /^\/books\/[A-Za-z0-9_-]{1,160}\/reviews$/.test(path) ||
      /^\/sounds\/stations\/[a-z0-9-]+\/(?:recordings|books)$/.test(path) ||
      /^\/(?:authors|series|publishers|imprints|works)\/[A-Za-z0-9_-]{1,160}$/.test(path) ||
      /^\/social\/(?:sharing|members|network|discover|profile|journeys|reader|feed|me|arena|posts|lists|groups|polls|authors)(?:\/|$)/.test(
        path,
      ) ||
      /^\/shelves\/[A-Za-z0-9_-]{1,160}(?:\/books)?$/.test(path)
    );
  if (request.method === "POST" && path === "/preview/state") return true;
  if (["PATCH", "DELETE"].includes(request.method) && /^\/annotations\/[a-f0-9-]{36}$/i.test(path))
    return true;
  if (request.method === "DELETE" && /^\/(?:library|definitions)\/[A-Za-z0-9_-]{1,160}$/.test(path))
    return true;
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return false;
  return (
    [
      "/profile",
      "/wishlist/item",
      "/wishlist/sharing",
      "/cart/item",
      "/shelves",
      "/sessions",
      "/metrics",
      "/goals",
      "/notifications/preferences",
      "/notifications/reader-presence",
      "/sync/register",
      "/sync/clients/revoke",
      "/sync/conflicts/resolve",
      "/matching/preferences",
      "/matching/feedback",
      "/matching/listening",
      "/sounds/events",
      "/recommendations/taste",
      "/recommendations/privacy",
      "/recommendations/reset",
      "/recommendations/feedback",
      "/recommendations/follow-author",
      "/recommendations/wishlist",
    ].includes(path) ||
    /^\/books\/[A-Za-z0-9_-]{1,160}\/reviews$/.test(path) ||
    /^\/reviews\/[A-Za-z0-9_-]{1,160}\/(?:heart|report)$/.test(path) ||
    /^\/bookmarks\/[A-Za-z0-9_-]{1,160}$/.test(path) ||
    /^\/shelves\/[A-Za-z0-9_-]{1,160}(?:\/(?:books|order)(?:\/[A-Za-z0-9_-]{1,160})?)?$/.test(
      path,
    ) ||
    /^\/social\/(?:profile|top-books|follow|follow-requests|block|mute|reader\/preferences|highlights|posts|lists|groups|polls|journeys|report)(?:\/|$)/.test(
      path,
    )
  );
}
/** Exact independently licensed soundtrack operations use the existing
 * soundtracks.review service/staff authorization, source evidence, review
 * versions, audio QA, import lease and withdrawal checks in the backend.
 * This admits transport only; never issue a book grant or expose raw SQL. */
export function quarantineSoundtrackRoute(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "GET" && path === "/api/fore/admin/soundtracks") {
    return true; // Existing bounded pagination and automation filters.
  }
  if (url.search) return false;
  if (request.method === "GET") {
    return (
      path === "/api/fore/admin/music-profiles/status" ||
      // Additive scene-score backfill for earlier analyses (same scoped token).
      path === "/api/fore/admin/music-profiles/scene-due" ||
      /^\/api\/fore\/admin\/soundtracks\/recordings\/cm_[0-9]{1,15}$/.test(path) ||
      /^\/api\/fore\/soundtracks\/recordings\/(?:cm_[0-9]{1,15}|ex_[a-f0-9-]{36})\/profile$/.test(
        path,
      )
    );
  }
  return (
    request.method === "POST" &&
    ([
      "/api/fore/admin/soundtracks/seed-commons",
      "/api/fore/admin/soundtracks/import-next",
      "/api/fore/admin/music-profiles/seed",
      "/api/fore/admin/music-profiles/claim",
      "/api/fore/admin/music-profiles/complete",
      "/api/fore/admin/music-profiles/fail",
      "/api/fore/admin/music-profiles/scene-complete",
    ].includes(path) ||
      /^\/api\/fore\/admin\/soundtracks\/recordings\/cm_[0-9]{1,15}$/.test(path))
  );
}

export function quarantineBusinessRoute(request: Request) {
  if (
    maintenanceBusinessRoute(request) ||
    quarantineCustomerRecoveryRoute(request) ||
    quarantineCustomerFeatureRoute(request) ||
    quarantineSoundtrackRoute(request)
  )
    return true;
  const url = new URL(request.url);
  return (
    !url.search &&
    ((request.method === "POST" && url.pathname === "/api/fore/admin/commerce/refund") ||
      (request.method === "GET" && url.pathname === "/api/fore/offline-epub/verification-key"))
  );
}

/** Catalog normalization can issue new publication/rights commands. While
 * every scope is denied, hold that optional positive work explicitly. This
 * brand exists only on an owner-created facade after durable quarantine
 * admission; request fields and environment strings cannot mint it. */
export function productionQuarantineCatalogHold(db: unknown) {
  return hasProductionQuarantineBusinessDb(db)
    ? { held: true, reason: "production_catalog_positive_ingestion_quarantined", pagesAttempted: 0 }
    : null;
}

/** Positive production commerce: the exact owner commands the certified
 * paid lifecycle uses (quote, draft, payment, Stripe webhook, settlement,
 * entitlement publication, tax, reconciliation, refunds). No raw SQL,
 * publication, ingestion, QA lease or generic action RPC. */
const positiveCommands = new Set([
  "/commercial/authorize-batch",
  "/commercial/checkout/create-quote",
  "/commercial/checkout/materialize-draft",
  "/commercial/checkout/prepare-draft",
  "/commercial/checkout/cancel-unpaid",
  "/commercial/checkout/register-stripe-customer",
  "/commercial/checkout/attach-payment-intent",
  "/commercial/payment/update-state",
  "/commercial/webhook/claim",
  "/commercial/webhook/finish",
  "/commercial/order/verify",
  "/commercial/order/settle",
  "/commercial/order/recover-settlements",
  "/commercial/tax/confirm",
  "/commercial/reconciliation/record",
  "/commercial/dispute/sync-verified",
  "/commercial/entitlement/publish-order-verified",
]);
export function positiveCommerceCommand(request: Request) {
  const url = new URL(request.url);
  return (
    url.origin === "https://legal-authority.internal" &&
    !url.search &&
    request.method === "POST" &&
    request.headers.get("content-type")?.split(";")[0]?.trim() === "application/json" &&
    !request.headers.has("cookie") &&
    positiveCommands.has(url.pathname)
  );
}
/** Public commerce API admitted only in positive production mode. Each
 * handler keeps its own authentication, rate limits and owner commands. */
export function positiveCommerceRoute(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/fore/, "");
  const m = request.method;
  if (url.search && !(m === "GET" && path === "/orders")) return false;
  return (
    (m === "GET" && ["/checkout/config", "/cart", "/orders"].includes(path)) ||
    (m === "POST" &&
      ["/checkout/quote", "/checkout/payment", "/cart/item", "/stripe/webhook"].includes(path)) ||
    (m === "DELETE" && /^\/cart\/item\/[A-Za-z0-9_-]{1,160}$/.test(path)) ||
    (m === "GET" && /^\/checkout\/recover\/[A-Za-z0-9_%-]{1,200}$/.test(path)) ||
    (m === "GET" && /^\/orders\/[A-Za-z0-9_-]{1,160}$/.test(path)) ||
    (m === "POST" && /^\/orders\/[A-Za-z0-9_-]{1,160}\/cancel$/.test(path))
  );
}

const positiveCommerceDatabases = new WeakSet<object>();
/** Owner-minted capability: this business facade belongs to an enrolled
 * positive production owner with live legal authority. Only the owner's own
 * native business environment can create it; request fields, bindings or
 * configurable primary IDs cannot. */
export function bindProductionPositiveCommerceDb<T extends object>(db: T, env: QuarantineEnv): T {
  if (!productionPositiveConfigured(env) || !hasProductionQuarantineBusinessDb(db))
    throw Error("production_positive_commerce_context_required");
  positiveCommerceDatabases.add(db);
  return db;
}
export function hasProductionPositiveCommerceDb(db: unknown): boolean {
  return !!db && typeof db === "object" && positiveCommerceDatabases.has(db);
}
