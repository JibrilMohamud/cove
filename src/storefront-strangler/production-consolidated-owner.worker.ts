import { publicDomainEdition } from "./public-domain-edition";
import { isPublicSeoDocumentPath } from "../lib/public-seo-document-path";
import { refreshPublicDomainBaseline } from "./current-legal-owner-public-domain";
import { currentCanonicalLegalFacts } from "./current-legal-owner-inventory";
import { indexBaselineAllows } from "./current-legal-owner-baseline";
import { PreparedHomepage } from "./prepared-homepage";
import type { OwnerFirstPaintEnv } from "./owner-first-paint";
import { authorProfile } from "../features/fore/retail-intelligence.server";
import { readerProjection, drainReaderProjection } from "./reader-projection.mjs";
import type { CatalogBook } from "../features/fore/client";
import { mintRecoveryLiteraryRead } from "./production-recovery-literary-access";
import { recoveryReadBatch } from "./production-recovery-read-batch";
import {
  recoveryCover,
  recoveryCoverEligibility,
  recoveryCoverEligibilityPath,
  recoveryCoverPath,
} from "./production-recovery-cover";
import {
  combineRightsClock,
  ownerRightsClock,
  primaryRightsClock,
  type OwnerRightsClock,
  type StorefrontRightsClock,
  storefrontRightsClockPath,
  storefrontRightsClockPublicPath,
} from "./storefront-rights-clock";
import { nativeCustomerRequest } from "../lib/native-app-api";
import { getCanonicalBook } from "../features/fore/catalog-model.server";
import {
  recoveryFreePath,
  recoveryHomepagePath,
  recoveryFilePath,
  recoveryGrantPath,
  recoveryFreeRows,
  recoveryFile,
  recoveryGrant,
  recoveryJson,
  recoveryTerritory,
  recoveryCatalog,
  recoveryProduct,
  recoveryOwnerRows,
  recoveryAvailableBook,
  recoveryAudioPath,
  recoveryAudioIds,
  type RecoveryPresentationRow,
} from "./production-existing-free-recovery";
import {
  crawlerRequest,
  recommendationRoute,
  rightsCheckedRecommendations,
} from "./recommendation-rights";
/* eslint-disable prettier/prettier -- private production persistence candidate */
import {
  createCurrentLegalOwnerServiceSchema,
  handleCurrentLegalOwnerService,
  CURRENT_LEGAL_BASELINE_PREFIX,
} from "./current-legal-owner-service";
import {
  invalidateCurrentLegalBaseline,
  hashLegalBaseline,
  currentLegalBaselineReady,
  currentPublicDomainBaseline,
  readCurrentLegalBaseline,
} from "./current-legal-owner-baseline";
import {
  bindProductionQuarantineBusinessDb,
  bindProductionPositiveCommerceDb,
  bindRecoveryAudioScope,
  quarantineLegacyAudioRoute,
  productionOwnerConfigured,
  productionPositiveConfigured,
  productionPositiveReady,
  productionQuarantineConfigured,
  productionQuarantineReady,
  productionServingConfigured,
  productionServingReady,
  positiveCommerceCommand,
  positiveCommerceRoute,
  quarantineNegativeCommand,
  quarantineBusinessRoute,
  QUARANTINE_STATUS,
  type QuarantineEnv,
} from "./production-quarantine-owner";
import { WorkerEntrypoint } from "cloudflare:workers";
import { readCatalogShadowSource } from "./catalog-shadow-source.mjs";
import { refreshCatalogQueryTick, REFRESH_DB_ID } from "../../scripts/release/catalog-query-refresh.mjs";
import { productionRecoveryFirstPaint } from "./production-recovery-first-paint";
import {
  quarantineAccountResponse,
  recoveryHomepageCatalog,
  quarantineCatalogPresentationResponse,
  quarantineUnavailable,
} from "./production-quarantine-metadata";
import { enforceFirstPaintRateLimit } from "../features/fore/storefront-read-rate-limit.server";
export { CoveStorefrontReadEntrypoint } from "./owner-first-paint-entrypoint";
export { CoveReleaseReadiness } from "./production-release-readiness";
import { handleLiteraryOwnerService, type LiteraryOwnerServiceEnv } from "./literary-owner-service";
import {
  LITERARY_READ_ROUTE,
  LITERARY_HANDOFF_ROUTE,
  LITERARY_PUBLICATION_ROUTE,
} from "./literary-owner-protocol";
import { readPublicationSource } from "./publication-source-reader";
import { PUBLICATION_SOURCE_ROUTE } from "./publication-source-protocol";
import { readSoundsPublicationSource } from "./sounds-source-reader";
import { SOUNDS_SOURCE_ROUTE } from "./sounds-source-protocol";
import legacyLegal, {
  CoveLegalAuthority as ExistingLegalAuthority,
} from "./legal-authority.worker";
import backend, { type BackendEnv } from "../persistence-backend.worker";
import { observedD1 } from "./d1-resource-receipt";
import { bootstrapFailureKind } from "./failure";
import { nativeFencedBusinessDb } from "./consolidated-owner-qa.worker";
import {
  activeLegacyAudioDb,
  legacyAudioOwnerDb,
  partitionLegacyAudioDb,
  partitionReaderState,
} from "./production-audio-domain.mjs";
import {
  bindHttpAuditBuffer,
  consumeBufferedHttpAudits,
  type HttpAuditMessageBatch,
  type HttpAuditQueue,
} from "../features/fore/operations.server";
import { bindPublicationOwner } from "./publication-owner-routing.server";
import { attestDisabledOwnerFromBackend } from "./production-disabled-owner-attestation";
import { publishCheckedBiosyncOwned } from "./owner-biosync-checked-publication.stage";
import {
  persistSourceWithdrawal,
  persistSourceWithdrawalsBatch,
  type AuthoritySql,
} from "./legal-authority-core";
import {
  denyCommercialProduct,
  denyCommercialProductsBatch,
  denyCommercialSubject,
} from "./commercial-legal-core";
import { denyMarket } from "./market-authority-core";
import {
  denyPaidOrder,
  denyPaidEntitlement,
  denyPaidEntitlementsBatch,
} from "./commercial-entitlement-core";
import {
  LITERARY_BUDGET_CRON,
  LITERARY_BUDGET_PROBE_CRON,
  rollOwnedLiteraryBudget,
  recordOwnedBudgetTick,
} from "./literary-owner-budget-rollover";
import { assertCronSettled } from "../lib/cron-result-guard";
import {
  productionPersistenceEnrolled,
  productionBiosyncEnrolled,
  productionBiosyncBridgeEnrolled,
  productionNamedBiosyncEnrolled,
  productionLiteraryBudgetEnrolled,
  productionBiosyncRequest,
  productionOwnerInternalRequest,
  maintenanceBusinessRoute,
  checkToken,
  bearer,
  refuse,
  noStore,
  PRODUCTION_OWNER_OBJECT,
  PRODUCTION_SCHEDULES,
  OWNER_SCHEDULE_PATH,
  OWNER_BIOSYNC_PATH,
  OWNER_PUBLICATION_RECOVERY_PATH,
  emptyProductionPublicationRecovery,
  emptyProductionPreorderRefundLease,
  type ProductionPersistenceEnv,
} from "./production-persistence-enrollment";

type LegalEnv = Parameters<typeof legacyLegal.fetch>[1];
type Env = LegalEnv &
  ProductionPersistenceEnv &
  LiteraryOwnerServiceEnv &
  QuarantineEnv & {
    COVE_CURRENT_LEGAL_BASELINE_TRUST_JSON?: string;
    COVE_PUBLICATION_SOURCE_READER_SECRET?: string;
    COVE_PRODUCTION_LITERARY_BUDGET_CRON_ENABLED?: string;
    COVE_PRODUCTION_LITERARY_BUDGET_RELEASE_SHA?: string;
    COVE_SOUNDS_SOURCE_READER_SECRET?: string;
    COVE_OPS_HTTP_BUFFER_ENABLED?: string;
    OPS_HTTP_BUFFER?: HttpAuditQueue;
    COVE_CATALOG_QUERY_REFRESH_ENABLED?: string;
    COVE_CATALOG_SHADOW_SOURCE_ENABLED?: string;
    COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256?: string;
  };
