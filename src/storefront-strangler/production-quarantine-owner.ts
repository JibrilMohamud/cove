/* eslint-disable prettier/prettier -- explicit recovery route allowlist */
import {
  maintenanceBusinessRoute,
  productionPersistenceEnrolled,
  type ProductionPersistenceEnv,
} from "./production-persistence-enrollment";
import { currentLegalBaselineQuarantineReady } from "./current-legal-owner-baseline";
import type { AuthoritySql } from "./legal-authority-core";
import { hasPublicationOwner } from "./publication-owner-routing.server";

export const QUARANTINE_STATUS = "/production/quarantine-status";
const businessDatabases = new WeakSet<object>();
export function bindProductionQuarantineBusinessDb<T extends object>(db: T, env: QuarantineEnv): T {
  if (
    !productionQuarantineConfigured(env) ||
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
export function productionOwnerConfigured(env: QuarantineEnv) {
  return [undefined, "0"].includes(env.COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED)
    ? productionPersistenceEnrolled(env)
    : productionQuarantineConfigured(env);
}
export function productionQuarantineReady(env: QuarantineEnv, sql: AuthoritySql) {
  return productionQuarantineConfigured(env) ? currentLegalBaselineQuarantineReady(sql) : null;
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
    "signup", "login", "verify", "resend", "reset", "email", "change-password",
    "mfa/enroll", "mfa/verify", "mfa/unenroll", "passkey/registration/start",
    "passkey/registration/verify", "passkey/authentication/start",
    "passkey/authentication/verify", "passkey/update", "passkey/delete",
    "sessions/signout-others", "logout", "password", "username",
  ].map((route) => "POST /api/fore/auth/" + route),
]);
export function quarantineCustomerRecoveryRoute(request: Request) {
  const url = new URL(request.url);
  return (
    customerRecoveryRoutes.has(request.method + " " + url.pathname) &&
    (request.method === "GET" || !url.search)
  );
}
export function quarantineBusinessRoute(request: Request) {
  if (maintenanceBusinessRoute(request) || quarantineCustomerRecoveryRoute(request)) return true;
  const url = new URL(request.url);
  return (
    !url.search && request.method === "POST" && url.pathname === "/api/fore/admin/commerce/refund"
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