function maintenanceEnrollmentEnv(env: Env): Env {
  return productionServingConfigured(env) ? { ...env, COVE_RIGHTS_OWNER_ENABLED: "0" } : env;
}
type Port = { fetch(request: Request): Promise<Response> };
type Storage = { sql: AuthoritySql; transactionSync<T>(fn: () => T): T };

// Retain the deployed DO class name, namespace and inherited schema/handlers.
// No existing QA lease, test credential, positive grant or synthetic proof is
// accepted by this production mode. Unrecognized production commands deny.
const negativeRoutes = new Set([
  "/deny-next",
  "/deny-next-batch",
  "/market/deny-next",
  "/commercial/deny-next",
  "/commercial/deny-batch",
  "/commercial/subject/deny-next",
  "/commercial/order/deny-next",
  "/commercial/entitlement/deny-next",
  "/commercial/entitlement/deny-batch",
]);
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: noStore });
const body = async (request: Request, max: number) => {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) throw Error("body_bound");
  const reader = request.body?.getReader();
  if (!reader) throw Error("body_missing");
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      n += part.value.byteLength;
      if (n > max) {
        await reader.cancel();
        throw Error("body_bound");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(n);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
};
function nativeBusinessEnv(env: Env, owner: Port, batchReads = false, workload = "customer-business"): BackendEnv {
  if (!productionOwnerConfigured(env)) throw Error("production_persistence_not_enrolled");
  // Remove raw primary, separate literary storage and owner-only secrets.
  // Backend receives only the native business facade and closed command port.
  const bindings = Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        ![
          "PRIMARY_DB",
          "LITERARY_CONTENT_DB",
          "LEGACY_AUDIO_DB",
          "READER_STATE_DB",
          "CATALOG_QUERY_DB",
          "LITERARY_BUCKET",
          "DB",
          "COVE_PUBLICATION_SOURCE_READER_SECRET",
          "COVE_SOUNDS_SOURCE_READER_SECRET",
          "COVE_BIOSYNC_CLIENT_TOKEN_SHA256",
          "OPS_HTTP_BUFFER",
        ].includes(key) && !key.startsWith("COVE_LITERARY_"),
    ),
  );
  const scoped = (db: Parameters<typeof nativeFencedBusinessDb>[0], audio = false) => {
    // The legal fence proxies native statements. Apply the frozen activation
    // facade AFTER that fence to preserve JavaScript proxy invariants.
    const binding = db === env.PRIMARY_DB ? "PRIMARY_DB" : db === env.READER_STATE_DB ? "READER_STATE_DB" : "LEGACY_AUDIO_DB";
    const native = observedD1(nativeFencedBusinessDb(db),{binding,workload});
    const fenced = audio ? activeLegacyAudioDb(native) : native;
    return batchReads ? recoveryReadBatch(fenced) : fenced;
  };
  const base = scoped(env.PRIMARY_DB);
  const canonical =
    env.READER_STATE_DB && env.COVE_READER_ACTIVITY_ENABLED === "1"
      ? readerProjection(base, scoped(env.READER_STATE_DB))
      : base;
  const primary = env.READER_STATE_DB
    ? partitionReaderState(canonical, scoped(env.READER_STATE_DB), env.COVE_READER_ACTIVITY_ENABLED === "1")
    : canonical;
  const fenced =
    env.COVE_LEGACY_AUDIO_ENABLED === "1"
      ? partitionLegacyAudioDb(primary, scoped(env.LEGACY_AUDIO_DB!, true))
      : primary;
  const db = bindPublicationOwner(fenced, {
    owner,
    secret: env.COVE_RIGHTS_OWNER_SECRET!,
    territory: "US",
    currency: "USD",
  });
  if (productionServingConfigured(env)) bindProductionQuarantineBusinessDb(db, env);
  // Positive mode: the owner itself certifies its facade for owner-first
  // commerce and routes the backend's commerce through owner commands.
  const positive = productionPositiveConfigured(env);
  if (positive) bindProductionPositiveCommerceDb(db, env);
  if (env.COVE_OPS_HTTP_BUFFER_ENABLED === "1" && env.OPS_HTTP_BUFFER)
    bindHttpAuditBuffer(db, env.OPS_HTTP_BUFFER);
  return {
    ...bindings,
    DB: db,
    COVE_QA_SCHEDULE_OWNER_ENABLED: "0",
    COVE_PUBLICATION_COMMANDS_ENABLED: "0",
    COVE_QA_OWNER_UNBOUND_READ_ENABLED: "0",
    COVE_LEGAL_CONSUMER_STAGE_ENABLED: positive ? "1" : "0",
  } as BackendEnv;
}
function ownerCall(env: Env, path: string, value: unknown) {
  return env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT).fetch(
    new Request("https://legal-authority.internal" + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.COVE_RIGHTS_OWNER_SECRET,
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      body: JSON.stringify(value),
    }),
  );
}
function scheduleInput(raw: unknown) {
  const x = raw as { cron?: unknown; slot?: unknown } | null;
  if (
    !x ||
    Object.keys(x).sort().join(",") !== "cron,slot" ||
    typeof x.cron !== "string" ||
    !PRODUCTION_SCHEDULES.includes(x.cron) ||
    !Number.isSafeInteger(x.slot) ||
    Math.abs(Number(x.slot) - Math.floor(Date.now() / 60000)) > 2
  )
    throw Error("production_cron_invalid");
  return { cron: x.cron, slot: Number(x.slot) };
}
export class CoveLegalAuthority extends ExistingLegalAuthority {
  #indexed = false;
  #shelf = new PreparedHomepage();
  // Direct external DO binding. Only this named object and the public, versioned
  // read operation participate. Other operations still require private owner auth.
  async storefrontV1(raw: string): Promise<Response> {
    const env = this.env as Env & OwnerFirstPaintEnv;
    const sql = this.ctx.storage.sql as AuthoritySql;
    const id = (this.ctx as unknown as {id:{toString():string}}).id;
    const namespace = env.LEGAL_AUTHORITY as unknown as {idFromName(name:string):{toString():string}};
    try {
      if (id.toString() !== namespace.idFromName(PRODUCTION_OWNER_OBJECT).toString() ||
          env.COVE_PRODUCTION_STOREFRONT_READ_ENABLED !== "1" ||
          env.COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT !== "fetch-v2" ||
          env.FORE_ENVIRONMENT !== "production" ||
          !productionServingConfigured(env) ||
          typeof env.COVE_STOREFRONT_READ_LIMITER?.limit !== "function" ||
          typeof raw !== "string" || raw.length>4096) return refuse();
      const ip = JSON.parse(raw)?.ip;
      if (typeof ip!=="string" || !/^[a-f0-9:.]{3,64}$/i.test(ip)) return refuse(400);
      await enforceFirstPaintRateLimit({...env,DB:env.PRIMARY_DB!},"search:catalog:ip:"+ip,180);
      if(!this.#indexed){
        indexBaselineAllows(sql);
        this.#indexed=true;
      }
      if(!productionServingReady(env,sql))return refuse();
      const result=await this.#shelf.read(env,sql,raw);
      if(!productionServingReady(env,sql))return refuse();
      return result;
    } catch(error) {
      const failure=bootstrapFailureKind(error);
      console.warn(JSON.stringify({event:"direct_homepage_failure",failure}));
      return refuse(failure==="rate-limited"?429:503);
    }
  }
  // Direct edge read of the storefront rights clock. The edge reaches this
  // always-warm object without starting the 4.7 MB owner Worker, whose cold
  // start dominated the clock's latency. Same guards as storefrontV1; both
  // halves are read concurrently (see combineRightsClock).
  async storefrontRightsClockV1(
    territory: unknown,
  ): Promise<(StorefrontRightsClock & { primaryMs: number }) | null> {
    const env = this.env as Env & OwnerFirstPaintEnv;
    const sql = this.ctx.storage.sql as AuthoritySql;
    const id = (this.ctx as unknown as { id: { toString(): string } }).id;
    const namespace = env.LEGAL_AUTHORITY as unknown as {
      idFromName(name: string): { toString(): string };
    };
    try {
      if (
        id.toString() !== namespace.idFromName(PRODUCTION_OWNER_OBJECT).toString() ||
        env.FORE_ENVIRONMENT !== "production" ||
        !productionServingConfigured(env) ||
        typeof territory !== "string" ||
        !/^[A-Z]{2}$/.test(territory) ||
        ["ZZ", "XX", "T1"].includes(territory) ||
        !productionServingReady(env, sql)
      )
        return null;
      const started = Date.now();
      let primaryMs = 0;
      const [owner, primary] = await Promise.all([
        ownerRightsClock(env, sql, { territory }),
        primaryRightsClock(env.PRIMARY_DB).then((value) => {
          primaryMs = Date.now() - started;
          return value;
        }),
      ]);
      return { ...(await combineRightsClock(owner, primary)), primaryMs };
    } catch {
      return null;
    }
  }
  async releaseReadiness() {
    const env = this.env as Env,
      sql = this.ctx.storage.sql as AuthoritySql;
    let head;
    try {
      head = sql
        .exec<{
          generation: number;
          product_count: number;
          scope_count: number;
          valid_until_ms: number;
          owner_epoch: number;
          withdrawal_sequence: number;
        }>(
          "SELECT g.* FROM cove_baseline_head h JOIN cove_baseline_generations g ON g.generation=h.generation WHERE h.singleton=1 AND g.state='sealed'",
        )
        .toArray()[0];
    } catch {
      return {
        schema: "cove.production-release-readiness.v1",
        observedAtMs: Date.now(),
        initialized: false,
        problem: "canonical_baseline_absent",
      };
    }
    const allows = head
      ? sql
          .exec<{ n: number }>(
            "SELECT COUNT(*) n FROM cove_baseline_decisions WHERE generation=? AND verdict='allow' AND valid_until_ms>?",
            head.generation,
            Date.now(),
          )
          .toArray()[0]?.n || 0
      : 0;
    const quarantine = !!productionQuarantineReady(env, sql);
    // Public-domain basis: report the owner-determined head and re-verify one
    // deterministic allowed scope end to end against live canonical facts.
    const pdHead = currentPublicDomainBaseline(sql);
    let publicDomain: {
      generation: number;
      scopes: number;
      sample: ReturnType<typeof publicDomainEdition>;
      sampleAllowed: boolean;
    } | null = null;
    if (pdHead) {
      const row = sql
        .exec<{ product_id: string; territory: string; format: string; channel: string }>(
          "SELECT product_id,territory,format,channel FROM cove_baseline_decisions WHERE generation=? AND verdict='allow' ORDER BY product_id,territory,format,channel LIMIT 1",
          pdHead.generation,
        )
        .toArray()[0];
      const scope = row && {
        productId: row.product_id,
        territory: row.territory,
        format: row.format,
        channel: row.channel,
      };
      const facts = scope
        ? await currentCanonicalLegalFacts(env.PRIMARY_DB!, sql, scope).catch(() => null)
        : null;
      publicDomain = {
        generation: pdHead.generation,
        scopes: pdHead.scopeCount,
        sample: scope && facts ? publicDomainEdition(scope, facts) : null,
        sampleAllowed:
          !!scope && !!facts && readCurrentLegalBaseline(sql, scope, facts as never),
      };
    }
    const minute = Math.floor(Date.now() / 60000);
    let scheduledWork: {
      healthy: boolean;
      recentFailures: number;
      latest: Array<{ cron: string; slot: number; state: string }>;
    } = { healthy: false, recentFailures: 0, latest: [] };
    try {
      const latest = PRODUCTION_SCHEDULES.map(
        (cron) =>
          sql
            .exec<{ slot: number; state: string }>(
              "SELECT slot,state FROM cove_production_schedule_receipts WHERE cron=? ORDER BY slot DESC LIMIT 1",
              cron,
            )
            .toArray()[0],
      ).map((row, i) => ({
        cron: PRODUCTION_SCHEDULES[i],
        slot: row?.slot ?? -1,
        state: row?.state ?? "missing",
      }));
      const recentFailures = sql
        .exec<{ n: number }>(
          "SELECT COUNT(*) n FROM cove_production_schedule_receipts WHERE slot>=? AND state='failed'",
          minute - 15,
        )
        .toArray()[0].n;
      const ages = [3, 10, 15, 15, 70, 1470, 1470];
      scheduledWork = {
        healthy:
          recentFailures === 0 &&
          latest.every(
            (r, i) => r.state === "complete" && r.slot <= minute && minute - r.slot <= ages[i],
          ),
        recentFailures,
        latest,
      };
    } catch {
      /* Missing durable schedule evidence is never healthy. */
    }
    return {
      schema: "cove.production-release-readiness.v1",
      observedAtMs: Date.now(),
      ownerEnabled: env.COVE_RIGHTS_OWNER_ENABLED === "1",
      physicalOwnerEnrolled: productionOwnerConfigured(env),
      quarantine,
      classifiedProducts: head?.product_count || 0,
      independentlyAuthorizedScopes: allows,
      publicDomain,
      positiveAuthorityReady:
        ((!!currentLegalBaselineReady(sql) && allows > 0) ||
          (!!publicDomain && publicDomain.scopes > 0 && publicDomain.sampleAllowed)) &&
        !quarantine &&
        productionOwnerConfigured(env) &&
        env.COVE_RIGHTS_OWNER_ENABLED === "1",
      scheduledWork,
      contentIngestion: {
        enabled: !quarantine,
        held: quarantine,
        reason: quarantine ? "production_catalog_positive_ingestion_quarantined" : null,
      },
      commerce: {
        enabled:
          !quarantine &&
          productionPositiveConfigured(env) &&
          !!productionPositiveReady(env, sql) &&
          env.COVE_RIGHTS_OWNER_ENABLED === "1",
        liveConfigured:
          env.STRIPE_LIVEMODE === "true" &&
          /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || "") &&
          !!env.STRIPE_WEBHOOK_SECRET,
      },
    };
  }
  protected override productionMaintenanceAdmission(): boolean {
    const env = this.env as Env;
    return (
      productionOwnerConfigured(env) &&
      (!productionServingConfigured(env) ||
        !!productionServingReady(env, this.ctx.storage.sql as AuthoritySql))
    );
  }
  protected override async ownerRuntimeAdmission(request: Request): Promise<boolean> {
    const env = this.env as Env;
    const sql = this.ctx.storage.sql as AuthoritySql;
    if (productionPositiveConfigured(env))
      return (
        !!productionPositiveReady(env, sql) &&
        productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!) &&
        (quarantineNegativeCommand(request) || positiveCommerceCommand(request))
      );
    if (!productionQuarantineConfigured(env)) return super.ownerRuntimeAdmission(request);
    return (
      !!productionQuarantineReady(env, sql) &&
      productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!) &&
      quarantineNegativeCommand(request)
    );
  }
  override async fetch(request: Request): Promise<Response> {
    const env = this.env as Env,
      route = new URL(request.url).pathname;
    if (env.COVE_PRODUCTION_BIOSYNC_BRIDGE_ENABLED === "1" && route === OWNER_BIOSYNC_PATH) {
      if (!productionBiosyncBridgeEnrolled(env)) return refuse();
      if (!productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!))
        return refuse(401);
      try {
        return reply(
          await publishCheckedBiosyncOwned(legacyAudioOwnerDb(env), env.BUCKET, await body(request, 1024)),
        );
      } catch {
        return refuse();
      }
    }
    if (env.COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED !== "1") return super.fetch(request);
    if (!productionOwnerConfigured(env)) return refuse();
    // Preserve the old explicitly nonauthorizing challenge. It is still true
    // that the production positive-rights owner is disabled.
    if (route === "/__cove/legal-owner/attest-disabled") return super.fetch(request);
    if (!productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!)) return refuse(401);
    if (productionServingConfigured(env)) {
      const storage = this.ctx.storage as unknown as Storage;
      createCurrentLegalOwnerServiceSchema(storage);
      if (route === QUARANTINE_STATUS)
        return reply({ ready: !!productionServingReady(env, storage.sql) });
      if (
        !route.startsWith(CURRENT_LEGAL_BASELINE_PREFIX) &&
        !productionServingReady(env, storage.sql)
      )
        return refuse();
      if (
        [recoveryFreePath, recoveryHomepagePath, recoveryFilePath, recoveryGrantPath, recoveryCoverPath, recoveryCoverEligibilityPath, recoveryAudioPath, storefrontRightsClockPath].includes(route) &&
        new URL(request.url).origin === "https://legal-authority.internal"
      ) {
        try {
          const input = await body(request, 16000);
          if (route === recoveryHomepagePath) return await recoveryHomepageCatalog(env, storage.sql, input);
          if (route === recoveryFreePath) {
            const rows = await recoveryFreeRows(env, storage.sql, input);
            return recoveryJson({
              rows: rows.map(({ objectKey, assetHash, sourceUrl, ...row }) => row),
            });
          }
          if (route === recoveryAudioPath) {
            const audioEnv =
              env.COVE_LEGACY_AUDIO_ENABLED === "1"
                ? {
                    ...env,
                    PRIMARY_DB: partitionLegacyAudioDb(env.PRIMARY_DB, legacyAudioOwnerDb(env)),
                  }
                : env;
            return recoveryJson({ ids: await recoveryAudioIds(audioEnv, storage.sql, input) });
          }
          if (route === recoveryFilePath) return await recoveryFile(env, storage.sql, input);
          if (route === recoveryCoverPath) return await recoveryCover(env, storage.sql, input);
          if (route === recoveryCoverEligibilityPath)
            return await recoveryCoverEligibility(env, storage.sql, input);
          if (route === storefrontRightsClockPath)
            return recoveryJson(await ownerRightsClock(env, storage.sql, input));
          return await recoveryGrant(env, storage.sql, input);
        } catch (error) {
          if(route===recoveryHomepagePath){
            const failure=bootstrapFailureKind(error);
            console.warn(JSON.stringify({event:"recovery_homepage_failure",failure}));
            return recoveryJson({error:"Public-domain service temporarily unavailable.",failure},503);
          }
          console.warn(
            "Existing public domain recovery failed",
            error instanceof Error ? error.message : "unknown",
          );
          return recoveryJson({ error: "Public-domain service temporarily unavailable." }, 503);
        }
      }
      if (quarantineNegativeCommand(request)) return super.fetch(request);
      if (productionPositiveConfigured(env) && positiveCommerceCommand(request))
        return super.fetch(request);
    }
    if (route === "/account/private-action") {
      try {
        return await this.productionAccountMetadata(request, await body(request, 2048));
      } catch {
        return refuse();
      }
    }
    if (
      !negativeRoutes.has(route) &&
      !route.startsWith(CURRENT_LEGAL_BASELINE_PREFIX) &&
      route !== OWNER_BIOSYNC_PATH &&
      route !== OWNER_SCHEDULE_PATH
    )
      return refuse(503);
    const storage = this.ctx.storage as unknown as Storage;
    try {
      createCurrentLegalOwnerServiceSchema(storage);
      const raw = await body(
        request,
        route.startsWith(CURRENT_LEGAL_BASELINE_PREFIX)
          ? 262144
          : route === OWNER_SCHEDULE_PATH
            ? 512
            : route === OWNER_BIOSYNC_PATH
              ? 1024
              : 24000,
      );
      if (route.startsWith(CURRENT_LEGAL_BASELINE_PREFIX)) {
        if (new URL(request.url).origin !== "https://legal-authority.internal") return refuse(400);
        return reply(
          await handleCurrentLegalOwnerService({
            route,
            raw,
            db: env.PRIMARY_DB,
            storage,
            primaryId: env.COVE_RIGHTS_OWNER_PRIMARY_ID!,
            trustJson: env.COVE_CURRENT_LEGAL_BASELINE_TRUST_JSON,
          }),
        );
      }
      if (route === OWNER_BIOSYNC_PATH) {
        if (!productionBiosyncEnrolled(maintenanceEnrollmentEnv(env))) return refuse();
        return reply(await publishCheckedBiosyncOwned(legacyAudioOwnerDb(env), env.BUCKET, raw));
      }
      if (route === OWNER_SCHEDULE_PATH) {
        if (env.COVE_PRODUCTION_PERSISTENCE_CRON_ENABLED !== "1") return refuse();
        const x = scheduleInput(raw);
        // Production-specific durable journal, never reuse synthetic receipts.
        const sql = storage.sql;
        sql.exec(
          "CREATE TABLE IF NOT EXISTS cove_production_schedule_receipts(cron TEXT NOT NULL,slot INTEGER NOT NULL,state TEXT NOT NULL,task_count INTEGER,PRIMARY KEY(cron,slot))",
        );
        const claim = storage.transactionSync(() => {
          const old = sql
            .exec<{ state: string; task_count: number | null }>(
              "SELECT state,task_count FROM cove_production_schedule_receipts WHERE cron=? AND slot=?",
              x.cron,
              x.slot,
            )
            .toArray()[0];
          if (old) return { fresh: false, ...old };
          sql.exec(
            "INSERT INTO cove_production_schedule_receipts(cron,slot,state) VALUES(?,?,'pending')",
            x.cron,
            x.slot,
          );
          return { fresh: true, state: "pending", task_count: null };
        });
        if (!claim.fresh) {
          if (claim.state !== "complete") return refuse(claim.state === "pending" ? 409 : 503);
          return reply({
            schema: "cove.production.owner-schedule.v1",
            ...x,
            completed: true,
            taskCount: claim.task_count,
          });
        }
        // Keep the owner-determined public-domain generation renewed (expiry,
        // withdrawals, newly ingested titles). Bounded work per tick; never
        // fails the schedule.
        if (productionPositiveConfigured(env) && x.cron === "*/10 * * * *") {
          try {
            const result = await refreshPublicDomainBaseline(
              this.ctx.storage as unknown as Storage,
              env.PRIMARY_DB!,
              env.COVE_RIGHTS_OWNER_PRIMARY_ID!,
              { budgetMs: 8000 },
            );
            if (result.state !== "current")
              console.log(JSON.stringify({ event: "public_domain_refresh", ...result }));
          } catch (error) {
            console.error(
              JSON.stringify({
                event: "public_domain_refresh_failed",
                failure: bootstrapFailureKind(error),
              }),
            );
          }
        }
        const tasks: Promise<unknown>[] = [];
        let failed = false;
        try {
          const { scheduleBackendOwnedWork } = await import("../persistence-backend.worker");
          // Keep these existing private executors reachable only from the
          // in-process scheduled dispatch, not the owner's HTTP fetch.
          const scheduledPort: Port = {
            fetch: async (request) => {
              const route = new URL(request.url).pathname;
              // The normal publishing maintenance entrypoint always requests
              // recovery before scanning the D1 release schedule. With positive
              // authority disabled, only a proven EMPTY owner journal is safe.
              // Keep this private to this one cron and never dispatch a positive
              // recovery handler or advance its cursor.
              if (route === OWNER_PUBLICATION_RECOVERY_PATH) {
                if (
                  x.cron !== "41 4 * * *" ||
                  !productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!) ||
                  new URL(request.url).origin !== "https://legal-authority.internal"
                )
                  return refuse();
                try {
                  return reply(
                    emptyProductionPublicationRecovery(
                      await body(request, 1024),
                      () =>
                        sql
                          .exec(
                            "SELECT operation_id FROM cove_publication_commands WHERE state='pending' OR published_epoch IS NULL LIMIT 1",
                          )
                          .toArray().length !== 0,
                    ),
                  );
                } catch {
                  return refuse();
                }
              }
              if (
                [
                  "/account/private-action",
                  "/publishing/partner/process-feed",
                  "/preorder/private-action",
                ].includes(route)
              ) {
                const input = await body(request, 1024);
                if (
                  route === "/preorder/private-action" &&
                  (input as { action?: unknown })?.action === "lease-refunds"
                ) {
                  if (
                    !productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!) ||
                    new URL(request.url).origin !== "https://legal-authority.internal"
                  )
                    return refuse(401);
                  return reply(
                    await emptyProductionPreorderRefundLease(
                      input,
                      async () =>
                        !!(await env
                          .PRIMARY_DB!.prepare(
                            "SELECT id FROM preorder_refund_jobs WHERE status='queued' OR (status='leased' AND lease_expires_at<?) LIMIT 1",
                          )
                          .bind(new Date().toISOString())
                          .first()),
                    ),
                  );
                }
                return this.productionMaintenanceQueue(request, input);
              }
              return this.fetch(request);
            },
          };
          // Positive catalog ingestion has its own future enrollment; both
          // serving modes keep it held.
          if (productionServingConfigured(env) && ["* * * * *", "*/5 * * * *"].includes(x.cron)) {
            sql.exec(
              "CREATE TABLE IF NOT EXISTS cove_production_schedule_holds(cron TEXT NOT NULL,slot INTEGER NOT NULL,operation TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(cron,slot,operation)) WITHOUT ROWID",
            );
            sql.exec(
              "INSERT OR IGNORE INTO cove_production_schedule_holds VALUES(?,?,?,?)",
              x.cron,
              x.slot,
              x.cron === "* * * * *" ? "catalog-asset-normalization" : "catalog-positive-ingestion",
              "production_catalog_positive_ingestion_quarantined",
            );
          }
          scheduleBackendOwnedWork(
            { cron: x.cron },
            nativeBusinessEnv(env, scheduledPort, false, "scheduled:"+x.cron),
            {
              waitUntil(promise) {
                const task = Promise.resolve(promise);
                task.catch(() => {});
                tasks.push(task);
              },
            },
            true,
          );
        } catch (error) {
          failed = true;
          console.error(
            JSON.stringify({
              event: "owner_schedule_dispatch_failure",
              cron: x.cron,
              slot: x.slot,
              failure: bootstrapFailureKind(error),
            }),
          );
        }
        const settled = await Promise.allSettled(tasks);
        try {
          if (failed || tasks.length < 1 || tasks.length > 4) throw Error("schedule_failed");
          assertCronSettled(settled);
          sql.exec(
            "UPDATE cove_production_schedule_receipts SET state='complete',task_count=? WHERE cron=? AND slot=? AND state='pending'",
            tasks.length,
            x.cron,
            x.slot,
          );
          return reply({
            schema: "cove.production.owner-schedule.v1",
            ...x,
            completed: true,
            taskCount: tasks.length,
          });
        } catch {
          sql.exec(
            "UPDATE cove_production_schedule_receipts SET state='failed' WHERE cron=? AND slot=? AND state='pending'",
            x.cron,
            x.slot,
          );
          console.error(
            JSON.stringify({
              event: "owner_schedule_incomplete",
              cron: x.cron,
              slot: x.slot,
              dispatchFailed: failed,
              taskCount: tasks.length,
              outcomes: settled.slice(0, 4).map((task) => {
                if (task.status === "rejected") return bootstrapFailureKind(task.reason);
                try {
                  assertCronSettled([task]);
                  return "complete";
                } catch {
                  return "reported-failure";
                }
              }),
            }),
          );
          return refuse();
        }
      }
      // Same existing negative primitives and existing legal DO tables.
      // They issue tombstones only, not a positive grant or serving receipt.
      const invalidationId = "withdrawal:" + (await hashLegalBaseline({ route, raw }));
      const result = storage.transactionSync(() => {
        invalidateCurrentLegalBaseline(storage.sql, invalidationId);
        switch (route) {
          case "/deny-next":
            return persistSourceWithdrawal(storage.sql, raw);
          case "/deny-next-batch":
            return persistSourceWithdrawalsBatch(storage.sql, raw);
          case "/market/deny-next":
            return denyMarket(storage.sql, raw);
          case "/commercial/deny-next":
            return denyCommercialProduct(storage.sql, raw);
          case "/commercial/deny-batch":
            return denyCommercialProductsBatch(storage.sql, raw);
          case "/commercial/subject/deny-next":
            return denyCommercialSubject(storage.sql, raw);
          case "/commercial/order/deny-next":
            return denyPaidOrder(storage.sql, raw);
          case "/commercial/entitlement/deny-next":
            return denyPaidEntitlement(storage.sql, raw);
          case "/commercial/entitlement/deny-batch":
            return denyPaidEntitlementsBatch(storage.sql, raw);
          default:
            throw Error("production_positive_command_denied");
        }
      });
      return reply(result, "applied" in result && result.applied === false ? 409 : 200);
    } catch {
      return refuse();
    }
  }
}
/** Named, service-binding-only ingress for the independent hourly publisher. */
export class CoveBioSyncEntrypoint extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const env = this.env;
    if (!productionNamedBiosyncEnrolled(maintenanceEnrollmentEnv(env))) return refuse();
    if (!productionBiosyncRequest(request)) return refuse(404);
    if (!(await checkToken(bearer(request), env.COVE_BIOSYNC_CLIENT_TOKEN_SHA256)))
      return refuse(401);
    try {
      return await ownerCall(env, OWNER_BIOSYNC_PATH, await body(request, 1024));
    } catch {
      return refuse();
    }
  }
}
/** Closed public first-paint intent. No SQL or native primary handle crosses
 * the service binding; all existing default/business legal modes are intact. */
// An isolate-local capability cannot be serialized by a remote RPC caller.
const nativeFrontendCapability = Symbol("native-frontend");
export class CoveBusinessEntrypoint extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    return this.respond(request);
  }
  protected async respond(request: Request, capability?: symbol): Promise<Response> {
    // A failed upstream or owner check must never escape the public API as
    // a platform HTML error or an empty response. Keep all authority checks
    // fail-closed; only normalize the error representation.
    const api = new URL(request.url).pathname.startsWith("/api/fore/");
    try {
      const response = await this.dispatchBusiness(request, capability);
      if (api && !response.ok && response.status >= 400 && !response.body)
        return Response.json(
          { error: "The requested service is unavailable." },
          { status: response.status, headers: response.headers },
        );
      return response;
    } catch (error) {
      if (!api) throw error;
      return Response.json(
        { error: "The requested service is temporarily unavailable." },
        { status: 503, headers: noStore },
      );
    }
  }
  private async dispatchBusiness(request: Request, capability?: symbol): Promise<Response> {
    const env = this.env;
    const native = capability === nativeFrontendCapability;
    if (native && !nativeCustomerRequest(request)) return refuse(403);
    if (!productionOwnerConfigured(env)) return refuse();
    if (productionBiosyncRequest(request)) {
      if (!productionBiosyncEnrolled(maintenanceEnrollmentEnv(env))) return refuse();
      if (!(await checkToken(bearer(request), env.COVE_BIOSYNC_CLIENT_TOKEN_SHA256)))
        return refuse(401);
      try {
        return await ownerCall(env, OWNER_BIOSYNC_PATH, await body(request, 1024));
      } catch {
        return refuse();
      }
    }
    if (
      !native &&
      !(await checkToken(
        request.headers.get("x-cove-backend-token") || "",
        env.FORE_BACKEND_TOKEN_SHA256,
      ))
    )
      return refuse(401);
    // The backend retains its ordinary authentication check. A named, private
    // Worker binding may mint only a one-invocation local transport credential;
    // no browser, persistent configuration or external HTTP receives it.
    const businessFetch = (req: Request, business: BackendEnv, ctx: typeof this.ctx) => {
      if (!native) return backend.fetch(req, business, ctx);
      const token = crypto.randomUUID() + crypto.randomUUID();
      const headers = new Headers(req.headers);
      headers.set("x-cove-backend-token", token);
      return backend.fetch(
        new Request(req, { headers }),
        { ...business, FORE_BACKEND_TOKEN: token },
        ctx,
      );
    };
    // The edge page cache's key. One owner call: the owner refuses it while
    // serving is not ready, so the separate readiness call is not needed.
    if (
      productionServingConfigured(env) &&
      request.method === "GET" &&
      new URL(request.url).pathname === storefrontRightsClockPublicPath
    ) {
      const territory = recoveryTerritory(request);
      if (!territory) return recoveryJson({ error: "Storefront territory unavailable." }, 451);
      // The owner half and the primary half are independent reads; running
      // them concurrently costs one round trip instead of two in series.
      const started = performance.now();
      const ms = () => (performance.now() - started).toFixed(1);
      let ownerMs = "",
        primaryMs = "";
      try {
        const [owner, primary] = await Promise.all([
          ownerCall(env, storefrontRightsClockPath, { territory }).then(async (response) => {
            ownerMs = ms();
            if (!response.ok) {
              await response.body?.cancel();
              throw Error("rights_clock_owner_unavailable");
            }
            return (await response.json()) as OwnerRightsClock;
          }),
          primaryRightsClock(nativeFencedBusinessDb(env.PRIMARY_DB!)).then((value) => {
            primaryMs = ms();
            return value;
          }),
        ]);
        if (owner?.territory !== territory) throw Error("rights_clock_owner_scope");
        const response = recoveryJson(await combineRightsClock(owner, primary));
        response.headers.set(
          "server-timing",
          `cove_clock_owner;dur=${ownerMs}, cove_clock_primary;dur=${primaryMs}`,
        );
        return response;
      } catch {
        // An unavailable owner answers as unavailable; the page renders live.
      }
      return recoveryJson({ error: "Rights clock unavailable." }, 503);
    }
    if (productionServingConfigured(env)) {
      const status = await ownerCall(env, QUARANTINE_STATUS, {});
      if (status.status !== 200 || ((await status.json()) as { ready?: unknown }).ready !== true)
        return refuse();
      if (request.method === "GET" && new URL(request.url).pathname === "/api/fore/catalog") {
        try {
          const business = nativeBusinessEnv(
            env,
            env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT),
          );
          await enforceFirstPaintRateLimit(
            business,
            "quarantine-catalog:" +
              (request.headers.get("x-cove-client-ip") || "anonymous").slice(0, 128),
            180,
          );
          return await recoveryCatalog(
            env,
            request,
            await quarantineCatalogPresentationResponse(request, env),
          );
        } catch (error) {
          if (error instanceof Error && "status" in error && error.status === 429)
            return Response.json(
              { error: "Please wait before trying again." },
              { status: 429, headers: noStore },
            );
          return Response.json(
            { error: "Catalog metadata is temporarily unavailable." },
            { status: 503, headers: noStore },
          );
        }
      }

      if (request.method === "GET") {
        const u = new URL(request.url);
        const homePage = {
          path: "/",
          pageType: "home",
          title: "Bookstore",
          heading: "Bookstore",
          canonical: "/",
          query: {},
        };
        if (
          u.pathname === "/api/fore/storefront/page" &&
          u.searchParams.get("path") === "/" &&
          [...u.searchParams.keys()].every((k) => k === "path")
        )
          return recoveryJson(homePage);
        if (u.pathname === "/api/fore/storefront/bootstrap" && !u.search) {
          try {
            const result = await productionRecoveryFirstPaint(request, env);
            const response = recoveryJson(result.bootstrap);
            response.headers.set("server-timing", result.timing);
            return response;
          } catch (error) {
            if (error instanceof Error && "status" in error && error.status === 429)
              return recoveryJson({ error: "Please wait before trying again." }, 429);
            return recoveryJson({ error: "Storefront temporarily unavailable." }, 503);
          }
        }
      }
      const path = new URL(request.url).pathname;
      if (quarantineLegacyAudioRoute(request)) {
        const territory = recoveryTerritory(request);
        const editionId = path.match(/^\/api\/fore\/audio\/(pg-[0-9]+)(?:\/|$)/)?.[1];
        const bookId = path.match(/^\/api\/fore\/biosync\/([0-9]+)$/)?.[1];
        const scope = { territory, editionId, bookId, text: !!bookId || /\/(?:text|alignment\/[^/]+)$/.test(path) };
        const authorize = async () => {
          const check = await ownerCall(env, recoveryAudioPath, scope);
          if (!check.ok) throw Error("audio_rights_unavailable");
          return ((await check.json()) as { ids: string[] }).ids;
        };
        try {
          const ids = await authorize();
          if ((editionId || bookId) && !ids.length) return recoveryJson({ error: "This audiobook is unavailable." }, 404);
          const business = nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT), true);
          bindRecoveryAudioScope(business.DB, ids);
          const response = await businessFetch(request, business, this.ctx);
          if (response.ok) {
            const current = new Set(await authorize());
            if (ids.some((id) => !current.has(id))) {
              await response.body?.cancel();
              return recoveryJson({ error: "Audiobook rights changed. Please retry." }, 451);
            }
          }
          return response;
        } catch {
          return recoveryJson({ error: "Audiobook service temporarily unavailable." }, 503);
        }
      }
      const editionMatch =
        request.method === "GET" &&
        path.match(/^\/api\/fore\/editions\/([A-Za-z0-9_-]{1,160})\/resolve$/);
      if (editionMatch) {
        const territory = recoveryTerritory(request);
        if (!territory) return recoveryJson({ error: "Storefront territory unavailable." }, 451);
        const response = await businessFetch(
          request,
          nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT)),
          this.ctx,
        );
        if (!response.ok) return response;
        const data = (await response.json()) as {
          publicProductId?: string;
          productId?: string;
          otherEditions?: { productId: string }[];
        };
        const id = await recoveryProduct(env, String(data.publicProductId || data.productId || ""));
        if (!id) return recoveryJson({ error: "Edition unavailable in this storefront." }, 451);
        const alternatives: { productId: string }[] = Array.isArray(data.otherEditions) ? data.otherEditions : [];
        const ids = [
          ...new Set([
            id,
            ...alternatives
              .map((e) => e.productId)
              .filter(
                (x) =>
                  typeof x === "string" &&
                  /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(x),
              )
              .slice(0, 50),
          ]),
        ];
        const authorized = new Set(
          (await recoveryOwnerRows(env, territory, ids)).map((r) => r.productId),
        );
        if (!authorized.has(id))
          return recoveryJson({ error: "Edition unavailable in this storefront." }, 451);
        if (Array.isArray(data.otherEditions))
          data.otherEditions = alternatives.filter((e) => authorized.has(e.productId));
        return recoveryJson(data);
      }
      // Anonymous SEO requires only current bibliographic metadata, not the
      // full commerce/account/alternate-edition graph. The fresh owner check
      // immediately before projection remains the authority.
      // Anonymous author SEO needs the public biography, links and affiliation.
      // Do not hydrate a second copy of up to 200 full books or private state.
      const authorMatch = request.method === "GET" &&
        new URL(request.url).search === "?view=presentation" &&
        path.match(/^\/api\/fore\/authors\/([A-Za-z0-9_-]{1,160})$/);
      if (authorMatch) {
        const territory = recoveryTerritory(request);
        if (!territory) return recoveryJson({ error: "Storefront territory unavailable." }, 451);
        try {
          const business = nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT), true);
          await enforceFirstPaintRateLimit(business, "author-presentation:" +
            (request.headers.get("x-cove-client-ip") || "anonymous").slice(0, 128), 180);
          const { author } = await authorProfile(business.DB, authorMatch[1], null, territory, true);
          const { id, slug, name, biography, photoUrl, links, publisher } = author;
          return recoveryJson({ author: { id, slug, name, biography, photoUrl, links, publisher } });
        } catch (error) {
          const status = error instanceof Error && "status" in error ? error.status : 503;
          return recoveryJson({ error: "Author presentation unavailable." },
            status === 404 || status === 429 ? status : 503);
        }
      }
      // The cover CDN publisher's rights check: which numeric Gutenberg
      // titles' approved covers may be public now (at most 300 per request), plus
      // the rights clock.
      // Read-only, rate-limited, and never returns image bytes.
      if (request.method === "GET" && path === "/api/fore/covers/eligibility") {
        const raw = new URL(request.url).searchParams.get("ids") || "";
        const ids = raw ? raw.split(",") : [];
        if (ids.length > 300 || ids.some((id) => !/^[1-9][0-9]{0,9}$/.test(id)))
          return recoveryJson({ error: "Invalid cover scope." }, 400);
        try {
          const business = nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT), true);
          await enforceFirstPaintRateLimit(business, "cover-eligibility:" +
            (request.headers.get("x-cove-client-ip") || "anonymous").slice(0, 128), 180);
          return await ownerCall(env, recoveryCoverEligibilityPath, { ids });
        } catch (error) {
          const status = error instanceof Error && "status" in error ? error.status : 503;
          return recoveryJson({ error: "Cover eligibility unavailable." }, status === 429 ? 429 : 503);
        }
      }
      const presentationMatch = request.method === "GET" &&
        path.match(/^\/api\/fore\/books\/([A-Za-z0-9_-]{1,160})\/presentation$/);
      if (presentationMatch) {
        const territory = recoveryTerritory(request);
        if (!territory) return recoveryJson({ error: "Storefront territory unavailable." }, 451);
        try {
          const db = nativeFencedBusinessDb(env.PRIMARY_DB);
          const book = await getCanonicalBook(db, presentationMatch[1]);
          if (!book || book.sourceName !== "gutenberg" || !book.productId)
            return recoveryJson({ error: "Edition unavailable." }, 404);
          const allowed = (await recoveryOwnerRows(env, territory, [book.productId]))[0];
          if (!allowed || allowed.editionId !== book.editionId)
            return recoveryJson({ error: "Edition unavailable." }, 451);
          const projected = recoveryAvailableBook(book, allowed);
          return recoveryJson({ book: projected, commerce: { offer: projected.offer, available: true } });
        } catch {
          return recoveryJson({ error: "Edition presentation unavailable." }, 503);
        }
      }
      const bookMatch =
        request.method === "GET" &&
        path
          .replace(
            /^\/api\/fore\/products\/([A-Za-z0-9_-]{1,160})\/detail$/,
            "/api/fore/books/$1/detail",
          )
          .match(
            /^\/api\/fore\/books\/([A-Za-z0-9_-]{1,160})(?:\/(detail|epub|download\/epub|preview\/epub|cover))?$/,
          );
      if (bookMatch) {
        const territory = recoveryTerritory(request);
        if (!territory) return recoveryJson({ error: "Storefront territory unavailable." }, 451);
        // The following owner check already joins products by its primary key.
        // Only public aliases need an additional lookup.
        const ref=bookMatch[1];
        const id = /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(ref)
          ? ref : /^(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(ref)
          ? "prd_gutenberg_"+ref : await recoveryProduct(env, ref);
        if (!id) return recoveryJson({ error: "Edition unavailable." }, 451);
        if (bookMatch[2] === "cover")
          return await ownerCall(env, recoveryCoverPath, { territory, productId: id });
        if (bookMatch[2] && bookMatch[2].endsWith("epub"))
          return await ownerCall(env, recoveryFilePath, {
            territory,
            productId: id,
            download: bookMatch[2] === "download/epub",
          });
        const allowed = (await recoveryOwnerRows(env, territory, [id]))[0];
        if (!allowed)
          return recoveryJson({ error: "Edition unavailable in this storefront." }, 451);
        if (!bookMatch[2]) {
          const book = await getCanonicalBook(nativeFencedBusinessDb(env.PRIMARY_DB), id);
          if (!book || book.productId !== id || book.editionId !== allowed.editionId)
            return recoveryJson({ error: "Edition unavailable." }, 404);
          const current = (await recoveryOwnerRows(env, territory, [id]))[0];
          if (!current || current.editionId !== book.editionId)
            return recoveryJson({ error: "Edition unavailable." }, 451);
          return recoveryJson(recoveryAvailableBook(book, current));
        }
        const response = await businessFetch(
          request,
          nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT), true),
          this.ctx,
        );
        if (!response.ok) return response;
        const project = (data: unknown) => {
          const result = recoveryJson(data);
          const timing = response.headers.get("server-timing");
          if (timing) result.headers.set("server-timing", timing);
          return result;
        };
        const data = (await response.json()) as CatalogBook & {
          book?: CatalogBook;
          commerce?: { offer?: CatalogBook["offer"]; available?: boolean; canReadFull?: boolean };
          editions?: { productId: string }[];
        };
        const current = (await recoveryOwnerRows(env, territory, [id]))[0];
        const returned = data.book ?? data;
        if (!current || current.editionId !== allowed.editionId ||
          returned.productId !== current.productId || returned.editionId !== current.editionId)
          return recoveryJson({ error: "Edition unavailable." }, 451);
        if (data.book) {
          data.book = recoveryAvailableBook(data.book, current);
          if (data.commerce) {
            data.commerce.offer = data.book.offer;
            data.commerce.available = true;
            data.commerce.canReadFull = true;
          }
          if (Array.isArray(data.editions))
            data.editions = data.editions.filter((e) => e.productId === id);
          // Recommendations are re-checked per book by the route below.
          return project({ ...data, recommendationsEnabled: true });
        }
        return project(recoveryAvailableBook(data, current));
      }
      // A text-profile request must pass the same fresh source/evidence and
      // durable withdrawal checks as opening its book. Recording delivery has
      // its own existing file-specific source, review and territory checks.
      const profileMatch =
        request.method === "GET" &&
        path.match(
          /^\/api\/fore\/books\/([A-Za-z0-9_-]{1,160})\/literary-profile(?:\/(?:playlist|chapters))?$/,
        );
      const recordingAudio =
        ["GET", "HEAD"].includes(request.method) &&
        /^\/api\/fore\/soundtracks\/recordings\/(?:cm_[0-9]{1,15}|ex_[a-f0-9-]{36})\/audio$/.test(
          path,
        );
      if (profileMatch) {
        const territory = recoveryTerritory(request),
          id = await recoveryProduct(env, profileMatch[1]);
        if (!territory || !id || !(await recoveryOwnerRows(env, territory, [id])).length)
          return recoveryJson({ error: "This edition is unavailable in your storefront." }, 451);
        const response = await businessFetch(
          request,
          {
            ...nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT), true),
            RECOVERY_LITERARY_READ: mintRecoveryLiteraryRead(id, territory),
          } as BackendEnv,
          this.ctx,
        );
        if (!(await recoveryOwnerRows(env, territory, [id])).length)
          return recoveryJson({ error: "This edition is no longer available." }, 451);
        return response;
      }
      const recommendation = recommendationRoute(request);
      if (recommendation === "event" && crawlerRequest(request))
        return recoveryJson({ recorded: false, deduplicated: false, learned: false });
      if (recommendation === "read") {
        const territory = recoveryTerritory(request);
        if (!territory) return recoveryJson({ error: "Storefront territory unavailable." }, 451);
        const response = await businessFetch(
          request,
          {
            ...nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT)),
            // Crawler renders still get links, but are not reading behaviour.
            ...(crawlerRequest(request) ? { COVE_RECOMMENDATIONS_UNLOGGED: "1" } : {}),
          } as BackendEnv,
          this.ctx,
        );
        if (!response.ok) return response;
        const checked = await rightsCheckedRecommendations(
          (await response.json()) as { rails?: unknown },
          (ids) => recoveryOwnerRows(env, territory, ids),
          (book, row) => recoveryAvailableBook(book, row as RecoveryPresentationRow),
        );
        return recoveryJson(checked);
      }
      const customer = [
        "GET /api/fore/taxonomy",
        "GET /api/fore/search/suggest",
        "POST /api/fore/library",
        "GET /api/fore/bookmarks",
        "POST /api/fore/bookmarks",
        "POST /api/fore/annotations",
        "POST /api/fore/definitions",
        "POST /api/fore/sync/push",
        "POST /api/fore/sync/pull",
      ].includes(request.method + " " + path);
      // Crawler documents (robots.txt and sitemaps) are the same for every
      // visitor and grant nothing: they list public addresses whose pages are
      // rights-checked when opened. Read-only, exact paths, no query.
      const crawlerDocument =
        ["GET", "HEAD"].includes(request.method) &&
        isPublicSeoDocumentPath(path) &&
        !new URL(request.url).search;
      if (
        !customer &&
        !crawlerDocument &&
        recommendation !== "event" &&
        !recordingAudio &&
        !quarantineBusinessRoute(request) &&
        !(productionPositiveConfigured(env) && positiveCommerceRoute(request))
      )
        return quarantineUnavailable();
    } else if (!maintenanceBusinessRoute(request)) return refuse();
    // Original authenticated handler, original legal/commerce SQL fences,
    // no remotely supplied SQL, no second primary binding.
    const discoveryReads = request.method === "GET" &&
      /^\/api\/fore\/(?:authors|works|series|publishers|imprints)\/[A-Za-z0-9_-]{1,160}$/.test(new URL(request.url).pathname);
    const response = await businessFetch(
      request,
      nativeBusinessEnv(env, env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT), discoveryReads),
      this.ctx,
    );
    if (discoveryReads && productionServingConfigured(env) && response.ok &&
      new URL(request.url).pathname.startsWith("/api/fore/authors/")) {
      const data = await response.json() as {bibliography:CatalogBook[];upcoming:CatalogBook[]};
      const books = [...data.bibliography,...data.upcoming];
      const ids = books.map(b=>b.productId).filter((id):id is string=>!!id && /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id));
      const rows = await recoveryOwnerRows(env,recoveryTerritory(request),ids);
      const visible = (items:CatalogBook[])=>items.flatMap(b=>{
        const row=rows.find(r=>r.productId===b.productId && r.editionId===b.editionId);
        return row?[recoveryAvailableBook(b,row)]:[];
      });
      return recoveryJson({...data,bibliography:visible(data.bibliography),upcoming:visible(data.upcoming)});
    }
    if (
      productionServingConfigured(env) &&
      request.method === "GET" &&
      new URL(request.url).pathname === "/api/fore/account"
    ) {
      try {
        return await quarantineAccountResponse(response, env, request);
      } catch {
        return reply({ error: "Account information is temporarily unavailable." }, 503);
      }
    }
    return response;
  }
  async attestDisabledOwner() {
    if (!productionOwnerConfigured(this.env)) throw Error("production_persistence_not_enrolled");
    return attestDisabledOwnerFromBackend(this.env);
  }
}
/** Private customer transport only; no owner commands or raw SQL. */
export class CoveFrontendEntrypoint extends CoveBusinessEntrypoint {
  async fetch(request: Request): Promise<Response> {
    return this.respond(request, nativeFrontendCapability);
  }
}
/** Dedicated private advisory source. No generic SQL or business/rights RPC. */
export class CoveCatalogShadowSource extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const env = this.env;
    if (
      !productionServingConfigured(env) ||
      env.COVE_CATALOG_SHADOW_SOURCE_ENABLED !== "1" ||
      !env.PRIMARY_DB
    ) return refuse();
    if (!(await checkToken(bearer(request), env.COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256)))
      return refuse(401);
    return readCatalogShadowSource(request, env.PRIMARY_DB);
  }
}
export default {
  // Preserve the private original default entrypoint and disabled challenge.
  async fetch(request: Request, env: Env) {
    const route = new URL(request.url).pathname;
    // Already-live independently authenticated private services. Preserve
    // their exact protocols even while positive legal issuance is disabled.
    if (
      [
        LITERARY_READ_ROUTE,
        LITERARY_HANDOFF_ROUTE,
        LITERARY_PUBLICATION_ROUTE,
        PUBLICATION_SOURCE_ROUTE,
        SOUNDS_SOURCE_ROUTE,
      ].includes(route)
    ) {
      if (
        (env.COVE_RIGHTS_OWNER_ENABLED !== "0" && !productionServingConfigured(env)) ||
        env.COVE_RIGHTS_OWNER_TEST_EXPIRES_AT ||
        env.COVE_SSR_STAGING === "1" ||
        env.FORE_ENVIRONMENT !== "production"
      )
        return refuse();
      if ([LITERARY_READ_ROUTE, LITERARY_HANDOFF_ROUTE, LITERARY_PUBLICATION_ROUTE].includes(route))
        return handleLiteraryOwnerService(request, env);
      if (route === PUBLICATION_SOURCE_ROUTE)
        return readPublicationSource(
          request,
          env as unknown as Parameters<typeof readPublicationSource>[1],
        );
      return readSoundsPublicationSource(request, env);
    }
    if (route.startsWith(CURRENT_LEGAL_BASELINE_PREFIX)) {
      if (!productionOwnerConfigured(env)) return refuse();
      if (!productionOwnerInternalRequest(request, env.COVE_RIGHTS_OWNER_SECRET!))
        return refuse(401);
      if (new URL(request.url).origin !== "https://legal-authority.internal") return refuse(400);
      return env.LEGAL_AUTHORITY!.getByName(PRODUCTION_OWNER_OBJECT).fetch(request);
    }
    return legacyLegal.fetch(request, env);
  },
  async queue(batch: HttpAuditMessageBatch, env: Env) {
    if (
      !productionOwnerConfigured(env) ||
      env.COVE_OPS_HTTP_BUFFER_ENABLED !== "1" ||
      !env.PRIMARY_DB
    )
      throw Error("ops_http_audit_owner_not_enrolled");
    await consumeBufferedHttpAudits(observedD1(nativeFencedBusinessDb(env.PRIMARY_DB),{binding:"PRIMARY_DB",workload:"http-audit-queue"}), batch);
  },
  async scheduled(
    controller: { cron: string; scheduledTime: number },
    env: Env,
    ctx: { waitUntil(task: Promise<unknown>): void },
  ) {
    if ([LITERARY_BUDGET_CRON, LITERARY_BUDGET_PROBE_CRON].includes(controller.cron)) {
      if (
        env.COVE_PRODUCTION_LITERARY_BUDGET_CRON_ENABLED !== "1" ||
        !productionLiteraryBudgetEnrolled(maintenanceEnrollmentEnv(env))
      )
        throw Error("literary_budget_owner_not_enrolled");
      const receipt = await rollOwnedLiteraryBudget(env.PRIMARY_DB, env.LITERARY_CONTENT_DB!);
      await recordOwnedBudgetTick(
        env.LITERARY_CONTENT_DB!,
        receipt,
        controller.scheduledTime,
        env.COVE_PRODUCTION_LITERARY_BUDGET_RELEASE_SHA || "",
        controller.cron,
      );
      console.info(JSON.stringify(receipt));
      return;
    }
    if (!productionOwnerConfigured(env) || env.COVE_PRODUCTION_PERSISTENCE_CRON_ENABLED !== "1")
      throw Error("production_schedule_not_enrolled");
    const x = scheduleInput({
      cron: controller.cron,
      slot: Math.floor(controller.scheduledTime / 60000),
    });
    const response = await ownerCall(env, OWNER_SCHEDULE_PATH, x);
    if (response.status !== 200 || response.headers.get("cache-control") !== "no-store")
      throw Error("production_schedule_not_acknowledged");
    const r = (await response.json()) as {
      schema?: unknown;
      cron?: unknown;
      slot?: unknown;
      completed?: unknown;
      taskCount?: unknown;
    };
    if (
      r.schema !== "cove.production.owner-schedule.v1" ||
      r.cron !== x.cron ||
      r.slot !== x.slot ||
      r.completed !== true ||
      !Number.isSafeInteger(r.taskCount) ||
      Number(r.taskCount) < 1 ||
      Number(r.taskCount) > 4
    )
      throw Error("production_schedule_receipt_invalid");
    if (
      controller.cron === "* * * * *" &&
      env.COVE_READER_ACTIVITY_ENABLED === "1" &&
      env.PRIMARY_DB &&
      env.READER_STATE_DB &&
      productionOwnerConfigured(env)
    ) {
      const source = env.PRIMARY_DB;
      const target = env.READER_STATE_DB;
      ctx.waitUntil(
        (async () => {
          let applied = 0;
          for (let page = 0; page < 8; page++) {
            const count = await drainReaderProjection(source, target);
            applied += count;
            if (count < 24) break;
          }
          console.info(JSON.stringify({ event: "reader_projection", applied }));
        })(),
      );
    }
    if (controller.cron === "* * * * *" && env.COVE_CATALOG_QUERY_REFRESH_ENABLED === "1") {
      if (!productionServingConfigured(env) || env.COVE_CATALOG_QUERY_DB_ID !== REFRESH_DB_ID ||
        !env.PRIMARY_DB || !env.CATALOG_QUERY_DB || env.PRIMARY_DB === env.CATALOG_QUERY_DB)
        throw Error("catalog_refresh_not_enrolled");
      const result = await refreshCatalogQueryTick(env.PRIMARY_DB, env.CATALOG_QUERY_DB);
      console.info(JSON.stringify({event:"catalog_query_refresh",...result}));
    }
  },
};
