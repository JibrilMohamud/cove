Warning: truncated output (original token count: 265472)
... 13311 bytes omitted ...

/* eslint-disable prettier/prettier -- Private legal-authority boundary is security-sensitive. */
import { ownerUserIdPattern } from "./owner-user-id";
import {publishCheckedBiosyncOwned} from "./owner-biosync-checked-publication.stage";
import {validateStoredEpub} from "../features/fore/stored-epub.server";
import {canonicalizeRegionalEpub} from "../features/fore/gutenberg-federation.server";
import JSZip from "jszip";
import {recordAccountSecurityEvent} from "../features/fore/account-management.server";
import {eraseProviderIdentity} from "../features/fore/account-erasure.server";
import {formatMinorCurrency} from "../features/fore/currency";
import {bindPrivateFinanceExecutors} from "./finance-owner-routing.server";
import {runAutomatedPublishingReview} from "../features/fore/moderation.server";
import {upsertRightsContract} from "../features/fore/rights.server";
import {FORE_AI_POLICY_VERSION,FORE_RIGHTS_POLICY_VERSION,assessSubmissionContentPolicy,publisherRightsSnapshot,recordAssetFingerprint,scanAccountRiskLinks,scanIdentitySimilarity} from "../features/fore/publishing-trust.server";
import {commercialAudioReadiness,commercialAudioSubmissionEvidence,saveCommercialBiosyncLink} from "../features/fore/commercial-audio.server";
import {assessUsageRisk,effectivePublisherWithholding,assessPayoutRisk,assessPublisherRisk} from "../features/fore/risk-tax.server";
import {ensurePreorderReleasePlan} from "../features/fore/preorder.server";
import {bindPublicationOwner,hasPublicationOwner,dispatchPublicationActivation,dispatchPublicationPreorder,dispatchPublicationRecovery,dispatchPublicationMaterialization,dispatchPublishingOnboardingReview,dispatchPublishingOwnerValidationJob} from "./publication-owner-routing.server";
import {uploadPublishingAsset,publishingUploadLimit} from "../features/fore/publishing.server";
import {checkoutQuote} from "../features/fore/commerce.server";
import {sha256 as partnerFeedSha256,partnerAudit as partnerFeedAudit,
  normalizedCountryList as partnerNormalizedCountryList} from "../features/fore/traditional-publishing.server";
import type {PartnerProduct} from "../features/fore/traditional-publishing.server";
import type {CoveEnv} from "../features/fore/api.server";
import {ownerSettlementDiagnostic} from "./owner-settlement-diagnostic";
import {enrollOwnerSqlMutationJournal,readOwnerSqlMutationJournal} from "./owner-sql-mutation-journal";
import {issueQaOwnerPositiveGenerationCertificate,QA_POSITIVE_CERTIFICATE_PATH,
  type QAOwnerPrimaryDB} from "./qa-owner-positive-certificate-issuer.stage";
import { DurableObject } from "cloudflare:workers";
import { QA_OWNER_PRIMARY_READ_ROUTE, serveQaOwnerPrimaryRead } from "./qa-owner-primary-read-transport.mjs";
import { QA_OPERATIONAL_ROUTE } from "./qa-owner-operational-protocol";
import { serveQaOperationalWrite } from "./qa-owner-operational-execution";
import { QA_SCHEDULE_ROUTE, serveQaOwnerScheduledTick } from "./qa-owner-scheduled-execution";
import {productionPersistenceEnrolled,productionOwnerInternalRequest,type ProductionPersistenceEnv} from "./production-persistence-enrollment";
import {DISABLED_OWNER_ATTEST_ROUTE,PRODUCTION_OWNER_OBJECT,isDisabledProductionOwner,validOwnerChallenge,disabledOwnerReceipt} from "./production-disabled-owner-attestation";
import {publishVerifiedPaidOrderAtomic,type VerifiedPaidOrderLine} from "./paid-order-atomic-publication";
import {executeOwnerRefundAccounting} from "./refund-accounting-owner-executor";
import {independentlyVerifyOwnerStripeRefund} from "./refund-provider-independent-verification";
import {verifyOwnerStripeDispute} from "./stripe-dispute-owner-proof";
import {eraseReaderState,eraseIsolatedLegacyAudioPlayback} from "./production-audio-domain.mjs";
import {reverseRoyaltiesForChargeback} from "../features/fore/finance.server";
import {executeOwnerRefundReservation} from "./refund-reservation-owner-executor";
import {executeOwnerCheckoutPaymentBinding} from "./checkout-payment-binding-owner-executor";
import {checkoutDraftCommand,planOwnerCheckoutDraft,ownerCheckoutPreparationMatchesQuote} from "./checkout-draft-owner-plan";
import {assessBuyerOrderRisk} from "../features/fore/risk-tax.server";
import {stationBySlug} from "../features/fore/cove-sounds-stations";
import {executeOwnerPaidSettlement} from "./paid-settlement-owner-executor";
import {channelSchema,scopeRuleSchema,restrictionsSchema,grantScopeFromInput,drmSatisfiesRequirement,normalizeTerritoryCode,upsertRightsGrant} from "../features/fore/rights.server";
import {z} from "zod/v3";
import {createRoyaltyContractVersion} from "../features/fore/royalty-engine.server";
import {resolvePricingDecision} from "../features/fore/pricing.server";
import {emitNotification} from "../features/fore/notifications.server";
// Ownership is now created only through the private owner executor.
import {
  stableJson,safeJson,audit,
  scopeToGrant,bucketBytes,publicationVersionManifest,
} from "../features/fore/publishing.server";
import {ownerContractVersionSchema} from "./owner-contract-version-schema";
import {ApiError,now} from "../features/fore/service";
import {recordAction,assertScope,sha256} from "../features/fore/support.server";
import {createModerationCase,type StaffContext,type ModerationDB} from "../features/fore/moderation.server";
import {mirrorPublishingMalwareResult} from "../features/fore/security.server";
import {createContractVersionOwnerSchema,executeOwnerContractVersion} from "./owner-contract-version-executor";
import {createMarketAuthoritySchema,denyMarket,marketIsWithdrawn} from "./market-authority-core";
import { authorizeStorefrontPresentationIds,catalogIds, type CatalogDB, type FirstPaintD1QueryMetrics } from "../features/fore/catalog-model.server";
import { resolveProductRights,detectRightsConflicts } from "../features/fore/rights.server";
import {canonicalCommercialLeaseUntil} from "./canonical-commercial-lease";
import {readOwnerNativeFirstPaintQa} from "./owner-native-first-paint-qa";
import {readNativePrimaryMarketQa} from "./owner-native-primary-market-qa";
import {createPublicationMaterializationSchema,executePublicationMaterialization} from "./publication-materialization-command";
import type {PublishingEnv,PublishingDB} from "../features/fore/publishing.server";
import {executePublicationPreorder} from "./publication-preorder-command";
import {beginPublicationCommand,commitPublicationCommand,readPublicationCommand,markPublicationPublished,recordPublicationRecovery} from "./publication-command-core";
import {recoverPublicationCommands} from "./publication-command-recovery";
import {
  captureEntitlementEpoch,createPaidEntitlementSchema,denyAccountAccess,
  denyPaidOrder,denyPaidEntitlement,denyPaidEntitlementsBatch,
  publishFreshEntitlement,readPaidAccess,readPaidOrderPermission,
  validatePaidEntitlementScope,
} from "./commercial-entitlement-core";
import {
  captureCommercialEpoch, createCommercialAuthoritySchema,
  denyCommercialProduct, denyCommercialProductsBatch, denyCommercialSubject,
  publishFreshCommercialProof, readCommercialProofs,
  commercialProductId, type CommercialChannel,
} from "./commercial-legal-core";
import {
  createCommercialStorefrontSchema,publishCommercialStorefront,readCommercialStorefront,
} from "./commercial-storefront-authority";
import {
  applyAuthorityCommand, capturePositiveVerificationFence, commitFreshPositiveVerification,
  createAuthoritySchema, createAuthorityProofSchema,
  readAuthority, readAuthorizedPresentations,
  persistSourceWithdrawal, persistSourceWithdrawalsBatch,
  validateAuthorityCommand, type AuthoritySql,
} from "./legal-authority-core";

/** Owner-only materialization. Policy, pinned version, user, edition and
 * product are derived from primary D1; an external request cannot supply
 * retention or perpetual redownload policies. */
async function materializeOwnerOwnershipRecord(db:LegalAuthorityEnv["PRIMARY_DB"],x:{
 entitlementId:string;userId:string;productId:string
}){
 const at=now();
 const ent=await db.prepare(
   "SELECT e.id,e.user_id,e.product_id,e.entitlement_type,e.granted_at,p.edition_id,ed.work_id,p.source_name FROM entitlements e JOIN products p ON p.id=e.product_id JOIN editions ed ON ed.id=p.edition_id WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)"
 ).bind(x.entitlementId,x.userId,x.productId,at,at).first<{
   id:string;user_id:string;product_id:string;entitlement_type:string;
   granted_at:string;edition_id:string;work_id:string;source_name:string
 }>();
 if(!ent||["gutenberg","upload"].includes(ent.source_name))
  return {saved:false,reason:"entitlement_invalid"};
 const [pin,lifecycle]=await Promise.all([
   db.prepare("SELECT publication_version_id FROM publishing_entitlement_version_pins WHERE entitlement_id=?")
     .bind(ent.id).first<{publication_version_id:string}>(),
   db.prepare("SELECT l.current_publication_version_id,l.owner_update_policy FROM publishing_release_lifecycles l JOIN publishing_publication_versions pv ON pv.id=l.current_publication_version_id JOIN publishing_publications pp ON pp.id=pv.publication_id WHERE pp.product_id=? LIMIT 1")
     .bind(x.productId).first<{current_publication_version_id:string;owner_update_policy:string}>()
 ]);
 const version=pin?.publication_version_id||lifecycle?.current_publication_version_id||null;
 if(version){
   const valid=await db.prepare(
     "SELECT pv.id FROM publishing_publication_versions pv JOIN publishing_publications pp ON pp.id=pv.publication_id WHERE pv.id=? AND pp.product_id=?"
   ).bind(version,x.productId).first<{id:string}>();
   if(!valid)return {saved:false,reason:"publication_scope_invalid"};
 }
 const permanent=["purchase","gift","publisher"].includes(ent.entitlement_type),
   policy=String(lifecycle?.owner_update_policy||"auto_update");
 await db.prepare(
   "INSERT INTO entitlement_ownership_records(entitlement_id,user_id,product_id,work_id,edition_id,ownership_scope,publication_version_id,owner_update_policy,redownload_policy,rights_expiry_policy,removal_policy,annotations_policy,biosync_policy,acquired_at,created_at,updated_at) SELECT ?,?,?,?,?, 'exact_edition',?,?,?,?,?,'migrate_or_preserve','version_bound',?,?,? WHERE EXISTS(SELECT 1 FROM entitlements e WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)) ON CONFLICT(entitlement_id) DO NOTHING"
 ).bind(ent.id,ent.user_id,ent.product_id,ent.work_id,ent.edition_id,version,policy,
   permanent?"preserve_for_owner":"disabled",
   permanent?"preserve_for_owner":"block_delivery",
   permanent?"preserve_for_owner":"block_delivery",
   ent.granted_at||at,at,at,ent.id,ent.user_id,ent.product_id,at,at).run();
 const existing=await db.prepare(
   "SELECT entitlement_id,user_id,product_id FROM entitlement_ownership_records WHERE entitlement_id=? AND user_id=? AND product_id=?"
 ).bind(ent.id,ent.user_id,ent.product_id).first<{entitlement_id:string}>();
 return {saved:!!existing,reason:existing?"":"not_committed"};
}
type LegalAuthorityEnv = Pick<CoveEnv,"FORE_AUTH_MODE"|"SUPABASE_URL"|"SUPABASE_SECRET_KEY"|"FORE_INGESTION_SIGNING_KEY"> & {
  PRIMARY_DB: CatalogDB;
  BUCKET?:PublishingEnv["BUCKET"];
  FORE_PUBLISHING_AUTO_APPROVE_LOW_RISK?:string;
  COVE_QA_OWNER_JOURNAL_VERSION?: string;
  COVE_QA_OPERATIONAL_OWNER_ENABLED?: string;
  COVE_QA_SCHEDULE_OWNER_ENABLED?: string;
  COVE_QA_OWNER_REHEARSAL_REVISION?: string;
  COVE_QA_OWNER_POSITIVE_CERTIFICATE_ONLY?: string;
  COVE_RIGHTS_OWNER_SECRET?: string;
  COVE_RIGHTS_OWNER_ENABLED?: string;
  COVE_RIGHTS_OWNER_PRIMARY_ID?: string;
  COVE_RIGHTS_OWNER_TEST_EXPIRES_AT?: string;
  STRIPE_SECRET_KEY?:string;
  STRIPE_LIVEMODE?:string;
  STRIPE_TAX_ENABLED?:string;
  STRIPE_MINIMUM_CHARGE_MINOR?:string;
  LEGAL_AUTHORITY?: {getByName(name:string):{fetch(request:Request):Promise<Response>}};
};
// Never accept an unspecified primary binding. This is a newly provisioned,
// completely separate canonical QA D1. Real production is NOT enrolled.
// Only these exact synthetic QA databases may issue a short-lived owner
// lease. Legacy staging fixtures remain eligible for historical regression,
// and their independent Cove QA replacements are also enrolled.
// Never include the production D1 or any performance-only schema source.
const QA_PRIMARIES = new Set([
  "5e3a6b69-6f3d-4b19-b837-01f7aa56ce87",
  "7c7ab994-f6b3-419d-a72d-71eb9ea22e7e",
  "3ffb3c0b-72b2-4a47-b63a-18aaf77762ea",
  "969f1ea0-5f57-4f3a-aa25-9c74e58f5af3",
  "f9354381-bd9f-496b-bd05-d6f62a32ec0c",
  // Dedicated synthetic BioSync QA account primary; never production.
  "4e17ba6f-444f-4245-801a-a7d4969045b0",
]);
// Dedicated BioSync QA cannot execute commerce, catalog or rights commands.
const BIOSYNC_QA_PRIMARY="4e17ba6f-444f-4245-801a-a7d4969045b0";
const QA_PAID_PRIMARIES = new Set([
  "7c7ab994-f6b3-419d-a72d-71eb9ea22e7e",
  "969f1ea0-5f57-4f3a-aa25-9c74e58f5af3",
  "f9354381-bd9f-496b-bd05-d6f62a32ec0c",
]);
function qaOwnerLeaseLive(env:LegalAuthorityEnv) {
  const expires=Number(env.COVE_RIGHTS_OWNER_TEST_EXPIRES_AT);
  const now=Date.now();
  // An interrupted GitHub job cannot accidentally leave the QA legal owner
  // operable. A fresh, strictly bounded lease is required by BOTH the Worker
  // entrypoint and its Durable Object; no stale toggle can bypass this fence.
  return env.COVE_RIGHTS_OWNER_ENABLED==="1" &&
    QA_PRIMARIES.has(env.COVE_RIGHTS_OWNER_PRIMARY_ID||"") &&
    Number.isSafeInteger(expires) && expires>now &&
    expires<=now+15*60*1000 &&
    !!env.COVE_RIGHTS_OWNER_SECRET &&
    /^[a-f0-9]{64}$/.test(env.COVE_RIGHTS_OWNER_SECRET);
}

// Canonical publishing-managed rights contract writes are privately owned.
// This implementation is not exported to an API, scheduler, or external D1 caller.
// The publication materialization command independently checks the immutable
// submission, reviewer, legal proof and durable owner hold before invoking it.
/* eslint-disable @typescript-eslint/no-explicit-any -- Byte-exact transplanted historical rights-contract SQL, independently source-parity tested. */
async function upsertRightsContractPrivate(db: CatalogDB, raw: unknown) {
  const channelSchema=z.enum(["retail","subscription","library"]);
  const now=()=>new Date().toISOString();
  const languageRule = z.object({
    languageCode: z
      .string()
      .trim()
      .min(2)
      .max(35)
      .transform((v) => v.toLowerCase()),
    decision: z.enum(["allow", "deny"]).default("allow"),
    format: z.string().max(40).nullable().optional(),
    salesChannel: channelSchema.nullable().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    notes: z.string().max(500).default(""),
  });
  const x = z
    .object({
      id: z.string().max(180).optional(),
      referenceCode: z.string().trim().min(1).max(200),
      name: z.string().trim().min(1).max(240),
      rightsholderPartyId: z.string().max(180).nullable().optional(),
      status: z.enum(["draft", "active", "suspended", "expired", "terminated"]).default("active"),
      effectiveFrom: z.string().datetime().nullable().optional(),
      effectiveTo: z.string().datetime().nullable().optional(),
      languageMatchMode: z.enum(["any", "all"]).default("all"),
      source: z.string().max(120).default("operator"),
      notes: z.string().max(2000).default(""),
      languages: z.array(languageRule).max(250).default([]),
    })
    .parse(raw);
  if (x.effectiveFrom && x.effectiveTo && x.effectiveTo <= x.effectiveFrom)
    throw new ApiError(400, "Contract end date must be after its start date.");
  if (x.rightsholderPartyId) {
    const party = await db
      .prepare("SELECT id FROM rights_parties WHERE id=? AND status='active'")
      .bind(x.rightsholderPartyId)
      .first<any>();
    if (!party) throw new ApiError(400, "Unknown or inactive contract rightsholder.");
  }
  const id = x.id || `rcontract_${crypto.randomUUID()}`,
    at = now(),
    before = x.id
      ? await db.prepare("SELECT created_at FROM rights_contracts WHERE id=?").bind(id).first<any>()
      : null;
  const statements: any[] = [
    db
      .prepare(
        `INSERT INTO rights_contracts(id,reference_code,name,rightsholder_party_id,status,effective_from,effective_to,language_match_mode,source,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET reference_code=excluded.reference_code,name=excluded.name,rightsholder_party_id=excluded.rightsholder_party_id,status=excluded.status,effective_from=excluded.effective_from,effective_to=excluded.effective_to,language_match_mode=excluded.language_match_mode,source=excluded.source,notes=excluded.notes,updated_at=excluded.updated_at`,
      )
      .bind(
        id,
        x.referenceCode,
        x.name,
        x.rightsholderPartyId || null,
        x.status,
        x.effectiveFrom || null,
        x.effectiveTo || null,
        x.languageMatchMode,
        x.source,
        x.notes,
        before?.created_at || at,
        at,
      ),
    db.prepare("DELETE FROM rights_contract_languages WHERE contract_id=?").bind(id),
  ];
  x.languages.forEach((r) => {
    if (r.startsAt && r.endsAt && r.endsAt <= r.startsAt)
      throw new ApiError(
        400,
        `Language-right end date must follow its start for ${r.languageCode}.`,
      );
    statements.push(
      db
        .prepare(
          `INSERT INTO rights_contract_languages(id,contract_id,language_code,decision,format,sales_channel,starts_at,ends_at,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          `rclang_${crypto.randomUUID()}`,
          id,
          r.languageCode,
          r.decision,
          r.format || null,
          r.salesChannel || null,
          r.startsAt || null,
          r.endsAt || null,
          r.notes,
          at,
        ),
    );
  });
  statements.push(
    db
      .prepare(
        "INSERT INTO rights_configuration_audit(id,entity_type,entity_id,action,snapshot_json,recorded_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        `rca_${crypto.randomUUID()}`,
        "contract",
        id,
        x.id ? "update" : "insert",
        JSON.stringify(x),
        at,
      ),
  );
  await db.batch(statements);
  return { id, conflicts: await detectRightsConflicts(db) };
}

/* eslint-enable @typescript-eslint/no-explicit-any */
// Owner-private rights grant mutation. No API, scheduled worker or direct D1
// caller can import this implementation. Publishing materialization calls it
// under its existing checked owner command/hold/replay boundary.
/* eslint-disable @typescript-eslint/no-explicit-any -- Byte-exact historical rights-grant implementation, source-parity verified. */
async function upsertRightsGrantPrivate(db: CatalogDB, raw: unknown) {
  const now=()=>new Date().toISOString();
  const hist = z.object({ code: z.string().max(2), asOfDate: z.string().nullable().optional() });
  const x = z
    .object({
      id: z.string().max(180).optional(),
      editionId: z.string().min(1).max(180),
      rightsholderPartyId: z.string().max(180).nullable().optional(),
      rightsholderId: z.string().max(180).nullable().optional(),
      territory: z.string().max(2).default("US"),
      territoryName: z.string().max(120).optional(),
      scopeMode: z.enum(["single", "set", "worldwide", "expression"]).default("single"),
      territorySetId: z.string().max(180).nullable().optional(),
      scopeRules: z.array(scopeRuleSchema).max(500).optional(),
      includeTerritories: z.array(z.string().max(2)).max(300).default([]),
      excludeTerritories: z.array(z.string().max(2)).max(300).default([]),
      includeSetIds: z.array(z.string().max(180)).max(100).default([]),
      excludeSetIds: z.array(z.string().max(180)).max(100).default([]),
      includeHistorical: z.array(hist).max(50).default([]),
      excludeHistorical: z.array(hist).max(50).default([]),
      format: z.string().trim().min(1).max(40),
      salesChannel: channelSchema.default("retail"),
      startsAt: z.string().datetime().nullable().optional(),
      endsAt: z.string().datetime().nullable().optional(),
      licenseType: z.string().trim().min(1).max(80),
      contractId: z.string().max(180).nullable().optional(),
      contractVersionId: z.string().max(180).nullable().optional(),
      exclusivity: z.enum(["nonexclusive", "exclusive", "sole"]).default("nonexclusive"),
      drmRequirement: z.string().trim().min(1).max(80).default("none"),
      subscriptionPermitted: z.boolean().default(false),
      libraryPermitted: z.boolean().default(false),
      decision: z.enum(["allow", "deny"]).default("allow"),
      status: z.enum(["draft", "active", "suspended", "revoked", "expired"]).default("active"),
      promotionRestrictions: restrictionsSchema.default({}),
      contractReference: z.string().max(200).default(""),
      source: z.string().max(120).default("operator"),
      notes: z.string().max(2000).default(""),
    })
    .parse(raw);
  if (x.startsAt && x.endsAt && x.endsAt <= x.startsAt)
    throw new ApiError(400, "Rights end date must be after the start date.");
  if (
    !x.rightsholderPartyId &&
    !x.rightsholderId &&
    x.licenseType.trim().toLowerCase() !== "public-domain"
  )
    throw new ApiError(
      400,
      "A rightsholder is required for licensed distribution rights. Public-domain determinations are the only rightsholder-free exception.",
    );
  const edition = await db
    .prepare("SELECT id,title FROM editions WHERE id=?")
    .bind(x.editionId)
    .first<any>();
  if (!edition) throw new ApiError(400, "Unknown edition.");
  let holderName = "";
  if (x.rightsholderPartyId) {
    const party = await db
      .prepare("SELECT id,display_name FROM rights_parties WHERE id=? AND status='active'")
      .bind(x.rightsholderPartyId)
      .first<any>();
    if (!party) throw new ApiError(400, "Unknown or inactive rights party.");
    holderName = String(party.display_name || "");
  }
  let contractVersionId = x.contractVersionId || null;
  if (x.contractId) {
    const contract = await db
      .prepare(
        "SELECT id,rightsholder_party_id,reference_code FROM rights_contracts WHERE id=? AND status IN ('draft','active')",
      )
      .bind(x.contractId)
      .first<any>();
    if (!contract) throw new ApiError(400, "Unknown or inactive rights contract.");
    if (
      contract.rightsholder_party_id &&
      x.rightsholderPartyId &&
      String(contract.rightsholder_party_id) !== x.rightsholderPartyId
    )
      throw new ApiError(400, "Grant rightsholder does not match the selected contract.");
    if (!x.contractReference) x.contractReference = String(contract.reference_code || "");
    if (contractVersionId) {
      const v = await db
        .prepare(
          "SELECT id,status,effective_from,effective_to FROM rights_contract_versions WHERE id=? AND contract_id=?",
        )
        .bind(contractVersionId, x.contractId)
        .first<any>();
      if (!v)
        throw new ApiError(400, "The selected contract version does not belong to this contract.");
      if (x.status === "active" && String(v.status) !== "active")
        throw new ApiError(409, "Active rights grants must reference an active contract version.");
    } else {
      const v = await db
        .prepare(
          "SELECT id FROM rights_contract_versions WHERE contract_id=? AND status='active' AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY version_number DESC LIMIT 1",
        )
        .bind(x.contractId, now(), now())
        .first<any>();
      if (v) contractVersionId = String(v.id);
      else {
        const versions = await db
          .prepare("SELECT count(*) n FROM rights_contract_versions WHERE contract_id=?")
          .bind(x.contractId)
          .first<any>();
        if (x.status === "active" && Number(versions?.n || 0) > 0)
          throw new ApiError(
            409,
            "This contract has versioned policy but no active effective version. Activate a contract version before the grant.",
          );
      }
    }
  } else if (contractVersionId) throw new ApiError(400, "contractVersionId requires contractId.");
  const id = x.id || `right_${crypto.randomUUID()}`,
    at = now(),
    scope = await grantScopeFromInput(db, x),
    before = x.id
      ? await db.prepare("SELECT created_at FROM rights_grants WHERE id=?").bind(id).first<any>()
      : null;
  if (contractVersionId && ["draft", "active"].includes(x.status)) {
    const [tv, fv, cv] = await Promise.all([
      db
        .prepare(
          `SELECT territory_code,decision FROM rights_contract_version_territories WHERE contract_version_id=?`,
        )
        .bind(contractVersionId)
        .all<any>(),
      db
        .prepare(
          "SELECT decision,drm_requirement FROM rights_contract_version_formats WHERE contract_version_id=? AND lower(format)=lower(?)",
        )
        .bind(contractVersionId, x.format)
        .first<any>(),
      db
        .prepare(
          "SELECT permitted FROM rights_contract_version_channels WHERE contract_version_id=? AND sales_channel=?",
        )
        .bind(contractVersionId, x.salesChannel)
        .first<any>(),
    ]);
    const allowed = new Set(
      tv.results
        .filter((r: any) => r.decision === "allow")
        .map((r: any) => String(r.territory_code)),
    );
    const denied = new Set(
      tv.results
        .filter((r: any) => r.decision === "deny")
        .map((r: any) => String(r.territory_code)),
    );
    if (
      tv.results.length &&
      scope.territories.some((t: string) => denied.has(t) || !allowed.has(t))
    )
      throw new ApiError(409, "The grant territory scope exceeds the selected contract version.");
    if (!fv || String(fv.decision) !== "allow")
      throw new ApiError(
        409,
        "The grant format is not permitted by the selected contract version.",
      );
    if (!cv || !Number(cv.permitted))
      throw new ApiError(
        409,
        "The grant sales channel is not permitted by the selected contract version.",
      );
    if (!drmSatisfiesRequirement(String(fv.drm_requirement || "none"), x.drmRequirement))
      throw new ApiError(
        409,
        "The grant DRM policy is weaker than the selected contract version requires.",
      );
  }

  const candidate: any = {
    id,
    edition_id: x.editionId,
    edition_title: String(edition.title || x.editionId),
    rightsholder_id: x.rightsholderId || null,
    rightsholder_party_id: x.rightsholderPartyId || null,
    rightsholder_name: holderName,
    format: x.format,
    sales_channel: x.salesChannel,
    starts_at: x.startsAt || null,
    ends_at: x.endsAt || null,
    contract_id: x.contractId || null,
    contract_version_id: contractVersionId,
    exclusivity: x.exclusivity,
    subscription_permitted: x.subscriptionPermitted ? 1 : 0,
    library_permitted: x.libraryPermitted ? 1 : 0,
    decision: x.decision,
    status: x.status,
    territories: scope.territories,
  };
  const preflight = await detectRightsConflicts(db, candidate),
    blocking = preflight.filter(
      (c) => c.severity === "error" && (c.grantAId === id || c.grantBId === id),
    );
  if (x.status === "active" && blocking.length)
    throw new ApiError(
      409,
      `Rights conflict: ${blocking[0].message} Conflicting grant ${blocking[0].grantAId === id ? blocking[0].grantBId : blocking[0].grantAId}.`,
    );
  const statements: any[] = [
    db
      .prepare(
        `INSERT INTO rights_grants(id,edition_id,rightsholder_id,rightsholder_party_id,territory_code,format,sales_channel,starts_at,ends_at,license_type,drm_requirement,subscription_permitted,library_permitted,decision,status,promotion_restrictions_json,contract_reference,source,notes,created_at,updated_at,contract_id,contract_version_id,exclusivity,scope_summary)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET edition_id=excluded.edition_id,rightsholder_id=excluded.rightsholder_id,rightsholder_party_id=excluded.rightsholder_party_id,territory_code=excluded.territory_code,format=excluded.format,sales_channel=excluded.sales_channel,starts_at=excluded.starts_at,ends_at=excluded.ends_at,license_type=excluded.license_type,drm_requirement=excluded.drm_requirement,subscription_permitted=excluded.subscription_permitted,library_permitted=excluded.library_permitted,decision=excluded.decision,status=excluded.status,promotion_restrictions_json=excluded.promotion_restrictions_json,contract_reference=excluded.contract_reference,source=excluded.source,notes=excluded.notes,updated_at=excluded.updated_at,contract_id=excluded.contract_id,contract_version_id=excluded.contract_version_id,exclusivity=excluded.exclusivity,scope_summary=excluded.scope_summary`,
      )
      .bind(
        id,
        x.editionId,
        x.rightsholderId || null,
        x.rightsholderPartyId || null,
        scope.legacyCode,
        x.format,
        x.salesChannel,
        x.startsAt || null,
        x.endsAt || null,
        x.licenseType,
        x.drmRequirement,
        x.subscriptionPermitted ? 1 : 0,
        x.libraryPermitted ? 1 : 0,
        x.decision,
        x.status,
        JSON.stringify(x.promotionRestrictions),
        x.contractReference,
        x.source,
        x.notes,
        before?.created_at || at,
        at,
        x.contractId || null,
        contractVersionId,
        x.exclusivity,
        scope.summary,
      ),
    db.prepare("DELETE FROM rights_grant_territory_scopes WHERE grant_id=?").bind(id),
    db.prepare("DELETE FROM rights_grant_territories WHERE grant_id=?").bind(id),
  ];
  scope.rules.forEach((r, i) =>
    statements.push(
      db
        .prepare(
          `INSERT INTO rights_grant_territory_scopes(id,grant_id,effect,target_type,territory_code,territory_set_id,historical_code,as_of_date,position,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          `rgscope_${crypto.randomUUID()}`,
          id,
          r.effect,
          r.targetType,
          r.territoryCode ? normalizeTerritoryCode(r.territoryCode) : null,
          r.territorySetId || null,
          r.historicalCode ? String(r.historicalCode).toUpperCase() : null,
          r.asOfDate || null,
          i,
          at,
        ),
    ),
  );
  for (let i = 0; i < scope.territories.length; i += 80) {
    const chunk = scope.territories.slice(i, i + 80),
      values = chunk.map(() => "(?,?,?,?)").join(","),
      st = db.prepare(
        `INSERT INTO rights_grant_territories(grant_id,territory_code,resolved_from,snapshotted_at) VALUES ${values}`,
      ),
      binds: any[] = [];
    for (const code of chunk) binds.push(id, code, scope.summary, at);
    statements.push(st.bind(...binds));
  }
  statements.push(
    db
      .prepare(
        "INSERT INTO rights_grant_scope_snapshots(id,grant_id,scope_json,territories_json,recorded_at) VALUES(?,?,?,?,?)",
      )
      .bind(
        `rgss_${crypto.randomUUID()}`,
        id,
        JSON.stringify({ mode: x.scopeMode, rules: scope.rules, summary: scope.summary }),
        JSON.stringify(scope.territories),
        at,
      ),
  );
  await db.batch(statements);
  return {
    id,
    territoryCount: scope.territories.length,
    territories: scope.territories,
    scopeSummary: scope.summary,
    conflicts: preflight.filter((c) => c.grantAId === id || c.grantBId === id),
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */
// The only physical executor of distribution-contract D1 mutations is compiled
// into this private service-binding-only Durable Object. Never import or export
// this function to an API, scheduled worker, or a second D1 binding.
const nowContract=()=>new Date().toISOString();
const contractIdFor=(prefix:string)=>prefix+"_"+crypto.randomUUID();
async function writeContractVersionPrimary(db: CatalogDB, actorUserId: string, raw: unknown) {
  const x = ownerContractVersionSchema.parse(raw);
  const contract = await db
    .prepare("SELECT * FROM rights_contracts WHERE id=?")
    .bind(x.contractId)
    .first<{id:string}>();
  if (!contract) throw new ApiError(404, "Rights contract not found.");
  if (x.effectiveTo && x.effectiveTo <= x.effectiveFrom)
    throw new ApiError(400, "Contract version end date must follow its effective date.");
  const existing = await db
    .prepare("SELECT * FROM rights_contract_versions WHERE contract_id=? AND version_number=?")
    .bind(x.contractId, x.versionNumber)
    .first<{id:string;status:string;created_at:string}>();
  if (existing && existing.status !== "draft")
    throw new ApiError(
      409,
      "Activated contract versions are immutable. Create a new version instead.",
    );
  if (x.status === "active") {
    const futureConflict = await db
      .prepare(
        "SELECT id FROM rights_contract_versions WHERE contract_id=? AND status='active' AND id<>COALESCE(?, '') AND effective_from>=? AND (? IS NULL OR effective_from<?) LIMIT 1",
      )
      .bind(
        x.contractId,
        existing?.id || null,
        x.effectiveFrom,
        x.effectiveTo || null,
        x.effectiveTo || "9999",
      )
      .first<{id:string}>();
    if (futureConflict)
      throw new ApiError(
        409,
        "This contract already has an active version beginning inside the proposed effective window.",
      );
  }
  const versionId = existing?.id || contractIdFor("rcontractv"),
    at = nowContract(),
    approvedAt = x.status === "active" ? at : null;
  const statements:Parameters<CatalogDB["batch"]>[0] = [
    db
      .prepare(
        `INSERT INTO rights_contract_versions(id,contract_id,version_number,status,effective_from,effective_to,retailer_commission_bps,payment_schedule_json,returns_policy_json,subscription_terms_json,marketing_permissions_json,drm_requirements_json,delivery_rules_json,termination_policy_json,post_termination_access_policy,document_sha256,source_document_object_key,approved_by_user_id,approved_at,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,effective_from=excluded.effective_from,effective_to=excluded.effective_to,retailer_commission_bps=excluded.retailer_commission_bps,payment_schedule_json=excluded.payment_schedule_json,returns_policy_json=excluded.returns_policy_json,subscription_terms_json=excluded.subscription_terms_json,marketing_permissions_json=excluded.marketing_permissions_json,drm_requirements_json=excluded.drm_requirements_json,delivery_rules_json=excluded.delivery_rules_json,termination_policy_json=excluded.termination_policy_json,post_termination_access_policy=excluded.post_termination_access_policy,document_sha256=excluded.document_sha256,source_document_object_key=excluded.source_document_object_key,approved_by_user_id=excluded.approved_by_user_id,approved_at=excluded.approved_at`,
      )
      .bind(
        versionId,
        x.contractId,
        x.versionNumber,
        "draft",
        x.effectiveFrom,
        x.effectiveTo || null,
        x.retailerCommissionBps,
        JSON.stringify(x.paymentSchedule),
        JSON.stringify(x.returnsPolicy),
        JSON.stringify(x.subscriptionTerms),
        JSON.stringify(x.marketingPermissions),
        JSON.stringify(x.drmRequirements),
        JSON.stringify(x.deliveryRules),
        JSON.stringify(x.terminationPolicy),
        x.postTerminationAccessPolicy,
        x.documentSha256,
        x.sourceDocumentObjectKey || null,
        null,
        null,
        existing?.created_at || at,
      ),
    db
      .prepare("DELETE FROM rights_contract_version_territories WHERE contract_version_id=?")
      .bind(versionId),
    db
      .prepare("DELETE FROM rights_contract_version_formats WHERE contract_version_id=?")
      .bind(versionId),
    db
      .prepare("DELETE FROM rights_contract_version_channels WHERE contract_version_id=?")
      .bind(versionId),
  ];
  for (const t of x.territories)
    statements.push(
      db
        .prepare(
          "INSERT INTO rights_contract_version_territories(contract_version_id,territory_code,decision) VALUES(?,?,?)",
        )
        .bind(versionId, t.territoryCode, t.decision),
    );
  for (const f of x.formats)
    statements.push(
      db
        .prepare(
          "INSERT INTO rights_contract_version_formats(contract_version_id,format,decision,drm_requirement,download_limit,device_limit,offline_permitted) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          versionId,
          f.format,
          f.decision,
          f.drmRequirement,
          f.downloadLimit ?? null,
          f.deviceLimit ?? null,
          f.offlinePermitted ? 1 : 0,
        ),
    );
  for (const c of x.channels)
    statements.push(
      db
        .prepare(
          "INSERT INTO rights_contract_version_channels(contract_version_id,sales_channel,permitted,terms_json) VALUES(?,?,?,?)",
        )
        .bind(versionId, c.salesChannel, c.permitted ? 1 : 0, JSON.stringify(c.terms)),
    );
  if (x.status === "active")
    statements.push(
      db
        .prepare(
          "UPDATE rights_contract_versions SET status='superseded',effective_to=CASE WHEN effective_to IS NULL OR effective_to>? THEN ? ELSE effective_to END WHERE contract_id=? AND id<>? AND status='active' AND effective_from<?",
        )
        .bind(x.effectiveFrom, x.effectiveFrom, x.contractId, versionId, x.effectiveFrom),
    );
  if (x.status !== "draft")
    statements.push(
      db
        .prepare(
          "UPDATE rights_contract_versions SET status=?,approved_by_user_id=?,approved_at=? WHERE id=? AND status='draft'",
        )
        .bind(
          x.status,
          x.status === "active" ? actorUserId : null,
          x.status === "active" ? approvedAt : null,
          versionId,
        ),
    );
  statements.push(
    db
      .prepare(
        "INSERT INTO rights_contract_audit(id,contract_id,contract_version_id,action,actor_user_id,snapshot_json,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        contractIdFor("rcaudit"),
        x.contractId,
        versionId,
        existing ? "version_updated" : "version_created",
        actorUserId,
        JSON.stringify(x),
        at,
      ),
  );
  await db.batch(statements);
  return {
    id: versionId,
    contractId: x.contractId,
    versionNumber: x.versionNumber,
    status: x.status,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- Private migrated owner-only materializer preserves legacy API record shapes. */
const publishingNow=()=>new Date().toISOString();
const publishingId=(prefix:string)=>prefix+"_"+crypto.randomUUID();
async function materializePublishingSubmissionOwned(
  env: PublishingEnv,
  submissionId: string,
  reviewerUserId: string,
  owned?: {
    workId: string;
    editionId: string;
    productId: string;
    commandSha256: string;
    preparePresentation?: () => Promise<void>;
  },
) {
  const db = env.DB;
  const submission = await db
    .prepare("SELECT * FROM publishing_submission_snapshots WHERE id=?")
    .bind(submissionId)
    .first<any>();
  if (!submission) throw new ApiError(404, "Publishing submission not found.");
  const existing = await db
    .prepare("SELECT * FROM publishing_publications WHERE submission_id=?")
    .bind(submissionId)
    .first<any>();
  if (existing) return existing;
  if (!["approved", "in_review", "submitted"].includes(String(submission.status)))
    throw new ApiError(409, "This submission cannot be published from its current state.");
  const snapshot = safeJson<any>(submission.snapshot_json, {}),
    currentAccount = await db
      .prepare("SELECT * FROM publishing_accounts WHERE id=?")
      .bind(submission.account_id)
      .first<any>();
  if (!currentAccount) throw new ApiError(409, "Publishing account no longer exists.");
  if (submission.status !== "approved")
    throw new ApiError(409, "Only an approved immutable submission can be materialized.");
  if (
    currentAccount.identity_status !== "verified" ||
    currentAccount.tax_status !== "verified" ||
    currentAccount.payout_status !== "verified"
  )
    throw new ApiError(
      409,
      "Publisher compliance status changed after submission; re-review is required.",
    );
  const draftState = await db
    .prepare("SELECT id,revision,status FROM publishing_edition_drafts WHERE id=?")
    .bind(submission.edition_id)
    .first<any>();
  if (
    !draftState ||
    Number(draftState.revision) !== Number(submission.revision) ||
    draftState.status !== "approved"
  )
    throw new ApiError(
      409,
      "The publishing draft revision no longer matches the approved submission.",
    );
  const frozenTax = snapshot.tax || {},
    frozenPayout = snapshot.payout || {};
  const activeTax = frozenTax.id
    ? await db
        .prepare("SELECT id,status FROM publishing_tax_profiles WHERE id=? AND account_id=?")
        .bind(frozenTax.id, currentAccount.id)
        .first<any>()
    : await db
        .prepare(
          "SELECT id,status FROM publishing_tax_profiles WHERE account_id=? AND status='verified' ORDER BY updated_at DESC LIMIT 1",
        )
        .bind(currentAccount.id)
        .first<any>();
  const activePayout = frozenPayout.id
    ? await db
        .prepare("SELECT id,status FROM publishing_payout_accounts WHERE id=? AND account_id=?")
        .bind(frozenPayout.id, currentAccount.id)
        .first<any>()
    : await db
        .prepare(
          "SELECT id,status FROM publishing_payout_accounts WHERE account_id=? AND status='verified' ORDER BY updated_at DESC LIMIT 1",
        )
        .bind(currentAccount.id)
        .first<any>();
  if (activeTax?.status !== "verified" || activePayout?.status !== "verified")
    throw new ApiError(
      409,
      "The tax or payout profile attached to this submission is no longer verified; submit a new revision.",
    );
  const frozenAccount = snapshot.account || {},
    account = {
      ...frozenAccount,
      id: currentAccount.id,
      publisher_id: currentAccount.publisher_id,
      finance_party_id: currentAccount.finance_party_id,
      rights_party_id: currentAccount.rights_party_id,
    };
  const tax = frozenTax,
    payout = frozenPayout,
    frozenTitle = snapshot.title || {},
    frozenEdition = snapshot.edition || {};
  if (
    !frozenTitle.id ||
    !frozenEdition.id ||
    !Array.isArray(snapshot.contributors) ||
    !Array.isArray(snapshot.assets)
  )
    throw new ApiError(409, "The immutable submission snapshot is incomplete.");
  const edition = {
    ...frozenTitle,
    ...frozenEdition,
    publishing_edition_id: frozenEdition.id,
    publishing_title_id: frozenTitle.id,
    title: frozenTitle.title,
    subtitle: frozenTitle.subtitle || "",
    description: frozenTitle.description || "",
    title_language: frozenTitle.language || frozenEdition.language,
    categories_json: frozenTitle.categories_json || "[]",
    keywords_json: frozenTitle.keywords_json || "[]",
    publisher_name: frozenTitle.publisher_name || "",
    imprint_name: frozenTitle.imprint_name || "",
    series_name: frozenTitle.series_name || "",
    series_relationship: frozenTitle.series_relationship || "main",
    series_position: frozenTitle.series_position ?? null,
  };
  const frozenContributors = snapshot.contributors,
    frozenAssets = snapshot.assets;
  const lifecycle = await ensurePublishingLifecycle(db, String(frozenEdition.id));
  if (["suppressed", "takedown", "retired"].includes(String(lifecycle.state)))
    throw new ApiError(
      409,
      "This release is under staff enforcement and cannot be materialized until Cove restores it.",
    );
  const priorVersion = await db
    .prepare(
      "SELECT * FROM publishing_publication_versions WHERE lifecycle_id=? ORDER BY version_number DESC LIMIT 1",
    )
    .bind(lifecycle.id)
    .first<any>();
  const servingVersion = await publicationVersionManifest(
    db,
    lifecycle.current_publication_version_id,
  );
  const at = publishingNow(),
    releaseAt = edition.release_date ? new Date(edition.release_date).getTime() : Date.now(),
    futureRelease = Number.isFinite(releaseAt) && releaseAt > Date.now(),
    preorderAt = edition.preorder_date ? new Date(edition.preorder_date).getTime() : NaN;
  const desiredState = priorVersion
      ? futureRelease
        ? "scheduled"
        : "updated"
      : futureRelease
        ? Number.isFinite(preorderAt) && preorderAt <= Date.now()
          ? "preorder"
          : "scheduled"
        : "live",
    stageOnly = !!priorVersion && futureRelease,
    commercialActive = !stageOnly && ["preorder", "live", "updated"].includes(desiredState);
  const { publisherId, financePartyId, rightsPartyId } = await ensureCatalogParties(
    db,
    account,
    tax,
    payout,
  );
  let imprintId: string | null = null;
  if (String(edition.imprint_name || "").trim()) {
    const old = await db
      .prepare("SELECT id FROM imprints WHERE publisher_id=? AND lower(name)=lower(?)")
      .bind(publisherId, edition.imprint_name)
      .first<any>();
    imprintId = old?.id || publishingId("imprint");
    if (!old)
      await db
        .prepare(
          "INSERT INTO imprints(id,publisher_id,name,created_at,updated_at) VALUES(?,?,?,?,?)",
        )
        .bind(imprintId, publisherId, edition.imprint_name, at, at)
        .run();
  }
  const workId = edition.catalog_work_id || owned?.workId || publishingId("work"),
    catalogEditionId = edition.catalog_edition_id || owned?.editionId || publishingId("edition"),
    productId = edition.catalog_product_id || owned?.productId || publishingId("product");
  if (!stageOnly) {
    if (!edition.catalog_work_id)
      await db
        .prepare(
          `INSERT INTO works(id,title,subtitle,description,original_language,min_age,max_age,work_type,canonical_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?, ?,?)`,
        )
        .bind(
          workId,
          edition.title,
          edition.subtitle || "",
          edition.description || "",
          edition.title_language || edition.language,
          null,
          null,
          edition.rights_basis === "public_domain" ? "public_domain" : "original",
          "canonical",
          at,
          at,
        )
        .run();
    else
      await db
        .prepare(
          "UPDATE works SET title=?,subtitle=?,description=?,original_language=COALESCE(?,original_language),work_type=CASE WHEN ?='public_domain' THEN 'public_domain' ELSE work_type END,updated_at=? WHERE id=?",
        )
        .bind(
          edition.title,
          edition.subtitle || "",
          edition.description || "",
          edition.title_language || edition.language,
          edition.rights_basis,
          at,
          workId,
        )
        .run();
    await db
      .prepare(
        `INSERT INTO editions(id,work_id,publisher_id,imprint_id,title,subtitle,description,edition_number,language,publication_date,release_date,preorder_date,isbn13,publisher_identifier,layout,drm_status,downloadable,release_status,subscription_eligible,library_eligible,publisher_description,edition_type,differentiation_status,differentiation_summary,canonical_public_domain,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET publisher_id=excluded.publisher_id,imprint_id=excluded.imprint_id,title=excluded.title,subtitle=excluded.subtitle,description=excluded.description,edition_number=excluded.edition_number,language=excluded.language,release_date=excluded.release_date,preorder_date=excluded.preorder_date,isbn13=excluded.isbn13,publisher_identifier=excluded.publisher_identifier,drm_status=excluded.drm_status,downloadable=excluded.downloadable,release_status=excluded.release_status,subscription_eligible=excluded.subscription_eligible,library_eligible=excluded.library_eligible,publisher_description=excluded.publisher_description,edition_type=excluded.edition_type,differentiation_status=excluded.differentiation_status,differentiation_summary=excluded.differentiation_summary,canonical_public_domain=excluded.canonical_public_domain,updated_at=excluded.updated_at`,
      )
      .bind(
        catalogEditionId,
        workId,
        publisherId,
        imprintId,
        edition.title,
        edition.subtitle || "",
        edition.description || "",
        edition.edition_label || "",
        edition.language,
        edition.release_date,
        edition.release_date,
        edition.preorder_date,
        edition.isbn13 || null,
        edition.publisher_identifier || "",
        "reflowable",
        edition.drm_requirement || "none",
        Number(edition.downloadable),
        desiredState === "scheduled"
          ? "scheduled"
          : desiredState === "preorder"
            ? "preorder"
            : "available",
        Number(edition.subscription_permitted),
        Number(edition.library_permitted),
        edition.description || "",
        edition.edition_type || "original",
        edition.rights_basis === "public_domain" ? "pending" : "not_required",
        edition.differentiation_summary || "",
        0,
        at,
        at,
      )
      .run();
    await db
      .prepare("DELETE FROM edition_languages WHERE edition_id=? AND kind='content'")
      .bind(catalogEditionId)
      .run();
    await db
      .prepare("INSERT INTO edition_languages(edition_id,language_code,kind) VALUES(?,?,'content')")
      .bind(catalogEditionId, String(edition.language).toLowerCase())
      .run();
    await db
      .prepare("DELETE FROM edition_contributors WHERE edition_id=?")
      .bind(catalogEditionId)
      .run();
    await db
      .prepare("DELETE FROM series_memberships WHERE edition_id=?")
      .bind(catalogEditionId)
      .run();
    await db
      .prepare("DELETE FROM edition_categories WHERE edition_id=?")
      .bind(catalogEditionId)
      .run();
    await db
      .prepare("DELETE FROM edition_keywords WHERE edition_id=?")
      .bind(catalogEditionId)
      .run();
  }
  const contributors = frozenContributors,
    contributorLinks: any[] = [];
  for (const c of contributors) {
    let contributorId: string | null = null,
      pen: any = null;
    if (c.pen_name_id) {
      pen = await db
        .prepare("SELECT id,contributor_id FROM publishing_pen_names WHERE id=? AND account_id=?")
        .bind(c.pen_name_id, account.id)
        .first<any>();
      if (pen?.contributor_id) {
        const linked = await db
          .prepare("SELECT id,name FROM contributors WHERE id=?")
          .bind(pen.contributor_id)
          .first<any>();
        if (linked && String(linked.name).toLowerCase() === String(c.display_name).toLowerCase())
          contributorId = linked.id;
      }
    }
    if (!contributorId) {
      const old = await db
        .prepare(
          "SELECT id FROM contributors WHERE lower(name)=lower(?) ORDER BY created_at LIMIT 1",
        )
        .bind(c.display_name)
        .first<any>();
      contributorId = old?.id || publishingId("contrib");
      if (!old)
        await db
          .prepare(
            "INSERT INTO contributors(id,name,sort_name,bio,created_at,updated_at) VALUES(?,?,?,?,?,?)",
          )
          .bind(contributorId, c.display_name, c.display_name, "", at, at)
          .run();
      if (pen && !pen.contributor_id)
        await db
          .prepare("UPDATE publishing_pen_names SET contributor_id=?,updated_at=? WHERE id=?")
          .bind(contributorId, at, pen.id)
          .run();
    }
    contributorLinks.push({ contributorId, role: c.role, position: Number(c.position || 0) });
    if (!stageOnly)
      await db
        .prepare(
          "INSERT INTO edition_contributors(edition_id,contributor_id,role,position) VALUES(?,?,?,?)",
        )
        .bind(catalogEditionId, contributorId, c.role, Number(c.position || 0))
        .run();
  }
  let seriesLink: any = null;
  if (edition.series_name) {
    const seriesRow = await db
      .prepare("SELECT id FROM series WHERE publisher_id=? AND lower(name)=lower(?)")
      .bind(publisherId, edition.series_name)
      .first<any>();
    const seriesId = seriesRow?.id || publishingId("series");
    if (!seriesRow)
      await db
        .prepare(
          "INSERT INTO series(id,name,description,publisher_id,created_at,updated_at) VALUES(?,?,?,?,?,?)",
        )
        .bind(seriesId, edition.series_name, "", publisherId, at, at)
        .run();
    seriesLink = {
      seriesId,
      position: edition.series_position || null,
      label: "",
      relationship: edition.series_relationship || "main",
      readingOrder: edition.series_position || null,
      displayOrder: Number(edition.series_position || 0) * 100,
    };
    if (!stageOnly)
      await db
        .prepare(
          `INSERT INTO series_memberships(series_id,edition_id,position,label,relationship,reading_order,display_order) VALUES(?,?,?,?,?,?,?)`,
        )
        .bind(
          seriesId,
          catalogEditionId,
          seriesLink.position,
          "",
          seriesLink.relationship,
          seriesLink.readingOrder,
          seriesLink.displayOrder,
        )
        .run();
  }
  const categoryLinks: any[] = [];
  for (const [i, name] of safeJson<string[]>(edition.categories_json, []).entries()) {
    const cat = await db
      .prepare("SELECT id FROM categories WHERE scheme='publisher' AND lower(name)=lower(?)")
      .bind(name)
      .first<any>();
    const catId = cat?.id || publishingId("cat");
    if (!cat)
      await db
        .prepare(
          "INSERT INTO categories(id,scheme,code,name,parent_id) VALUES(?,'publisher','',?,NULL)",
        )
        .bind(catId, name)
        .run();
    categoryLinks.push({ categoryId: catId, position: i });
    if (!stageOnly)
      await db
        .prepare("INSERT INTO edition_categories(edition_id,category_id,position) VALUES(?,?,?)")
        .bind(catalogEditionId, catId, i)
        .run();
  }
  const keywordLinks: any[] = [];
  for (const kw of safeJson<string[]>(edition.keywords_json, [])) {
    const row = await db
      .prepare("SELECT id FROM keywords WHERE value=? COLLATE NOCASE")
      .bind(kw)
      .first<any>();
    const kid = row?.id || publishingId("kw");
    if (!row) await db.prepare("INSERT INTO keywords(id,value) VALUES(?,?)").bind(kid, kw).run();
    keywordLinks.push({ keywordId: kid });
    if (!stageOnly)
      await db
        .prepare("INSERT INTO edition_keywords(edition_id,keyword_id) VALUES(?,?)")
        .bind(catalogEditionId, kid)
        .run();
  }
  const storefrontStatus = desiredState === "scheduled" && !priorVersion ? "inactive" : "active";
  await db
    .prepare(
      `INSERT INTO products(id,edition_id,sku,format,storefront_status,source_name,source_external_id,created_at,updated_at) VALUES(?,?,?,?,?,'fore_publishing',?,?,?) ON CONFLICT(id) DO UPDATE SET storefront_status=excluded.storefront_status,updated_at=excluded.updated_at`,
    )
    .bind(
      productId,
      catalogEditionId,
      `FORE-${productId.slice(-18)}`,
      edition.format,
      storefrontStatus,
      edition.publishing_edition_id,
      at,
      at,
    )
    .run();
  const assets = frozenAssets;
  let manuscriptVersion: any = null,
    coverVersion: any = null;
  const catalogAssets: any[] = [];
  for (const pa of assets) {
    if (!pa.current_version_id) continue;
    const sourceVersion = await db
      .prepare(
        "SELECT id,object_key,mime_type,size_bytes,sha256 FROM publishing_asset_versions WHERE id=? AND asset_id=?",
      )
      .bind(pa.current_version_id, pa.id)
      .first<any>();
    if (
      !sourceVersion ||
      sourceVersion.object_key !== pa.object_key ||
      sourceVersion.sha256 !== pa.sha256 ||
      Number(sourceVersion.size_bytes) !== Number(pa.size_bytes)
    )
      throw new ApiError(409, "A submitted asset no longer matches its immutable snapshot.");
    const liveKey = `publishing/live/${catalogEditionId}/${pa.kind}/${pa.sha256}.${pa.kind === "cover" ? (String(pa.mime_type) === "image/png" ? "png" : "jpg") : pa.kind === "manuscript" ? "epub" : "bin"}`;
    if (env.BUCKET) {
      const bytes = await bucketBytes(env, String(pa.object_key));
      await env.BUCKET.put(liveKey, bytes, {
        httpMetadata: { contentType: pa.mime_type },
        customMetadata: { sha256: pa.sha256, source: "fore-publishing-live" },
      });
    }
    const catalogKind = pa.kind === "manuscript" ? "epub" : pa.kind,
      daId = `asset_${pa.kind}_${catalogEditionId}`,
      avId = `assetver_${pa.kind}_${catalogEditionId}_${pa.sha256.slice(0, 12)}`;
    const priorAsset = await db
      .prepare("SELECT id,current_version_id FROM digital_assets WHERE edition_id=? AND kind=?")
      .bind(catalogEditionId, catalogKind)
      .first<any>();
    if (!priorAsset)
      await db
        .prepare(
          "INSERT INTO digital_assets(id,edition_id,kind,current_version_id,drm_status,downloadable,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(
          daId,
          catalogEditionId,
          catalogKind,
          stageOnly ? null : avId,
          edition.drm_requirement || "none",
          Number(edition.downloadable),
          at,
          at,
        )
        .run();
    else if (!stageOnly)
      await db
        .prepare(
          "UPDATE digital_assets SET current_version_id=?,drm_status=?,downloadable=?,updated_at=? WHERE id=?",
        )
        .bind(
          avId,
          edition.drm_requirement || "none",
          Number(edition.downloadable),
          at,
          priorAsset.id,
        )
        .run();
    const existingAssetVersion = await db
      .prepare("SELECT id,version_number FROM asset_versions WHERE id=?")
      .bind(avId)
      .first<any>();
    if (!existingAssetVersion) {
      const maxVersion = Number(
        (
          await db
            .prepare(
              "SELECT COALESCE(MAX(version_number),0) n FROM asset_versions WHERE asset_id=?",
            )
            .bind(priorAsset?.id || daId)
            .first<any>()
        )?.n || 0,
      );
      const publicUrl =
        pa.kind === "cover" ? `/api/fore/catalog-assets/${encodeURIComponent(avId)}` : null;
      await db
        .prepare(
          "INSERT INTO asset_versions(id,asset_id,version_number,object_key,source_url,mime_type,size_bytes,sha256,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          avId,
          priorAsset?.id || daId,
          maxVersion + 1,
          liveKey,
          publicUrl,
          pa.mime_type,
          pa.size_bytes,
          pa.sha256,
          at,
        )
        .run();
    }
    catalogAssets.push({
      kind: catalogKind,
      digitalAssetId: priorAsset?.id || daId,
      catalogAssetVersionId: avId,
      publishingAssetVersionId: pa.current_version_id,
      sha256: pa.sha256,
      mimeType: pa.mime_type,
      sizeBytes: pa.size_bytes,
    });
    if (pa.kind === "manuscript") manuscriptVersion = pa;
    if (pa.kind === "cover") coverVersion = pa;
    await db
      .prepare("UPDATE publishing_asset_versions SET quarantine_status='promoted' WHERE id=?")
      .bind(pa.current_version_id)
      .run();
  }
  let accessibilityProfile: any = null,
    formatProfile: any = null,
    manuscriptCatalogAssetVersionId: string | null = null;
  if (manuscriptVersion?.current_version_id) {
    const inspection = await db
      .prepare(
        "SELECT inspection_version,accessibility_json,format_profile_json,issue_summary_json,created_at FROM publishing_epub_inspections WHERE asset_version_id=?",
      )
      .bind(manuscriptVersion.current_version_id)
      .first<any>();
    if (inspection) {
      accessibilityProfile = safeJson<any>(inspection.accessibility_json, {});
      formatProfile = safeJson<any>(inspection.format_profile_json, {});
      const mapped = catalogAssets.find(
        (a: any) =>
          a.kind === "epub" && a.publishingAssetVersionId === manuscriptVersion.current_version_id,
      );
      manuscriptCatalogAssetVersionId = mapped?.catalogAssetVersionId || null;
      const frozenDeclaration = safeJson<any>(
        snapshot.accessibilityDeclaration?.declaration_json,
        {},
      );
      if (
        String(frozenDeclaration.sourceAssetVersionId || "") !==
        String(manuscriptVersion.current_version_id)
      )
        throw new ApiError(
          409,
          "The approved accessibility declaration does not match the submitted manuscript asset.",
        );
      const publisher = frozenDeclaration.publisher || {};
      accessibilityProfile.publisherDeclaration = {
        summary: String(publisher.summary || ""),
        knownLimitations: String(publisher.knownLimitations || ""),
        claimsConformance: !!publisher.claimsConformance,
        certifier: String(publisher.certifier || ""),
        credential: String(publisher.credential || ""),
        policyVersion: String(
          snapshot.accessibilityDeclaration?.policy_version || "fore-epub-accessibility-v1",
        ),
        declaredAt: String(snapshot.accessibilityDeclaration?.created_at || ""),
      };
      accessibilityProfile.validationReport = {
        sourcePublishingAssetVersionId: manuscriptVersion.current_version_id,
        inspectionVersion: String(inspection.inspection_version || ""),
        inspectedAt: String(inspection.created_at || ""),
        issues: safeJson<any[]>(inspection.issue_summary_json, []),
      };
    }
  }
  let rightsContract: any,
    rightsContractManagedByPublication = false;
  if (edition.contract_id) {
    const assigned = await db
      .prepare(
        `SELECT rc.*,rcv.id active_version_id FROM publisher_contract_assignments a JOIN rights_contracts rc ON rc.id=a.contract_id LEFT JOIN rights_contract_versions rcv ON rcv.id=? AND rcv.contract_id=rc.id AND rcv.status='active' AND rcv.effective_from<=? AND (rcv.effective_to IS NULL OR rcv.effective_to>?) WHERE a.account_id=? AND a.contract_id=? AND a.status='active' AND rc.status='active' AND (a.starts_at IS NULL OR a.starts_at<=?) AND (a.ends_at IS NULL OR a.ends_at>?)`,
      )
      .bind(edition.contract_version_id || null, at, at, account.id, edition.contract_id, at, at)
      .first<any>();
    if (!assigned)
      throw new ApiError(
        409,
        "The approved submission's distribution contract is no longer assigned to this publisher.",
      );
    if (edition.contract_version_id && !assigned.active_version_id)
      throw new ApiError(
        409,
        "The approved submission's contract version is no longer active/effective; resubmit against the current approved contract version.",
      );
    rightsContract = { id: String(assigned.id) };
  } else {
    rightsContract = await upsertRightsContractPrivate(db, {
      referenceCode: `FORE-PUBLISH-${submissionId}`,
      name: `Cove Publishing rights — ${edition.title}`,
      rightsholderPartyId: rightsPartyId,
      status: "draft",
      effectiveFrom: edition.rights_start_at || edition.release_date || at,
      effectiveTo: edition.rights_end_at || null,
      languageMatchMode: "all",
      source: "fore-publishing",
      languages: [
        {
          languageCode: String(edition.language).toLowerCase(),
          decision: "allow",
          format: edition.format,
        },
      ],
    });
    rightsContractManagedByPublication = true;
  }
  const scope = safeJson<any>(edition.territory_scope_json, { mode: "worldwide", exclude: [] }),
    channels = safeJson<string[]>(edition.sales_channels_json, ["retail"]),
    rightsGrantIds: string[] = [];
  for (const channel of channels) {
    const grant = await upsertRightsGrantPrivate(db, {
      editionId: catalogEditionId,
      rightsholderPartyId: rightsPartyId,
      format: edition.format,
      salesChannel: channel,
      startsAt: edition.rights_start_at || edition.release_date || null,
      endsAt: edition.rights_end_at || null,
      licenseType:
        edition.rights_basis === "licensed"
          ? "publisher-license"
          : edition.rights_basis === "public_domain"
            ? "public-domain"
            : "copyright-owner",
      contractId: rightsContract.id,
      contractVersionId: edition.contract_version_id || null,
      drmRequirement: edition.drm_requirement || "none",
      subscriptionPermitted: !!edition.subscription_permitted,
      libraryPermitted: !!edition.library_permitted,
      decision: "allow",
      status: "draft",
      source: "fore-publishing",
      notes: `Materialized from ${submissionId}`,
      ...scopeToGrant(scope),
    });
    rightsGrantIds.push(grant.id);
  }
  if (!stageOnly && edition.rights_basis === "public_domain") {
    const manuscript = catalogAssets.find((a: any) => a.kind === "epub"),
      translator = contributorLinks.find((c: any) => c.role === "translator");
    await db
      .prepare(
        `INSERT INTO edition_distinctions(edition_id,edition_type,differentiation_summary,translator_contributor_id,source_text_fingerprint,asset_sha256,verification_status,verified_by_user_id,verified_at,policy_version,created_at,updated_at) VALUES(?,?,?,?,?,?,'verified',?,?,'fore-public-domain-editions-v1',?,?) ON CONFLICT(edition_id) DO UPDATE SET edition_type=excluded.edition_type,differentiation_summary=excluded.differentiation_summary,translator_contributor_id=excluded.translator_contributor_id,asset_sha256=excluded.asset_sha256,verification_status='verified',verified_by_user_id=excluded.verified_by_user_id,verified_at=excluded.verified_at,updated_at=excluded.updated_at`,
      )
      .bind(
        catalogEditionId,
        edition.edition_type || "original",
        edition.differentiation_summary || "",
        translator?.contributorId || null,
        "",
        manuscript?.sha256 || "",
        reviewerUserId,
        at,
        at,
        at,
      )
      .run();
    await db.batch([
      db
        .prepare("UPDATE editions SET differentiation_status='verified',updated_at=? WHERE id=?")
        .bind(at, catalogEditionId),
      db
        .prepare(
          "INSERT INTO edition_duplicate_policy_decisions(id,edition_id,policy_version,decision,reason_code,evidence_json,decided_by,created_at) VALUES(?,?,'fore-public-domain-editions-v1','allow','DIFFERENTIATED_PUBLIC_DOMAIN_EDITION',?,'system',?)",
        )
        .bind(
          publishingId("pddecision"),
          catalogEditionId,
          JSON.stringify({
            editionType: edition.edition_type || "original",
            assetSha256: manuscript?.sha256 || "",
            differentiationSummary: edition.differentiation_summary || "",
          }),
          at,
        ),
    ]);
  }
  const offerId = publishingId("offer");
  await db
    .prepare(
      "INSERT INTO offers(id,product_id,offer_type,currency,amount_minor,active,starts_at,ends_at,created_at,updated_at) VALUES(?,?,'purchase',?,?,0,?,?,?,?)",
    )
    .bind(
      offerId,
      productId,
      edition.list_currency,
      edition.list_price_minor,
      edition.preorder_date || edition.release_date || at,
      edition.rights_end_at || null,
      at,
      at,
    )
    .run();
  let foreCommissionBps = 3000,
    paymentTermsDays = 60,
    royaltyTermsSource = "Cove Publishing default terms";
  if (edition.contract_version_id) {
    const commercialTerms = await db
      .prepare(
        "SELECT retailer_commission_bps,payment_schedule_json FROM rights_contract_versions WHERE id=? AND contract_id=?",
      )
      .bind(edition.contract_version_id, rightsContract.id)
      .first<any>();
    if (!commercialTerms)
      throw new ApiError(
        409,
        "The approved distribution contract version is unavailable for finance materialization.",
      );
    const schedule = safeJson<any>(commercialTerms.payment_schedule_json, {});
    foreCommissionBps = Number(commercialTerms.retailer_commission_bps);
    paymentTermsDays = Math.max(0, Math.min(180, Number(schedule.netDays ?? 30)));
    royaltyTermsSource = `Distribution contract version ${edition.contract_version_id}`;
  }
  const royaltyContractId = publishingId("royalty");
  await db
    .prepare(
      `INSERT INTO finance_royalty_contracts(id,name,publisher_id,product_id,edition_id,format,sales_channel,effective_from,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'retail',?,'draft',?,?)`,
    )
    .bind(
      royaltyContractId,
      `Cove Publishing — ${edition.title}`,
      publisherId,
      productId,
      catalogEditionId,
      edition.format,
      edition.rights_start_at || edition.release_date || at,
      at,
      at,
    )
    .run();
  await createRoyaltyContractVersion(db as any, {
    contractId: royaltyContractId,
    effectiveFrom: edition.rights_start_at || edition.release_date || at,
    effectiveTo: edition.rights_end_at || null,
    basis: "net_revenue",
    foreCommissionBps,
    paymentTermsDays,
    reserveBps: 0,
    notes: `${royaltyTermsSource}; immutable finance terms materialized with publication.`,
    changeReason: "Initial commercial terms created with approved publication.",
    createdByUserId: reviewerUserId,
    splits: [{ partyId: financePartyId, shareBps: 10000 }],
    rules: [
      {
        key: "default_retail",
        priority: 100,
        conditions: { salesChannels: ["retail"] },
        action: {
          basis: "net_receipts",
          foreCommissionBps,
          processorFeeTreatment: "deduct",
          taxTreatment: "deduct",
          foreFundedDiscountTreatment: "add_back",
          publisherFundedDiscountTreatment: "deduct",
          paymentTermsDays,
        },
      },
    ],
  });
  const publicationId = publishingId("publication"),
    materializationKey = `submission:${submissionId}:v2`;
  await db.batch([
    db
      .prepare(
        `INSERT INTO publishing_publications(id,submission_id,publishing_account_id,work_id,edition_id,product_id,rights_contract_id,royalty_contract_id,offer_id,manuscript_asset_version_id,cover_asset_version_id,materialization_key,published_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        publicationId,
        submissionId,
        account.id,
        workId,
        catalogEditionId,
        productId,
        rightsContract.id,
        royaltyContractId,
        offerId,
        manuscriptVersion?.current_version_id || null,
        coverVersion?.current_version_id || null,
        materializationKey,
        at,
      ),
    db
      .prepare(
        "UPDATE publishing_submission_snapshots SET status='published',published_at=?,decided_at=COALESCE(decided_at,?) WHERE id=?",
      )
      .bind(at, at, submissionId),
    db
      .prepare(
        "UPDATE publishing_edition_drafts SET status='published',catalog_edition_id=?,catalog_product_id=?,updated_at=? WHERE id=?",
      )
      .bind(catalogEditionId, productId, at, edition.publishing_edition_id),
    db
      .prepare(
        "UPDATE publishing_titles SET status='published',catalog_work_id=?,updated_at=? WHERE id=?",
      )
      .bind(workId, at, edition.publishing_title_id),
    db
      .prepare(
        "INSERT INTO publishing_outbox(id,event_type,aggregate_type,aggregate_id,payload_json,available_at,created_at) VALUES(?,'publishing.published','publication',?,?,?,?)",
      )
      .bind(
        publishingId("pubout"),
        publicationId,
        JSON.stringify({
          publicationId,
          submissionId,
          workId,
          editionId: catalogEditionId,
          productId,
          releaseState: desiredState,
        }),
        at,
        at,
      ),
  ]);
  await db
    .prepare(
      "UPDATE publisher_catalog_mappings SET catalog_work_id=?,catalog_edition_id=?,catalog_product_id=?,status='active',updated_at=? WHERE account_id=? AND publishing_edition_id=?",
    )
    .bind(workId, catalogEditionId, productId, at, account.id, edition.publishing_edition_id)
    .run();
  const latestLifecycle = await ensurePublishingLifecycle(db, edition.publishing_edition_id),
    versionNumber =
      Number(
        (
          await db
            .prepare(
              "SELECT COALESCE(MAX(version_number),0) n FROM publishing_publication_versions WHERE lifecycle_id=?",
            )
            .bind(latestLifecycle.id)
            .first<any>()
        )?.n || 0,
      ) + 1,
    publicationVersionId = publishingId("pubver");
  const manifest = {
    schemaVersion: 4,
    submissionId,
    snapshotSha256: submission.snapshot_sha256,
    publishingAccountId: account.id,
    workId,
    catalogEditionId,
    productId,
    publisherId,
    imprintId,
    offerId,
    rightsContractId: rightsContract.id,
    rightsContractVersionId: edition.contract_version_id || null,
    rightsContractManagedByPublication,
    rightsGrantIds,
    royaltyContractId,
    catalogAssets,
    contributorLinks,
    seriesLink,
    categoryLinks,
    keywordLinks,
    accessibilityProfile,
    formatProfile,
    manuscriptCatalogAssetVersionId,
    metadata: {
      title: edition.title,
      subtitle: edition.subtitle || "",
      description: edition.description || "",
      editionLabel: edition.edition_label || "",
      language: edition.language,
      isbn13: edition.isbn13 || null,
      publisherIdentifier: edition.publisher_identifier || "",
      releaseDate: edition.release_date || null,
      preorderDate: edition.preorder_date || null,
      drmRequirement: edition.drm_requirement || "none",
      downloadable: Number(edition.downloadable),
      subscriptionPermitted: Number(edition.subscription_permitted),
      libraryPermitted: Number(edition.library_permitted),
      listCurrency: edition.list_currency,
      listPriceMinor: Number(edition.list_price_minor || 0),
    },
    sourceSnapshot: snapshot,
  };
  const publishedAi = snapshot.aiDisclosure;
  if (!publishedAi?.id || !publishedAi?.policy_version)
    throw new ApiError(
      409,
      "The approved submission is missing its immutable AI-content disclosure evidence.",
    );
  const publicAiBadges: any[] = [];
  if (["ai_generated", "mixed"].includes(String(publishedAi.text_origin)))
    publicAiBadges.push({ key: "ai_generated_text", label: "Contains AI-generated text" });
  if (["ai_generated", "mixed"].includes(String(publishedAi.cover_origin)))
    publicAiBadges.push({ key: "ai_generated_cover", label: "AI-generated cover art" });
  if (["ai_generated", "mixed"].includes(String(publishedAi.narration_origin)))
    publicAiBadges.push({
      key: "synthetic_narration",
      label: String(publishedAi.synthetic_voice_label || "Synthetic narration"),
    });
  if (["ai_generated", "mixed"].includes(String(publishedAi.translation_origin)))
    publicAiBadges.push({
      key: "ai_generated_translation",
      label: "Contains AI-generated translation",
    });
  await db.batch([
    db
      .prepare(
        "INSERT INTO publishing_publication_versions(id,lifecycle_id,publication_id,submission_id,version_number,previous_version_id,snapshot_sha256,manifest_json,owner_delivery_policy,release_state,activated_at,created_by_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        publicationVersionId,
        latestLifecycle.id,
        publicationId,
        submissionId,
        versionNumber,
        priorVersion?.id || null,
        submission.snapshot_sha256,
        stableJson(manifest),
        latestLifecycle.owner_update_policy || "auto_update",
        desiredState,
        commercialActive ? at : null,
        reviewerUserId,
        at,
      ),
    db
      .prepare(
        "INSERT INTO publishing_publication_disclosures(publication_version_id,ai_disclosure_id,policy_version,text_origin,cover_origin,narration_origin,translation_origin,synthetic_voice_label,public_badges_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        publicationVersionId,
        publishedAi.id,
        publishedAi.policy_version,
        publishedAi.text_origin,
        publishedAi.cover_origin,
        publishedAi.narration_origin,
        publishedAi.translation_origin,
        publishedAi.synthetic_voice_label || "",
        JSON.stringify(publicAiBadges),
        at,
      ),
  ]);
  if (commercialActive) {
    await activatePublicationCommercialTerms(db, manifest, servingVersion?.manifest || null, at);
    await recordPublicationActivation(db, {
      lifecycleId: latestLifecycle.id,
      publicationVersionId,
      fromPublicationVersionId: servingVersion?.id || null,
      activationType: versionNumber > 1 ? "update" : "initial",
      actorUserId: reviewerUserId,
      reasonCode:
        desiredState === "preorder" ? "preorder_materialized" : "approved_and_materialized",
      metadata: { publicationId, versionNumber, releaseState: desiredState },
      at,
    });
  }
  if (stageOnly)
    await db
      .prepare(
        "UPDATE publishing_release_lifecycles SET state='scheduled',pending_publication_version_id=?,scheduled_at=COALESCE(scheduled_at,?),state_reason='approved_update_waiting_release',updated_at=? WHERE id=?",
      )
      .bind(publicationVersionId, at, at, latestLifecycle.id)
      .run();
  else
    await db
      .prepare(
        "UPDATE publishing_release_lifecycles SET state=?,current_publication_version_id=?,pending_publication_version_id=NULL,state_reason='approved_and_materialized',live_at=CASE WHEN ? IN ('live','updated') THEN COALESCE(live_at,?) ELSE live_at END,preorder_at=CASE WHEN ?='preorder' THEN COALESCE(preorder_at,?) ELSE preorder_at END,scheduled_at=CASE WHEN ?='scheduled' THEN COALESCE(scheduled_at,?) ELSE scheduled_at END,updated_at=? WHERE id=?",
      )
      .bind(
        desiredState,
        publicationVersionId,
        desiredState,
        at,
        desiredState,
        at,
        desiredState,
        at,
        at,
        latestLifecycle.id,
      )
      .run();
  await db
    .prepare(
      "INSERT INTO publishing_lifecycle_events(id,lifecycle_id,from_state,to_state,trigger_type,actor_user_id,reason_code,metadata_json,created_at) VALUES(?,?,?,?, 'staff',?,?,?,?)",
    )
    .bind(
      publishingId("lifeevt"),
      latestLifecycle.id,
      latestLifecycle.state,
      desiredState,
      reviewerUserId,
      "approved_and_materialized",
      JSON.stringify({ publicationId, publicationVersionId, versionNumber, stageOnly }),
      at,
    )
    .run();
  if (["preorder", "scheduled"].includes(desiredState) && edition.release_date)
    try {
      await privatePreorder.ensurePreorderReleasePlan(db as any, productId, reviewerUserId);
    } catch (e) {
      console.error("Unable to materialize preorder operations plan", e);
    }
  if (owned?.preparePresentation) await owned.preparePresentation();
  await audit(db, account.id, reviewerUserId, "publishing_submission", submissionId, "published", {
    publicationId,
    publicationVersionId,
    versionNumber,
    workId,
    editionId: catalogEditionId,
    productId,
    releaseState: desiredState,
    ownerUpdatePolicy: latestLifecycle.owner_update_policy || "auto_update",
    ...(owned ? { ownerCommandSha256: owned.commandSha256 } : {}),
  });
  return {
    ...(await db
      .prepare("SELECT * FROM publishing_publications WHERE id=?")
      .bind(publicationId)
      .first<any>()),
    publicationVersionId,
    versionNumber,
    releaseState: desiredState,
    ownerUpdatePolicy: latestLifecycle.owner_update_policy || "auto_update",
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any -- Private owner-only publication activation preserves legacy record shapes. */
async function syncCatalogAccessibility(db: PublishingDB, manifest: any, at: string) {
  if (!manifest?.catalogEditionId) return;
  const a = manifest.accessibilityProfile || null,
    f = manifest.formatProfile || null;
  if (a) {
    await db
      .prepare(
        `INSERT INTO accessibility_metadata(edition_id,screen_reader_compatible,alt_text_complete,semantic_structure,accessibility_summary,certifier,updated_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(edition_id) DO UPDATE SET screen_reader_compatible=excluded.screen_reader_compatible,alt_text_complete=excluded.alt_text_complete,semantic_structure=excluded.semantic_structure,accessibility_summary=excluded.accessibility_summary,certifier=excluded.certifier,updated_at=excluded.updated_at`,
      )
      .bind(
        manifest.catalogEditionId,
        a.nonvisualReading === "supported" ? 1 : a.nonvisualReading === "not_supported" ? 0 : null,
        a.altTextComplete ? 1 : 0,
        a.semanticStructure ? 1 : 0,
        a.summary || "",
        a.certification?.certifier || "",
        at,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO edition_accessibility_profiles(edition_id,source_asset_version_id,visual_adjustments,nonvisual_reading,primary_language_declared,reading_order_verified,table_semantics_complete,mathml_present,mathml_accessible,page_navigation,accessibility_navigation,access_modes_json,access_mode_sufficient_json,features_json,hazards_json,conforms_to_json,certification_json,accessibility_summary,validation_policy_version,validation_status,validation_report_json,publisher_declaration_json,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(edition_id) DO UPDATE SET source_asset_version_id=excluded.source_asset_version_id,visual_adjustments=excluded.visual_adjustments,nonvisual_reading=excluded.nonvisual_reading,primary_language_declared=excluded.primary_language_declared,reading_order_verified=excluded.reading_order_verified,table_semantics_complete=excluded.table_semantics_complete,mathml_present=excluded.mathml_present,mathml_accessible=excluded.mathml_accessible,page_navigation=excluded.page_navigation,accessibility_navigation=excluded.accessibility_navigation,access_modes_json=excluded.access_modes_json,access_mode_sufficient_json=excluded.access_mode_sufficient_json,features_json=excluded.features_json,hazards_json=excluded.hazards_json,conforms_to_json=excluded.conforms_to_json,certification_json=excluded.certification_json,accessibility_summary=excluded.accessibility_summary,validation_policy_version=excluded.validation_policy_version,validation_status=excluded.validation_status,validation_report_json=excluded.validation_report_json,publisher_declaration_json=excluded.publisher_declaration_json,updated_at=excluded.updated_at`,
      )
      .bind(
        manifest.catalogEditionId,
        manifest.manuscriptCatalogAssetVersionId || null,
        a.visualAdjustments || "unknown",
        a.nonvisualReading || "unknown",
        a.primaryLanguageDeclared ? 1 : 0,
        a.readingOrderVerified ? 1 : 0,
        a.tableSemanticsComplete ? 1 : 0,
        a.mathmlPresent ? 1 : 0,
        a.mathmlAccessible ? 1 : 0,
        a.pageNavigation ? 1 : 0,
        a.accessibilityNavigation ? 1 : 0,
        JSON.stringify(a.accessModes || []),
        JSON.stringify(a.accessModeSufficient || []),
        JSON.stringify(a.features || []),
        JSON.stringify(a.hazards || []),
        JSON.stringify(a.conformsTo || []),
        JSON.stringify(a.certification || {}),
        a.summary || "",
        a.validationPolicyVersion || "fore-epub-accessibility-v1",
        a.validationStatus || "unknown",
        JSON.stringify(a.validationReport || {}),
        JSON.stringify(a.publisherDeclaration || {}),
        at,
      )
      .run();
  }
  if (f) {
    await db
      .prepare(
        `INSERT INTO edition_format_profiles(edition_id,source_asset_version_id,epub_version,package_version,navigation_type,rendition_layout,page_progression_direction,writing_mode,rtl,vertical_writing,complex_css,embedded_fonts,svg,mathml,complex_tables,footnotes,endnotes,dictionary_content,media_overlays,oversized_images,accessibility_navigation,compatibility_class,reader_support,features_json,warnings_json,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(edition_id) DO UPDATE SET source_asset_version_id=excluded.source_asset_version_id,epub_version=excluded.epub_version,package_version=excluded.package_version,navigation_type=excluded.navigation_type,rendition_layout=excluded.rendition_layout,page_progression_direction=excluded.page_progression_direction,writing_mode=excluded.writing_mode,rtl=excluded.rtl,vertical_writing=excluded.vertical_writing,complex_css=excluded.complex_css,embedded_fonts=excluded.embedded_fonts,svg=excluded.svg,mathml=excluded.mathml,complex_tables=excluded.complex_tables,footnotes=excluded.footnotes,endnotes=excluded.endnotes,dictionary_content=excluded.dictionary_content,media_overlays=excluded.media_overlays,oversized_images=excluded.oversized_images,accessibility_navigation=excluded.accessibility_navigation,compatibility_class=excluded.compatibility_class,reader_support=excluded.reader_support,features_json=excluded.features_json,warnings_json=excluded.warnings_json,updated_at=excluded.updated_at`,
      )
      .bind(
        manifest.catalogEditionId,
        manifest.manuscriptCatalogAssetVersionId || null,
        f.epubVersion || "",
        f.packageVersion || "",
        f.navigationType || "unknown",
        f.renditionLayout || "reflowable",
        f.pageProgressionDirection || "default",
        f.writingMode || "horizontal-tb",
        f.rtl ? 1 : 0,
        f.verticalWriting ? 1 : 0,
        f.complexCss ? 1 : 0,
        f.embeddedFonts ? 1 : 0,
        f.svg ? 1 : 0,
        f.mathml ? 1 : 0,
        f.complexTables ? 1 : 0,
        f.footnotes ? 1 : 0,
        f.endnotes ? 1 : 0,
        f.dictionaryContent ? 1 : 0,
        f.mediaOverlays ? 1 : 0,
        f.oversizedImages ? 1 : 0,
        f.accessibilityNavigation ? 1 : 0,
        f.compatibilityClass || "unknown",
        f.readerSupport || "supported_with_limits",
        JSON.stringify(f.features || {}),
        JSON.stringify(f.warnings || []),
        at,
      )
      .run();
    await db
      .prepare("UPDATE editions SET layout=?,epub_version=?,updated_at=? WHERE id=?")
      .bind(
        f.renditionLayout === "pre-paginated" ? "fixed" : "reflowable",
        f.epubVersion || null,
        at,
        manifest.catalogEditionId,
      )
      .run();
  }
}


async function activatePublicationCommercialTerms(
  db: PublishingDB,
  currentManifest: any,
  previousManifest: any | null,
  at: string,
) {
  const statements: any[] = [];
  const prior = previousManifest || {};
  // Publication approval can precede release by months. Revalidate the exact
  // immutable B2B contract version at the moment commercial terms go live so
  // a scheduled title cannot activate after its distribution authority ended.
  if (currentManifest.rightsContractVersionId) {
    const contract = await db
      .prepare(
        `SELECT rcv.id,rcv.status,rcv.effective_from,rcv.effective_to,rc.id contract_id,rc.status contract_status,rc.effective_from contract_effective_from,rc.effective_to contract_effective_to
      FROM rights_contract_versions rcv JOIN rights_contracts rc ON rc.id=rcv.contract_id WHERE rcv.id=? AND rc.id=?`,
      )
      .bind(currentManifest.rightsContractVersionId, currentManifest.rightsContractId)
      .first<any>();
    const effective =
      contract &&
      String(contract.status) === "active" &&
      String(contract.contract_status) === "active" &&
      String(contract.effective_from) <= at &&
      (!contract.effective_to || String(contract.effective_to) > at) &&
      (!contract.contract_effective_from || String(contract.contract_effective_from) <= at) &&
      (!contract.contract_effective_to || String(contract.contract_effective_to) > at);
    if (!effective)
      throw new ApiError(
        409,
        "This publication's approved distribution contract version is no longer active/effective. Cove will not activate the scheduled commercial release until a new approved submission references current contract authority.",
      );
    if (
      currentManifest.publishingAccountId &&
      !currentManifest.rightsContractManagedByPublication
    ) {
      const assignment = await db
        .prepare(
          `SELECT 1 ok FROM publisher_contract_assignments WHERE account_id=? AND contract_id=? AND status='active' AND (starts_at IS NULL OR starts_at<=?) AND (ends_at IS NULL OR ends_at>?)`,
        )
        .bind(currentManifest.publishingAccountId, currentManifest.rightsContractId, at, at)
        .first<any>();
      if (!assignment)
        throw new ApiError(
          409,
          "This publisher is no longer assigned to the distribution contract referenced by the scheduled release.",
        );
    }
  }
  const ids = (value: any) => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);
  let activatingIds = ids(currentManifest.rightsGrantIds),
    previousIds = ids(prior.rightsGrantIds);
  // Compatibility for publication versions created before grant ids were frozen into the manifest.
  if (
    !activatingIds.length &&
    currentManifest.rightsContractManagedByPublication &&
    currentManifest.rightsContractId
  )
    activatingIds = (
      await db
        .prepare("SELECT id FROM rights_grants WHERE contract_id=?")
        .bind(currentManifest.rightsContractId)
        .all<any>()
    ).results.map((r: any) => String(r.id));
  if (!previousIds.length && prior.rightsContractManagedByPublication && prior.rightsContractId)
    previousIds = (
      await db
        .prepare("SELECT id FROM rights_grants WHERE contract_id=?")
        .bind(prior.rightsContractId)
        .all<any>()
    ).results.map((r: any) => String(r.id));
  if (activatingIds.length) {
    const conflicts = await detectRightsConflicts(db as any),
      activating = new Set(activatingIds),
      replaced = new Set(previousIds);
    const blocking = conflicts.find((conflict: any) => {
      if (conflict.severity !== "error") return false;
      const a = String(conflict.grantAId),
        b = String(conflict.grantBId);
      if (!activating.has(a) && !activating.has(b)) return false;
      const counterpart = activating.has(a) ? b : a;
      return !activating.has(counterpart) && !replaced.has(counterpart);
    });
    if (blocking)
      throw new ApiError(
        409,
        `Rights conflict at activation: ${blocking.message} Conflicting grant ${activating.has(String(blocking.grantAId)) ? blocking.grantBId : blocking.grantAId}.`,
      );
  }
  if (prior.offerId && prior.offerId !== currentManifest.offerId)
    statements.push(
      db.prepare("UPDATE offers SET active=0,updated_at=? WHERE id=?").bind(at, prior.offerId),
    );
  if (prior.royaltyContractId && prior.royaltyContractId !== currentManifest.royaltyContractId)
    statements.push(
      db
        .prepare("UPDATE finance_royalty_contracts SET status='retired',updated_at=? WHERE id=?")
        .bind(at, prior.royaltyContractId),
    );
  const retiringIds = previousIds.filter((grantId) => !activatingIds.includes(grantId));
  if (retiringIds.length) {
    const placeholders = retiringIds.map(() => "?").join(",");
    statements.push(
      db
        .prepare(
          `UPDATE rights_grants SET status='revoked',updated_at=? WHERE id IN (${placeholders}) AND status IN ('draft','active','suspended')`,
        )
        .bind(at, ...retiringIds),
    );
  }
  if (
    prior.rightsContractManagedByPublication &&
    prior.rightsContractId &&
    prior.rightsContractId !== currentManifest.rightsContractId
  )
    statements.push(
      db
        .prepare("UPDATE rights_contracts SET status='terminated',updated_at=? WHERE id=?")
        .bind(at, prior.rightsContractId),
    );
  // A scheduled release or an old rollback manifest must NEVER turn a
  // suspended/terminated contract, revoked grant, or retired royalty agreement
  // back into a positive authority. Those states require fresh independent
  // reapproval and new authority evidence, not a stale publication replay.
  // Conditional SQL below is evaluated again in D1's batch transaction,
  // not only during this function's earlier preflight reads.
  if (currentManifest.rightsContractManagedByPublication && currentManifest.rightsContractId)
    statements.push(
      db
        .prepare(
          "UPDATE rights_contracts SET status='active',updated_at=? WHERE id=? AND status IN ('draft','active')",
        )
        .bind(at, currentManifest.rightsContractId),
    );
  if (activatingIds.length) {
    const placeholders = activatingIds.map(() => "?").join(",");
    statements.push(
      db
        .prepare(
          `UPDATE rights_grants SET status='active',updated_at=? WHERE id IN (${placeholders}) AND status IN ('draft','active')`,
        )
        .bind(at, ...activatingIds),
    );
  }
  if (currentManifest.royaltyContractId)
    statements.push(
      db
        .prepare(
          "UPDATE finance_royalty_contracts SET status='active',updated_at=? WHERE id=? AND status IN ('draft','active')",
        )
        .bind(at, currentManifest.royaltyContractId),
    );
  if (currentManifest.offerId) {
    // Every scheduled attempt recomputes retail visibility atomically. An
    // already-active offer must be DEACTIVATED if a grant was subsequently
    // revoked; simply issuing a conditional active=1 UPDATE would leave the
    // stale active=1 row untouched and mistakenly succeed on the follow-up read.
    // Any other grant is never a substitute for this frozen legal manifest.
    if (!activatingIds.length)
      throw new ApiError(409, "A retail offer requires a frozen approved rights-grant manifest.");
    const grantPlaceholders = activatingIds.map(() => "?").join(",");
    const contractId = currentManifest.rightsContractId || null;
    const contractVersionId = currentManifest.rightsContractVersionId || null;
    statements.push(
      db
        .prepare(
          `UPDATE offers SET active=CASE WHEN EXISTS (
             SELECT 1 FROM products p
             JOIN rights_grants g ON g.edition_id=p.edition_id
             LEFT JOIN rights_contracts rc ON rc.id=g.contract_id
             WHERE p.id=offers.product_id
               AND g.id IN (${grantPlaceholders})
               AND g.status='active' AND g.decision='allow'
               AND g.sales_channel='retail'
               AND (? IS NULL OR g.contract_id=?)
               AND (? IS NULL OR g.contract_version_id=?)
               AND (g.contract_id IS NULL OR rc.status='active')
               AND (g.contract_version_id IS NULL OR EXISTS (
                 SELECT 1 FROM rights_contract_versions rcv
                 WHERE rcv.id=g.contract_version_id
                   AND rcv.contract_id=g.contract_id
                   AND rcv.status='active'
                   AND rcv.effective_from<=?
                   AND (rcv.effective_to IS NULL OR rcv.effective_to>?)
               ))
           ) THEN 1 ELSE 0 END,updated_at=? WHERE id=?`,
        )
        .bind(
          ...activatingIds,
          contractId,
          contractId,
          contractVersionId,
          contractVersionId,
          at,
          at,
          at,
          currentManifest.offerId,
        ),
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO product_pricing_assignments(product_id,policy_id,base_offer_id,preorder_guarantee,publisher_floor_minor,updated_at) VALUES(?,'pricing_default',?,1,NULL,?) ON CONFLICT(product_id) DO UPDATE SET base_offer_id=excluded.base_offer_id,updated_at=excluded.updated_at",
        )
        .bind(currentManifest.productId, currentManifest.offerId, at),
    );
  }
  if (statements.length) await db.batch(statements);
  if (currentManifest.offerId) {
    // A revoked/suspended legal scope may have changed between preflight and
    // this D1 transaction. Do not report publication activation or expose a
    // product when the conditional offer activation was denied.
    const offer = await db
      .prepare("SELECT active FROM offers WHERE id=? AND product_id=?")
      .bind(currentManifest.offerId, currentManifest.productId)
      .first<{ active: number }>();
    if (Number(offer?.active || 0) !== 1)
      throw new ApiError(
        409,
        "Commercial offer activation is blocked until current rights are independently reverified.",
      );
  }
  await syncCatalogAccessibility(db, currentManifest, at);
}

async function activatePublicationVersionOwned(
  db: PublishingDB,
  publicationVersionId: string,
  actorUserId: string | null,
  triggerType: "schedule" | "rollback" | "staff",
) {
  const v = await db
    .prepare(
      `SELECT pv.*,l.publishing_edition_id,l.state,l.current_publication_version_id,l.owner_update_policy FROM publishing_publication_versions pv JOIN publishing_release_lifecycles l ON l.id=pv.lifecycle_id WHERE pv.id=?`,
    )
    .bind(publicationVersionId)
    .first<any>();
  if (!v) throw new ApiError(404, "Publication version not found.");
  if (["suppressed", "takedown", "retired"].includes(String(v.state)))
    throw new ApiError(
      409,
      "An enforced or retired release cannot activate another publication version until staff restores it.",
    );
  const m = safeJson<any>(v.manifest_json, {}),
    meta = m.metadata || {},
    at = publishingNow(),
    previousServing =
      v.current_publication_version_id === publicationVersionId
        ? null
        : await publicationVersionManifest(db, v.current_publication_version_id);
  if (!m.workId || !m.catalogEditionId || !m.productId)
    throw new ApiError(409, "Publication version manifest is incomplete.");
  await db
    .prepare(
      "UPDATE works SET title=?,subtitle=?,description=?,original_language=COALESCE(?,original_language),updated_at=? WHERE id=?",
    )
    .bind(
      meta.title || "",
      meta.subtitle || "",
      meta.description || "",
      meta.language || null,
      at,
      m.workId,
    )
    .run();
  await db
    .prepare(
      "UPDATE editions SET publisher_id=COALESCE(?,publisher_id),imprint_id=?,title=?,subtitle=?,description=?,edition_number=?,language=?,release_date=?,preorder_date=?,isbn13=?,publisher_identifier=?,drm_status=?,downloadable=?,subscription_eligible=?,library_eligible=?,release_status='available',publisher_description=?,updated_at=? WHERE id=?",
    )
    .bind(
      m.publisherId || null,
      m.imprintId || null,
      meta.title || "",
      meta.subtitle || "",
      meta.description || "",
      meta.editionLabel || "",
      meta.language || "en",
      meta.releaseDate || null,
      meta.preorderDate || null,
      meta.isbn13 || null,
      meta.publisherIdentifier || "",
      meta.drmRequirement || "none",
      Number(meta.downloadable ?? 1),
      Number(meta.subscriptionPermitted || 0),
      Number(meta.libraryPermitted || 0),
      meta.description || "",
      at,
      m.catalogEditionId,
    )
    .run();
  await db
    .prepare("DELETE FROM edition_languages WHERE edition_id=? AND kind='content'")
    .bind(m.catalogEditionId)
    .run();
  await db
    .prepare("INSERT INTO edition_languages(edition_id,language_code,kind) VALUES(?,?,'content')")
    .bind(m.catalogEditionId, String(meta.language || "en").toLowerCase())
    .run();
  await db
    .prepare("DELETE FROM edition_contributors WHERE edition_id=?")
    .bind(m.catalogEditionId)
    .run();
  for (const c of m.contributorLinks || [])
    await db
      .prepare(
        "INSERT INTO edition_contributors(edition_id,contributor_id,role,position) VALUES(?,?,?,?)",
      )
      .bind(m.catalogEditionId, c.contributorId, c.role, Number(c.position || 0))
      .run();
  await db
    .prepare("DELETE FROM series_memberships WHERE edition_id=?")
    .bind(m.catalogEditionId)
    .run();
  if (m.seriesLink)
    await db
      .prepare(
        "INSERT INTO series_memberships(series_id,edition_id,position,label,relationship,reading_order,display_order) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        m.seriesLink.seriesId,
        m.catalogEditionId,
        m.seriesLink.position ?? null,
        m.seriesLink.label || "",
        m.seriesLink.relationship || "main",
        m.seriesLink.readingOrder ?? null,
        Number(m.seriesLink.displayOrder || 0),
      )
      .run();
  await db
    .prepare("DELETE FROM edition_categories WHERE edition_id=?")
    .bind(m.catalogEditionId)
    .run();
  for (const c of m.categoryLinks || [])
    await db
      .prepare("INSERT INTO edition_categories(edition_id,category_id,position) VALUES(?,?,?)")
      .bind(m.catalogEditionId, c.categoryId, Number(c.position || 0))
      .run();
  await db
    .prepare("DELETE FROM edition_keywords WHERE edition_id=?")
    .bind(m.catalogEditionId)
    .run();
  for (const k of m.keywordLinks || [])
    await db
      .prepare("INSERT INTO edition_keywords(edition_id,keyword_id) VALUES(?,?)")
      .bind(m.catalogEditionId, k.keywordId)
      .run();
  for (const a of m.catalogAssets || [])
    await db
      .prepare(
        "UPDATE digital_assets SET current_version_id=?,drm_status=?,downloadable=?,updated_at=? WHERE id=?",
      )
      .bind(
        a.catalogAssetVersionId,
        meta.drmRequirement || "none",
        Number(meta.downloadable ?? 1),
        at,
        a.digitalAssetId,
      )
      .run();
  await activatePublicationCommercialTerms(db, m, previousServing?.manifest || null, at);
  await db
    .prepare("UPDATE products SET storefront_status='active',updated_at=? WHERE id=?")
    .bind(at, m.productId)
    .run();
  const nextState =
    triggerType === "rollback" ? "updated" : Number(v.version_number) > 1 ? "updated" : "live";
  await db
    .prepare(
      "UPDATE publishing_release_lifecycles SET state=?,current_publication_version_id=?,pending_publication_version_id=NULL,state_reason=?,live_at=COALESCE(live_at,?),updated_at=? WHERE id=?",
    )
    .bind(
      nextState,
      publicationVersionId,
      triggerType === "rollback" ? "rollback_activated" : "scheduled_version_activated",
      at,
      at,
      v.lifecycle_id,
    )
    .run();
  await db
    .prepare(
      "INSERT INTO publishing_lifecycle_events(id,lifecycle_id,from_state,to_state,trigger_type,actor_user_id,reason_code,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      publishingId("lifeevt"),
      v.lifecycle_id,
      v.state,
      nextState,
      triggerType,
      actorUserId,
      triggerType === "rollback" ? "rollback" : "activation",
      JSON.stringify({
        publicationVersionId,
        versionNumber: v.version_number,
        previousCurrentVersionId: v.current_publication_version_id,
      }),
      at,
    )
    .run();
  await recordPublicationActivation(db, {
    lifecycleId: v.lifecycle_id,
    publicationVersionId,
    fromPublicationVersionId: v.current_publication_version_id || null,
    activationType:
      triggerType === "rollback" ? "rollback" : triggerType === "schedule" ? "schedule" : "staff",
    actorUserId,
    reasonCode: triggerType === "rollback" ? "rollback_activated" : "publication_version_activated",
    metadata: { versionNumber: Number(v.version_number), fromState: v.state, toState: nextState },
    at,
  });
  return { publicationVersionId, state: nextState, versionNumber: Number(v.version_number) };
}

async function openPublicationPreorderOwned(db: PublishingDB, publicationVersionId: string) {
  const row = await db
    .prepare(
      "SELECT l.*,pv.id version_id,pv.manifest_json,pv.version_number FROM publishing_release_lifecycles l JOIN publishing_publication_versions pv ON pv.lifecycle_id=l.id AND pv.id=l.current_publication_version_id WHERE pv.id=?",
    )
    .bind(publicationVersionId)
    .first<{
      id: string;
      state: string;
      pending_publication_version_id: string | null;
      version_id: string;
      manifest_json: string;
      version_number: number;
    }>();
  if (!row || row.state !== "scheduled" || row.pending_publication_version_id)
    throw new ApiError(
      409,
      "This publication is no longer scheduled for its initial preorder window.",
    );
  const m = safeJson<any>(row.manifest_json, {}),
    meta = m.metadata || {},
    releaseMs = Date.parse(String(meta.releaseDate || "")),
    preorderMs = Date.parse(String(meta.preorderDate || ""));
  if (
    !m.productId ||
    !m.catalogEditionId ||
    !Number.isFinite(releaseMs) ||
    releaseMs <= Date.now() ||
    !Number.isFinite(preorderMs) ||
    preorderMs > Date.now()
  )
    throw new ApiError(409, "The publication preorder window is not open.");
  const at = publishingNow();
  await activatePublicationCommercialTerms(db, m, null, at);
  await db
    .prepare(
      "UPDATE publishing_release_lifecycles SET state='preorder',preorder_at=COALESCE(preorder_at,?),state_reason='preorder_window_open',updated_at=? WHERE id=?",
    )
    .bind(at, at, row.id)
    .run();
  if (m.productId)
    await db
      .prepare("UPDATE products SET storefront_status='active',updated_at=? WHERE id=?")
      .bind(at, m.productId)
      .run();
  if (m.catalogEditionId)
    await db
      .prepare("UPDATE editions SET release_status='preorder',updated_at=? WHERE id=?")
      .bind(at, m.catalogEditionId)
      .run();
  if (m.productId)
    try {
      await privatePreorder.ensurePreorderReleasePlan(db as any, String(m.productId), null);
    } catch (e) {
      console.error("Unable to activate preorder operations plan", e);
    }
  await db
    .prepare(
      "INSERT INTO publishing_lifecycle_events(id,lifecycle_id,from_state,to_state,trigger_type,reason_code,metadata_json,created_at) VALUES(?,?,?,'preorder','schedule','preorder_opened',?,?)",
    )
    .bind(
      publishingId("lifeevt"),
      row.id,
      row.state,
      JSON.stringify({ publicationVersionId: row.version_id }),
      at,
    )
    .run();
  await recordPublicationActivation(db, {
    lifecycleId: row.id,
    publicationVersionId: row.version_id,
    fromPublicationVersionId: null,
    activationType: "schedule",
    reasonCode: "preorder_opened",
    metadata: { versionNumber: Number(row.version_number), visibility: "preorder" },
    at,
  });
  return {
    publicationVersionId: row.version_id,
    state: "preorder",
    versionNumber: Number(row.version_number),
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any -- Private refund posting mirrors existing production D1 transaction. */
type RefundRecord={id:string;order_id:string;amount_minor:number;gift_card_amount_minor:number;
  store_credit_amount_minor:number;stripe_amount_minor:number;currency:string;succeeded_at:string|null};
type OrderRecord={id:string;user_id:string;currency:string;total_minor:number;refunded_minor:number;
  tax_minor:number;tax_inclusive_minor:number;status:string};
async function postRefundAccountingPrivate(
  db:CatalogDB,refundId:string,at:string,ownerEnrolled:boolean
) {
  const refund=await db.prepare("SELECT * FROM commerce_refunds WHERE id=?")
    .bind(refundId).first<RefundRecord>();
  if(!refund)throw new ApiError(404,"Refund intent not found.");
  const order=await db.prepare("SELECT * FROM commerce_orders WHERE id=?")
    .bind(refund.order_id).first<OrderRecord>();
  if(!order)throw new ApiError(404,"Refund order not found.");
  if(refund.succeeded_at)return {refund,order,applied:false};
  const amount=Number(refund.amount_minor),gift=Number(refund.gift_card_amount_minor||0),
    store=Number(refund.store_credit_amount_minor||0),stripe=Number(refund.stripe_amount_minor||0);
  const total=Number(order.total_minor),previous=Number(order.refunded_minor||0),
    totalTax=Number(order.tax_minor||0)+Number(order.tax_inclusive_minor||0);
  if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(previous)||previous<0||
     previous+amount>total||!Number.isSafeInteger(totalTax)||totalTax<0||totalTax>total||
     !Number.isSafeInteger(amount)||amount<=0||
     [gift,store,stripe].some(n=>!Number.isSafeInteger(n)||n<0)||
     gift+store+stripe!==amount||refund.currency!==order.currency)
    throw new ApiError(409,"Refund tender accounting is invalid.");
  const statements:Parameters<CatalogDB["batch"]>[0]=[];
  const pending="EXISTS(SELECT 1 FROM commerce_refunds r WHERE r.id=? AND r.succeeded_at IS NULL)";
  const full="EXISTS(SELECT 1 FROM commerce_orders o WHERE o.id=? AND o.refunded_minor>=o.total_minor)";
  if(gift){
    const reservation=await db.prepare("SELECT source_key FROM commerce_balance_reservations WHERE order_id=? AND source_type='gift_card' AND status='consumed' LIMIT 1")
      .bind(order.id).first<{source_key:string}>();
    if(!reservation?.source_key||!await db.prepare("SELECT 1 ok FROM commerce_gift_cards WHERE code_hash=?")
      .bind(reservation.source_key).first())
      throw new ApiError(500,"The original gift-card tender could not be restored.");
    statements.push(db.prepare("UPDATE commerce_gift_cards SET balance_minor=balance_minor+?,status=CASE WHEN status='exhausted' AND (expires_at IS NULL OR expires_at>?) THEN 'active' ELSE status END,updated_at=? WHERE code_hash=? AND "+pending)
      .bind(gift,at,at,reservation.source_key,refundId));
    statements.push(db.prepare("INSERT INTO commerce_gift_card_ledger(id,code_hash,order_id,entry_type,amount_minor,balance_after_minor,created_at) SELECT ?,code_hash,?,'refund',?,balance_minor,? FROM commerce_gift_cards WHERE code_hash=? AND "+pending)
      .bind("gift_refund:"+refundId,order.id,gift,at,reservation.source_key,refundId));
  }
  if(store)statements.push(db.prepare("INSERT INTO commerce_store_credit_ledger(id,user_id,order_id,entry_type,amount_minor,currency,reference,created_at) SELECT ?,?,?,'refund',?,?,?,? WHERE "+pending)
    .bind("credit_refund:"+refundId,order.user_id,order.id,store,order.currency,"refund:"+refundId,at,refundId));
  // Derive tax allocation from transaction-current order totals, rather than
  // two callers' stale preflight reads. Successive partial refunds sum to
  // the same final rounded tax as one full refund.
  const tax="MAX(0,ROUND((COALESCE(o.tax_minor,0)+COALESCE(o.tax_inclusive_minor,0))*MIN(o.total_minor,o.refunded_minor+r.amount_minor)*1.0/MAX(1,o.total_minor))-ROUND((COALESCE(o.tax_minor,0)+COALESCE(o.tax_inclusive_minor,0))*o.refunded_minor*1.0/MAX(1,o.total_minor)))";
  for(const [type,account,expression] of [
    ["refund","sales_returns","r.amount_minor-("+tax+")"],
    ["tax_refund","tax_payable",tax],
    ["refund_tender","stripe_receivable","-r.stripe_amount_minor"],
    ["refund_tender","gift_card_liability","-r.gift_card_amount_minor"],
    ["refund_tender","store_credit_liability","-r.store_credit_amount_minor"],
  ])statements.push(db.prepare("INSERT INTO commerce_ledger_entries(id,order_id,refund_id,user_id,entry_type,account_code,amount_minor,currency,external_reference,metadata_json,created_at) SELECT ?,o.id,r.id,o.user_id,?,?,"+expression+",o.currency,r.id,?,? FROM commerce_refunds r JOIN commerce_orders o ON o.id=r.order_id WHERE r.id=? AND r.succeeded_at IS NULL AND ("+expression+")<>0")
    .bind("led_refund:"+refundId+":"+account,type,account,JSON.stringify({refundId}),at,refundId));
  statements.push(db.prepare("UPDATE commerce_orders SET refunded_minor=refunded_minor+?,status=CASE WHEN status='chargeback_lost' THEN status WHEN refunded_minor+?>=total_minor THEN 'refunded' ELSE 'partially_refunded' END,updated_at=? WHERE id=? AND "+pending)
    .bind(amount,amount,at,order.id,refundId));
  if(!ownerEnrolled)statements.push(db.prepare("UPDATE entitlements SET status='revoked',updated_at=? WHERE user_id=? AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?) AND entitlement_type='purchase' AND "+pending+" AND "+full)
    .bind(at,order.user_id,order.id,refundId,order.id));
  statements.push(db.prepare("UPDATE commerce_order_items SET entitlement_status='revoked' WHERE order_id=? AND "+pending+" AND "+full)
    .bind(order.id,refundId,order.id));
  statements.push(db.prepare("UPDATE preorders SET status='refunded',updated_at=? WHERE order_id=? AND status NOT IN ('released','refunded') AND "+pending+" AND "+full)
    .bind(at,order.id,refundId,order.id));
  statements.push(db.prepare("UPDATE commerce_promo_codes SET redemptions=MAX(0,redemptions-1),updated_at=? WHERE code_hash IN (SELECT code_hash FROM commerce_promo_redemptions WHERE order_id=? AND status='applied') AND "+pending+" AND "+full)
    .bind(at,order.id,refundId,order.id));
  statements.push(db.prepare("UPDATE commerce_promo_redemptions SET status='refunded',updated_at=? WHERE order_id=? AND status='applied' AND "+pending+" AND "+full)
    .bind(at,order.id,refundId,order.id));
  statements.push(db.prepare("UPDATE commerce_refunds SET status='succeeded',succeeded_at=?,updated_at=? WHERE id=? AND succeeded_at IS NULL")
    .bind(at,at,refundId));
  const results=await db.batch(statements) as Array<{meta?:{changes?:number}}>;
  const updated=await db.prepare("SELECT * FROM commerce_orders WHERE id=?").bind(order.id)
    .first<OrderRecord>();
  return {refund,order:updated||order,applied:Number(results.at(-1)?.meta?.changes||0)>0};
}

/* eslint-enable @typescript-eslint/no-explicit-any */
/** Private SQL executor: only CoveLegalAuthority may call these methods. */
const cancellableOrderId=/^[a-zA-Z0-9_-]{8,160}$/;
type CancellableOrder={id:string;user_id:string;status:string;currency:string;
  stripe_due_minor:number;stripe_payment_intent_id:string|null;stripe_customer_id:string|null};
export async function executeOwnerUnpaidCancellation(env:LegalAuthorityEnv,raw:unknown){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("owner_cancellation_payload_invalid");
  const q=raw as Record<string,unknown>;
  if(Object.keys(q).sort().join(",")!=="orderId,source,userId"||
     typeof q.orderId!=="string"||!cancellableOrderId.test(q.orderId)||
     typeof q.userId!=="string"||!ownerUserIdPattern.test(q.userId)||
     !["customer","reconciliation"].includes(String(q.source)))
    throw Error("owner_cancellation_scope_invalid");
  const db=env.PRIMARY_DB;
  const order=await db.prepare(
    "SELECT id,user_id,status,currency,stripe_due_minor,stripe_payment_intent_id,stripe_customer_id FROM commerce_orders WHERE id=? AND user_id=?"
  ).bind(q.orderId,q.userId).first<CancellableOrder>();
  if(!order||order.id!==q.orderId||order.user_id!==q.userId||
     !["pending_payment","payment_failed","authorized","processing","canceled"].includes(order.status)||
     typeof order.currency!=="string"||!/^[A-Z]{3}$/.test(order.currency)||
     !Number.isSafeInteger(order.stripe_due_minor)||order.stripe_due_minor<0)
    throw Error("owner_cancellation_not_unpaid");
  if(order.stripe_payment_intent_id){
    const live=env.STRIPE_LIVEMODE==="true",key=env.STRIPE_SECRET_KEY||"";
    if(!(live?/^(sk|rk)_live_/:/^(sk|rk|rkcs)_test_/).test(key)||
       !/^pi_[A-Za-z0-9_-]{4,150}$/.test(order.stripe_payment_intent_id))
      throw Error("owner_cancellation_provider_unavailable");
    const response=await fetch("https://api.stripe.com/v1/payment_intents/"+
      encodeURIComponent(order.stripe_payment_intent_id),{
        method:"GET",headers:{authorization:"Bearer "+key},
        redirect:"manual",signal:AbortSignal.timeout(15000)
      });
    if(response.status!==200)throw Error("owner_cancellation_provider_unverified");
    const payload=await response.text();
    if(payload.length>131072)throw Error("owner_cancellation_provider_response_large");
    let pi:Record<string,unknown>;
    try{pi=JSON.parse(payload)}catch{throw Error("owner_cancellation_provider_invalid")}
    const meta=pi?.metadata&&typeof pi.metadata==="object"&&!Array.isArray(pi.metadata)?
      pi.metadata as Record<string,unknown>:null;
    if(pi?.object!=="payment_intent"||pi.id!==order.stripe_payment_intent_id||
       pi.status!=="canceled"||pi.livemode!==live||
       !Number.isSafeInteger(pi.amount)||pi.amount!==order.stripe_due_minor||
       typeof pi.currency!=="string"||pi.currency.toUpperCase()!==order.currency||
       !meta||meta.fore_order_id!==order.id||
       (order.stripe_customer_id!==null&&pi.customer!==order.stripe_customer_id))
      throw Error("owner_cancellation_provider_not_canceled");
  }
  const at=new Date().toISOString();
  const stmts=[
    db.prepare(
      "UPDATE commerce_orders SET status='canceled',canceled_at=COALESCE(canceled_at,?),updated_at=? WHERE id=? AND user_id=? AND status IN ('pending_payment','payment_failed','authorized','processing')"
    ).bind(at,at,order.id,order.user_id),
    db.prepare(
      "UPDATE commerce_balance_reservations SET status='released',updated_at=? WHERE order_id=? AND status='reserved' AND EXISTS(SELECT 1 FROM commerce_orders WHERE id=? AND user_id=? AND status='canceled')"
    ).bind(at,order.id,order.id,order.user_id),
    db.prepare(
      "UPDATE commerce_promo_redemptions SET status='released',updated_at=? WHERE order_id=? AND status='reserved' AND EXISTS(SELECT 1 FROM commerce_orders WHERE id=? AND user_id=? AND status='canceled')"
    ).bind(at,order.id,order.id,order.user_id)
  ];
  await db.batch(stmts);
  const confirmed=await db.prepare(
    "SELECT status FROM commerce_orders WHERE id=? AND user_id=?"
  ).bind(order.id,order.user_id).first<{status:string}>();
  if(confirmed?.status!=="canceled")
    throw Error("owner_cancellation_canonical_confirmation_failed");
  const still=await db.prepare(
    "SELECT (SELECT COUNT(*) FROM commerce_balance_reservations WHERE order_id=? AND status='reserved')+(SELECT COUNT(*) FROM commerce_promo_redemptions WHERE order_id=? AND status='reserved') remaining"
  ).bind(order.id,order.id).first<{remaining:number}>();
  if(still?.remaining!==0)throw Error("owner_cancellation_reserved_funds_unreconciled");
  return {schema:"cove.owner-unpaid-cancellation.v1",orderId:order.id,userId:order.user_id,
    canceled:true,providerVerified:!!order.stripe_payment_intent_id,tenderReleased:true};
}

/** This is a diagnostic record, not a payment or entitlement authority.
 * Fixed schema + replay collision detection prevent an adapter from issuing
 * arbitrary SQL or silently changing a completed reconciliation report. */
export async function recordOwnerReconciliationRun(db:CatalogDB,raw:unknown){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("owner_reconcile_report_invalid");
  const q=raw as Record<string,unknown>;
  if(Object.keys(q).sort().join(",")!=="checked,details,finishedAt,mismatches,repaired,runId,startedAt"||
     typeof q.runId!=="string"||!/^recon_[0-9a-f-]{36}$/.test(q.runId)||
     ![q.checked,q.mismatches,q.repaired].every(x=>Number.isSafeInteger(x)&&Number(x)>=0&&Number(x)<=500)||
     typeof q.startedAt!=="string"||typeof q.finishedAt!=="string"||
     !Number.isFinite(Date.parse(q.startedAt))||!Number.isFinite(Date.parse(q.finishedAt))||
     Date.parse(q.finishedAt)<Date.parse(q.startedAt)||
     !Array.isArray(q.details)||q.details.length>100||
     !q.details.every(x=>x&&typeof x==="object"&&!Array.isArray(x)&&
       Object.keys(x).every(k=>["orderId","action","error","foreStatus","stripeStatus"].includes(k))&&
       Object.values(x).every(v=>typeof v==="string"&&v.length<=200)))
    throw Error("owner_reconcile_report_scope_invalid");
  const json=JSON.stringify(q.details),at=q.finishedAt as string;
  if(json.length>12000)throw Error("owner_reconcile_report_oversize");
  await db.prepare(
    "INSERT INTO commerce_reconciliation_runs(id,started_at,finished_at,status,checked_orders,mismatches,repaired,details_json) VALUES(?,?,?,'complete',?,?,?,?) ON CONFLICT(id) DO NOTHING"
  ).bind(q.runId,q.startedAt,at,q.checked,q.mismatches,q.repaired,json).run();
  const saved=await db.prepare(
    "SELECT started_at,finished_at,status,checked_orders,mismatches,repaired,details_json FROM commerce_reconciliation_runs WHERE id=?"
  ).bind(q.runId).first<{started_at:string;finished_at:string;status:string;checked_orders:number;
    mismatches:number;repaired:number;details_json:string}>();
  if(!saved||saved.started_at!==q.startedAt||saved.finished_at!==at||
     saved.status!=="complete"||saved.checked_orders!==q.checked||
     saved.mismatches!==q.mismatches||saved.repaired!==q.repaired||
     saved.details_json!==json)throw Error("owner_reconcile_report_replay_collision");
  return {schema:"cove.owner-reconciliation-report.v1",runId:q.runId,
    recorded:true,checked:q.checked,mismatches:q.mismatches,repaired:q.repaired};
}


/** These monetary staff writers are executable ONLY within the private DO.
 * The caller's commerce.manage result is NOT accepted as owner authority:
 * independently check canonical active staff principal, SSO and MFA. */
const ownerMonetaryAdminCommand=z.object({
  action:z.enum(["promo","gift-card","store-credit"]),
  operationId:z.string().min(16).max(150).regex(/^[A-Za-z0-9_.:-]+$/),
  actor:z.object({userId:z.string().min(3).max(180),
    authProvider:z.string().max(120),authSubject:z.string().max(240),
    aal:z.enum(["aal1","aal2"])}).strict(),
  payload:z.record(z.string(),z.unknown())
}).strict();
const ownerPromo=z.object({
  code:z.string().min(3).max(80),
  kind:z.enum(["percent","amount"]),value:z.number().int().positive(),
  currency:z.string().regex(/^[A-Za-z]{3}$/).nullable().optional(),
  minimumSubtotalMinor:z.number().int().min(0).default(0),
  maxRedemptions:z.number().int().positive().nullable().optional(),
  maxPerUser:z.number().int().positive().default(1),
  startsAt:z.string().datetime().nullable().optional(),
  endsAt:z.string().datetime().nullable().optional(),
  active:z.boolean().default(true)
});
const ownerGift=z.object({currency:z.string().regex(/^[A-Za-z]{3}$/).default("USD"),
  amountMinor:z.number().int().positive().max(1_000_000_000_000),
  expiresAt:z.string().datetime().nullable().optional()});
const ownerCredit=z.object({userId:z.string().min(1).max(180),
  currency:z.string().regex(/^[A-Za-z]{3}$/).default("USD"),
  amountMinor:z.number().int().refine(v=>v!==0&&Math.abs(v)<=1_000_000_000_000),
  reference:z.string().max(300).default("operator adjustment")});
const ownerHex=(b:ArrayBuffer)=>[...new Uint8Array(b)]
  .map(x=>x.toString(16).padStart(2,"0")).join("");
async function ownerMonetarySha256(s:string){
  return ownerHex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
}
async function executeOwnerMonetaryAdmin(env:LegalAuthorityEnv,raw:unknown){
  const q=ownerMonetaryAdminCommand.parse(raw),db=env.PRIMARY_DB,actor=q.actor;
  const p=await db.prepare("SELECT status,mfa_required,sso_provider,sso_subject FROM staff_principals WHERE user_id=?")
    .bind(actor.userId).first<{status:string;mfa_required:number;sso_provider:string|null;sso_subject:string|null}>();
  if(!p||p.status!=="active"||(Number(p.mfa_required)===1&&actor.aal!=="aal2")||
     (p.sso_provider&&p.sso_provider!==actor.authProvider)||
     (p.sso_subject&&p.sso_subject!==actor.authSubject))
    throw Error("owner_admin_staff_identity_denied");
  const permission=await db.prepare(
    "SELECT 1 ok FROM staff_principal_roles pr JOIN staff_role_permissions perm ON perm.role_id=pr.role_id WHERE pr.user_id=? AND perm.permission IN ('commerce.manage','staff.manage') LIMIT 1"
  ).bind(actor.userId).first<{ok:number}>();
  if(permission?.ok!==1)throw Error("owner_admin_commerce_permission_denied");
  const at=new Date().toISOString();
  if(q.action==="promo"){
    const x=ownerPromo.parse(q.payload),code=x.code.trim().replace(/\s+/g,"").toUpperCase();
    if(x.kind==="percent"&&x.value>100)throw Error("owner_admin_invalid_percent");
    const hash=await ownerMonetarySha256(code);
    await db.prepare(
      "INSERT INTO commerce_promo_codes(code_hash,code_label,kind,value,currency,minimum_subtotal_minor,max_redemptions,max_per_user,active,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code_hash) DO UPDATE SET kind=excluded.kind,value=excluded.value,currency=excluded.currency,minimum_subtotal_minor=excluded.minimum_subtotal_minor,max_redemptions=excluded.max_redemptions,max_per_user=excluded.max_per_user,active=excluded.active,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=excluded.updated_at"
    ).bind(hash,code,x.kind,x.value,x.currency?.toUpperCase()||null,
      x.minimumSubtotalMinor,x.maxRedemptions||null,x.maxPerUser,
      x.active?1:0,x.startsAt||null,x.endsAt||null,at,at).run();
    const saved=await db.prepare(
      "SELECT code_label,kind,value,currency,minimum_subtotal_minor,max_redemptions,max_per_user,active,starts_at,ends_at FROM commerce_promo_codes WHERE code_hash=?"
    ).bind(hash).first<Record<string,unknown>>();
    if(!saved||saved.code_label!==code||saved.kind!==x.kind||saved.value!==x.value||
       saved.currency!==(x.currency?.toUpperCase()||null)||saved.minimum_subtotal_minor!==x.minimumSubtotalMinor||
       saved.max_redemptions!==(x.maxRedemptions||null)||saved.max_per_user!==x.maxPerUser||
       saved.active!==(x.active?1:0)||saved.starts_at!==(x.startsAt||null)||
       saved.ends_at!==(x.endsAt||null))
      throw Error("owner_admin_promo_commit_unconfirmed");
    return {schema:"cove.owner-monetary-admin.v1",action:q.action,operationId:q.operationId,
      applied:true,codeLabel:code,active:x.active};
  }
  if(q.action==="gift-card"){
    const x=ownerGift.parse(q.payload),currency=x.currency.toUpperCase();
    // HMAC with the private owner-only credential makes gift issuance
    // deterministic across a lost ACK without revealing the secret.
    const key=await crypto.subtle.importKey("raw",
      new TextEncoder().encode(env.COVE_RIGHTS_OWNER_SECRET||""),
      {name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const signed=ownerHex(await crypto.subtle.sign("HMAC",key,
      new TextEncoder().encode("cove-gift-card-v1:"+q.operationId)));
    const code="FORE-"+signed.slice(0,16).toUpperCase(),
      hash=await ownerMonetarySha256(code);
    await db.prepare(
      "INSERT INTO commerce_gift_cards(code_hash,last4,currency,original_balance_minor,balance_minor,status,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,'active',?,?,?) ON CONFLICT(code_hash) DO NOTHING"
    ).bind(hash,code.slice(-4),currency,x.amountMinor,x.amountMinor,
      x.expiresAt||null,at,at).run();
    const saved=await db.prepare(
      "SELECT last4,currency,original_balance_minor,expires_at FROM commerce_gift_cards WHERE code_hash=?"
    ).bind(hash).first<{last4:string;currency:string;original_balance_minor:number;expires_at:string|null}>();
    if(!saved||saved.last4!==code.slice(-4)||saved.currency!==currency||
       saved.original_balance_minor!==x.amountMinor||saved.expires_at!==(x.expiresAt||null))
      throw Error("owner_admin_gift_replay_collision");
    return {schema:"cove.owner-monetary-admin.v1",action:q.action,operationId:q.operationId,
      applied:true,code,currency,amountMinor:x.amountMinor,expiresAt:x.expiresAt||null};
  }
  const x=ownerCredit.parse(q.payload),currency=x.currency.toUpperCase();
  const keyHash=await ownerMonetarySha256("cove-credit-v1:"+q.operationId),
    id="cred_"+keyHash.slice(0,32);
  // Only a single atomic D1 SQL statement can apply a negative adjustment;
  // a separate available-balance read allows concurrent overdrafts.
  await db.prepare(
    "INSERT INTO commerce_store_credit_ledger(id,user_id,entry_type,amount_minor,currency,reference,created_at) SELECT ?,?,'adjustment',?,?,?,? WHERE ? > 0 OR (COALESCE((SELECT SUM(amount_minor) FROM commerce_store_credit_ledger WHERE user_id=? AND currency=?),0)-COALESCE((SELECT SUM(amount_minor) FROM commerce_balance_reservations WHERE source_type='store_credit' AND source_key=? AND currency=? AND status='reserved'),0)) >= ? ON CONFLICT(id) DO NOTHING"
  ).bind(id,x.userId,x.amountMinor,currency,x.reference,at,x.amountMinor,
    x.userId,currency,x.userId,currency,Math.abs(x.amountMinor)).run();
  const saved=await db.prepare(
    "SELECT user_id,entry_type,amount_minor,currency,reference FROM commerce_store_credit_ledger WHERE id=?"
  ).bind(id).first<{user_id:string;entry_type:string;amount_minor:number;currency:string;reference:string}>();
  if(!saved||saved.user_id!==x.userId||saved.entry_type!=="adjustment"||
     saved.amount_minor!==x.amountMinor||saved.currency!==currency||saved.reference!==x.reference)
    throw Error("owner_admin_credit_overspend_or_replay_collision");
  const [ledger,reserved]=await Promise.all([
    db.prepare("SELECT COALESCE(SUM(amount_minor),0) n FROM commerce_store_credit_ledger WHERE user_id=? AND currency=?")
      .bind(x.userId,currency).first<{n:number}>(),
    db.prepare("SELECT COALESCE(SUM(amount_minor),0) n FROM commerce_balance_reservations WHERE source_type='store_credit' AND source_key=? AND currency=? AND status='reserved'")
      .bind(x.userId,currency).first<{n:number}>()
  ]);
  return {schema:"cove.owner-monetary-admin.v1",action:q.action,operationId:q.operationId,
    applied:true,userId:x.userId,currency,balanceMinor:Math.max(0,Number(ledger?.n||0)-Number(reserved?.n||0))};
}


// The following physically retired 25 authorizing partner-feed SQL literals live
// only in this lease-gated Durable Object. The executable queue is strictly
// sandbox preview; no production feed may activate products, grants or offers.
/* eslint-disable @typescript-eslint/no-explicit-any -- Byte-exact historical partner feed executor, isolated behind strict private QA sandbox owner guards. */
const processPartnerFeedQueuePrivate = (() => {
  const now = () => new Date().toISOString();
  const id = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
  const clean = (v: unknown, max = 1000) => String(v ?? "").trim().slice(0,max);
  const sha256 = partnerFeedSha256;
  const partnerAudit = partnerFeedAudit;
  const normalizedCountryList = partnerNormalizedCountryList;
  const parseJson = <T,>(v:unknown,fallback:T):T => {
    try { return (typeof v==="string"?JSON.parse(v):v)??fallback; }
    catch { return fallback; }
  };
async function candidateWorkIdentityKeys(p: PartnerProduct) {
  const norm = (v: string) =>
      clean(v)
        .toLocaleLowerCase()
        .normalize("NFKD")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim(),
    author = norm(p.contributors?.find((c) => c.role === "author")?.name || "");
  const keys: { key: string; scheme: string }[] = [];
  if (p.workReference)
    keys.push({
      key: `wref_${await sha256(clean(p.workReference, 500).toLowerCase())}`,
      scheme: "external_work_reference",
    });
  const sourceTitle = norm(p.originalWorkTitle || p.title || "");
  if (sourceTitle && author)
    keys.push({
      key: `wkeyta_${await sha256(`${sourceTitle}|${author}`)}`,
      scheme: "title_author",
    });
  if (sourceTitle)
    keys.push({
      key: `wkey_${await sha256(`${sourceTitle}|${author}|${clean(p.language || "en").toLowerCase()}`)}`,
      scheme: "title_author_language",
    });
  return keys;
}

async function activeContractVersion(db: CatalogDB, accountId: string, contractReference?: string) {
  let contract: any = null;
  const at = now();
  if (contractReference)
    contract = await db
      .prepare(
        `SELECT rc.* FROM rights_contracts rc JOIN publisher_contract_assignments a ON a.contract_id=rc.id WHERE a.account_id=? AND a.status='active' AND (a.starts_at IS NULL OR a.starts_at<=?) AND (a.ends_at IS NULL OR a.ends_at>?) AND (rc.reference_code=? OR rc.id=?) AND rc.status='active' LIMIT 1`,
      )
      .bind(accountId, at, at, contractReference, contractReference)
      .first<any>();
  if (!contract)
    contract = await db
      .prepare(
        `SELECT rc.* FROM publisher_partner_profiles p JOIN rights_contracts rc ON rc.id=p.default_contract_id JOIN publisher_contract_assignments a ON a.contract_id=rc.id AND a.account_id=p.account_id WHERE p.account_id=? AND a.status='active' AND (a.starts_at IS NULL OR a.starts_at<=?) AND (a.ends_at IS NULL OR a.ends_at>?) AND rc.status='active' LIMIT 1`,
      )
      .bind(accountId, at, at)
      .first<any>();
  if (!contract) return null;
  const version = await db
    .prepare(
      "SELECT * FROM rights_contract_versions WHERE contract_id=? AND status='active' AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY version_number DESC LIMIT 1",
    )
    .bind(contract.id, now(), now())
    .first<any>();
  return version ? { contract, version } : null;
}

async function assertPartnerProductWithinContract(
  db: CatalogDB,
  contractVersionId: string,
  p: PartnerProduct,
) {
  const [territoryRows, formatRow, channelRows, allTerritories] = await Promise.all([
    db
      .prepare(
        "SELECT territory_code,decision FROM rights_contract_version_territories WHERE contract_version_id=?",
      )
      .bind(contractVersionId)
      .all<any>(),
    db
      .prepare(
        "SELECT decision,drm_requirement FROM rights_contract_version_formats WHERE contract_version_id=? AND lower(format)=lower(?)",
      )
      .bind(contractVersionId, p.format || "ebook")
      .first<any>(),
    db
      .prepare(
        "SELECT sales_channel,permitted FROM rights_contract_version_channels WHERE contract_version_id=?",
      )
      .bind(contractVersionId)
      .all<any>(),
    db.prepare("SELECT code FROM territories WHERE is_sellable=1").all<any>(),
  ]);
  if (!formatRow || String(formatRow.decision) !== "allow")
    throw new ApiError(409, `Contract does not permit ${p.format || "ebook"} distribution.`);
  if (
    !drmSatisfiesRequirement(
      String(formatRow.drm_requirement || "none"),
      String(p.drmRequirement || "none"),
    )
  )
    throw new ApiError(409, "Feed DRM policy is weaker than the assigned contract requires.");
  const requestedChannels = [
    "retail",
    ...(p.subscriptionPermitted ? ["subscription"] : []),
    ...(p.libraryPermitted ? ["library"] : []),
  ];
  if (channelRows.results.length) {
    const permitted = new Set(
      channelRows.results
        .filter((r: any) => Number(r.permitted))
        .map((r: any) => String(r.sales_channel)),
    );
    for (const channel of requestedChannels)
      if (!permitted.has(channel))
        throw new ApiError(409, `Contract does not permit ${channel} distribution.`);
  }
  if (territoryRows.results.length && p.territories) {
    const allow = new Set(
        territoryRows.results
          .filter((r: any) => r.decision === "allow")
          .map((r: any) => String(r.territory_code)),
      ),
      deny = new Set(
        territoryRows.results
          .filter((r: any) => r.decision === "deny")
          .map((r: any) => String(r.territory_code)),
      );
    let requested: string[];
    if (p.territories.mode === "worldwide") {
      const excluded = new Set(normalizedCountryList(p.territories.exclude || []));
      requested = allTerritories.results
        .map((r: any) => String(r.code))
        .filter((c: string) => !excluded.has(c));
    } else
      requested = normalizedCountryList(p.territories.include || []).filter(
        (c) => !new Set(normalizedCountryList(p.territories?.exclude || [])).has(c),
      );
    if (requested.some((c: string) => deny.has(c) || !allow.has(c)))
      throw new ApiError(409, "Feed territory scope exceeds the assigned contract version.");
  }
}

async function applyMetadataItem(db: CatalogDB, submission: any, item: any, p: PartnerProduct) {
  const at = now(),
    mapping = await db
      .prepare(
        "SELECT * FROM publisher_catalog_mappings WHERE account_id=? AND environment='production' AND partner_product_key=?",
      )
      .bind(submission.account_id, p.productKey)
      .first<any>();
  if (p.notificationType === "delete") {
    if (!mapping)
      return {
        type: "mapping",
        id: "",
        skipped: true,
        message: "No mapped title existed for delete notice.",
      };
    const statements: any[] = [
      db
        .prepare(
          "UPDATE publisher_catalog_mappings SET status='withdrawn',updated_at=? WHERE account_id=? AND environment='production' AND partner_product_key=?",
        )
        .bind(at, submission.account_id, p.productKey),
    ];
    if (mapping.publishing_edition_id)
      statements.push(
        db
          .prepare(
            "UPDATE publishing_edition_drafts SET status='withdrawn',updated_at=? WHERE id=? AND status NOT IN ('published')",
          )
          .bind(at, mapping.publishing_edition_id),
      );
    if (mapping.catalog_product_id)
      statements.push(
        db
          .prepare("UPDATE products SET storefront_status='inactive',updated_at=? WHERE id=?")
          .bind(at, mapping.catalog_product_id),
      );
    await db.batch(statements);
    return {
      type: "mapping",
      id: String(mapping.publishing_edition_id || mapping.catalog_product_id || ""),
      message: "Partner product withdrawn.",
    };
  }
  const contract = await activeContractVersion(
    db,
    String(submission.account_id),
    p.contractReference,
  );
  if (!contract)
    throw new ApiError(
      409,
      `No active versioned retailer contract covers partner product ${p.productKey}.`,
    );
  await assertPartnerProductWithinContract(db, String(contract.version.id), p);
  const titleId = mapping?.publishing_title_id
      ? String(mapping.publishing_title_id)
      : id("pubtitle"),
    editionId = mapping?.publishing_edition_id
      ? String(mapping.publishing_edition_id)
      : id("pubed");
  const identityKeys = await candidateWorkIdentityKeys(p);
  let existingIdentity: any = null;
  for (const candidate of identityKeys) {
    existingIdentity = await db
      .prepare("SELECT work_id FROM work_identity_keys WHERE identity_key=?")
      .bind(candidate.key)
      .first<any>();
    if (existingIdentity) break;
  }
  const catalogWorkId = existingIdentity?.work_id || mapping?.catalog_work_id || null;
  const profile = await db
    .prepare("SELECT * FROM publisher_partner_profiles WHERE account_id=?")
    .bind(submission.account_id)
    .first<any>();
  const existingTitle = await db
    .prepare("SELECT id FROM publishing_titles WHERE id=?")
    .bind(titleId)
    .first<any>();
  if (!existingTitle)
    await db
      .prepare(
        "INSERT INTO publishing_titles(id,account_id,title,subtitle,description,language,audience,publisher_name,imprint_name,series_name,series_relationship,categories_json,keywords_json,status,catalog_work_id,created_at,updated_at) VALUES(?,?,?,?,?,?,'general',?,?,?,'main','[]','[]','draft',?,?,?)",
      )
      .bind(
        titleId,
        submission.account_id,
        p.title || "Untitled",
        p.subtitle || "",
        p.description || "",
        p.language || "en",
        p.publisherName || profile?.partner_code || "",
        p.imprintName || "",
        "",
        catalogWorkId,
        at,
        at,
      )
      .run();
  else
    await db
      .prepare(
        "UPDATE publishing_titles SET title=?,subtitle=?,description=?,language=?,publisher_name=?,imprint_name=?,catalog_work_id=COALESCE(catalog_work_id,?),updated_at=? WHERE id=?",
      )
      .bind(
        p.title || "Untitled",
        p.subtitle || "",
        p.description || "",
        p.language || "en",
        p.publisherName || "",
        p.imprintName || "",
        catalogWorkId,
        at,
        titleId,
      )
      .run();
  const territoryScope = {
    mode: p.territories?.mode || "worldwide",
    include: normalizedCountryList(p.territories?.include || []),
    exclude: normalizedCountryList(p.territories?.exclude || []),
    includeSetIds: [],
    excludeSetIds: [],
  };
  const existingEdition = await db
    .prepare("SELECT id,status,revision FROM publishing_edition_drafts WHERE id=?")
    .bind(editionId)
    .first<any>();
  const editableStatus =
    existingEdition &&
    ["submitted", "approved", "published"].includes(String(existingEdition.status))
      ? "changes_requested"
      : existingEdition?.status || "draft";
  const revision =
    Number(existingEdition?.revision || 1) + (editableStatus === "changes_requested" ? 1 : 0);
  await db
    .prepare(
      `INSERT INTO publishing_edition_drafts(id,title_id,format,edition_label,language,isbn13,publisher_identifier,rights_basis,territory_scope_json,release_date,preorder_date,list_currency,list_price_minor,drm_requirement,downloadable,subscription_permitted,library_permitted,sales_channels_json,status,revision,edition_type,differentiation_summary,contract_id,contract_version_id,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET format=excluded.format,edition_label=excluded.edition_label,language=excluded.language,isbn13=excluded.isbn13,publisher_identifier=excluded.publisher_identifier,rights_basis=excluded.rights_basis,territory_scope_json=excluded.territory_scope_json,release_date=excluded.release_date,preorder_date=excluded.preorder_date,list_currency=excluded.list_currency,list_price_minor=excluded.list_price_minor,drm_requirement=excluded.drm_requirement,downloadable=excluded.downloadable,subscription_permitted=excluded.subscription_permitted,library_permitted=excluded.library_permitted,sales_channels_json=excluded.sales_channels_json,status=excluded.status,revision=excluded.revision,edition_type=excluded.edition_type,differentiation_summary=excluded.differentiation_summary,contract_id=excluded.contract_id,contract_version_id=excluded.contract_version_id,updated_at=excluded.updated_at`,
    )
    .bind(
      editionId,
      titleId,
      p.format || "ebook",
      p.editionLabel || "",
      p.language || "en",
      p.isbn13 || null,
      p.publisherIdentifier || p.productKey,
      p.rightsBasis || "licensed",
      JSON.stringify(territoryScope),
      p.releaseDate || null,
      p.preorderDate || null,
      p.currency || "USD",
      p.priceMinor || 0,
      p.drmRequirement || "none",
      p.downloadable === false ? 0 : 1,
      p.subscriptionPermitted ? 1 : 0,
      p.libraryPermitted ? 1 : 0,
      JSON.stringify([
        "retail",
        ...(p.subscriptionPermitted ? ["subscription"] : []),
        ...(p.libraryPermitted ? ["library"] : []),
      ]),
      editableStatus,
      revision,
      p.editionType || "original",
      p.differentiationSummary || "",
      contract?.contract.id || null,
      contract?.version.id || null,
      at,
      at,
    )
    .run();
  await db
    .prepare("DELETE FROM publishing_edition_contributors WHERE edition_id=?")
    .bind(editionId)
    .run();
  for (const c of p.contributors || [])
    await db
      .prepare(
        "INSERT INTO publishing_edition_contributors(edition_id,display_name,role,position) VALUES(?,?,?,?)",
      )
      .bind(editionId, c.name, c.role, c.position)
      .run();
  await db
    .prepare(
      `INSERT INTO publisher_catalog_mappings(account_id,environment,partner_product_key,publishing_title_id,publishing_edition_id,catalog_work_id,partner_record_reference,work_reference,original_work_title,status,source_revision,updated_at) VALUES(?,'production',?,?,?,?,?,?,?,'active',?,?)
    ON CONFLICT(account_id,environment,partner_product_key) DO UPDATE SET publishing_title_id=excluded.publishing_title_id,publishing_edition_id=excluded.publishing_edition_id,catalog_work_id=COALESCE(excluded.catalog_work_id,publisher_catalog_mappings.catalog_work_id),partner_record_reference=excluded.partner_record_reference,work_reference=excluded.work_reference,original_work_title=excluded.original_work_title,status='active',source_revision=excluded.source_revision,updated_at=excluded.updated_at`,
    )
    .bind(
      submission.account_id,
      p.productKey,
      titleId,
      editionId,
      catalogWorkId,
      p.recordReference || "",
      p.workReference || "",
      p.originalWorkTitle || "",
      p.sourceRevision || "",
      at,
    )
    .run();
  if (catalogWorkId)
    for (const candidate of identityKeys)
      await db
        .prepare(
          "INSERT OR IGNORE INTO work_identity_keys(identity_key,work_id,scheme,confidence,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          candidate.key,
          catalogWorkId,
          candidate.scheme,
          candidate.scheme === "external_work_reference" ? 1 : 0.82,
          `partner:${submission.account_id}`,
          at,
          at,
        )
        .run();
  return {
    type: "publishing_edition",
    id: editionId,
    titleId,
    catalogWorkId,
    contractId: contract?.contract.id || null,
    contractVersionId: contract?.version.id || null,
  };
}

async function matchAssetExpectations(
  db: CatalogDB,
  input: {
    accountId: string;
    environment: string;
    productKey: string;
    assetKind: string;
    filename: string;
    sha256: string;
    sizeBytes: number;
    mimeType: string;
    assetId: string;
  },
) {
  const rows = (
    await db
      .prepare(
        "SELECT * FROM publisher_asset_expectations WHERE account_id=? AND environment=? AND partner_product_key=? AND asset_kind=? AND status IN ('waiting','mismatch') ORDER BY created_at",
      )
      .bind(input.accountId, input.environment, input.productKey, input.assetKind)
      .all<any>()
  ).results;
  let matched = 0,
    mismatched = 0;
  const at = now();
  for (const row of rows) {
    const checksum = String(row.expected_sha256).toLowerCase() === input.sha256.toLowerCase(),
      size = row.expected_size_bytes == null || Number(row.expected_size_bytes) === input.sizeBytes,
      mime =
        !row.expected_mime_type ||
        String(row.expected_mime_type).toLowerCase() === input.mimeType.toLowerCase();
    if (checksum && size && mime) {
      await db
        .prepare(
          "UPDATE publisher_asset_expectations SET status='matched',matched_asset_id=?,validation_json='[]',matched_at=? WHERE id=?",
        )
        .bind(input.assetId, at, row.id)
        .run();
      matched++;
    } else if (String(row.source_filename) === input.filename || checksum) {
      await db
        .prepare(
          "UPDATE publisher_asset_expectations SET status='mismatch',matched_asset_id=?,validation_json=? WHERE id=?",
        )
        .bind(
          input.assetId,
          JSON.stringify([
            {
              severity: "error",
              code: "ASSET_BINARY_MISMATCH",
              message: !checksum
                ? "Uploaded asset checksum does not match the manifest."
                : !size
                  ? "Uploaded asset size does not match the manifest."
                  : "Uploaded asset MIME type does not match the manifest.",
            },
          ]),
          row.id,
        )
        .run();
      mismatched++;
    }
  }
  if (matched)
    await db
      .prepare("UPDATE publisher_feed_assets SET status='accepted',updated_at=? WHERE id=?")
      .bind(at, input.assetId)
      .run();
  return { matched, mismatched };
}

async function applyAssetManifestItem(db: CatalogDB, submission: any, p: PartnerProduct) {
  if (!p.assetKind || !p.filename || !p.sha256 || p.sizeBytes == null)
    throw new ApiError(400, "Asset manifest item is incomplete.");
  if (submission.environment === "production") {
    const mapping = await db
      .prepare(
        "SELECT publishing_edition_id FROM publisher_catalog_mappings WHERE account_id=? AND environment='production' AND partner_product_key=? AND status='active'",
      )
      .bind(submission.account_id, p.productKey)
      .first<any>();
    if (!mapping?.publishing_edition_id)
      throw new ApiError(
        409,
        `No production catalog mapping exists for ${p.productKey}. Submit metadata before the asset manifest.`,
      );
  }
  const at = now();
  const existing = await db
    .prepare(
      `SELECT * FROM publisher_feed_assets WHERE account_id=? AND environment=? AND partner_product_key=? AND asset_kind=? AND (lower(sha256)=lower(?) OR source_filename=?) ORDER BY CASE WHEN lower(sha256)=lower(?) THEN 0 ELSE 1 END, created_at DESC LIMIT 1`,
    )
    .bind(
      submission.account_id,
      submission.environment,
      p.productKey,
      p.assetKind,
      p.sha256,
      p.filename,
      p.sha256,
    )
    .first<any>();
  let status = "waiting",
    matchedAssetId: string | null = null,
    matchedAt: string | null = null,
    validation: any[] = [];
  if (existing) {
    const checksum = String(existing.sha256 || "").toLowerCase() === p.sha256.toLowerCase();
    const size = Number(existing.size_bytes) === Number(p.sizeBytes);
    const mime =
      !p.mimeType ||
      !existing.mime_type ||
      String(existing.mime_type).toLowerCase() === String(p.mimeType).toLowerCase();
    matchedAssetId = String(existing.id);
    if (checksum && size && mime) {
      status = "matched";
      matchedAt = at;
      await db
        .prepare("UPDATE publisher_feed_assets SET status='accepted',updated_at=? WHERE id=?")
        .bind(at, existing.id)
        .run();
    } else {
      status = "mismatch";
      validation = [
        {
          severity: "error",
          code: "ASSET_BINARY_MISMATCH",
          message: !checksum
            ? "Existing asset checksum does not match the manifest."
            : !size
              ? "Existing asset size does not match the manifest."
              : "Existing asset MIME type does not match the manifest.",
        },
      ];
    }
  }
  const expectationId = id("pasexp");
  await db
    .prepare(
      `INSERT INTO publisher_asset_expectations(id,submission_id,account_id,environment,partner_product_key,asset_kind,source_filename,expected_mime_type,expected_size_bytes,expected_sha256,status,matched_asset_id,validation_json,created_at,matched_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      expectationId,
      submission.id,
      submission.account_id,
      submission.environment,
      p.productKey,
      p.assetKind,
      p.filename,
      p.mimeType || "",
      p.sizeBytes,
      p.sha256,
      status,
      matchedAssetId,
      JSON.stringify(validation),
      at,
      matchedAt,
    )
    .run();
  return { type: "asset_expectation", id: expectationId, status, matchedAssetId };
}

async function applyDeltaItem(db: CatalogDB, submission: any, p: PartnerProduct) {
  const mapping = await db
    .prepare(
      "SELECT * FROM publisher_catalog_mappings WHERE account_id=? AND environment='production' AND partner_product_key=?",
    )
    .bind(submission.account_id, p.productKey)
    .first<any>();
  if (!mapping?.publishing_edition_id)
    throw new ApiError(
      409,
      `No production catalog mapping exists for ${p.productKey}. Submit metadata before ${submission.feed_type} deltas.`,
    );
  const editionId = String(mapping.publishing_edition_id),
    at = now(),
    draft = await db
      .prepare("SELECT * FROM publishing_edition_drafts WHERE id=?")
      .bind(editionId)
      .first<any>();
  if (!draft) throw new ApiError(409, "Mapped publishing edition no longer exists.");
  if (submission.feed_type === "price") {
    if (p.priceMinor == null) throw new ApiError(400, "Price delta is missing priceMinor.");
    await db
      .prepare(
        "UPDATE publishing_edition_drafts SET list_currency=?,list_price_minor=?,updated_at=? WHERE id=?",
      )
      .bind(p.currency || draft.list_currency || "USD", p.priceMinor, at, editionId)
      .run();
    if (mapping.catalog_product_id) {
      const prior = await db
        .prepare(
          "SELECT id FROM offers WHERE product_id=? AND offer_type='purchase' AND active=1 ORDER BY created_at DESC LIMIT 1",
        )
        .bind(mapping.catalog_product_id)
        .first<any>();
      const offerId = id("offer");
      const statements: any[] = [];
      if (prior)
        statements.push(
          db
            .prepare(
              "UPDATE offers SET active=0,ends_at=COALESCE(ends_at,?),updated_at=? WHERE id=?",
            )
            .bind(at, at, prior.id),
        );
      statements.push(
        db
          .prepare(
            "INSERT INTO offers(id,product_id,offer_type,currency,amount_minor,active,starts_at,ends_at,created_at,updated_at) VALUES(?,?,'purchase',?,?,1,?,NULL,?,?)",
          )
          .bind(
            offerId,
            mapping.catalog_product_id,
            p.currency || draft.list_currency || "USD",
            p.priceMinor,
            at,
            at,
            at,
          ),
      );
      await db.batch(statements);
      return { type: "price_offer", id: offerId };
    }
  } else if (submission.feed_type === "territory") {
    if (!p.territories) throw new ApiError(400, "Territory delta is missing territory scope.");
    const contract = await activeContractVersion(
      db,
      String(submission.account_id),
      p.contractReference || draft.contract_id || "",
    );
    if (draft.rights_basis !== "public_domain" && !contract)
      throw new ApiError(
        409,
        "No effective assigned contract version is available for this territory update.",
      );
    if (contract)
      await assertPartnerProductWithinContract(db, String(contract.version.id), {
        ...p,
        format: draft.format,
        drmRequirement: draft.drm_requirement,
        subscriptionPermitted: !!draft.subscription_permitted,
        libraryPermitted: !!draft.library_permitted,
      });
    const scope = {
      mode: p.territories.mode || "worldwide",
      include: normalizedCountryList(p.territories.include || []),
      exclude: normalizedCountryList(p.territories.exclude || []),
      includeSetIds: [],
      excludeSetIds: [],
    };
    await db
      .prepare(
        "UPDATE publishing_edition_drafts SET territory_scope_json=?,contract_id=COALESCE(?,contract_id),contract_version_id=COALESCE(?,contract_version_id),updated_at=? WHERE id=?",
      )
      .bind(
        JSON.stringify(scope),
        contract?.contract.id || null,
        contract?.version.id || null,
        at,
        editionId,
      )
      .run();
    if (mapping.catalog_edition_id) {
      const grants = (
        await db
          .prepare("SELECT * FROM rights_grants WHERE edition_id=? AND status='active'")
          .bind(mapping.catalog_edition_id)
          .all<any>()
      ).results;
      for (const grant of grants) {
        await upsertRightsGrant(db as any, {
          id: String(grant.id),
          editionId: String(mapping.catalog_edition_id),
          rightsholderId: grant.rightsholder_id || null,
          rightsholderPartyId: grant.rightsholder_party_id || null,
          scopeMode: scope.mode === "worldwide" ? "worldwide" : "expression",
          includeTerritories: scope.include,
          excludeTerritories: scope.exclude,
          format: String(grant.format),
          salesChannel: String(grant.sales_channel) as any,
          startsAt: grant.starts_at || null,
          endsAt: grant.ends_at || null,
          licenseType: String(grant.license_type),
          contractId: contract?.contract.id || grant.contract_id || null,
          contractVersionId: contract?.version.id || grant.contract_version_id || null,
          exclusivity: (grant.exclusivity || "nonexclusive") as any,
          drmRequirement: String(grant.drm_requirement || "none"),
          subscriptionPermitted: !!grant.subscription_permitted,
          libraryPermitted: !!grant.library_permitted,
          decision: "allow",
          status: "active",
          promotionRestrictions: parseJson(grant.promotion_restrictions_json, {}),
          contractReference: String(grant.contract_reference || ""),
          source: "publisher-territory-feed",
          notes: `Updated by partner feed ${submission.id}`,
        });
      }
    }
    return { type: "territory_rights", id: editionId };
  } else if (submission.feed_type === "availability") {
    if (!p.availability) throw new ApiError(400, "Availability delta is missing availability.");
    if (p.availability === "withdrawn")
      await db
        .prepare("UPDATE publishing_edition_drafts SET status='withdrawn',updated_at=? WHERE id=?")
        .bind(at, editionId)
        .run();
    if (mapping.catalog_product_id) {
      const storefront =
        p.availability === "available" || p.availability === "preorder" ? "active" : "inactive";
      await db
        .prepare("UPDATE products SET storefront_status=?,updated_at=? WHERE id=?")
        .bind(storefront, at, mapping.catalog_product_id)
        .run();
      if (p.availability === "withdrawn")
        await db
          .prepare(
            "UPDATE offers SET active=0,ends_at=COALESCE(ends_at,?),updated_at=? WHERE product_id=? AND active=1",
          )
          .bind(at, at, mapping.catalog_product_id)
          .run();
      else if (storefront === "active")
        await db
          .prepare(
            "UPDATE offers SET active=1,updated_at=? WHERE id=(SELECT id FROM offers WHERE product_id=? AND offer_type='purchase' ORDER BY created_at DESC LIMIT 1)",
          )
          .bind(at, mapping.catalog_product_id)
          .run();
    }
    await db
      .prepare(
        "UPDATE publisher_catalog_mappings SET status=?,updated_at=? WHERE account_id=? AND environment='production' AND partner_product_key=?",
      )
      .bind(
        p.availability === "withdrawn" ? "withdrawn" : "active",
        at,
        submission.account_id,
        p.productKey,
      )
      .run();
    return { type: "availability", id: editionId };
  }
  throw new ApiError(400, `Unsupported delta feed type ${submission.feed_type}.`);
}

async function reconcileFullPartnerSnapshot(db: CatalogDB, submission: any) {
  if (
    submission.environment !== "production" ||
    submission.feed_type !== "metadata" ||
    submission.mode !== "full" ||
    !Number(submission.replace_missing)
  )
    return 0;
  const missing = (
    await db
      .prepare(
        `SELECT m.partner_product_key,m.catalog_product_id FROM publisher_catalog_mappings m WHERE m.account_id=? AND m.environment='production' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM publisher_feed_items i WHERE i.submission_id=? AND i.partner_product_key=m.partner_product_key AND i.status IN ('applied','warning','valid'))`,
      )
      .bind(submission.account_id, submission.id)
      .all<any>()
  ).results;
  const at = now();
  for (const row of missing) {
    const statements: any[] = [
      db
        .prepare(
          "UPDATE publisher_catalog_mappings SET status='withdrawn',updated_at=? WHERE account_id=? AND environment='production' AND partner_product_key=?",
        )
        .bind(at, submission.account_id, row.partner_product_key),
    ];
    if (row.catalog_product_id) {
      statements.push(
        db
          .prepare("UPDATE products SET storefront_status='inactive',updated_at=? WHERE id=?")
          .bind(at, row.catalog_product_id),
      );
      statements.push(
        db
          .prepare(
            "UPDATE offers SET active=0,ends_at=COALESCE(ends_at,?),updated_at=? WHERE product_id=? AND active=1",
          )
          .bind(at, at, row.catalog_product_id),
      );
    }
    await db.batch(statements);
  }
  return missing.length;
}

async function processPartnerFeedQueue(db: CatalogDB, limit = 25) {
  const rows = (
    await db
      .prepare(
        "SELECT * FROM publisher_feed_submissions WHERE status IN ('accepted','accepted_with_warnings') AND environment='sandbox' AND feed_type<>'assets_manifest' ORDER BY received_at LIMIT ?",
      )
      .bind(Math.max(1, Math.min(100, limit)))
      .all<any>()
  ).results;
  let applied = 0,
    failed = 0,
    sandbox = 0;
  for (const submission of rows) {
    if (submission.environment !== "sandbox" || submission.feed_type === "assets_manifest")
      throw new ApiError(503, "Partner publication requires a separately certified positive owner command.");
    await db
      .prepare(
        "UPDATE publisher_feed_submissions SET status='applying' WHERE id=? AND status IN ('accepted','accepted_with_warnings')",
      )
      .bind(submission.id)
      .run();
    const items = (
      await db
        .prepare(
          "SELECT * FROM publisher_feed_items WHERE submission_id=? AND status IN ('valid','warning') ORDER BY ordinal",
        )
        .bind(submission.id)
        .all<any>()
    ).results;
    let ok = 0,
      bad = 0;
    if (submission.environment === "sandbox" && submission.feed_type !== "assets_manifest") {
      for (const item of items)
        await db
          .prepare(
            "UPDATE publisher_feed_items SET status='applied',applied_entity_type='sandbox_preview',applied_entity_id=?,updated_at=? WHERE id=?",
          )
          .bind(item.partner_product_key, now(), item.id)
          .run();
      ok = items.length;
      sandbox++;
    } else {
      for (const item of items) {
        const p = parseJson<PartnerProduct>(item.normalized_json, {
          productKey: item.partner_product_key,
          notificationType: "update",
        });
        try {
          const result =
            submission.feed_type === "metadata"
              ? await applyMetadataItem(db, submission, item, p)
              : submission.feed_type === "assets_manifest"
                ? await applyAssetManifestItem(db, submission, p)
                : await applyDeltaItem(db, submission, p);
          await db
            .prepare(
              "UPDATE publisher_feed_items SET status=?,applied_entity_type=?,applied_entity_id=?,updated_at=? WHERE id=?",
            )
            .bind(
              "skipped" in result && result.skipped ? "skipped" : "applied",
              result.type,
              result.id || "",
              now(),
              item.id,
            )
            .run();
          ok++;
        } catch (e) {
          bad++;
          await db
            .prepare(
              "UPDATE publisher_feed_items SET status='rejected',validation_json=?,updated_at=? WHERE id=?",
            )
            .bind(
              JSON.stringify([
                {
                  severity: "error",
                  code: "APPLICATION_FAILED",
                  message: e instanceof Error ? e.message : "Application failed.",
                },
              ]),
              now(),
              item.id,
            )
            .run();
        }
      }
    }
    const withdrawnMissing = bad === 0 ? await reconcileFullPartnerSnapshot(db, submission) : 0;
    const finalStatus = bad === 0 ? "applied" : ok > 0 ? "partially_applied" : "failed",
      at = now();
    await db
      .prepare(
        "UPDATE publisher_feed_submissions SET status=?,applied_count=?,rejected_count=rejected_count+?,error_summary=?,applied_at=? WHERE id=?",
      )
      .bind(
        finalStatus,
        ok,
        bad,
        bad ? `${bad} item(s) failed during application.` : "",
        at,
        submission.id,
      )
      .run();
    await db
      .prepare(
        "INSERT INTO publisher_validation_responses(id,submission_id,response_type,status,machine_code,message,payload_json,delivery_status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id("pack"),
        submission.id,
        "application",
        finalStatus,
        finalStatus === "applied" ? "FEED_APPLIED" : "FEED_PARTIAL_OR_FAILED",
        finalStatus === "applied"
          ? "Feed applied successfully."
          : "Feed application completed with item failures.",
        JSON.stringify({
          appliedCount: ok,
          failedCount: bad,
          withdrawnMissing,
          environment: submission.environment,
        }),
        "pending",
        at,
      )
      .run();
    await partnerAudit(db, {
      accountId: submission.account_id,
      environment: submission.environment,
      actorType: "worker",
      actorId: "partner-ingest",
      eventType: "partner.feed.applied",
      subjectType: "feed",
      subjectId: submission.id,
      event: { status: finalStatus, appliedCount: ok, failedCount: bad, withdrawnMissing },
    });
    if (bad) failed++;
    else applied++;
  }
  return { leased: rows.length, applied, failed, sandbox };
}

  return processPartnerFeedQueue;
})();
/* eslint-enable @typescript-eslint/no-explicit-any */

// These catalog mutations are not reachable by a public writer: their only
// entry is authenticated, QA-leased owner commands and an isolated D1 binding.
type DB=CatalogDB;
/* eslint-disable @typescript-eslint/no-explicit-any -- Preserved SQL template parity inside private, QA-only catalog owner. */
function commercialCatalogStatements(db: DB, externalId: string, at: string) {
  const { workId, editionId, productId } = catalogIds(externalId);
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO publishers(id,name,website,created_at,updated_at)
      SELECT gs.publisher_id,gs.name,gs.homepage_url,?,? FROM gutenberg_source_cache c JOIN gutenberg_sources gs ON gs.id=c.source_id WHERE c.id=?`,
      )
      .bind(at, at, externalId),
    // US rows created after migration receive the same append-only source evidence as migrated rows.
    db
      .prepare(
        `INSERT OR IGNORE INTO gutenberg_rights_evidence(id,source_id,cache_id,source_item_id,determination,territory_code,evidence_url,evidence_type,evidence_hash,parser_version,status,checked_at,created_at)
      SELECT 'gre_pgus_us_'||c.id,'pg_us',c.id,c.source_item_id,'public-domain','US',COALESCE(NULLIF(c.rights_evidence_url,''),c.source_url),'source-catalog','gutendex:'||c.id,'pgus-v1','approved',?,?
      FROM gutenberg_source_cache c WHERE c.id=? AND c.source_id='pg_us' AND c.copyright=0`,
      )
      .bind(at, at, externalId),
    db
      .prepare(
        `UPDATE gutenberg_source_cache SET rights_evidence_id=COALESCE(rights_evidence_id,'gre_pgus_us_'||id),rights_checked_at=COALESCE(rights_checked_at,?)
      WHERE id=? AND source_id='pg_us' AND copyright=0`,
      )
      .bind(at, externalId),
    db
      .prepare(
        `INSERT INTO works(id,title,description,work_type,canonical_status,created_at,updated_at)
      SELECT ?,title,summary,'public_domain','canonical',first_ingested_at,updated_at FROM gutenberg_source_cache WHERE id=?
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,work_type='public_domain',canonical_status='canonical',updated_at=excluded.updated_at`,
      )
      .bind(workId, externalId),
    db
      .prepare(
        `INSERT INTO editions(id,work_id,publisher_id,title,description,language,drm_status,downloadable,release_status,edition_type,differentiation_status,differentiation_summary,canonical_public_domain,created_at,updated_at)
      SELECT ?,?,gs.publisher_id,c.title,c.summary,COALESCE(json_extract(c.languages_json,'$[0]'),'en'),'none',1,
        CASE WHEN c.rights_status='public-domain' AND c.commercial_use_status='approved' THEN 'available' ELSE 'unavailable' END,
        'canonical_public_domain','not_required','Canonical free Project Gutenberg edition',1,c.first_ingested_at,c.updated_at
      FROM gutenberg_source_cache c JOIN gutenberg_sources gs ON gs.id=c.source_id WHERE c.id=?
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,language=excluded.language,publisher_id=excluded.publisher_id,release_status=excluded.release_status,edition_type='canonical_public_domain',differentiation_status='not_required',differentiation_summary='Canonical free Project Gutenberg edition',canonical_public_domain=1,updated_at=excluded.updated_at`,
      )
      .bind(editionId, workId, externalId),
    db
      .prepare(
        `INSERT INTO products(id,edition_id,sku,format,storefront_status,source_name,source_external_id,created_at,updated_at)
      SELECT ?,?,'GUTENBERG-'||upper(replace(c.source_id,'pg_',''))||'-'||c.source_item_id,'ebook',
        CASE WHEN c.rights_status='public-domain' AND c.commercial_use_status='approved' THEN 'active' ELSE 'inactive' END,
        'gutenberg',c.id,c.first_ingested_at,c.updated_at FROM gutenberg_source_cache c WHERE c.id=?
      ON CONFLICT(id) DO UPDATE SET edition_id=excluded.edition_id,storefront_status=excluded.storefront_status,updated_at=excluded.updated_at`,
      )
      .bind(productId, editionId, externalId),
    db
      .prepare(
        `INSERT INTO external_identifiers(entity_type,entity_id,scheme,value)
      SELECT 'product',?,gs.identifier_scheme,c.source_item_id FROM gutenberg_source_cache c JOIN gutenberg_sources gs ON gs.id=c.source_id WHERE c.id=?
      ON CONFLICT(entity_type,entity_id,scheme) DO UPDATE SET value=excluded.value`,
      )
      .bind(productId, externalId),
    db
      .prepare(
        `INSERT INTO external_identifiers(entity_type,entity_id,scheme,value)
      SELECT 'product',?,'gutenberg',c.source_item_id FROM gutenberg_source_cache c WHERE c.id=? AND c.source_id='pg_us' AND c.source_item_id<>''
      ON CONFLICT(entity_type,entity_id,scheme) DO UPDATE SET value=excluded.value`,
      )
      .bind(productId, externalId),
    db
      .prepare(
        `INSERT INTO external_identifiers(entity_type,entity_id,scheme,value)
      SELECT 'edition',?,'gutenberg',c.source_item_id FROM gutenberg_source_cache c WHERE c.id=? AND c.source_id='pg_us' AND c.source_item_id<>''
      ON CONFLICT(entity_type,entity_id,scheme) DO UPDATE SET value=excluded.value`,
      )
      .bind(editionId, externalId),
    db
      .prepare(
        `INSERT INTO external_identifiers(entity_type,entity_id,scheme,value)
      SELECT 'work',?,'gutenberg',c.source_item_id FROM gutenberg_source_cache c WHERE c.id=? AND c.source_id='pg_us' AND c.source_item_id<>''
      ON CONFLICT(entity_type,entity_id,scheme) DO UPDATE SET value=excluded.value`,
      )
      .bind(workId, externalId),
    db
      .prepare(
        `INSERT INTO offers(id,product_id,offer_type,currency,amount_minor,active,created_at,updated_at)
      SELECT ?,?,'public-domain','USD',0,CASE WHEN rights_status='public-domain' AND commercial_use_status='approved' THEN 1 ELSE 0 END,?,?
      FROM gutenberg_source_cache WHERE id=?
      ON CONFLICT(id) DO UPDATE SET active=excluded.active,updated_at=excluded.updated_at`,
      )
      .bind(`off_gutenberg_${externalId}`, productId, at, at, externalId),
    // One exact country grant per approved evidence row. Europe therefore never receives an inferred EU/EEA blanket grant.
    db
      .prepare(
        `INSERT INTO rights_grants(
        id,edition_id,rightsholder_id,rightsholder_party_id,territory_code,format,sales_channel,license_type,drm_requirement,
        subscription_permitted,library_permitted,decision,status,promotion_restrictions_json,contract_reference,source,notes,created_at,updated_at,
        exclusivity,scope_summary,source_evidence_id
      )
      SELECT 'right_gutenberg_'||lower(ge.territory_code)||'_'||c.id,?,NULL,NULL,upper(ge.territory_code),'ebook','retail','public-domain','none',
        0,0,'allow','active','{}',ge.evidence_url,'gutenberg-'||c.source_id||'-public-domain',
        'Jurisdiction-scoped public-domain determination from '||c.source_project,?,?,'nonexclusive',upper(ge.territory_code)||' only',ge.id
      FROM gutenberg_source_cache c JOIN gutenberg_rights_evidence ge ON ge.cache_id=c.id AND ge.status='approved' AND ge.determination='public-domain'
      WHERE c.id=? AND c.rights_status='public-domain' AND c.commercial_use_status='approved'
        AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=upper(ge.territory_code))
      ON CONFLICT(id) DO NOTHING`,
      )
      .bind(editionId, at, at, externalId),
    db.prepare("DELETE FROM edition_contributors WHERE edition_id=?").bind(editionId),
    db
      .prepare(
        `INSERT OR IGNORE INTO contributors(id,name,sort_name,created_at,updated_at)
      SELECT 'con_name_'||hex(lower(json_extract(j.value,'$.name'))),json_extract(j.value,'$.name'),json_extract(j.value,'$.name'),c.first_ingested_at,c.updated_at
      FROM gutenberg_source_cache c,json_each(c.authors_json) j WHERE c.id=? AND json_extract(j.value,'$.name') IS NOT NULL`,
      )
      .bind(externalId),
    db
      .prepare(
        `INSERT OR IGNORE INTO edition_contributors(edition_id,contributor_id,role,position)
      SELECT ?,'con_name_'||hex(lower(json_extract(j.value,'$.name'))),'author',CAST(j.key AS INTEGER)
      FROM gutenberg_source_cache c,json_each(c.authors_json) j WHERE c.id=? AND json_extract(j.value,'$.name') IS NOT NULL`,
      )
      .bind(editionId, externalId),
    db
      .prepare(
        `INSERT OR IGNORE INTO work_contributors(work_id,contributor_id,role,position)
      SELECT ?,'con_name_'||hex(lower(json_extract(j.value,'$.name'))),'author',CAST(j.key AS INTEGER)
      FROM gutenberg_source_cache c,json_each(c.authors_json) j WHERE c.id=? AND json_extract(j.value,'$.name') IS NOT NULL`,
      )
      .bind(workId, externalId),
    db
      .prepare("DELETE FROM edition_subjects WHERE edition_id=? AND source='gutenberg'")
      .bind(editionId),
    db
      .prepare(
        `INSERT OR IGNORE INTO subjects(id,scheme,name,normalized_name,created_at,updated_at)
      SELECT 'sub_gutenberg_'||hex(lower(j.value)),'gutenberg',j.value,lower(trim(j.value)),c.first_ingested_at,c.updated_at
      FROM gutenberg_source_cache c,json_each(c.subjects_json) j WHERE c.id=? AND trim(j.value)<>''`,
      )
      .bind(externalId),
    db
      .prepare(
        `INSERT OR IGNORE INTO edition_subjects(edition_id,subject_id,position,source)
      SELECT ?,'sub_gutenberg_'||hex(lower(j.value)),CAST(j.key AS INTEGER),'gutenberg'
      FROM gutenberg_source_cache c,json_each(c.subjects_json) j WHERE c.id=? AND trim(j.value)<>''`,
      )
      .bind(editionId, externalId),
    db.prepare("DELETE FROM edition_categories WHERE edition_id=?").bind(editionId),
    db
      .prepare(
        `INSERT OR IGNORE INTO categories(id,scheme,name)
      SELECT 'cat_shelf_'||hex(lower(j.value)),'gutenberg-bookshelf',j.value FROM gutenberg_source_cache c,json_each(c.bookshelves_json) j WHERE c.id=?`,
      )
      .bind(externalId),
    db
      .prepare(
        `INSERT OR IGNORE INTO edition_categories(edition_id,category_id,position)
      SELECT ?,'cat_shelf_'||hex(lower(j.value)),1000+CAST(j.key AS INTEGER) FROM gutenberg_source_cache c,json_each(c.bookshelves_json) j WHERE c.id=?`,
      )
      .bind(editionId, externalId),
    db.prepare("DELETE FROM edition_languages WHERE edition_id=?").bind(editionId),
    db
      .prepare(
        `INSERT OR IGNORE INTO edition_languages(edition_id,language_code,kind)
      SELECT ?,j.value,'content' FROM gutenberg_source_cache c,json_each(c.languages_json) j WHERE c.id=?`,
      )
      .bind(editionId, externalId),
    db
      .prepare(
        `INSERT OR IGNORE INTO languages(code,name,native_name,direction,active,created_at,updated_at)
      SELECT lower(j.value),'','',CASE WHEN lower(j.value) IN ('ar','fa','he','ur') THEN 'rtl' ELSE 'ltr' END,1,c.first_ingested_at,c.updated_at
      FROM gutenberg_source_cache c,json_each(c.languages_json) j WHERE c.id=? AND trim(j.value)<>''`,
      )
      .bind(externalId),
    db
      .prepare(
        `INSERT INTO digital_assets(id,edition_id,kind,drm_status,downloadable,created_at,updated_at)
      SELECT ?,?,'epub','none',1,first_ingested_at,updated_at FROM gutenberg_source_cache WHERE id=? AND (
        COALESCE(json_extract(formats_json,'$."application/epub+zip"'),json_extract(formats_json,'$."application/epub+zip;"')) IS NOT NULL
        OR (source_id IN ('pg_au','pg_ca','pg_eu') AND epub_status='completed'
          AND rights_status='public-domain' AND commercial_use_status='approved'
          AND NULLIF(content_hash,'') IS NOT NULL))
      ON CONFLICT(edition_id,kind) DO UPDATE SET updated_at=excluded.updated_at`,
      )
      .bind(`asset_epub_gutenberg_${externalId}`, editionId, externalId),
    db
      .prepare(
        `INSERT INTO asset_versions(id,asset_id,version_number,source_url,object_key,mime_type,sha256,created_at)
      SELECT ?,?,1,COALESCE(json_extract(formats_json,'$."application/epub+zip"'),json_extract(formats_json,'$."application/epub+zip;"'),json_extract(formats_json,'$."text/html"')),
        CASE WHEN epub_status='completed' THEN 'epubs/'||id||'.epub' ELSE NULL END,'application/epub+zip',NULLIF(content_hash,''),first_ingested_at
      FROM gutenberg_source_cache WHERE id=? AND (
        COALESCE(json_extract(formats_json,'$."application/epub+zip"'),json_extract(formats_json,'$."application/epub+zip;"')) IS NOT NULL
        OR (source_id IN ('pg_au','pg_ca','pg_eu') AND epub_status='completed'
          AND rights_status='public-domain' AND commercial_use_status='approved'
          AND NULLIF(content_hash,'') IS NOT NULL))
      ON CONFLICT(asset_id,version_number) DO UPDATE SET source_url=excluded.source_url,object_key=COALESCE(excluded.object_key,asset_versions.object_key),sha256=COALESCE(excluded.sha256,asset_versions.sha256)`,
      )
      .bind(
        `assetver_epub_gutenberg_${externalId}`,
        `asset_epub_gutenberg_${externalId}`,
        externalId,
      ),
    db
      .prepare("UPDATE digital_assets SET current_version_id=? WHERE id=?")
      .bind(`assetver_epub_gutenberg_${externalId}`, `asset_epub_gutenberg_${externalId}`),
    db
      .prepare(
        `INSERT INTO edition_distinctions(edition_id,edition_type,differentiation_summary,source_text_fingerprint,asset_sha256,verification_status,policy_version,created_at,updated_at)
      SELECT ?,'canonical_public_domain','Canonical free Project Gutenberg edition','',COALESCE(NULLIF(content_hash,''),''),'verified','fore-public-domain-editions-v1',first_ingested_at,updated_at FROM gutenberg_source_cache WHERE id=?
      ON CONFLICT(edition_id) DO UPDATE SET edition_type='canonical_public_domain',differentiation_summary=excluded.differentiation_summary,asset_sha256=excluded.asset_sha256,verification_status='verified',updated_at=excluded.updated_at`,
      )
      .bind(editionId, externalId),
    db
      .prepare(
        `INSERT INTO digital_assets(id,edition_id,kind,drm_status,downloadable,created_at,updated_at)
      SELECT ?,?,'cover','none',1,first_ingested_at,updated_at FROM gutenberg_source_cache WHERE id=? AND source_id='pg_us' AND COALESCE(json_extract(formats_json,'$."image/jpeg"'),json_extract(formats_json,'$."image/png"')) IS NOT NULL
      ON CONFLICT(edition_id,kind) DO UPDATE SET updated_at=excluded.updated_at`,
      )
      .bind(`asset_cover_gutenberg_${externalId}`, editionId, externalId),
    db
      .prepare(
        `INSERT INTO asset_versions(id,asset_id,version_number,source_url,mime_type,created_at)
      SELECT ?,?,1,COALESCE(json_extract(formats_json,'$."image/jpeg"'),json_extract(formats_json,'$."image/png"')),CASE WHEN json_extract(formats_json,'$."image/jpeg"') IS NOT NULL THEN 'image/jpeg' ELSE 'image/png' END,first_ingested_at
      FROM gutenberg_source_cache WHERE id=? AND source_id='pg_us' AND COALESCE(json_extract(formats_json,'$."image/jpeg"'),json_extract(formats_json,'$."image/png"')) IS NOT NULL
      ON CONFLICT(asset_id,version_number) DO UPDATE SET source_url=excluded.source_url,mime_type=excluded.mime_type`,
      )
      .bind(
        `assetver_cover_gutenberg_${externalId}`,
        `asset_cover_gutenberg_${externalId}`,
        externalId,
      ),
    db
      .prepare("UPDATE digital_assets SET current_version_id=? WHERE id=?")
      .bind(`assetver_cover_gutenberg_${externalId}`, `asset_cover_gutenberg_${externalId}`),
    db
      .prepare(
        `INSERT INTO catalog_search_documents(product_id,external_book_id,title,contributors_text,subjects_text,bookshelves_text,categories_text,languages_text,description,download_count,first_ingested_at,updated_at)
      SELECT ?,c.id,c.title,
        COALESCE((SELECT group_concat(x.name,' ') FROM edition_contributors ec JOIN contributors x ON x.id=ec.contributor_id WHERE ec.edition_id=? ORDER BY ec.position),''),
        COALESCE((SELECT group_concat(s.name,' | ') FROM edition_subjects es JOIN subjects s ON s.id=es.subject_id WHERE es.edition_id=? ORDER BY es.position),''),
        COALESCE((SELECT group_concat(cat.name,' | ') FROM edition_categories ec JOIN categories cat ON cat.id=ec.category_id WHERE ec.edition_id=? AND cat.scheme='gutenberg-bookshelf' ORDER BY ec.position),''),
        COALESCE((SELECT group_concat(cat.name,' | ') FROM edition_categories ec JOIN categories cat ON cat.id=ec.category_id WHERE ec.edition_id=? ORDER BY ec.position),''),
        COALESCE((SELECT group_concat(el.language_code,' ') FROM edition_languages el WHERE el.edition_id=? AND el.kind='content'),''),
        c.summary,c.download_count,c.first_ingested_at,c.updated_at
      FROM gutenberg_source_cache c WHERE c.id=?
      ON CONFLICT(product_id) DO UPDATE SET title=excluded.title,contributors_text=excluded.contributors_text,subjects_text=excluded.subjects_text,bookshelves_text=excluded.bookshelves_text,categories_text=excluded.categories_text,languages_text=excluded.languages_text,description=excluded.description,download_count=excluded.download_count,updated_at=excluded.updated_at`,
      )
      .bind(productId, editionId, editionId, editionId, editionId, editionId, externalId),
    db
      .prepare(
        `UPDATE catalog_search_documents SET
      publisher_text=COALESCE((SELECT pub.name FROM products p JOIN editions e ON e.id=p.edition_id LEFT JOIN publishers pub ON pub.id=e.publisher_id WHERE p.id=?),''),
      imprint_text=COALESCE((SELECT imp.name FROM products p JOIN editions e ON e.id=p.edition_id LEFT JOIN imprints imp ON imp.id=e.imprint_id WHERE p.id=?),''),
      series_text=COALESCE((SELECT group_concat(s.name,' | ') FROM products p JOIN editions e ON e.id=p.edition_id JOIN series_memberships sm ON sm.edition_id=e.id JOIN series s ON s.id=sm.series_id WHERE p.id=?),''),
      isbn13=COALESCE((SELECT e.isbn13 FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?),''),
      format=COALESCE((SELECT p.format FROM products p WHERE p.id=?),'ebook'),
      currency=COALESCE((SELECT o.currency FROM offers o WHERE o.product_id=? AND o.active=1 ORDER BY o.created_at DESC LIMIT 1),'USD'),
      price_minor=COALESCE((SELECT o.amount_minor FROM offers o WHERE o.product_id=? AND o.active=1 ORDER BY o.created_at DESC LIMIT 1),0),
      subscription_eligible=COALESCE((SELECT e.subscription_eligible FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?),0),
      library_eligible=COALESCE((SELECT e.library_eligible FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?),0),
      release_date=(SELECT e.release_date FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?),
      publication_date=(SELECT e.publication_date FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?),
      preorder_date=(SELECT e.preorder_date FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?),
      product_created_at=(SELECT p.created_at FROM products p WHERE p.id=?),product_updated_at=(SELECT p.updated_at FROM products p WHERE p.id=?),
      availability=CASE WHEN EXISTS(SELECT 1 FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=? AND p.storefront_status='active' AND e.release_status IN ('available','preorder')) THEN 'available' ELSE 'unavailable' END,
      suppressed=CASE WHEN EXISTS(SELECT 1 FROM products p WHERE p.id=? AND p.storefront_status='active') THEN 0 ELSE 1 END WHERE product_id=?`,
      )
      .bind(
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
        productId,
      ),
  ];
}

function personalImportStatements(
  db: DB,
  input: {
    id: string;
    userId: string;
    title: string;
    author: string;
    language: string;
    objectKey: string;
    createdAt: string;
  },
) {
  const { workId, editionId, productId } = catalogIds(input.id);
  const contributorId = `con_upload_${input.id}`;
  const assetId = `asset_epub_${input.id}`;
  const versionId = `assetver_epub_${input.id}`;
  return [
    db
      .prepare(
        "INSERT INTO works(id,title,description,created_at,updated_at) VALUES(?,?,'Personal import',?,?)",
      )
      .bind(workId, input.title, input.createdAt, input.createdAt),
    db
      .prepare(
        "INSERT INTO editions(id,work_id,title,description,language,drm_status,downloadable,release_status,created_at,updated_at) VALUES(?,?,?,'Personal import',?,'none',1,'private',?,?)",
      )
      .bind(editionId, workId, input.title, input.language, input.createdAt, input.createdAt),
    db
      .prepare(
        "INSERT INTO products(id,edition_id,sku,format,storefront_status,source_name,source_external_id,created_at,updated_at) VALUES(?,?,?,'ebook','private','upload',?,?,?)",
      )
      .bind(productId, editionId, `UPLOAD-${input.id}`, input.id, input.createdAt, input.createdAt),
    db
      .prepare(
        "INSERT INTO external_identifiers(entity_type,entity_id,scheme,value) VALUES('product',?,'upload',?)",
      )
      .bind(productId, input.id),
    db
      .prepare(
        "INSERT INTO contributors(id,name,sort_name,created_at,updated_at) VALUES(?,?,?,?,?)",
      )
      .bind(contributorId, input.author, input.author, input.createdAt, input.createdAt),
    db
      .prepare(
        "INSERT INTO edition_contributors(edition_id,contributor_id,role,position) VALUES(?,?,'author',0)",
      )
      .bind(editionId, contributorId),
    db
      .prepare("INSERT INTO edition_languages(edition_id,language_code,kind) VALUES(?,?,'content')")
      .bind(editionId, input.language),
    db
      .prepare(
        "INSERT INTO digital_assets(id,edition_id,kind,current_version_id,drm_status,downloadable,created_at,updated_at) VALUES(?,?,'epub',?,'none',1,?,?)",
      )
      .bind(assetId, editionId, versionId, input.createdAt, input.createdAt),
    db
      .prepare(
        "INSERT INTO asset_versions(id,asset_id,version_number,object_key,mime_type,created_at) VALUES(?,?,1,?,'application/epub+zip',?)",
      )
      .bind(versionId, assetId, input.objectKey, input.createdAt),
    db
      .prepare(
        "INSERT INTO personal_imports(id,user_id,product_id,object_key,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(input.id, input.userId, productId, input.objectKey, input.createdAt),
    db
      .prepare(
        "INSERT INTO catalog_search_documents(product_id,external_book_id,title,contributors_text,subjects_text,categories_text,languages_text,description,download_count,first_ingested_at,updated_at) VALUES(?,?,?,?,'Personal import','Personal import',?,'Personal import',0,?,?)",
      )
      .bind(
        productId,
        input.id,
        input.title,
        input.author,
        input.language,
        input.createdAt,
        input.createdAt,
      ),
    db
      .prepare(
        "UPDATE catalog_search_documents SET format='ebook',availability='private',suppressed=1,product_created_at=?,product_updated_at=? WHERE product_id=?",
      )
      .bind(input.createdAt, input.createdAt, productId),
    db
      .prepare(
        "INSERT INTO entitlements(id,user_id,product_id,entitlement_type,status,source,granted_at,updated_at) VALUES(?,?,?,'personal-import','active','upload',?,?)",
      )
      .bind(
        `ent_${crypto.randomUUID()}`,
        input.userId,
        productId,
        input.createdAt,
        input.createdAt,
      ),
    db
      .prepare(
        "INSERT INTO reading_states(user_id,product_id,external_book_id,in_library,status,updated_at) VALUES(?,?,?,1,'want-to-read',?)",
      )
      .bind(input.userId, productId, input.id, input.createdAt),
  ];
}


/* eslint-enable @typescript-eslint/no-explicit-any */


/** QA-private, independently authorizing publisher audiovisual metadata. No public
 * route, caller-supplied SQL, or production lease can reach these mutations. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Historical D1 row shapes in the isolated, QA-leased audiobook owner clone. */
const privateAudioMetadata=(()=>{
  const now=()=>new Date().toISOString();
const id = (p: string) => `${p}_${crypto.randomUUID()}`;
const json = (s: any, f: any) => {
  try {
    return JSON.parse(String(s || ""));
  } catch {
    return f;
  }
};
function stable(value: any): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
function validIsbn13(value: string) {
  if (!/^\d{13}$/.test(value)) return false;
  const sum = value
      .split("")
      .slice(0, 12)
      .reduce((a, n, i) => a + Number(n) * (i % 2 ? 3 : 1), 0),
    check = (10 - (sum % 10)) % 10;
  return check === Number(value[12]);
}
async function publishingEdition(
  db: CoveEnv["DB"],
  userId: string,
  editionId: string,
  write = false,
) {
  const row = await db
    .prepare(
      `SELECT e.*,t.account_id,t.title,t.subtitle,t.description FROM publishing_edition_drafts e JOIN publishing_titles t ON t.id=e.title_id WHERE e.id=?`,
    )
    .bind(editionId)
    .first<any>();
  if (!row || row.format !== "audiobook")
    throw new ApiError(404, "Commercial audiobook edition not found.");
  const m = await db
    .prepare(
      "SELECT role FROM publishing_account_members WHERE account_id=? AND user_id=? AND status='active'",
    )
    .bind(row.account_id, userId)
    .first<any>();
  if (!m || (write && !["owner", "admin", "editor"].includes(String(m.role))))
    throw new ApiError(403, "You do not have permission to manage this audiobook.");
  return row;
}
function requireAudioEditable(edition: any) {
  if (!["draft", "changes_requested"].includes(String(edition.status)))
    throw new ApiError(
      409,
      "Open a publishing update before changing commercial audiobook metadata, files, narrators, or agreements.",
    );
  return edition;
}
async function requireAudioProfile(db: CoveEnv["DB"], editionId: string) {
  const p = await db
    .prepare("SELECT 1 ok FROM commercial_audio_profiles WHERE edition_id=?")
    .bind(editionId)
    .first<any>();
  if (!p)
    throw new ApiError(
      409,
      "Save the commercial audiobook profile before adding narrators, agreements, or audio files.",
    );
}

async function saveCommercialAudioProfile(db: CoveEnv["DB"], userId: string, raw: unknown) {
  const x = z
      .object({
        editionId: z.string().min(1),
        audioPublisher: z.string().trim().min(1).max(240),
        copyrightNotice: z.string().trim().min(1).max(500),
        performanceRightsBasis: z.string().trim().min(10).max(4000),
        performanceRightsEvidenceId: z.string().min(1).nullable(),
        identifierType: z
          .enum(["isbn13", "asin", "ean", "upc", "publisher", "other"])
          .default("isbn13"),
        identifierValue: z.string().trim().min(1).max(120),
        credits: z
          .array(z.object({ role: z.string().min(1).max(80), name: z.string().min(1).max(240) }))
          .max(100)
          .default([]),
        territoryScope: z.record(z.any()).default({ mode: "worldwide" }),
        subscriptionEligible: z.boolean().default(false),
        offlineEligible: z.boolean().default(true),
        coverAssetVersionId: z.string().nullable().optional(),
      })
      .parse(raw),
    e = requireAudioEditable(await publishingEdition(db, userId, x.editionId, true)),
    policy = await db
      .prepare("SELECT id FROM commercial_audio_policy_versions WHERE status='active' LIMIT 1")
      .first<any>();
  if (!policy) throw new ApiError(503, "Commercial audiobook policy is unavailable.");
  if (x.performanceRightsEvidenceId) {
    const ev = await db
      .prepare(
        "SELECT 1 ok FROM publishing_rights_evidence pe JOIN publishing_rights_declarations pd ON pd.id=pe.declaration_id WHERE pe.id=? AND pd.edition_id=? AND pe.verification_status='verified'",
      )
      .bind(x.performanceRightsEvidenceId, x.editionId)
      .first<any>();
    if (!ev)
      throw new ApiError(
        409,
        "Performance-rights evidence must be staff-verified for this edition.",
      );
  }
  if (x.identifierType === "isbn13" && !validIsbn13(x.identifierValue))
    throw new ApiError(400, "Audiobook ISBN-13 is invalid.");
  if (x.subscriptionEligible && !e.subscription_permitted)
    throw new ApiError(
      409,
      "Enable subscription distribution on the edition before marking the audiobook subscription-eligible.",
    );
  const editionTerritory = json(e.territory_scope_json, {});
  if (stable(x.territoryScope) !== stable(editionTerritory))
    throw new ApiError(
      409,
      "Audiobook performance-rights territory must match this edition's distribution territory. Change the edition rights scope first.",
    );
  const at = now();
  await db
    .prepare(
      `INSERT INTO commercial_audio_profiles(edition_id,publishing_account_id,audio_publisher,copyright_notice,performance_rights_basis,performance_rights_evidence_id,identifier_type,identifier_value,credits_json,territory_scope_json,subscription_eligible,offline_eligible,cover_asset_version_id,active_policy_id,qc_status,rights_status,agreements_status,updated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,'pending',?,?) ON CONFLICT(edition_id) DO UPDATE SET audio_publisher=excluded.audio_publisher,copyright_notice=excluded.copyright_notice,performance_rights_basis=excluded.performance_rights_basis,performance_rights_evidence_id=excluded.performance_rights_evidence_id,identifier_type=excluded.identifier_type,identifier_value=excluded.identifier_value,credits_json=excluded.credits_json,territory_scope_json=excluded.territory_scope_json,subscription_eligible=excluded.subscription_eligible,offline_eligible=excluded.offline_eligible,cover_asset_version_id=excluded.cover_asset_version_id,active_policy_id=excluded.active_policy_id,rights_status=excluded.rights_status,updated_at=excluded.updated_at`,
    )
    .bind(
      x.editionId,
      e.account_id,
      x.audioPublisher,
      x.copyrightNotice,
      x.performanceRightsBasis,
      x.performanceRightsEvidenceId,
      x.identifierType,
      x.identifierValue,
      JSON.stringify(x.credits),
      JSON.stringify(x.territoryScope),
      x.subscriptionEligible ? 1 : 0,
      x.offlineEligible ? 1 : 0,
      x.coverAssetVersionId || null,
      policy.id,
      x.performanceRightsEvidenceId ? "verified" : "pending",
      at,
      at,
    )
    .run();
  return { saved: true };
}

async function replaceCommercialAudioNarrators(
  db: CoveEnv["DB"],
  userId: string,
  raw: unknown,
) {
  const x = z
    .object({
      editionId: z.string().min(1),
      narrators: z
        .array(
          z.object({
            displayName: z.string().trim().min(1).max(240),
            narrationType: z.enum(["human", "synthetic", "mixed"]).default("human"),
            syntheticVoiceLabel: z.string().max(240).default(""),
          }),
        )
        .min(1)
        .max(30),
    })
    .parse(raw);
  const e = requireAudioEditable(await publishingEdition(db, userId, x.editionId, true));
  await requireAudioProfile(db, e.id);
  const active = await db
    .prepare("SELECT count(*) n FROM narration_agreements WHERE edition_id=? AND status='active'")
    .bind(x.editionId)
    .first<any>();
  if (Number(active?.n || 0) > 0)
    throw new ApiError(
      409,
      "Narrators with active agreements cannot be replaced. Supersede agreements first.",
    );
  // Validate the complete replacement before any destructive operation.
  for(const n of x.narrators) if(n.narrationType!=="human"&&!n.syntheticVoiceLabel.trim())
    throw new ApiError(400,"Synthetic or mixed narration requires a customer-facing voice label.");
  const at=now(),statements=[
    db.prepare("DELETE FROM commercial_audio_narrators WHERE edition_id=?").bind(x.editionId)
  ];
  for(const [i,n] of x.narrators.entries())
    statements.push(db.prepare(
      "INSERT INTO commercial_audio_narrators(id,edition_id,display_name,narration_type,synthetic_voice_label,billing_order,created_at) VALUES(?,?,?,?,?,?,?)"
    ).bind(id("narr"),x.editionId,n.displayName,n.narrationType,n.syntheticVoiceLabel,i,at));
  // D1 batch is atomic: a failed insertion cannot delete the existing list.
  await db.batch(statements);
  return { saved: true };
}

async function addNarrationAgreement(db: CoveEnv["DB"], userId: string, raw: unknown) {
  const x = z
    .object({
      editionId: z.string().min(1),
      narratorId: z.string().min(1),
      agreementType: z.enum([
        "employment",
        "work_for_hire",
        "license",
        "union",
        "synthetic_voice_license",
        "other",
      ]),
      evidenceId: z.string().min(1),
      territories: z.array(z.string().min(2).max(20)).min(1),
      permittedUses: z
        .array(z.enum(["retail", "subscription", "library", "preview", "offline"]))
        .min(1),
      signedAt: z.string().datetime(),
      expiresAt: z.string().datetime().nullable().optional(),
    })
    .parse(raw);
  const e = requireAudioEditable(await publishingEdition(db, userId, x.editionId, true));
  await requireAudioProfile(db, e.id);
  const n = await db
    .prepare("SELECT * FROM commercial_audio_narrators WHERE id=? AND edition_id=?")
    .bind(x.narratorId, x.editionId)
    .first<any>();
  if (!n) throw new ApiError(404, "Narrator not found.");
  if (n.narration_type !== "human" && x.agreementType !== "synthetic_voice_license")
    throw new ApiError(400, "Synthetic narration requires a synthetic voice license agreement.");
  const ev = await db
    .prepare(
      "SELECT pe.id FROM publishing_rights_evidence pe JOIN publishing_rights_declarations pd ON pd.id=pe.declaration_id WHERE pe.id=? AND pd.edition_id=? AND pe.verification_status='verified'",
    )
    .bind(x.evidenceId, x.editionId)
    .first<any>();
  if (!ev) throw new ApiError(409, "Narration agreement evidence must be staff-verified.");
  const agreementId = id("narragr"),
    at = now();
  await db
    .prepare(
      "INSERT INTO narration_agreements(id,edition_id,narrator_id,agreement_type,evidence_id,territories_json,permitted_uses_json,signed_at,expires_at,status,attested_by_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,'active',?,?)",
    )
    .bind(
      agreementId,
      x.editionId,
      x.narratorId,
      x.agreementType,
      x.evidenceId,
      JSON.stringify(x.territories),
      JSON.stringify(x.permittedUses),
      x.signedAt,
      x.expiresAt || null,
      userId,
      at,
    )
    .run();
  await refreshAgreementStatus(db, x.editionId);
  return { id: agreementId };
}
async function endNarrationAgreement(db: CoveEnv["DB"], userId: string, raw: unknown) {
  const x = z
      .object({
        agreementId: z.string().min(1),
        disposition: z.enum(["terminated", "superseded"]),
        effectiveAt: z.string().datetime().optional(),
        replacementAgreementId: z.string().min(1).nullable().optional(),
        reason: z.string().trim().min(10).max(2000),
      })
      .parse(raw),
    agreement = await db
      .prepare("SELECT * FROM narration_agreements WHERE id=?")
      .bind(x.agreementId)
      .first<any>();
  if (!agreement) throw new ApiError(404, "Narration agreement not found.");
  await publishingEdition(db, userId, String(agreement.edition_id), true);
  const existing = await db
    .prepare("SELECT id FROM narration_agreement_terminations WHERE agreement_id=?")
    .bind(x.agreementId)
    .first<any>();
  if (existing)
    throw new ApiError(
      409,
      "This narration agreement already has an immutable termination/supersession record.",
    );
  if (x.disposition === "superseded") {
    if (!x.replacementAgreementId)
      throw new ApiError(400, "A replacement agreement is required when superseding an agreement.");
    const replacement = await db
      .prepare("SELECT id,narrator_id,edition_id FROM narration_agreements WHERE id=?")
      .bind(x.replacementAgreementId)
      .first<any>();
    if (
      !replacement ||
      replacement.edition_id !== agreement.edition_id ||
      replacement.narrator_id !== agreement.narrator_id
    )
      throw new ApiError(
        409,
        "Replacement agreement must belong to the same edition and narrator.",
      );
  }
  const at = now(),
    effectiveAt = x.effectiveAt || at,
    terminationId = id("narrterm");
  await db
    .prepare(
      "INSERT INTO narration_agreement_terminations(id,agreement_id,disposition,effective_at,replacement_agreement_id,reason,actor_user_id,created_at) VALUES(?,?,?,?,?,?,?,?)",
    )
    .bind(
      terminationId,
      x.agreementId,
      x.disposition,
      effectiveAt,
      x.replacementAgreementId || null,
      x.reason,
      userId,
      at,
    )
    .run();
  await refreshAgreementStatus(db, String(agreement.edition_id));
  return { id: terminationId, effectiveAt };
}
async function refreshAgreementStatus(db: CoveEnv["DB"], editionId: string) {
  const at = now(),
    narrators = await db
      .prepare("SELECT count(*) n FROM commercial_audio_narrators WHERE edition_id=?")
      .bind(editionId)
      .first<any>(),
    covered = await db
      .prepare(
        `SELECT count(DISTINCT na.narrator_id) n FROM narration_agreements na WHERE na.edition_id=? AND na.status='active' AND (na.expires_at IS NULL OR na.expires_at>?) AND NOT EXISTS(SELECT 1 FROM narration_agreement_terminations nt WHERE nt.agreement_id=na.id AND nt.effective_at<=?)`,
      )
      .bind(editionId, at, at)
      .first<any>();
  await db
    .prepare(
      "UPDATE commercial_audio_profiles SET agreements_status=?,updated_at=? WHERE edition_id=?",
    )
    .bind(
      Number(narrators?.n || 0) > 0 && Number(covered?.n || 0) >= Number(narrators?.n || 0)
        ? "verified"
        : "pending",
      at,
      editionId,
    )
    .run();
}


  async function requireAudioUploadEdition(db:CoveEnv["DB"],userId:string,editionId:string){
    const edition=requireAudioEditable(await publishingEdition(db,userId,editionId,true));
    await requireAudioProfile(db,edition.id);
    return edition;
  }
  return {saveCommercialAudioProfile,replaceCommercialAudioNarrators,addNarrationAgreement,
    endNarrationAgreement,requireAudioUploadEdition};
})();
/* eslint-enable @typescript-eslint/no-explicit-any */


/* eslint-disable @typescript-eslint/no-explicit-any -- Typed QA-only staff action ownership, production locked. */
const supportOwnerId=(p:string)=>p+"_"+crypto.randomUUID();
async function executeSupportActionOwned(
  env: CoveEnv,
  staff: StaffContext,
  permission: (p: string) => boolean,
  raw: unknown,
  ownerSql:AuthoritySql,
  ownerTransaction:(fn:()=>ReturnType<typeof denyPaidEntitlement>)=>ReturnType<typeof denyPaidEntitlement>,
) {
  const x = z
      .object({
        caseId: z.string().min(1),
        actionType: z.enum([
          "resend_receipt",
          "refund",
          "restore_entitlement",
          "revoke_entitlement",
          "reset_publication",
          "requeue_download",
          "revoke_device",
          "security_recovery",
          "note_only",
        ]),
        targetId: z.string().min(1),
        reasonCode: z.string().min(2).max(120),
        rationale: z.string().trim().min(10).max(5000),
        idempotencyKey: z.string().min(16).max(200),
        amountMinor: z.number().int().positive().optional(),
      })
      .parse(raw),
    db = env.DB,
    c = await db.prepare("SELECT * FROM support_cases WHERE id=?").bind(x.caseId).first<any>();
  if (!c) throw new ApiError(404, "Support case not found.");
  if (x.actionType === "refund" && !permission("support.refund"))
    throw new ApiError(403, "Staff permission required: support.refund.");
  if (x.actionType === "reset_publication" && !permission("support.publication.manage"))
    throw new ApiError(403, "Staff permission required: support.publication.manage.");
  if (x.actionType === "security_recovery" && !permission("account.recovery.manage"))
    throw new ApiError(403, "Staff permission required: account.recovery.manage.");
  if (
    ["restore_entitlement", "revoke_entitlement"].includes(x.actionType) &&
    !permission("support.entitlement.manage")
  )
    throw new ApiError(403, "Staff permission required: support.entitlement.manage.");
  if (
    ["revoke_device", "requeue_download"].includes(x.actionType) &&
    !permission("support.device.manage")
  )
    throw new ApiError(403, "Staff permission required: support.device.manage.");
  if (x.actionType === "resend_receipt" && !permission("support.receipt.resend"))
    throw new ApiError(403, "Staff permission required: support.receipt.resend.");
  if (x.actionType === "refund") {
    throw new ApiError(503,"Provider-backed support refunds are not independently certified.");
  }
  if (x.actionType === "resend_receipt") {
    const order = await db
      .prepare(
        "SELECT id,user_id,invoice_number,receipt_url,status FROM commerce_orders WHERE id=?",
      )
      .bind(x.targetId)
      .first<any>();
    if (!order) throw new ApiError(404, "Order not found.");
    assertScope(c, order.id, "order");
    assertScope(c, order.user_id, "user");
    const at = now(),
      notificationId = supportOwnerId("notif");
    await db
      .prepare(
        "INSERT OR IGNORE INTO commerce_notifications(id,user_id,notification_type,dedupe_key,title,body,payload_json,created_at) VALUES(?,?,'receipt',?,?,?,?,?)",
      )
      .bind(
        notificationId,
        order.user_id,
        `support-receipt:${x.idempotencyKey}`,
        `Receipt ${order.invoice_number}`,
        `Your Cove receipt ${order.invoice_number} is ready.`,
        JSON.stringify({ orderId: order.id, receiptUrl: order.receipt_url || null }),
        at,
      )
      .run();
    await db
      .prepare(
        "INSERT OR IGNORE INTO publishing_outbox(id,event_type,aggregate_type,aggregate_id,payload_json,status,available_at,created_at) VALUES(?,?,?,?,?,'pending',?,?)",
      )
      .bind(
        "outbox_support_"+(await sha256(x.idempotencyKey)).slice(0,48),
        "support.receipt.resend",
        "order",
        order.id,
        JSON.stringify({
          userId: order.user_id,
          orderId: order.id,
          invoiceNumber: order.invoice_number,
        }),
        at,
        at,
      )
      .run();
    return recordAction(db, staff, { ...x, targetType: "order" }, order, {
      queued: true,
      notificationId,
    });
  }
  if (["restore_entitlement", "revoke_entitlement"].includes(x.actionType)) {
    // A support ticket cannot supply evidence for positive restoration.
    if (x.actionType === "restore_entitlement")
      throw new ApiError(503, "Fresh independent positive rights proof is required.");
    const before = await db.prepare("SELECT * FROM entitlements WHERE id=?")
      .bind(x.targetId).first<any>();
    if (!before) throw new ApiError(404,"Entitlement not found.");
    assertScope(c,before.user_id,"user");
    assertScope(c,before.product_id,"product");
    // Only commercial entitlements have a durable paid-authority epoch.
    // Public-domain/non-paid grants require a separately scoped owner command.
    if (!/^prd_(?!gutenberg_)[a-zA-Z0-9_-]{3,120}$/.test(String(before.product_id)))
      throw new ApiError(503,"No strong owner authority for this entitlement class.");
    const operationId = "support-entitlement:"+(await sha256(x.idempotencyKey));
    const outcome=ownerTransaction(()=>denyPaidEntitlement(ownerSql,{
      entitlementId:String(before.id),userId:String(before.user_id),
      productId:String(before.product_id),operationId
    }));
    if (!outcome.applied) throw new ApiError(409,"An owner revocation superseded this action.");
    await db.batch([
      db.prepare("UPDATE entitlements SET status='revoked',updated_at=? WHERE id=? AND status<>'revoked'")
        .bind(now(),x.targetId),
      db.prepare("UPDATE audio_offline_licenses SET status='revoked',revoked_at=?,revocation_reason='entitlement_revoked' WHERE entitlement_id=? AND status='active'")
        .bind(now(),x.targetId)
    ]);
    const after=await db.prepare("SELECT * FROM entitlements WHERE id=?")
      .bind(x.targetId).first<any>();
    if(!after||after.status!=="revoked")
      throw new ApiError(503,"Owner denial applied but canonical reconciliation is incomplete.");
    return recordAction(db,staff,{...x,targetType:"entitlement"},before,after);
  }
  if (x.actionType === "revoke_device") {
    const before = await db
      .prepare("SELECT * FROM devices WHERE id=?")
      .bind(x.targetId)
      .first<any>();
    if (!before) throw new ApiError(404, "Device not found.");
    assertScope(c, before.user_id, "user");
    await db
      .prepare("UPDATE devices SET revoked_at=COALESCE(revoked_at,?) WHERE id=?")
      .bind(now(), x.targetId)
      .run();
    await db
      .prepare(
        "UPDATE audio_offline_licenses SET status='revoked',revoked_at=?,revocation_reason='support_device_revoke' WHERE device_id=? AND status='active'",
      )
      .bind(now(), x.targetId)
      .run();
    const after = await db
      .prepare("SELECT * FROM devices WHERE id=?")
      .bind(x.targetId)
      .first<any>();
    return recordAction(db, staff, { ...x, targetType: "device" }, before, after);
  }
  if (x.actionType === "reset_publication") {
    const before = await db
      .prepare(
        `SELECT l.*,t.account_id,p.product_id FROM publishing_release_lifecycles l JOIN publishing_edition_drafts e ON e.id=l.publishing_edition_id JOIN publishing_titles t ON t.id=e.title_id LEFT JOIN publishing_publication_versions pv ON pv.id=l.current_publication_version_id LEFT JOIN publishing_publications p ON p.id=pv.publication_id WHERE l.publishing_edition_id=?`,
      )
      .bind(x.targetId)
      .first<any>();
    if (!before) throw new ApiError(404, "Publishing lifecycle not found.");
    assertScope(c, before.account_id, "publisher");
    if (before.product_id) assertScope(c, before.product_id, "product");
    if (["suppressed", "takedown", "retired"].includes(String(before.state)))
      throw new ApiError(
        409,
        "Trust & Safety enforcement cannot be bypassed through customer support.",
      );
    if (["live", "updated"].includes(String(before.state)))
      throw new ApiError(
        409,
        "Live publications must be changed through Publishing Operations, not Customer Support.",
      );
    await db
      .prepare(
        "UPDATE publishing_release_lifecycles SET state='draft',state_reason='support_reset',updated_at=? WHERE publishing_edition_id=?",
      )
      .bind(now(), x.targetId)
      .run();
    await db
      .prepare("UPDATE publishing_edition_drafts SET status='draft',updated_at=? WHERE id=?")
      .bind(now(), x.targetId)
      .run();
    const after = await db
      .prepare("SELECT * FROM publishing_release_lifecycles WHERE publishing_edition_id=?")
      .bind(x.targetId)
      .first<any>();
    return recordAction(db, staff, { ...x, targetType: "publishing_edition" }, before, after);
  }
  if (x.actionType === "requeue_download") {
    const before = await db
      .prepare("SELECT * FROM audio_offline_licenses WHERE id=?")
      .bind(x.targetId)
      .first<any>();
    if (!before) throw new ApiError(404, "Offline license not found.");
    assertScope(c, before.user_id, "user");
    assertScope(c, before.product_id, "product");
    await db
      .prepare(
        "UPDATE audio_offline_licenses SET status='revoked',revoked_at=?,revocation_reason='support_reissue' WHERE id=? AND status='active'",
      )
      .bind(now(), x.targetId)
      .run();
    return recordAction(db, staff, { ...x, targetType: "offline_license" }, before, {
      reissueRequired: true,
    });
  }
  if (x.actionType === "security_recovery") {
    const account = await db
      .prepare("SELECT app_id,email FROM auth_accounts WHERE app_id=?")
      .bind(x.targetId)
      .first<any>();
    if (!account) throw new ApiError(404, "Account not found.");
    assertScope(c, account.app_id, "user");
    const emailHash = await sha256(
      String(account.email || "")
        .trim()
        .toLowerCase(),
    );
    await db
      .prepare(
        "INSERT INTO account_recovery_events(id,user_id,email_hash,event_type,actor_type,actor_user_id,metadata_json,created_at) VALUES(?,?,?,'staff_escalated','staff',?,?,?)",
      )
      .bind(
        supportOwnerId("recovery"),
        account.app_id,
        emailHash,
        staff.userId,
        JSON.stringify({ caseId: x.caseId, reasonCode: x.reasonCode }),
        now(),
      )
      .run();
    return recordAction(
      db,
      staff,
      { ...x, targetType: "user" },
      { id: account.app_id, emailHash },
      { recoveryEscalated: true },
    );
  }
  return recordAction(db, staff, { ...x, targetType: "case" }, {}, { noteOnly: true });
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any -- Private QA-only preorder source transplant; paid positive paths locked. */
const privatePreorder=(()=>{
const now = () => new Date().toISOString();
const uid = (p: string) => `${p}_${crypto.randomUUID()}`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type Actor = { type: "customer" | "publisher" | "staff" | "automation"; id?: string | null };

async function event(
  db: CatalogDB,
  preorderId: string,
  eventType: string,
  actor: Actor,
  payload: Record<string, unknown> = {},
) {
  await db
    .prepare(
      "INSERT INTO preorder_events(id,preorder_id,event_type,actor_type,actor_id,event_json,created_at) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(
      uid("poevt"),
      preorderId,
      eventType,
      actor.type,
      actor.id || null,
      JSON.stringify(payload),
      now(),
    )
    .run();
}

async function member(db: CatalogDB, userId: string, accountId: string) {
  const row = await db
    .prepare(
      "SELECT role FROM publishing_account_members WHERE user_id=? AND account_id=? AND status='active'",
    )
    .bind(userId, accountId)
    .first<any>();
  if (!row) throw new ApiError(403, "You do not have access to this publishing account.");
  return row;
}

async function activePolicy(db: CatalogDB) {
  const row = await db
    .prepare(
      "SELECT * FROM preorder_policy_versions WHERE status='active' ORDER BY version DESC LIMIT 1",
    )
    .first<any>();
  if (!row) throw new ApiError(503, "No active preorder policy is configured.");
  return row;
}

/** Create or refresh the operational preorder plan from an approved Cove publication. */
async function ensurePreorderReleasePlan(
  db: CatalogDB,
  productId: string,
  actorUserId: string | null = null,
) {
  const current = await db
    .prepare(
      "SELECT * FROM preorder_release_plans WHERE product_id=? ORDER BY updated_at DESC LIMIT 1",
    )
    .bind(productId)
    .first<any>();
  const source = await db
    .prepare(
      `SELECT p.id publication_id,p.publishing_account_id,s.edition_id publishing_edition_id,e.release_date,e.preorder_date,e.release_status
    FROM publishing_publications p
    JOIN publishing_submission_snapshots s ON s.id=p.submission_id
    JOIN editions e ON e.id=p.edition_id
    WHERE p.product_id=? ORDER BY p.published_at DESC LIMIT 1`,
    )
    .bind(productId)
    .first<any>();
  if (!source?.release_date) return current || null;
  const releaseAt = new Date(String(source.release_date));
  if (!Number.isFinite(releaseAt.getTime()) || releaseAt.getTime() <= Date.now())
    return current || null;
  const policy = await activePolicy(db);
  const openAt = source.preorder_date ? new Date(String(source.preorder_date)) : new Date();
  if (!Number.isFinite(openAt.getTime()))
    throw new ApiError(409, "The preorder opening date is invalid.");
  const horizon = releaseAt.getTime() - openAt.getTime();
  if (horizon > Number(policy.max_horizon_days) * DAY)
    throw new ApiError(
      409,
      `This preorder exceeds Cove's ${policy.max_horizon_days}-day maximum horizon.`,
    );
  const deadline = new Date(
    releaseAt.getTime() - Number(policy.manuscript_lead_hours) * HOUR,
  ).toISOString();
  const status = openAt.getTime() <= Date.now() ? "open" : "scheduled";
  const rules = (() => {
    try {
      return JSON.parse(String(policy.rules_json || "{}"));
    } catch {
      return {};
    }
  })();
  const paymentTiming =
    rules.paymentTiming === "charge_at_release" ? "charge_at_release" : "charge_now";
  // Deferred capture needs a separately tokenized payment-method vault; do not silently pretend it exists.
  if (paymentTiming === "charge_at_release")
    throw new ApiError(
      503,
      "The active preorder policy requires charge-at-release, but deferred payment vaulting is not enabled on this deployment.",
    );
  const id = current?.id || uid("poplan");
  if (current) {
    const changedRelease =
      String(current.release_at) !== releaseAt.toISOString() ||
      String(current.manuscript_deadline_at) !== deadline;
    if (changedRelease) {
      const affected = Number(
        (
          await db
            .prepare(
              "SELECT COUNT(*) n FROM preorders WHERE release_plan_id=? AND status IN ('paid_pending_release','cancellation_requested')",
            )
            .bind(current.id)
            .first<any>()
        )?.n || 0,
      );
      if (affected > 0) {
        const at = now();
        await db
          .prepare(
            "INSERT INTO preorder_release_changes(id,release_plan_id,previous_release_at,new_release_at,previous_manuscript_deadline_at,new_manuscript_deadline_at,reason,actor_type,actor_id,affected_preorders,created_at) VALUES(?,?,?,?,?,?,?,'automation',?,?,?)",
          )
          .bind(
            uid("poreleasechg"),
            current.id,
            current.release_at,
            releaseAt.toISOString(),
            current.manuscript_deadline_at,
            deadline,
            "Approved publication revision changed the release schedule.",
            actorUserId,
            affected,
            at,
          )
          .run();
        await db
          .prepare(
            "INSERT INTO publishing_outbox(id,event_type,aggregate_type,aggregate_id,payload_json,status,attempts,available_at,created_at) VALUES(?, 'preorder.release_date_changed','preorder_release_plan',?,?,'pending',0,?,?)",
          )
          .bind(
            uid("out"),
            current.id,
            JSON.stringify({
              releasePlanId: current.id,
              previousReleaseAt: current.release_at,
              newReleaseAt: releaseAt.toISOString(),
              affectedPreorders: affected,
            }),
            at,
            at,
          )
          .run();
        if (new Date(String(current.release_at)).getTime() < releaseAt.getTime()) {
          const acct = await db
            .prepare(
              `SELECT t.account_id FROM publishing_edition_drafts e JOIN publishing_titles t ON t.id=e.title_id WHERE e.id=?`,
            )
            .bind(current.publishing_edition_id)
            .first<any>();
          if (acct)
            await db
              .prepare(
                "INSERT INTO publishing_preorder_incidents(id,publishing_account_id,release_plan_id,incident_type,severity,preorder_count,status,notes,created_at) VALUES(?,?,?,'release_delay',? ,?,'open','Approved release date moved later after customer preorders existed.',?)",
              )
              .bind(
                uid("poincident"),
                acct.account_id,
                current.id,
                affected >= 25 ? "restriction" : "warning",
                affected,
                at,
              )
              .run();
        }
      }
    }
    await db
      .prepare(
        `UPDATE preorder_release_plans SET publication_id=?,opens_at=?,release_at=?,manuscript_deadline_at=?,payment_timing=?,price_guarantee_policy=?,policy_version_id=?,status=CASE WHEN status IN ('released','canceled','failed') THEN status ELSE ? END,updated_at=? WHERE id=?`,
      )
      .bind(
        source.publication_id,
        openAt.toISOString(),
        releaseAt.toISOString(),
        deadline,
        paymentTiming,
        rules.priceGuarantee === "none" ? "none" : "lowest_price",
        policy.id,
        status,
        now(),
        id,
      )
      .run();
  } else {
    const at = now();
    await db
      .prepare(
        `INSERT INTO preorder_release_plans(id,publishing_edition_id,product_id,publication_id,opens_at,release_at,manuscript_deadline_at,payment_timing,price_guarantee_policy,cancellation_policy,failure_policy,status,created_by_user_id,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,'customer_until_release','auto_refund_and_penalty',?,?,?,?)`,
      )
      .bind(
        id,
        source.publishing_edition_id,
        productId,
        source.publication_id,
        openAt.toISOString(),
        releaseAt.toISOString(),
        deadline,
        paymentTiming,
        rules.priceGuarantee === "none" ? "none" : "lowest_price",
        status,
        actorUserId,
        at,
        at,
      )
      .run();
    await db
      .prepare("UPDATE preorder_release_plans SET policy_version_id=? WHERE id=?")
      .bind(policy.id, id)
      .run();
  }
  return db.prepare("SELECT * FROM preorder_release_plans WHERE id=?").bind(id).first<any>();
}

async function preorderPurchaseState(
  db: CatalogDB,
  userId: string | null,
  productId: string,
) {
  const product = await db
    .prepare(
      "SELECT p.id,e.release_status,e.release_date,e.preorder_date FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?",
    )
    .bind(productId)
    .first<any>();
  if (!product) throw new ApiError(404, "Product not found.");
  const releaseMs = product.release_date ? new Date(String(product.release_date)).getTime() : 0;
  const isPreorder =
    String(product.release_status) === "preorder" ||
    (Number.isFinite(releaseMs) && releaseMs > Date.now());
  if (!isPreorder)
    return { isPreorder: false, accepting: true, reason: null, plan: null, existing: null };
  const plan = await ensurePreorderReleasePlan(db, productId);
  const existing = userId
    ? await db
        .prepare(
          `SELECT po.*,rp.release_at,rp.opens_at,rp.price_guarantee_policy,rp.cancellation_policy
    FROM preorders po JOIN preorder_release_plans rp ON rp.id=po.release_plan_id
    WHERE po.user_id=? AND po.product_id=? AND po.status IN ('reserved','payment_pending','paid_pending_release','cancellation_requested')
    ORDER BY po.created_at DESC LIMIT 1`,
        )
        .bind(userId, productId)
        .first<any>()
    : null;
  if (!plan)
    return { isPreorder: true, accepting: false, reason: "not_configured", plan: null, existing };
  const opensMs = new Date(String(plan.opens_at)).getTime(),
    planReleaseMs = new Date(String(plan.release_at)).getTime();
  const status = String(plan.status);
  let reason: string | null = null;
  if (existing) reason = "already_preordered";
  else if (!Number.isFinite(opensMs) || opensMs > Date.now()) reason = "not_open";
  else if (!Number.isFinite(planReleaseMs) || planReleaseMs <= Date.now()) reason = "release_due";
  else if (!["open", "locked"].includes(status))
    reason = status === "scheduled" ? "not_open" : `plan_${status}`;
  return { isPreorder: true, accepting: reason === null, reason, plan, existing };
}

async function assertPreorderPurchaseAllowed(
  db: CatalogDB,
  userId: string,
  productId: string,
) {
  const state = await preorderPurchaseState(db, userId, productId);
  if (!state.isPreorder) return state;
  if (state.existing)
    throw new ApiError(409, "You already have an active preorder for this title.");
  if (!state.plan) throw new ApiError(409, "This preorder is not configured for sale yet.");
  if (state.reason === "not_open")
    throw new ApiError(
      409,
      `Preorders open ${new Date(String(state.plan.opens_at)).toLocaleDateString()}.`,
    );
  if (!state.accepting) throw new ApiError(409, "This title is not accepting preorders right now.");
  return state;
}

async function registerPaidPreorder(
  db: CatalogDB,
  input: {
    orderId: string;
    orderItemId: string;
    userId: string;
    productId: string;
    currency: string;
    chargedMinor: number;
  },
) {
  // A pending or caller-marked paid order is NOT independent provider settlement proof.
  throw new ApiError(503, "Preorder registration requires owner-verified Stripe settlement.");
  const existing = await db
    .prepare("SELECT * FROM preorders WHERE order_item_id=?")
    .bind(input.orderItemId)
    .first<any>();
  if (existing) return existing;
  const duplicate = await db
    .prepare(
      "SELECT * FROM preorders WHERE user_id=? AND product_id=? AND status IN ('reserved','payment_pending','paid_pending_release','cancellation_requested') ORDER BY created_at DESC LIMIT 1",
    )
    .bind(input.userId, input.productId)
    .first<any>();
  if (duplicate)
    throw new ApiError(409, "This customer already has an active preorder for this title.");
  const product = await db
    .prepare(
      "SELECT p.*,e.release_status,e.release_date,e.preorder_date FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?",
    )
    .bind(input.productId)
    .first<any>();
  if (!product) throw new ApiError(404, "Product not found.");
  const future =
    product.release_date && new Date(String(product.release_date)).getTime() > Date.now();
  if (String(product.release_status) !== "preorder" && !future) return null;
  const plan = await ensurePreorderReleasePlan(db, input.productId);
  if (!plan || !["open", "scheduled", "locked"].includes(String(plan.status)))
    throw new ApiError(409, "This title is not accepting preorders.");
  if (new Date(String(plan.opens_at)).getTime() > Date.now())
    throw new ApiError(409, "This preorder has not opened yet.");
  if (String(plan.payment_timing) !== "charge_now")
    throw new ApiError(503, "This preorder uses a payment mode that is not enabled.");
  const at = now(),
    preorderId = uid("preorder"),
    charged = Math.max(0, Math.round(input.chargedMinor));
  await db
    .prepare(
      `INSERT INTO preorders(id,release_plan_id,order_item_id,order_id,user_id,product_id,currency,original_price_minor,guaranteed_price_minor,charged_minor,payment_timing,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,'paid_pending_release',?,?)`,
    )
    .bind(
      preorderId,
      plan.id,
      input.orderItemId,
      input.orderId,
      input.userId,
      input.productId,
      input.currency.toUpperCase(),
      charged,
      charged,
      charged,
      plan.payment_timing,
      at,
      at,
    )
    .run();
  await db
    .prepare(
      "UPDATE commerce_order_items SET fulfillment_type='preorder',fulfillment_status='pending_release',preorder_id=?,entitlement_status='pending' WHERE id=?",
    )
    .bind(preorderId, input.orderItemId)
    .run();
  await event(
    db,
    preorderId,
    "paid_and_reserved",
    { type: "customer", id: input.userId },
    { releaseAt: plan.release_at, chargedMinor: charged, currency: input.currency.toUpperCase() },
  );
  await db
    .prepare(
      "INSERT INTO publishing_outbox(id,event_type,aggregate_type,aggregate_id,payload_json,status,attempts,available_at,created_at) VALUES(?, 'preorder.confirmed','preorder',?,?,'pending',0,?,?)",
    )
    .bind(
      uid("out"),
      preorderId,
      JSON.stringify({
        preorderId,
        orderId: input.orderId,
        productId: input.productId,
        userId: input.userId,
        releaseAt: plan.release_at,
      }),
      at,
      at,
    )
    .run();
  return db.prepare("SELECT * FROM preorders WHERE id=?").bind(preorderId).first<any>();
}

async function grantReleaseEntitlement(db: CatalogDB, preorder: any) {
  // No positive paid access or fulfilled preorder without an independently
  // verified Stripe settlement and fresh legal grant, checked by strong owner.
  // This QA-only migration refuses to turn a D1 status into buyer authority.
  throw new ApiError(503, "Preorder release requires independently verified paid owner authorization.");
  const at = now();
  const entId = uid("ent");
  await db
    .prepare(
      `INSERT INTO entitlements(id,user_id,product_id,entitlement_type,status,source,order_item_id,granted_at,updated_at)
    VALUES(?,?,?,'purchase','active','preorder',?,?,?)
    ON CONFLICT(user_id,product_id,entitlement_type) WHERE status='active' DO UPDATE SET status='active',order_item_id=excluded.order_item_id,updated_at=excluded.updated_at`,
    )
    .bind(entId, preorder.user_id, preorder.product_id, preorder.order_item_id, at, at)
    .run();
  const entitlement = await db
    .prepare(
      "SELECT id FROM entitlements WHERE user_id=? AND product_id=? AND entitlement_type='purchase' AND status='active' AND order_item_id=? ORDER BY granted_at DESC LIMIT 1",
    )
    .bind(preorder.user_id, preorder.product_id, preorder.order_item_id)
    .first<any>();
  const product = await db
    .prepare("SELECT source_external_id FROM products WHERE id=?")
    .bind(preorder.product_id)
    .first<any>();
  if (product)
    await db
      .prepare(
        `INSERT INTO reading_states(user_id,product_id,external_book_id,in_library,status,progress,cfi,updated_at)
    VALUES(?,?,?,1,'want-to-read',0,COALESCE((SELECT cfi FROM preview_states WHERE user_id=? AND product_id=?),''),?)
    ON CONFLICT(user_id,product_id) DO UPDATE SET in_library=1,cfi=CASE WHEN reading_states.cfi='' THEN excluded.cfi ELSE reading_states.cfi END,updated_at=excluded.updated_at`,
      )
      .bind(
        preorder.user_id,
        preorder.product_id,
        product.source_external_id,
        preorder.user_id,
        preorder.product_id,
        at,
      )
      .run();
  const lifecycle = await db
    .prepare(
      `SELECT l.id,l.owner_update_policy,l.current_publication_version_id FROM publishing_release_lifecycles l
    JOIN publishing_publication_versions pv ON pv.id=l.current_publication_version_id
    JOIN publishing_publications p ON p.id=pv.publication_id WHERE p.product_id=? LIMIT 1`,
    )
    .bind(preorder.product_id)
    .first<any>();
  if (
    entitlement?.id &&
    lifecycle?.current_publication_version_id &&
    lifecycle.owner_update_policy !== "auto_update"
  ) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO publishing_entitlement_version_pins(entitlement_id,lifecycle_id,publication_version_id,policy_at_grant,pinned_at,updated_at) VALUES(?,?,?,?,?,?)`,
      )
      .bind(
        entitlement.id,
        lifecycle.id,
        lifecycle.current_publication_version_id,
        lifecycle.owner_update_policy,
        at,
        at,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO publishing_owner_version_events(id,entitlement_id,lifecycle_id,from_publication_version_id,to_publication_version_id,action,actor_user_id,created_at)
      SELECT ?,?,?,?,?, 'grant_pin',?,? WHERE NOT EXISTS(SELECT 1 FROM publishing_owner_version_events WHERE entitlement_id=? AND action='grant_pin')`,
      )
      .bind(
        uid("ownevt"),
        entitlement.id,
        lifecycle.id,
        null,
        lifecycle.current_publication_version_id,
        preorder.user_id,
        at,
        entitlement.id,
      )
      .run();
  }
  await materializeOwnerOwnershipRecord(db,{entitlementId:String(entitlement?.id||entId),
    userId:String(preorder.user_id),productId:String(preorder.product_id)});
  await db
    .prepare(
      "UPDATE commerce_order_items SET entitlement_status='granted',fulfillment_status='fulfilled' WHERE id=?",
    )
    .bind(preorder.order_item_id)
    .run();
  await db
    .prepare(
      "UPDATE preorders SET status='released',entitlement_id=?,released_at=?,updated_at=? WHERE id=? AND status='paid_pending_release'",
    )
    .bind(entitlement?.id || entId, at, at, preorder.id)
    .run();
  await event(
    db,
    preorder.id,
    "released",
    { type: "automation" },
    { entitlementId: entitlement?.id || entId },
  );
  await db
    .prepare(
      "INSERT INTO publishing_outbox(id,event_type,aggregate_type,aggregate_id,payload_json,status,attempts,available_at,created_at) VALUES(?, 'preorder.released','preorder',?,?,'pending',0,?,?)",
    )
    .bind(
      uid("out"),
      preorder.id,
      JSON.stringify({
        preorderId: preorder.id,
        userId: preorder.user_id,
        productId: preorder.product_id,
      }),
      at,
      at,
    )
    .run();
  try {
    const product = await db
      .prepare(
        "SELECT e.title,p.source_external_id FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.id=?",
      )
      .bind(preorder.product_id)
      .first<any>();
    await emitNotification(db, {
      userId: String(preorder.user_id),
      eventType: "preorder_released",
      dedupeKey: `preorder-released:${preorder.id}`,
      title: `Preorder released: ${product?.title || "Your book"}`,
      body: "Your preorder is now available in your Cove library.",
      productId: String(preorder.product_id),
      subjectType: "preorder",
      subjectId: String(preorder.id),
      actionUrl: product?.source_external_id
        ? `/book/${encodeURIComponent(product.source_external_id)}`
        : "/library",
      payload: { preorderId: preorder.id, productId: preorder.product_id },
    });
  } catch (e) {
    console.error("Preorder release notification enqueue failed", e);
  }
}

async function updatePreorderLowestPrice(
  db: CatalogDB,
  productId: string,
  reason = "lowest_price_guarantee",
) {
  const rows = (
    await db
      .prepare(
        `SELECT po.*,rp.price_guarantee_policy FROM preorders po JOIN preorder_release_plans rp ON rp.id=po.release_plan_id
    WHERE po.product_id=? AND po.status='paid_pending_release' AND rp.price_guarantee_policy='lowest_price'`,
      )
      .bind(productId)
      .all<any>()
  ).results;
  let adjusted = 0;
  for (const po of rows) {
    const decision = await resolvePricingDecision(db, productId, "US", {
      userId: po.user_id,
      persist: false,
    });
    if (!decision || String(decision.currency).toUpperCase() !== String(po.currency).toUpperCase())
      continue;
    const next = Math.max(0, Number(decision.amountMinor));
    const previous = Number(po.guaranteed_price_minor);
    if (next >= previous) continue;
    const delta = previous - next,
      at = now(),
      jobId = uid("porefund");
    await db
      .prepare(
        "INSERT INTO preorder_refund_jobs(id,preorder_id,order_id,amount_minor,currency,reason,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,'queued',0,?,?)",
      )
      .bind(jobId, po.id, po.order_id, delta, po.currency, "preorder_price_guarantee", at, at)
      .run();
    await db
      .prepare(
        "INSERT INTO preorder_price_adjustments(id,preorder_id,previous_guaranteed_minor,new_guaranteed_minor,adjustment_minor,reason,refund_job_id,created_at) VALUES(?,?,?,?,?,?,?,?)",
      )
      .bind(uid("poadj"), po.id, previous, next, delta, reason, jobId, at)
      .run();
    await db
      .prepare("UPDATE preorders SET guaranteed_price_minor=?,updated_at=? WHERE id=?")
      .bind(next, at, po.id)
      .run();
    await event(
      db,
      po.id,
      "price_guarantee_lowered",
      { type: "automation" },
      { previousMinor: previous, newMinor: next, refundMinor: delta, refundJobId: jobId },
    );
    adjusted++;
  }
  return { productId, adjusted };
}

async function customerCancelPreorder(db: CatalogDB, userId: string, preorderId: string) {
  const po = await db
    .prepare(
      `SELECT po.*,rp.release_at,rp.cancellation_policy FROM preorders po JOIN preorder_release_plans rp ON rp.id=po.release_plan_id WHERE po.id=? AND po.user_id=?`,
    )
    .bind(preorderId, userId)
    .first<any>();
  if (!po) throw new ApiError(404, "Preorder not found.");
  if (["customer_canceled", "refunded"].includes(po.status))
    return { preorderId, status: po.status };
  if (po.status !== "paid_pending_release")
    throw new ApiError(409, "This preorder can no longer be canceled.");
  if (
    String(po.cancellation_policy) !== "customer_until_release" ||
    new Date(String(po.release_at)).getTime() <= Date.now()
  )
    throw new ApiError(409, "The cancellation window has closed.");
  const at = now(),
    jobId = uid("porefund"),
    amount = Number(po.guaranteed_price_minor);
  await db
    .prepare(
      "UPDATE preorders SET status='cancellation_requested',canceled_at=?,updated_at=? WHERE id=?",
    )
    .bind(at, at, po.id)
    .run();
  await db
    .prepare(
      "INSERT INTO preorder_refund_jobs(id,preorder_id,order_id,amount_minor,currency,reason,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,'customer_preorder_cancellation','queued',0,?,?)",
    )
    .bind(jobId, po.id, po.order_id, amount, po.currency, at, at)
    .run();
  await event(
    db,
    po.id,
    "cancellation_requested",
    { type: "customer", id: userId },
    { refundJobId: jobId, amountMinor: amount },
  );
  return { preorderId, status: "cancellation_requested", refundJobId: jobId };
}

async function publisherCancelReleasePlan(db: CatalogDB, userId: string, raw: unknown) {
  const x = z
    .object({
      accountId: z.string().min(1),
      releasePlanId: z.string().min(1),
      reason: z.string().trim().min(3).max(1000),
    })
    .parse(raw);
  await member(db, userId, x.accountId);
  const plan = await db
    .prepare(
      `SELECT rp.*,t.account_id FROM preorder_release_plans rp JOIN publishing_edition_drafts e ON e.id=rp.publishing_edition_id JOIN publishing_titles t ON t.id=e.title_id WHERE rp.id=?`,
    )
    .bind(x.releasePlanId)
    .first<any>();
  if (!plan || plan.account_id !== x.accountId)
    throw new ApiError(404, "Preorder release plan not found.");
  if (["released", "canceled", "failed"].includes(plan.status))
    throw new ApiError(409, "This release plan is already closed.");
  const preorders = (
    await db
      .prepare(
        "SELECT * FROM preorders WHERE release_plan_id=? AND status IN ('paid_pending_release','cancellation_requested')",
      )
      .bind(plan.id)
      .all<any>()
  ).results;
  const at = now();
  await db
    .prepare("UPDATE preorder_release_plans SET status='canceled',updated_at=? WHERE id=?")
    .bind(at, plan.id)
    .run();
  for (const po of preorders) {
    const amount = Number(po.guaranteed_price_minor),
      jobId = uid("porefund");
    await db
      .prepare(
        "UPDATE preorders SET status='publisher_canceled',canceled_at=?,updated_at=? WHERE id=?",
      )
      .bind(at, at, po.id)
      .run();
    await db
      .prepare(
        "INSERT INTO preorder_refund_jobs(id,preorder_id,order_id,amount_minor,currency,reason,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,'publisher_preorder_cancellation','queued',0,?,?)",
      )
      .bind(jobId, po.id, po.order_id, amount, po.currency, at, at)
      .run();
    await event(
      db,
      po.id,
      "publisher_canceled",
      { type: "publisher", id: userId },
      { reason: x.reason, refundJobId: jobId, amountMinor: amount },
    );
  }
  await db
    .prepare(
      "INSERT INTO publishing_preorder_incidents(id,publishing_account_id,release_plan_id,incident_type,severity,preorder_count,status,notes,created_at) VALUES(?,?,?,'publisher_cancellation',? ,?,'open',?,?)",
    )
    .bind(
      uid("poincident"),
      x.accountId,
      plan.id,
      preorders.length >= 25 ? "severe" : "warning",
      preorders.length,
      x.reason,
      at,
    )
    .run();
  return { releasePlanId: plan.id, canceled: preorders.length };
}

async function leasePreorderRefundJobs(db: CatalogDB, raw: unknown) {
  const x = z
    .object({
      workerId: z.string().min(3).max(120),
      limit: z.number().int().min(1).max(100).default(20),
      leaseSeconds: z.number().int().min(30).max(1800).default(300),
    })
    .parse(raw);
  const at = now(),
    expiry = new Date(Date.now() + x.leaseSeconds * 1000).toISOString(),
    jobs: any[] = [];
  const candidates = (
    await db
      .prepare(
        "SELECT * FROM preorder_refund_jobs WHERE status='queued' OR (status='leased' AND lease_expires_at<?) ORDER BY created_at LIMIT ?",
      )
      .bind(at, x.limit)
      .all<any>()
  ).results;
  for (const row of candidates) {
    const token = `${x.workerId}:${crypto.randomUUID()}`;
    const result: any = await db
      .prepare(
        "UPDATE preorder_refund_jobs SET status='leased',lease_token=?,lease_expires_at=?,attempt_count=attempt_count+1,updated_at=? WHERE id=? AND (status='queued' OR (status='leased' AND lease_expires_at<?))",
      )
      .bind(token, expiry, at, row.id, at)
      .run();
    if (Number(result?.meta?.changes ?? result?.changes ?? 0) === 1)
      jobs.push({ ...row, status: "leased", lease_token: token, lease_expires_at: expiry });
  }
  return { jobs };
}

async function completePreorderRefundJob(db: CatalogDB, raw: unknown) {
  const x = z
    .object({
      jobId: z.string().min(1),
      leaseToken: z.string().min(1),
      success: z.boolean(),
      providerRefundId: z.string().nullable().optional(),
      error: z.string().max(2000).default(""),
    })
    .parse(raw);
  const row = await db
    .prepare("SELECT * FROM preorder_refund_jobs WHERE id=? AND status='leased' AND lease_token=?")
    .bind(x.jobId, x.leaseToken)
    .first<any>();
  if (!row) throw new ApiError(409, "Preorder refund lease is no longer valid.");
  if (x.success) throw new ApiError(503,"Preorder refund success requires owner-verified Stripe refund evidence.");
  const at = now();
  if (x.success) {
    await db
      .prepare(
        "UPDATE preorder_refund_jobs SET status='succeeded',provider_refund_id=?,lease_token=NULL,lease_expires_at=NULL,last_error='',updated_at=? WHERE id=?",
      )
      .bind(x.providerRefundId || null, at, row.id)
      .run();
    await db
      .prepare(
        "UPDATE preorders SET status='refunded',updated_at=? WHERE id=? AND status IN ('cancellation_requested','publisher_canceled','delivery_failed','paid_pending_release')",
      )
      .bind(at, row.preorder_id)
      .run();
    await event(
      db,
      row.preorder_id,
      "refund_completed",
      { type: "automation" },
      {
        refundJobId: row.id,
        providerRefundId: x.providerRefundId || null,
        amountMinor: row.amount_minor,
      },
    );
  } else {
    const terminal = Number(row.attempt_count) >= 8;
    await db
      .prepare(
        "UPDATE preorder_refund_jobs SET status=?,lease_token=NULL,lease_expires_at=NULL,last_error=?,updated_at=? WHERE id=?",
      )
      .bind(terminal ? "failed" : "queued", x.error || "refund failed", at, row.id)
      .run();
    await event(
      db,
      row.preorder_id,
      terminal ? "refund_failed_terminal" : "refund_retry_queued",
      { type: "automation" },
      { refundJobId: row.id, error: x.error },
    );
  }
  return {
    jobId: row.id,
    status: x.success ? "succeeded" : Number(row.attempt_count) >= 8 ? "failed" : "queued",
  };
}

async function advancePreorders(db: CatalogDB) {
  const at = now(),
    ts = Date.now();
  // All-or-nothing preflight: do not mark a plan released or partially
  // transition a paid preorder when independent access proof is unavailable.
  const due=await db.prepare("SELECT rp.id FROM preorder_release_plans rp JOIN preorders p ON p.release_plan_id=rp.id WHERE rp.release_at<=? AND rp.status IN ('scheduled','open','locked') AND p.status='paid_pending_release' LIMIT 1").bind(at).first<any>();
  if(due) throw new ApiError(503,"Paid preorder release requires independently verified owner settlement and legal authority.");

  let opened = 0,
    locked = 0,
    released = 0,
    failed = 0;
  const plans = (
    await db
      .prepare(
        "SELECT * FROM preorder_release_plans WHERE status IN ('scheduled','open','locked') ORDER BY release_at LIMIT 500",
      )
      .all<any>()
  ).results;
  for (const plan of plans) {
    const openMs = new Date(String(plan.opens_at)).getTime(),
      deadlineMs = new Date(String(plan.manuscript_deadline_at)).getTime(),
      releaseMs = new Date(String(plan.release_at)).getTime();
    if (plan.status === "scheduled" && openMs <= ts) {
      await db
        .prepare("UPDATE preorder_release_plans SET status='open',updated_at=? WHERE id=?")
        .bind(at, plan.id)
        .run();
      opened++;
    }
    if (["scheduled", "open"].includes(plan.status) && deadlineMs <= ts && releaseMs > ts) {
      await db
        .prepare("UPDATE preorder_release_plans SET status='locked',updated_at=? WHERE id=?")
        .bind(at, plan.id)
        .run();
      locked++;
    }
    if (releaseMs > ts) continue;
    const ready = await db
      .prepare(
        `SELECT 1 ok FROM publishing_publications p JOIN publishing_submission_snapshots s ON s.id=p.submission_id
      WHERE p.id=? AND s.status='published' LIMIT 1`,
      )
      .bind(plan.publication_id)
      .first<any>();
    if (!ready) {
      const affected = (
        await db
          .prepare(
            "SELECT * FROM preorders WHERE release_plan_id=? AND status='paid_pending_release'",
          )
          .bind(plan.id)
          .all<any>()
      ).results;
      await db
        .prepare("UPDATE preorder_release_plans SET status='failed',updated_at=? WHERE id=?")
        .bind(at, plan.id)
        .run();
      const account = await db
        .prepare(
          `SELECT t.account_id FROM publishing_edition_drafts e JOIN publishing_titles t ON t.id=e.title_id WHERE e.id=?`,
        )
        .bind(plan.publishing_edition_id)
        .first<any>();
      if (account)
        await db
          .prepare(
            "INSERT INTO publishing_preorder_incidents(id,publishing_account_id,release_plan_id,incident_type,severity,preorder_count,status,notes,created_at) VALUES(?,?,?,'delivery_failure',? ,?,'open','Release artifact was not publication-ready at release time.',?)",
          )
          .bind(
            uid("poincident"),
            account.account_id,
            plan.id,
            affected.length >= 25 ? "severe" : "restriction",
            affected.length,
            at,
          )
          .run();
      for (const po of affected) {
        const jobId = uid("porefund"),
          amount = Number(po.guaranteed_price_minor);
        await db
          .prepare("UPDATE preorders SET status='delivery_failed',updated_at=? WHERE id=?")
          .bind(at, po.id)
          .run();
        await db
          .prepare(
            "INSERT INTO preorder_refund_jobs(id,preorder_id,order_id,amount_minor,currency,reason,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,'preorder_delivery_failure','queued',0,?,?)",
          )
          .bind(jobId, po.id, po.order_id, amount, po.currency, at, at)
          .run();
        await event(db, po.id, "delivery_failed", { type: "automation" }, { refundJobId: jobId });
      }
      failed++;
      continue;
    }
    const paid = (
      await db
        .prepare(
          "SELECT * FROM preorders WHERE release_plan_id=? AND status='paid_pending_release'",
        )
        .bind(plan.id)
        .all<any>()
    ).results;
    for (const po of paid) await grantReleaseEntitlement(db, po);
    await db
      .prepare("UPDATE preorder_release_plans SET status='released',updated_at=? WHERE id=?")
      .bind(at, plan.id)
      .run();
    released += paid.length;
  }
  return { opened, locked, released, failed };
}

async function publisherPreorderDashboard(db: CatalogDB, userId: string, accountId: string) {
  await member(db, userId, accountId);
  const [plans, statuses, incidents] = await Promise.all([
    db
      .prepare(
        `SELECT rp.*,e.title publishing_title,(SELECT COUNT(*) FROM preorders po WHERE po.release_plan_id=rp.id) preorder_count,(SELECT COALESCE(SUM(po.guaranteed_price_minor),0) FROM preorders po WHERE po.release_plan_id=rp.id AND po.status NOT IN ('refunded','customer_canceled')) booked_minor
      FROM preorder_release_plans rp JOIN publishing_edition_drafts e ON e.id=rp.publishing_edition_id JOIN publishing_titles t ON t.id=e.title_id WHERE t.account_id=? ORDER BY rp.release_at DESC`,
      )
      .bind(accountId)
      .all<any>(),
    db
      .prepare(
        `SELECT po.status,COUNT(*) units,COALESCE(SUM(po.guaranteed_price_minor),0) value_minor,po.currency FROM preorders po JOIN preorder_release_plans rp ON rp.id=po.release_plan_id JOIN publishing_edition_drafts e ON e.id=rp.publishing_edition_id JOIN publishing_titles t ON t.id=e.title_id WHERE t.account_id=? GROUP BY po.status,po.currency`,
      )
      .bind(accountId)
      .all<any>(),
    db
      .prepare(
        "SELECT * FROM publishing_preorder_incidents WHERE publishing_account_id=? ORDER BY created_at DESC LIMIT 100",
      )
      .bind(accountId)
      .all<any>(),
  ]);
  return { plans: plans.results, statusSummary: statuses.results, incidents: incidents.results };
}

async function customerPreorders(db: CatalogDB, userId: string) {
  const rows = (
    await db
      .prepare(
        `SELECT po.*,rp.release_at,rp.opens_at,rp.price_guarantee_policy,rp.cancellation_policy,e.title,p.format FROM preorders po JOIN preorder_release_plans rp ON rp.id=po.release_plan_id JOIN products p ON p.id=po.product_id JOIN editions e ON e.id=p.edition_id WHERE po.user_id=? ORDER BY po.created_at DESC LIMIT 250`,
      )
      .bind(userId)
      .all<any>()
  ).results;
  return { preorders: rows };
}

return {ensurePreorderReleasePlan,registerPaidPreorder,updatePreorderLowestPrice,
 customerCancelPreorder,publisherCancelReleasePlan,leasePreorderRefundJobs,
 completePreorderRefundJob,advancePreorders};
})();
/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any -- Historical trust rights SQL is private to the QA lease. */
const privateTrust=(()=>{
 const dispatchPublishingOwnerValidationJob=async (_db:unknown,_kind:unknown,_input:unknown):Promise<never>=>{throw new ApiError(503,"Private rights scan lease is not delegated from a private owner.");};

const now = () => new Date().toISOString();
const id = (p: string) => `${p}_${crypto.randomUUID()}`;
const clean = (v: unknown, max = 4000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const origin = z.enum(["human", "ai_assisted", "ai_generated", "mixed"]);
const optionalOrigin = z.enum(["human", "ai_assisted", "ai_generated", "mixed", "not_applicable"]);
const FORE_RIGHTS_POLICY_VERSION = "fore-rights-v1";
const FORE_AI_POLICY_VERSION = "fore-ai-content-v1";
const addressSchema = z.object({
  line1: z.string().trim().min(2).max(240),
  line2: z.string().trim().max(240).default(""),
  city: z.string().trim().min(1).max(160),
  region: z.string().trim().max(160).default(""),
  postalCode: z.string().trim().min(2).max(32),
  countryCode: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((v) => v.toUpperCase()),
});

async function member(
  db: PublishingDB,
  userId: string,
  accountId: string,
  min: "analyst" | "editor" | "admin" | "owner" = "analyst",
) {
  const rank: any = { analyst: 1, editor: 2, finance: 2, admin: 3, owner: 4 };
  const m = await db
    .prepare(
      "SELECT role FROM publishing_account_members WHERE account_id=? AND user_id=? AND status='active'",
    )
    .bind(accountId, userId)
    .first<any>();
  if (!m || rank[String(m.role)] < rank[min])
    throw new ApiError(403, "You do not have permission to perform this publishing action.");
  return m;
}
async function edition(db: PublishingDB, editionId: string) {
  const r = await db
    .prepare(
      `SELECT e.*,t.account_id,t.title FROM publishing_edition_drafts e JOIN publishing_titles t ON t.id=e.title_id WHERE e.id=?`,
    )
    .bind(editionId)
    .first<any>();
  if (!r) throw new ApiError(404, "Publishing edition not found.");
  return r;
}
async function audit(
  db: PublishingDB,
  accountId: string | null,
  userId: string | null,
  type: string,
  entityId: string,
  action: string,
  meta: unknown = {},
) {
  await db
    .prepare(
      "INSERT INTO publishing_audit_events(id,account_id,actor_user_id,entity_type,entity_id,action,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)",
    )
    .bind(id("pubaudit"), accountId, userId, type, entityId, action, JSON.stringify(meta), now())
    .run();
}

async function requireActivePolicy(db: PublishingDB, policyKey: string, version: string) {
  const row = await db
    .prepare(
      "SELECT policy_key,version,title,status,summary,rules_json,effective_at,published_at FROM publishing_policy_versions WHERE policy_key=? AND version=? AND status='active'",
    )
    .bind(policyKey, version)
    .first<any>();
  if (!row)
    throw new ApiError(
      503,
      `Cove policy ${policyKey} ${version} is not active; publishing signatures are temporarily unavailable until policy configuration is reconciled.`,
    );
  return row;
}

async function publicPublishingPolicies(db: PublishingDB) {
  const rows = (
    await db
      .prepare(
        "SELECT policy_key,version,title,summary,rules_json,effective_at,published_at FROM publishing_policy_versions WHERE status='active' ORDER BY policy_key",
      )
      .all<any>()
  ).results;
  return {
    policies: rows.map((r: any) => ({
      ...r,
      rules: (() => {
        try {
          return JSON.parse(String(r.rules_json || "{}"));
        } catch {
          return {};
        }
      })(),
    })),
  };
}

async function signPublishingRightsDeclaration(
  db: PublishingDB,
  userId: string,
  raw: unknown,
) {
  const x = z
    .object({
      editionId: z.string().min(1),
      rightsBasis: z.enum(["owned", "licensed", "public_domain"]),
      authorityType: z.enum([
        "copyright_owner",
        "exclusive_licensee",
        "nonexclusive_licensee",
        "authorized_agent",
        "public_domain_republisher",
      ]),
      rightsOwnerName: z.string().trim().min(2).max(240),
      sourceWorkTitle: z.string().max(500).default(""),
      sourceWorkAuthor: z.string().max(500).default(""),
      sourceWorkIdentifier: z.string().max(500).default(""),
      territoryScope: z.record(z.string(), z.unknown()).default({ mode: "worldwide", exclude: [] }),
      rightsStartAt: z.string().datetime().nullable().optional(),
      rightsEndAt: z.string().datetime().nullable().optional(),
      rightsSummary: z.string().max(5000).default(""),
      authorityAttestation: z.literal(true),
      noInfringementAttestation: z.literal(true),
      evidenceCompleteAttestation: z.literal(true),
      signatureName: z.string().trim().min(2).max(240),
    })
    .parse(raw);
  const e = await edition(db, x.editionId);
  await member(db, userId, String(e.account_id), "editor");
  await requireActivePolicy(db, "publisher_rights", FORE_RIGHTS_POLICY_VERSION);
  if (!["draft", "changes_requested"].includes(String(e.status)))
    throw new ApiError(409, "Open a new revision before changing the signed rights declaration.");
  if (x.rightsBasis !== String(e.rights_basis))
    throw new ApiError(400, "The declaration rights basis must match the edition rights basis.");
  if (x.rightsStartAt && x.rightsEndAt && x.rightsEndAt <= x.rightsStartAt)
    throw new ApiError(400, "Rights end date must follow the start date.");
  const prior = await db
    .prepare("SELECT id FROM publishing_rights_declarations WHERE edition_id=? AND revision=?")
    .bind(e.id, e.revision)
    .first<any>();
  if (prior)
    throw new ApiError(
      409,
      "This revision already has a signed immutable rights declaration. Open a new revision to replace it.",
    );
  const declarationId = id("rightsdecl"),
    at = now();
  await db
    .prepare(
      `INSERT INTO publishing_rights_declarations(id,edition_id,account_id,revision,policy_version,rights_basis,authority_type,rights_owner_name,source_work_title,source_work_author,source_work_identifier,territory_scope_json,rights_start_at,rights_end_at,rights_summary,authority_attestation,no_infringement_attestation,evidence_complete_attestation,signature_name,signed_by_user_id,signed_at,status,created_at) VALUES(?,?,?,?, ?,?,?,?,?,?,?,?,?,?,?,1,1,1,?,?,?,'signed',?)`,
    )
    .bind(
      declarationId,
      e.id,
      e.account_id,
      e.revision,
      FORE_RIGHTS_POLICY_VERSION,
      x.rightsBasis,
      x.authorityType,
      x.rightsOwnerName,
      x.sourceWorkTitle,
      x.sourceWorkAuthor,
      x.sourceWorkIdentifier,
      JSON.stringify(x.territoryScope),
      x.rightsStartAt || null,
      x.rightsEndAt || null,
      x.rightsSummary,
      x.signatureName,
      userId,
      at,
      at,
    )
    .run();
  await audit(db, String(e.account_id), userId, "rights_declaration", declarationId, "signed", {
    editionId: e.id,
    revision: e.revision,
    rightsBasis: x.rightsBasis,
    policyVersion: FORE_RIGHTS_POLICY_VERSION,
  });
  return {
    id: declarationId,
    editionId: e.id,
    revision: Number(e.revision),
    policyVersion: FORE_RIGHTS_POLICY_VERSION,
  };
}

async function signPublishingAiDisclosure(db: PublishingDB, userId: string, raw: unknown) {
  const x = z
    .object({
      editionId: z.string().min(1),
      textOrigin: origin,
      coverOrigin: optionalOrigin,
      narrationOrigin: optionalOrigin,
      translationOrigin: optionalOrigin,
      syntheticVoiceLabel: z.string().max(240).default(""),
      modelNames: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
      generationNotes: z.string().max(5000).default(""),
      humanEditorialReviewAttestation: z.literal(true),
      rightsResponsibilityAttestation: z.literal(true),
      nonSpamAttestation: z.literal(true),
      signatureName: z.string().trim().min(2).max(240),
    })
    .parse(raw);
  const e = await edition(db, x.editionId);
  await member(db, userId, String(e.account_id), "editor");
  await requireActivePolicy(db, "ai_content", FORE_AI_POLICY_VERSION);
  if (!["draft", "changes_requested"].includes(String(e.status)))
    throw new ApiError(
      409,
      "Open a new revision before changing the signed AI-content disclosure.",
    );
  if (
    e.format === "audiobook" &&
    ["ai_generated", "mixed"].includes(x.narrationOrigin) &&
    !x.syntheticVoiceLabel.trim()
  )
    throw new ApiError(
      400,
      "AI-generated or mixed narration requires a customer-facing synthetic voice label.",
    );
  const prior = await db
    .prepare("SELECT id FROM publishing_ai_disclosures WHERE edition_id=? AND revision=?")
    .bind(e.id, e.revision)
    .first<any>();
  if (prior)
    throw new ApiError(
      409,
      "This revision already has a signed immutable AI-content disclosure. Open a new revision to replace it.",
    );
  const disclosureId = id("aidisc"),
    at = now();
  await db
    .prepare(
      `INSERT INTO publishing_ai_disclosures(id,edition_id,account_id,revision,policy_version,text_origin,cover_origin,narration_origin,translation_origin,synthetic_voice_label,model_names_json,generation_notes,human_editorial_review_attestation,rights_responsibility_attestation,non_spam_attestation,signature_name,signed_by_user_id,signed_at,created_at) VALUES(?,?,?,?, ?,?,?,?,?,?,?,?,1,1,1,?,?,?,?)`,
    )
    .bind(
      disclosureId,
      e.id,
      e.account_id,
      e.revision,
      FORE_AI_POLICY_VERSION,
      x.textOrigin,
      x.coverOrigin,
      x.narrationOrigin,
      x.translationOrigin,
      x.syntheticVoiceLabel,
      JSON.stringify(x.modelNames),
      x.generationNotes,
      x.signatureName,
      userId,
      at,
      at,
    )
    .run();
  await audit(db, String(e.account_id), userId, "ai_disclosure", disclosureId, "signed", {
    editionId: e.id,
    revision: e.revision,
    policyVersion: FORE_AI_POLICY_VERSION,
    textOrigin: x.textOrigin,
    coverOrigin: x.coverOrigin,
    narrationOrigin: x.narrationOrigin,
  });
  return {
    id: disclosureId,
    editionId: e.id,
    revision: Number(e.revision),
    policyVersion: FORE_AI_POLICY_VERSION,
  };
}

async function uploadRightsEvidence(
  env: PublishingEnv,
  userId: string,
  input: {
    declarationId: string;
    evidenceType: string;
    description?: string;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    issuedBy?: string;
    issuedAt?: string | null;
    expiresAt?: string | null;
  },
) {
  if (!env.BUCKET) throw new ApiError(503, "Publishing evidence storage is not configured.");
  const x = z
    .object({
      declarationId: z.string().min(1),
      evidenceType: z.enum([
        "license",
        "assignment",
        "contract",
        "registration",
        "permission",
        "public_domain_source",
        "identity_authority",
        "other",
      ]),
      description: z.string().max(2000).default(""),
      filename: z.string().trim().min(1).max(240),
      mimeType: z.string().max(160),
      issuedBy: z.string().max(240).default(""),
      issuedAt: z.string().datetime().nullable().optional(),
      expiresAt: z.string().datetime().nullable().optional(),
    })
    .parse({ ...input, bytes: undefined });
  const allowedEvidenceMime = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "text/plain",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ]);
  const evidenceMime = (x.mimeType || "application/octet-stream").toLowerCase();
  if (!allowedEvidenceMime.has(evidenceMime))
    throw new ApiError(415, "Rights evidence must be PDF, JPEG, PNG, plain text, or DOCX.");
  const d = await env.DB.prepare("SELECT * FROM publishing_rights_declarations WHERE id=?")
    .bind(x.declarationId)
    .first<any>();
  if (!d) throw new ApiError(404, "Rights declaration not found.");
  await member(env.DB, userId, String(d.account_id), "editor");
  if (!input.bytes.byteLength) throw new ApiError(400, "The evidence file is empty.");
  if (input.bytes.byteLength > 25 * 1024 * 1024)
    throw new ApiError(413, "Rights evidence files are limited to 25 MB.");
  const digest = await sha256(input.bytes),
    evidenceId = id("rightsev"),
    jobId = id("rightsscan"),
    at = now(),
    safeName = x.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120),
    objectKey = `publishing/private-rights-evidence/${d.account_id}/${d.id}/${evidenceId}/${safeName}`;
  await env.BUCKET.put(objectKey, input.bytes, {
    httpMetadata: { contentType: x.mimeType || "application/octet-stream" },
    customMetadata: { sha256: digest, classification: "confidential-rights-evidence" },
  });
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO publishing_rights_evidence(id,declaration_id,account_id,evidence_type,description,original_filename,mime_type,size_bytes,object_key,sha256,scan_status,verification_status,issued_by,issued_at,expires_at,created_by_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'queued','unreviewed',?,?,?,?,?)`,
    ).bind(
      evidenceId,
      d.id,
      d.account_id,
      x.evidenceType,
      x.description,
      x.filename,
      x.mimeType,
      input.bytes.byteLength,
      objectKey,
      digest,
      x.issuedBy,
      x.issuedAt || null,
      x.expiresAt || null,
      userId,
      at,
    ),
    env.DB.prepare(
      "INSERT INTO publishing_rights_evidence_scan_jobs(id,evidence_id,status,attempts,max_attempts,available_at,created_at,updated_at) VALUES(?,?,'queued',0,5,?,?,?)",
    ).bind(jobId, evidenceId, at, at, at),
  ]);
  await audit(env.DB, String(d.account_id), userId, "rights_evidence", evidenceId, "uploaded", {
    declarationId: d.id,
    evidenceType: x.evidenceType,
    sha256: digest,
  });
  return { id: evidenceId, scanJobId: jobId, sha256: digest, scanStatus: "queued" };
}

async function sha256(bytes: Uint8Array | string) {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(raw)));
  return [...digest].map((v) => v.toString(16).padStart(2, "0")).join("");
}
function normalizeText(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z0-9#]+;/gi, " ")
    .replace(/[^\p{L}\p{N}'’-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500000);
}
function fnv64(token: string) {
  let h = 1469598103934665603n;
  for (const c of new TextEncoder().encode(token)) {
    h ^= BigInt(c);
    h = BigInt.asUintN(64, h * 1099511628211n);
  }
  return h;
}
function simhash64(tokens: string[]) {
  const v = new Array(64).fill(0);
  for (const t of tokens.slice(0, 100000)) {
    const h = fnv64(t);
    for (let i = 0; i < 64; i++) v[i] += (h >> BigInt(i)) & 1n ? 1 : -1;
  }
  let out = 0n;
  for (let i = 0; i < 64; i++) if (v[i] >= 0) out |= 1n << BigInt(i);
  return out.toString(16).padStart(16, "0");
}
function hamming(a: string, b: string) {
  if (!/^[0-9a-f]{16}$/i.test(a) || !/^[0-9a-f]{16}$/i.test(b)) return 64;
  let x = BigInt("0x" + a) ^ BigInt("0x" + b),
    n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
}

async function recordAssetFingerprint(
  db: PublishingDB,
  input: {
    assetVersionId: string;
    accountId: string;
    editionId: string;
    assetKind: string;
    exactSha256: string;
    text?: string;
    metadata?: unknown;
  },
) {
  const existing = await db
    .prepare("SELECT id FROM publishing_asset_fingerprints WHERE asset_version_id=?")
    .bind(input.assetVersionId)
    .first<any>();
  if (existing) return existing;
  const normalized = normalizeText(input.text || ""),
    tokens = normalized ? normalized.split(" ").filter(Boolean) : [],
    normalizedHash = normalized ? await sha256(normalized) : "",
    sim = tokens.length >= 100 ? simhash64(tokens) : "",
    bands = simhashBands(sim),
    metaHash = await sha256(JSON.stringify(input.metadata || {})),
    fid = id("fingerprint"),
    at = now();
  await db
    .prepare(
      "INSERT INTO publishing_asset_fingerprints(id,asset_version_id,account_id,edition_id,asset_kind,exact_sha256,normalized_text_sha256,simhash64,simhash_band0,simhash_band1,simhash_band2,simhash_band3,token_count,metadata_fingerprint,detector_version,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'fore-fingerprint-v2',?)",
    )
    .bind(
      fid,
      input.assetVersionId,
      input.accountId,
      input.editionId,
      input.assetKind,
      input.exactSha256,
      normalizedHash,
      sim,
      ...bands,
      tokens.length,
      metaHash,
      at,
    )
    .run();
  const candidates = (
    await db
      .prepare(
        `SELECT * FROM publishing_asset_fingerprints
    WHERE asset_version_id<>? AND asset_kind=? AND (
      exact_sha256=? OR (?<>'' AND normalized_text_sha256=?) OR
      (?<>'' AND (simhash_band0=? OR simhash_band1=? OR simhash_band2=? OR simhash_band3=?))
    ) ORDER BY created_at DESC LIMIT 4000`,
      )
      .bind(
        input.assetVersionId,
        input.assetKind,
        input.exactSha256,
        normalizedHash,
        normalizedHash,
        sim,
        bands[0],
        bands[1],
        bands[2],
        bands[3],
      )
      .all<any>()
  ).results;
  for (const c of candidates) {
    let type: string | undefined,
      score = 0;
    if (c.exact_sha256 === input.exactSha256) {
      type = "exact";
      score = 1;
    } else if (normalizedHash && c.normalized_text_sha256 === normalizedHash) {
      type = "normalized_text";
      score = 0.995;
    } else if (sim) {
      const d = hamming(sim, String(c.simhash64 || ""));
      if (d <= 7) {
        type = "simhash";
        score = 1 - d / 64;
      }
    }
    if (!type) continue;
    const a = String(input.accountId),
      b = String(c.account_id),
      cross = a !== b,
      mid = id("simmatch");
    await db
      .prepare(
        `INSERT OR IGNORE INTO publishing_similarity_matches(id,asset_version_id,matched_asset_version_id,similarity_type,score,cross_account,disposition,detector_version,evidence_json,created_at,updated_at) VALUES(?,?,?,?,?,?,'review','fore-fingerprint-v2',?,?,?)`,
      )
      .bind(
        mid,
        input.assetVersionId,
        c.asset_version_id,
        type,
        score,
        cross ? 1 : 0,
        JSON.stringify({
          tokenCount: tokens.length,
          matchedTokenCount: Number(c.token_count || 0),
          simhashDistance: sim ? hamming(sim, String(c.simhash64 || "")) : null,
        }),
        at,
        at,
      )
      .run();
    if (cross) {
      const linkType = type === "exact" ? "shared_exact_asset" : "high_content_similarity",
        linkScore = type === "exact" ? 100 : Math.round(score * 100);
      await upsertAccountRiskLink(db, a, b, linkType, linkScore, {
        assetVersionId: input.assetVersionId,
        matchedAssetVersionId: c.asset_version_id,
        similarityType: type,
      });
    }
  }
  return {
    id: fid,
    normalizedTextSha256: normalizedHash,
    simhash64: sim,
    tokenCount: tokens.length,
  };
}

function simhashBands(sim: string): [string, string, string, string] {
  if (!/^[0-9a-f]{16}$/i.test(sim)) return ["", "", "", ""];
  return [sim.slice(0, 4), sim.slice(4, 8), sim.slice(8, 12), sim.slice(12, 16)];
}

async function upsertAccountRiskLink(
  db: PublishingDB,
  a: string,
  b: string,
  linkType: string,
  score: number,
  evidence: unknown = {},
) {
  if (!a || !b || a === b) return;
  const lo = a < b ? a : b,
    hi = a < b ? b : a,
    at = now();
  await db
    .prepare(
      `INSERT INTO publishing_account_risk_links(id,account_a_id,account_b_id,link_type,score,evidence_json,first_seen_at,last_seen_at)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(account_a_id,account_b_id,link_type) DO UPDATE SET score=MAX(score,excluded.score),evidence_json=excluded.evidence_json,last_seen_at=excluded.last_seen_at`,
    )
    .bind(
      id("risklink"),
      lo,
      hi,
      linkType,
      Math.max(0, Math.min(100, score)),
      JSON.stringify(evidence),
      at,
      at,
    )
    .run();
  await ensureRiskCluster(db, lo, hi, linkType);
}

async function ensureRiskCluster(db: PublishingDB, a: string, b: string, reason: string) {
  const links = (
    await db
      .prepare(
        "SELECT link_type,score FROM publishing_account_risk_links WHERE account_a_id=? AND account_b_id=? ORDER BY score DESC",
      )
      .bind(a, b)
      .all<any>()
  ).results;
  if (!links.length) return;
  const max = Math.max(...links.map((r: any) => Number(r.score || 0))),
    aggregate = Math.min(100, max + Math.min(40, Math.max(0, links.length - 1) * 20));
  if (aggregate < 85) return;
  const memberships = (
    await db
      .prepare(
        `SELECT DISTINCT c.id,c.risk_score FROM publishing_risk_clusters c JOIN publishing_risk_cluster_members m ON m.cluster_id=c.id
    WHERE m.account_id IN (?,?) AND c.status IN ('open','monitoring') ORDER BY c.risk_score DESC,c.created_at`,
      )
      .bind(a, b)
      .all<any>()
  ).results;
  const at = now(),
    cid = String(memberships[0]?.id || id("riskcluster"));
  if (!memberships.length)
    await db
      .prepare(
        "INSERT INTO publishing_risk_clusters(id,status,risk_score,reason,created_at,updated_at) VALUES(?,'open',?,?,?,?)",
      )
      .bind(cid, aggregate, reason, at, at)
      .run();
  else
    await db
      .prepare(
        "UPDATE publishing_risk_clusters SET risk_score=MAX(risk_score,?),reason=?,updated_at=? WHERE id=?",
      )
      .bind(aggregate, reason, at, cid)
      .run();
  for (const extra of memberships.slice(1)) {
    const members = (
      await db
        .prepare("SELECT * FROM publishing_risk_cluster_members WHERE cluster_id=?")
        .bind(extra.id)
        .all<any>()
    ).results;
    for (const m of members)
      await db
        .prepare(
          `INSERT INTO publishing_risk_cluster_members(cluster_id,account_id,member_score,evidence_json,added_at) VALUES(?,?,?,?,?)
      ON CONFLICT(cluster_id,account_id) DO UPDATE SET member_score=MAX(member_score,excluded.member_score),evidence_json=excluded.evidence_json`,
        )
        .bind(cid, m.account_id, m.member_score, m.evidence_json || "{}", m.added_at || at)
        .run();
    await db.prepare("DELETE FROM publishing_risk_clusters WHERE id=?").bind(extra.id).run();
  }
  for (const accountId of [a, b])
    await db
      .prepare(
        `INSERT INTO publishing_risk_cluster_members(cluster_id,account_id,member_score,evidence_json,added_at) VALUES(?,?,?,'{}',?)
    ON CONFLICT(cluster_id,account_id) DO UPDATE SET member_score=MAX(member_score,excluded.member_score)`,
      )
      .bind(cid, accountId, aggregate, at)
      .run();
}

const publicMailDomains = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "gmx.com",
  "mail.com",
]);
async function scanAccountRiskLinks(db: PublishingDB, accountId: string) {
  const account = await db
    .prepare(
      "SELECT id,contact_email,finance_party_id,rights_party_id FROM publishing_accounts WHERE id=?",
    )
    .bind(accountId)
    .first<any>();
  if (!account) return { links: 0 };
  let linked = 0;
  const email = String(account.contact_email || "").toLowerCase(),
    domain = email.includes("@") ? email.split("@").pop() || "" : "";
  if (domain && !publicMailDomains.has(domain)) {
    const rows = (
      await db
        .prepare(
          "SELECT id FROM publishing_accounts WHERE id<>? AND lower(substr(contact_email,instr(contact_email,'@')+1))=?",
        )
        .bind(accountId, domain)
        .all<any>()
    ).results;
    for (const r of rows) {
      await upsertAccountRiskLink(db, accountId, String(r.id), "shared_contact_domain", 45, {
        domain,
      });
      linked++;
    }
  }
  const controllers = (
    await db
      .prepare(
        `SELECT DISTINCT m2.account_id FROM publishing_account_members m1 JOIN publishing_account_members m2 ON m2.user_id=m1.user_id
    WHERE m1.account_id=? AND m2.account_id<>? AND m1.status='active' AND m2.status='active' AND m1.role IN ('owner','admin') AND m2.role IN ('owner','admin')`,
      )
      .bind(accountId, accountId)
      .all<any>()
  ).results;
  for (const r of controllers) {
    await upsertAccountRiskLink(
      db,
      accountId,
      String(r.account_id),
      "shared_account_controller",
      65,
      { basis: "shared active owner/admin identity" },
    );
    linked++;
  }
  if (account.finance_party_id) {
    const rows = (
      await db
        .prepare(
          "SELECT id FROM publishing_accounts WHERE id<>? AND finance_party_id=? AND finance_party_id IS NOT NULL",
        )
        .bind(accountId, account.finance_party_id)
        .all<any>()
    ).results;
    for (const r of rows) {
      await upsertAccountRiskLink(db, accountId, String(r.id), "shared_payout_reference", 95, {
        financePartyId: String(account.finance_party_id),
      });
      linked++;
    }
  }
  if (account.rights_party_id) {
    const rows = (
      await db
        .prepare(
          "SELECT id FROM publishing_accounts WHERE id<>? AND rights_party_id=? AND rights_party_id IS NOT NULL",
        )
        .bind(accountId, account.rights_party_id)
        .all<any>()
    ).results;
    for (const r of rows) {
      await upsertAccountRiskLink(db, accountId, String(r.id), "shared_identity_reference", 90, {
        rightsPartyId: String(account.rights_party_id),
      });
      linked++;
    }
  }
  return { links: linked };
}

function normalizedName(v: string) {
  return v
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, 240);
}
function editDistance(a: string, b: string) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = old;
    }
  }
  return prev[b.length];
}
async function scanIdentitySimilarity(
  db: PublishingDB,
  input: {
    accountId: string;
    subjectType: "publisher_name" | "pen_name" | "contributor";
    subjectId: string;
    name: string;
  },
) {
  const n = normalizedName(input.name);
  if (n.length < 4) return [];
  const rows = [
    ...(
      await db
        .prepare("SELECT id,name,'publisher' entity_type FROM publishers WHERE name<>'' LIMIT 4000")
        .all<any>()
    ).results,
    ...(
      await db
        .prepare(
          "SELECT id,name,'contributor' entity_type FROM contributors WHERE name<>'' LIMIT 4000",
        )
        .all<any>()
    ).results,
    ...(
      await db
        .prepare(
          "SELECT id,display_name name,'publishing_account' entity_type FROM publishing_accounts WHERE id<>? LIMIT 4000",
        )
        .bind(input.accountId)
        .all<any>()
    ).results,
    ...(
      await db
        .prepare(
          "SELECT id,display_name name,'pen_name' entity_type FROM publishing_pen_names WHERE account_id<>? LIMIT 4000",
        )
        .bind(input.accountId)
        .all<any>()
    ).results,
  ];
  const matches: any[] = [];
  for (const r of rows) {
    const m = normalizedName(String(r.name || ""));
    if (!m) continue;
    const dist = editDistance(n, m),
      score = Math.round((1 - dist / Math.max(n.length, m.length)) * 100);
    if (score < 90) continue;
    const duplicate = await db
      .prepare(
        `SELECT id FROM publishing_identity_similarity_matches WHERE account_id=? AND subject_type=? AND subject_id=? AND submitted_name=? AND matched_entity_type=? AND matched_entity_id=? AND status='review' LIMIT 1`,
      )
      .bind(input.accountId, input.subjectType, input.subjectId, input.name, r.entity_type, r.id)
      .first<any>();
    if (duplicate) {
      matches.push({
        id: String(duplicate.id),
        score,
        matchedName: r.name,
        matchedEntityType: r.entity_type,
        existing: true,
      });
      continue;
    }
    const matchId = id("idsim"),
      at = now();
    await db
      .prepare(
        "INSERT INTO publishing_identity_similarity_matches(id,account_id,subject_type,subject_id,submitted_name,matched_entity_type,matched_entity_id,matched_name,similarity_score,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'review',?,?)",
      )
      .bind(
        matchId,
        input.accountId,
        input.subjectType,
        input.subjectId,
        input.name,
        r.entity_type,
        r.id,
        r.name,
        score,
        at,
        at,
      )
      .run();
    matches.push({ id: matchId, score, matchedName: r.name, matchedEntityType: r.entity_type });
  }
  return matches;
}

async function assessSubmissionContentPolicy(db: PublishingDB, submissionId: string) {
  const existing = await db
    .prepare(
      "SELECT * FROM publishing_content_policy_assessments WHERE submission_id=? AND policy_version=?",
    )
    .bind(submissionId, FORE_AI_POLICY_VERSION)
    .first<any>();
  if (existing) return existing;
  const sub = await db
    .prepare("SELECT * FROM publishing_submission_snapshots WHERE id=?")
    .bind(submissionId)
    .first<any>();
  if (!sub) throw new ApiError(404, "Publishing submission not found.");
  const ai = await db
    .prepare("SELECT * FROM publishing_ai_disclosures WHERE edition_id=? AND revision=?")
    .bind(sub.edition_id, sub.revision)
    .first<any>();
  if (!ai)
    throw new ApiError(409, "A signed AI-content disclosure is required before automated review.");
  const [crossSimilarity, sameAccountSimilarity, recent] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) count,MAX(sm.score) max_score FROM publishing_similarity_matches sm JOIN publishing_asset_versions v ON v.id=sm.asset_version_id JOIN publishing_assets a ON a.id=v.asset_id WHERE a.edition_id=? AND sm.cross_account=1 AND sm.disposition IN ('review','fraud_hold','infringing')`,
      )
      .bind(sub.edition_id)
      .first<any>(),
    db
      .prepare(
        `SELECT COUNT(*) count,MAX(sm.score) max_score FROM publishing_similarity_matches sm JOIN publishing_asset_versions v ON v.id=sm.asset_version_id JOIN publishing_assets a ON a.id=v.asset_id WHERE a.edition_id=? AND sm.cross_account=0 AND sm.disposition IN ('review','fraud_hold','infringing')`,
      )
      .bind(sub.edition_id)
      .first<any>(),
    db
      .prepare(
        "SELECT COUNT(*) count FROM publishing_submission_snapshots WHERE account_id=? AND submitted_at>=datetime('now','-24 hours')",
      )
      .bind(sub.account_id)
      .first<any>(),
  ]);
  const signals: any[] = [],
    add = (type: string, points: number, evidence: any) => signals.push({ type, points, evidence });
  if (ai.text_origin === "ai_generated" || ai.text_origin === "mixed")
    add("generated_text_disclosed", 25, { origin: ai.text_origin });
  if (ai.translation_origin === "ai_generated" || ai.translation_origin === "mixed")
    add("generated_translation_disclosed", 25, { origin: ai.translation_origin });
  if (ai.cover_origin === "ai_generated" || ai.cover_origin === "mixed")
    add("generated_cover_disclosed", 10, { origin: ai.cover_origin });
  if (ai.narration_origin === "ai_generated" || ai.narration_origin === "mixed")
    add("synthetic_narration_disclosed", 10, {
      origin: ai.narration_origin,
      label: ai.synthetic_voice_label,
    });
  if (Number(crossSimilarity?.max_score || 0) >= 0.95)
    add("near_duplicate_cross_publisher_content", 70, {
      matches: Number(crossSimilarity?.count || 0),
      maxScore: Number(crossSimilarity.max_score),
    });
  else if (Number(crossSimilarity?.max_score || 0) >= 0.89)
    add("cross_publisher_content_similarity_review", 30, {
      matches: Number(crossSimilarity?.count || 0),
      maxScore: Number(crossSimilarity.max_score),
    });
  if (Number(sameAccountSimilarity?.max_score || 0) >= 0.97)
    add("low_value_derivative_variant_risk", 45, {
      matches: Number(sameAccountSimilarity?.count || 0),
      maxScore: Number(sameAccountSimilarity.max_score),
    });
  else if (Number(sameAccountSimilarity?.max_score || 0) >= 0.92)
    add("same_publisher_variant_similarity", 25, {
      matches: Number(sameAccountSimilarity?.count || 0),
      maxScore: Number(sameAccountSimilarity.max_score),
    });
  if (Number(recent?.count || 0) >= 25)
    add("mass_submission_velocity", 70, { submissions24h: Number(recent.count) });
  else if (Number(recent?.count || 0) >= 10)
    add("high_submission_velocity", 35, { submissions24h: Number(recent.count) });
  const score = Math.min(
      100,
      signals.reduce((n, s) => n + s.points, 0),
    ),
    outcome = score >= 80 ? "block" : score >= 25 ? "review" : "pass",
    assessmentId = id("policyassess"),
    at = now();
  await db
    .prepare(
      "INSERT INTO publishing_content_policy_assessments(id,submission_id,ai_disclosure_id,policy_version,outcome,risk_score,signals_json,created_at) VALUES(?,?,?,?,?,?,?,?)",
    )
    .bind(
      assessmentId,
      submissionId,
      ai.id,
      FORE_AI_POLICY_VERSION,
      outcome,
      score,
      JSON.stringify(signals),
      at,
    )
    .run();
  return {
    id: assessmentId,
    submission_id: submissionId,
    outcome,
    risk_score: score,
    signals_json: JSON.stringify(signals),
  };
}

async function publishingAccountForSubject(
  db: PublishingDB,
  subjectType: string,
  subjectId: string,
) {
  let r: any = null;
  if (subjectType === "title")
    r = await db
      .prepare("SELECT account_id FROM publishing_titles WHERE id=?")
      .bind(subjectId)
      .first<any>();
  else if (subjectType === "edition")
    r = await db
      .prepare(
        "SELECT t.account_id FROM publishing_edition_drafts e JOIN publishing_titles t ON t.id=e.title_id WHERE e.id=?",
      )
      .bind(subjectId)
      .first<any>();
  else if (subjectType === "publication")
    r = await db
      .prepare("SELECT publishing_account_id account_id FROM publishing_publications WHERE id=?")
      .bind(subjectId)
      .first<any>();
  else if (subjectType === "publisher")
    r = await db
      .prepare("SELECT id account_id FROM publishing_accounts WHERE publisher_id=? OR id=? LIMIT 1")
      .bind(subjectId, subjectId)
      .first<any>();
  else if (subjectType === "author")
    r = await db
      .prepare("SELECT account_id FROM publishing_pen_names WHERE contributor_id=? OR id=? LIMIT 1")
      .bind(subjectId, subjectId)
      .first<any>();
  return r?.account_id ? String(r.account_id) : null;
}
async function lifecycleForSubject(db: PublishingDB, type: string, subjectId: string) {
  if (type === "edition")
    return db
      .prepare("SELECT * FROM publishing_release_lifecycles WHERE publishing_edition_id=?")
      .bind(subjectId)
      .first<any>();
  if (type === "publication")
    return db
      .prepare(
        `SELECT l.* FROM publishing_publications p JOIN publishing_submission_snapshots s ON s.id=p.submission_id JOIN publishing_release_lifecycles l ON l.publishing_edition_id=s.edition_id WHERE p.id=?`,
      )
      .bind(subjectId)
      .first<any>();
  if (type === "title")
    return db
      .prepare(
        `SELECT l.* FROM publishing_edition_drafts e JOIN publishing_release_lifecycles l ON l.publishing_edition_id=e.id WHERE e.title_id=? ORDER BY l.updated_at DESC LIMIT 1`,
      )
      .bind(subjectId)
      .first<any>();
  return null;
}
function disputeEvent(
  db: PublishingDB,
  disputeId: string,
  eventType: string,
  actorType: "claimant" | "publisher" | "staff" | "system" | "worker",
  actorUserId: string | null,
  payload: any = {},
) {
  return db
    .prepare(
      "INSERT INTO rights_dispute_events(id,dispute_id,event_type,actor_type,actor_user_id,event_json,created_at) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(
      id("rightsevt"),
      disputeId,
      eventType,
      actorType,
      actorUserId,
      JSON.stringify(payload),
      now(),
    );
}
async function notify(
  db: PublishingDB,
  disputeId: string,
  type: string,
  recipientType: "claimant" | "publisher" | "staff",
  recipient: string,
  payload: any = {},
) {
  if (!recipient) return;
  await db
    .prepare(
      "INSERT INTO rights_notification_jobs(id,dispute_id,notification_type,recipient_type,recipient,payload_json,status,attempts,max_attempts,available_at,created_at,updated_at) VALUES(?,?,?,?,?,?,'queued',0,8,?,?,?)",
    )
    .bind(
      id("rightsnotify"),
      disputeId,
      type,
      recipientType,
      recipient,
      JSON.stringify(payload),
      now(),
      now(),
      now(),
    )
    .run();
}

async function resolveCopyrightSubject(
  db: PublishingDB,
  input: { subjectType?: string; subjectId?: string; reportedUrl?: string },
) {
  if (input.subjectType && input.subjectId) {
    const accountId = await publishingAccountForSubject(db, input.subjectType, input.subjectId);
    if (!accountId)
      throw new ApiError(404, "The reported Cove publishing subject could not be found.");
    return {
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      accountId,
      reportedUrl: input.reportedUrl || "",
    };
  }
  if (!input.reportedUrl)
    throw new ApiError(400, "Provide a Cove content URL or a recognized publishing subject.");
  let u: URL;
  try {
    u = new URL(input.reportedUrl);
  } catch {
    throw new ApiError(400, "The reported content URL is invalid.");
  }
  const path = u.pathname.replace(/\/+$/g, "");
  let row: any = null,
    subjectType = "",
    subjectId = "";
  let m = path.match(/^\/book\/([^/]+)$/);
  if (m) {
    const productId = decodeURIComponent(m[1]);
    row = await db
      .prepare(
        "SELECT id,publishing_account_id FROM publishing_publications WHERE product_id=? ORDER BY published_at DESC LIMIT 1",
      )
      .bind(productId)
      .first<any>();
    if (row) {
      subjectType = "publication";
      subjectId = String(row.id);
    }
  }
  m = path.match(/^\/edition\/([^/]+)$/);
  if (!row && m) {
    const editionId = decodeURIComponent(m[1]);
    row = await db
      .prepare(
        "SELECT id,publishing_account_id FROM publishing_publications WHERE edition_id=? ORDER BY published_at DESC LIMIT 1",
      )
      .bind(editionId)
      .first<any>();
    if (row) {
      subjectType = "publication";
      subjectId = String(row.id);
    }
  }
  m = path.match(/^\/publisher\/([^/]+)$/);
  if (!row && m) {
    const publisherId = decodeURIComponent(m[1]);
    row = await db
      .prepare(
        "SELECT id,publisher_id FROM publishing_accounts WHERE publisher_id=? OR id=? LIMIT 1",
      )
      .bind(publisherId, publisherId)
      .first<any>();
    if (row) {
      subjectType = "publisher";
      subjectId = String(row.publisher_id || row.id);
      row.publishing_account_id = row.id;
    }
  }
  m = path.match(/^\/author\/([^/]+)$/);
  if (!row && m) {
    const contributorId = decodeURIComponent(m[1]);
    row = await db
      .prepare(
        "SELECT id,account_id,contributor_id FROM publishing_pen_names WHERE contributor_id=? OR id=? LIMIT 1",
      )
      .bind(contributorId, contributorId)
      .first<any>();
    if (row) {
      subjectType = "author";
      subjectId = String(row.contributor_id || row.id);
      row.publishing_account_id = row.account_id;
    }
  }
  if (!row || !row.publishing_account_id)
    throw new ApiError(
      404,
      "That URL does not resolve to content published through Cove Publishing. Include a Cove book, edition, publisher, or author URL.",
    );
  return {
    subjectType,
    subjectId,
    accountId: String(row.publishing_account_id),
    reportedUrl: u.toString(),
  };
}

async function submitCopyrightNotice(db: PublishingDB, userId: string | null, raw: unknown) {
  const x = z
    .object({
      subjectType: z.enum(["title", "edition", "author", "publisher", "publication"]).optional(),
      subjectId: z.string().min(1).max(240).optional(),
      reportedUrl: z.string().url().max(2000).optional(),
      legalRegime: z.enum(["us_dmca", "contractual", "other"]).default("us_dmca"),
      claimantName: z.string().trim().min(2).max(240),
      claimantEmail: z.string().email(),
      claimantAddress: addressSchema,
      claimantPhone: z.string().trim().min(7).max(60),
      representedParty: z.string().max(240).default(""),
      copyrightedWorks: z
        .array(
          z.object({
            title: z.string().min(1).max(1000),
            author: z.string().max(500).default(""),
            registrationOrReference: z.string().max(500).default(""),
            description: z.string().max(4000).default(""),
          }),
        )
        .min(1)
        .max(200),
      infringingMaterial: z
        .array(
          z.object({
            url: z.string().url().or(z.literal("")),
            description: z.string().min(1).max(4000),
            location: z.string().max(1000).default(""),
          }),
        )
        .min(1)
        .max(200),
      rightsBasis: z.string().trim().min(3).max(2000),
      goodFaithAttestation: z.literal(true),
      accuracyPerjuryAttestation: z.literal(true),
      authorityAttestation: z.literal(true),
      signatureName: z.string().trim().min(2).max(240),
    })
    .superRefine((v, ctx) => {
      if (!v.reportedUrl && !(v.subjectType && v.subjectId))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "A Cove content URL or publishing subject is required.",
        });
      if ((v.subjectType && !v.subjectId) || (!v.subjectType && v.subjectId))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "subjectType and subjectId must be provided together.",
        });
    })
    .parse(raw);
  const subject = await resolveCopyrightSubject(db, x),
    lifecycle = await lifecycleForSubject(db, subject.subjectType, subject.subjectId);
  const sourceDigest = (
    await sha256(
      `${x.claimantEmail.toLowerCase()}|${subject.subjectType}|${subject.subjectId}|${JSON.stringify(x.copyrightedWorks)}|${JSON.stringify(x.infringingMaterial)}|${Date.now()}`,
    )
  ).slice(0, 24);
  const c = await createModerationCase(db, {
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
    publishingAccountId: subject.accountId,
    category: "copyright",
    queue: "copyright",
    priority: "high",
    sourceType: "copyright_notice",
    sourceRef: `rights:${sourceDigest}`,
    riskScore: 60,
    summary: `Rightsholder notice regarding ${subject.subjectType} ${subject.subjectId}.`,
    reporterUserId: userId,
    reasonCode: "copyright_notice",
    details: x.rightsBasis,
    evidence: { reportedUrl: subject.reportedUrl },
  });
  const disputeId = id("rightsdispute"),
    noticeId = id("dmcanotice"),
    at = now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO rights_disputes(id,case_id,publishing_account_id,subject_type,subject_id,lifecycle_id,legal_regime,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'notice_received',?,?)`,
      )
      .bind(
        disputeId,
        c.id,
        subject.accountId,
        subject.subjectType,
        subject.subjectId,
        lifecycle?.id || null,
        x.legalRegime,
        at,
        at,
      ),
    db
      .prepare(
        `INSERT INTO copyright_notices(id,dispute_id,complainant_user_id,claimant_name,claimant_email,claimant_address_json,claimant_phone,represented_party,copyrighted_works_json,infringing_material_json,rights_basis,good_faith_attestation,accuracy_perjury_attestation,authority_attestation,signature_name,status,received_at,updated_at,reported_url) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,1,1,?,'received',?,?,?)`,
      )
      .bind(
        noticeId,
        disputeId,
        userId,
        x.claimantName,
        x.claimantEmail.toLowerCase(),
        JSON.stringify(x.claimantAddress),
        x.claimantPhone,
        x.representedParty,
        JSON.stringify(x.copyrightedWorks),
        JSON.stringify(x.infringingMaterial),
        x.rightsBasis,
        x.signatureName,
        at,
        at,
        subject.reportedUrl,
      ),
    disputeEvent(db, disputeId, "notice_received", "claimant", userId, {
      noticeId,
      legalRegime: x.legalRegime,
      reportedUrl: subject.reportedUrl,
      subjectType: subject.subjectType,
      subjectId: subject.subjectId,
    }),
  ]);
  await notify(db, disputeId, "notice_received", "claimant", x.claimantEmail, {
    noticeId,
    caseId: c.id,
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
  });
  return {
    id: noticeId,
    disputeId,
    caseId: c.id,
    status: "received",
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
  };
}

async function takeDown(db: PublishingDB, dispute: any, staffUserId: string, reason: string) {
  const at = now();
  if (dispute.lifecycle_id) {
    const l = await db
      .prepare("SELECT * FROM publishing_release_lifecycles WHERE id=?")
      .bind(dispute.lifecycle_id)
      .first<any>();
    if (l && l.state !== "takedown") {
      await db.batch([
        db
          .prepare(
            "UPDATE publishing_release_lifecycles SET enforcement_previous_state=state,state='takedown',state_reason=?,takedown_at=COALESCE(takedown_at,?),updated_at=? WHERE id=?",
          )
          .bind(reason, at, at, l.id),
        db
          .prepare(
            "INSERT INTO publishing_lifecycle_events(id,lifecycle_id,from_state,to_state,trigger_type,actor_user_id,reason_code,metadata_json,created_at) VALUES(?,?,?,'takedown','moderation',?,?,?,?)",
          )
          .bind(
            id("lifeevt"),
            l.id,
            l.state,
            staffUserId,
            "copyright_notice",
            JSON.stringify({ disputeId: dispute.id }),
            at,
          ),
      ]);
    }
  }
  const pubs = (
    await db
      .prepare(
        `SELECT p.*,s.edition_id source_edition_id FROM publishing_publications p JOIN publishing_submission_snapshots s ON s.id=p.submission_id WHERE p.publishing_account_id=? AND (?='publishing_account' OR ?='publisher' OR (?='publication' AND p.id=?) OR (?='edition' AND s.edition_id=?) OR (?='title' AND s.edition_id IN (SELECT id FROM publishing_edition_drafts WHERE title_id=?)) OR (?='author' AND s.edition_id IN (SELECT ec.edition_id FROM publishing_edition_contributors ec JOIN publishing_pen_names pn ON pn.id=ec.pen_name_id WHERE pn.contributor_id=? OR pn.id=?)))`,
      )
      .bind(
        dispute.publishing_account_id,
        dispute.subject_type,
        dispute.subject_type,
        dispute.subject_type,
        dispute.subject_id,
        dispute.subject_type,
        dispute.subject_id,
        dispute.subject_type,
        dispute.subject_id,
        dispute.subject_type,
        dispute.subject_id,
        dispute.subject_id,
      )
      .all<any>()
  ).results;
  for (const p of pubs) {
    await db
      .prepare("UPDATE products SET storefront_status='inactive',updated_at=? WHERE id=?")
      .bind(at, p.product_id)
      .run();
    await applyRoyaltyHold(db, dispute, p, staffUserId);
  }
}
async function applyRoyaltyHold(db: PublishingDB, dispute: any, pub: any, staffUserId: string) {
  if (!dispute.publishing_account_id) return;
  const acct = await db
      .prepare("SELECT finance_party_id FROM publishing_accounts WHERE id=?")
      .bind(dispute.publishing_account_id)
      .first<any>(),
    scopeType = "product",
    scopeId = String(pub.product_id),
    at = now();
  await db
    .prepare(
      "INSERT OR IGNORE INTO royalty_holds(id,dispute_id,publishing_account_id,finance_party_id,scope_type,scope_id,status,reason_code,started_by_user_id,started_at,created_at) VALUES(?,?,?,?,?,?,'active','copyright_dispute',?,?,?)",
    )
    .bind(
      id("royhold"),
      dispute.id,
      dispute.publishing_account_id,
      acct?.finance_party_id || null,
      scopeType,
      scopeId,
      staffUserId,
      at,
      at,
    )
    .run();
  await db
    .prepare(
      `UPDATE finance_royalty_events SET status='held' WHERE status IN ('accrued','payable') AND product_id=?`,
    )
    .bind(scopeId)
    .run();
  await db
    .prepare(
      `UPDATE finance_royalty_allocations SET status='held' WHERE status IN ('accrued','payable') AND calculation_id IN (SELECT id FROM finance_royalty_calculations WHERE product_id=?)`,
    )
    .bind(scopeId)
    .run();
  await db
    .prepare(
      `UPDATE payout_items SET status='held' WHERE status='pending' AND (id IN (SELECT pel.payout_item_id FROM payout_event_links pel JOIN finance_royalty_events re ON re.id=pel.royalty_event_id WHERE re.product_id=?) OR id IN (SELECT pal.payout_item_id FROM payout_allocation_links pal JOIN finance_royalty_allocations ra ON ra.id=pal.royalty_allocation_id JOIN finance_royalty_calculations rc ON rc.id=ra.calculation_id WHERE rc.product_id=?))`,
    )
    .bind(scopeId, scopeId)
    .run();
}
// Restoring takedown publications and releasing funds MUST be performed by
// an independently authorized canonical owner, not shared D1. No public
// replacement is deliberately exposed until rights/court evidence and
// finance hold release can be verified atomically under an owner epoch.

async function validateCopyrightNotice(db: PublishingDB, staff: StaffContext, raw: unknown) {
  const x = z
      .object({
        dis…112152 tokens truncated…           }
            });
          }
        }
        const result=action==="profile"?
          await privateAudioMetadata.saveCommercialAudioProfile(db,input.userId,input.payload):
          action==="narrators"?
            await privateAudioMetadata.replaceCommercialAudioNarrators(db,input.userId,input.payload):
            action==="agreement-add"?
              await privateAudioMetadata.addNarrationAgreement(db,input.userId,input.payload):
              await privateAudioMetadata.endNarrationAgreement(db,input.userId,input.payload);
        const ack={schema:"cove.owner-audio-metadata.v1",ownerFirst:true,
          operationId:input.operationId,action,userId:input.userId,result};
        sql.exec("INSERT INTO cove_audio_metadata_command_receipts(operation_id,request_digest,receipt_json) VALUES(?,?,?)",
          input.operationId,requestDigest,JSON.stringify(ack));
        return Response.json(ack,{headers:noStore});
      }
      if(route==="/catalog/repair-regional-assets"){
        const input=z.object({after:z.string().regex(/^[a-z0-9_]{0,90}$/).default(""),limit:z.number().int().min(1).max(16).default(8)}).strict().parse(raw);
        if(this.regionalRepairExecution)return new Response(null,{status:409,headers:noStore});
        this.regionalRepairExecution=true;
        try{
          const result=await repairRegionalEpubAssetsPrivate({DB:env.PRIMARY_DB,BUCKET:env.BUCKET} as Pick<CoveEnv,"DB"|"BUCKET">,input);
          return Response.json({schema:"cove.private-regional-epub-repair.v1",ownerFirst:true,
            after:input.after,limit:input.limit,result},{headers:noStore});
        }finally{this.regionalRepairExecution=false;}
      }
      if(route==="/account/private-action")return await this.#accountMetadataCommand(raw);
      if(route==="/finance/private-action"){
        const input=z.object({
          action:z.enum(["createFinanceParty","createRoyaltyContract","createRoyaltyContractVersion",
            "createPayoutBatch","approvePayoutBatch","settlePayoutBatch","recordUsageEvent",
            "processUsageEventRoyalty","createUsagePool","allocateUsagePool"]),
          actorUserId:z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/),
          operationId:z.string().regex(/^finance:[a-f0-9]{64}$/),args:z.tuple([z.unknown()])
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const principal=await db.prepare("SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'")
          .bind(input.actorUserId).first<{user_id:string}>();
        const permissions=(await db.prepare("SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?")
          .bind(input.actorUserId).all<{permission:string}>()).results.map(x=>x.permission);
        const required=["recordUsageEvent","processUsageEventRoyalty","createUsagePool","allocateUsagePool"].includes(input.action)?
          "finance.usage.ingest":input.action==="createRoyaltyContractVersion"?"finance.contract.manage":"finance.manage";
        if(!principal||!permissions.includes(required))return new Response(null,{status:403,headers:noStore});
        if(this.financeExecution)return new Response(null,{status:409,headers:noStore});
        this.financeExecution=true;
        try{
          const canonical=(x:unknown):string=>Array.isArray(x)?"["+x.map(canonical).join(",")+"]":
            x&&typeof x==="object"?"{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+canonical((x as Record<string,unknown>)[k])).join(",")+"}":JSON.stringify(x)??"null";
          const requestDigest=await sha256(canonical([input.action,input.actorUserId,input.args]));
          const prior=sql.exec<{request_digest:string;receipt_json:string|null}>("SELECT request_digest,receipt_json FROM cove_finance_command_receipts WHERE operation_id=?",input.operationId).toArray()[0];
          if(prior){
            if(prior.request_digest!==requestDigest)return new Response(null,{status:409,headers:noStore});
            if(prior.receipt_json)return new Response(prior.receipt_json,{headers:{...noStore,"content-type":"application/json"}});
          }else sql.exec("INSERT INTO cove_finance_command_receipts(operation_id,request_digest,receipt_json) VALUES(?,?,NULL)",input.operationId,requestDigest);
          // Stable, journal-bound IDs survive the gap between a committed D1
          // batch and a lost owner response. Replays reuse the same identities.
          const royalty=createPrivateRoyalty(input.operationId.slice(8));
          const finance=createPrivateFinance(royalty,input.operationId.slice(8));
          const funcs={...royalty,...finance};
          const argument=input.action==="createRoyaltyContractVersion"?
            {...z.record(z.string(),z.unknown()).parse(input.args[0]),createdByUserId:input.actorUserId}:input.args[0];
          const result=await (funcs[input.action] as (db:CatalogDB,arg:unknown)=>Promise<unknown>)(db,argument);
          const receipt={schema:"cove.private-finance-qa.v1",ownerFirst:true,actorUserId:input.actorUserId,
            action:input.action,operationId:input.operationId,result:result??null};
          // An incomplete risk-held usage allocation must remain recoverable.
          if(!(result&&typeof result==="object"&&"status" in result&&["locked","held_for_risk_review"].includes(String(result.status))))
            sql.exec("UPDATE cove_finance_command_receipts SET receipt_json=? WHERE operation_id=?",JSON.stringify(receipt),input.operationId);
          return Response.json(receipt,{headers:noStore});
        }finally{this.financeExecution=false;}
      }
      if(route==="/publishing/partner/private-action"){
        const input=z.object({
          action:z.enum(["certify","issue-credential","revoke-credential","submit-feed","asset-expectations","upload-asset","assign-contract","reconcile-public-domain"]),
          operationId:z.string().regex(/^partner:[a-f0-9-]{36}$/),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const p=input.payload;
        if(["submit-feed","asset-expectations","upload-asset","assign-contract",
            "reconcile-public-domain","issue-credential"].includes(input.action))
          return new Response(null,{status:409,headers:noStore});
        const actor=z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/).parse(p.actorUserId);
        const data=z.record(z.string(),z.unknown()).parse(p.raw);
        const db=env.PRIMARY_DB;
        let result:unknown;
        if(input.action==="certify"){
          const state=z.enum(["paused","terminated"]).safeParse(data.productionStatus);
          if(!state.success)return new Response(null,{status:409,headers:noStore});
          const staff=await db.prepare(
            "SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'"
          ).bind(actor).first<{user_id:string}>();
          const permissions=(await db.prepare(
            "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
          ).bind(actor).all<{permission:string}>()).results.map(r=>r.permission);
          if(!staff||(!permissions.includes("publishing.partner.manage")&&!permissions.includes("staff.manage")))
            return new Response(null,{status:403,headers:noStore});
          result=await privateTraditionalPartner.certifyPartnerProfile(db,actor,data);
        }else if(input.action==="revoke-credential"){
          // The QA actor must exist independently and the original private
          // command validates active account membership and role on owner D1.
          const principal=await db.prepare(
            "SELECT app_id FROM auth_accounts WHERE app_id=?"
          ).bind(actor).first<{app_id:string}>();
          if(!principal)return new Response(null,{status:403,headers:noStore});
          result=await privateTraditionalPartner.revokePartnerCredential(db,actor,data);
        }
        return Response.json({schema:"cove.private-partner-negative-qa.v1",
          ownerFirst:true,operationId:input.operationId,
          action:input.action,result:result??null},{headers:noStore});
      }
      if(route==="/publishing/editor-action"){
        const input=z.object({action:z.enum(["account-save","member-invite","identity-start","tax-submit","payout-submit","title-save","edition-save","asset-upload","accessibility-sign","edition-submit","revision-open","update-policy","owner-optin","review-submission"]),
          operationId:z.string().regex(/^editor:[a-f0-9-]{36}$/),
          payload:z.record(z.string(),z.unknown())}).strict().parse(raw);
        const p=input.payload;
        const db=env.PRIMARY_DB as PublishingDB;
        const userid=z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/).parse(p.userId);
        const obj=(raw:unknown)=>z.record(z.string(),z.unknown()).parse(raw);
        if(["edition-submit","update-policy","owner-optin","asset-upload"].includes(input.action))
          return new Response(null,{status:409,headers:noStore});
        let result:unknown;
        if(input.action==="review-submission"){
          const staff=await db.prepare("SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'")
            .bind(userid).first<{user_id:string}>();
          const perms=(await db.prepare(
            "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
          ).bind(userid).all<{permission:string}>()).results.map(x=>x.permission);
          if(!staff||(!perms.includes("publishing.review")&&!perms.includes("staff.manage")))
            return new Response(null,{status:403,headers:noStore});
          const decision=obj(p.raw);
          if(!["reject","hold"].includes(String(decision.decision)))
            return new Response(null,{status:409,headers:noStore});
          result=await privatePublishingEditor.reviewPublishingSubmission({DB:db},userid,decision);
        }else{
          // QA auth-principal existence is NOT independent production JWT verification.
          const principal=await db.prepare("SELECT app_id FROM auth_accounts WHERE app_id=?")
            .bind(userid).first<{app_id:string}>();
          if(!principal)return new Response(null,{status:403,headers:noStore});
          switch(input.action){
            case "account-save":result=await privatePublishingEditor.upsertPublishingAccount(db,userid,obj(p.raw));break;
            case "member-invite":result=await privatePublishingEditor.invitePublishingMember(db,userid,obj(p.raw));break;
            case "identity-start":result=await privatePublishingEditor.startIdentityVerification(db,userid,obj(p.raw));break;
            case "tax-submit":result=await privatePublishingEditor.submitTaxProfile(db,userid,obj(p.raw));break;
            case "payout-submit":result=await privatePublishingEditor.submitPayoutAccount(db,userid,obj(p.raw));break;
            case "title-save":result=await privatePublishingEditor.savePublishingTitle(db,userid,obj(p.raw));break;
            case "edition-save":result=await privatePublishingEditor.savePublishingEdition(db,userid,obj(p.raw));break;
            case "accessibility-sign":result=await privatePublishingEditor.signPublishingAccessibilityDeclaration(db,userid,obj(p.raw));break;
            case "revision-open":result=await privatePublishingEditor.openPublishingRevision(db,userid,
              z.string().min(3).max(180).parse(p.editionId));break;
          }
        }
        return Response.json({schema:"cove.private-publishing-editor-qa.v1",ownerFirst:true,
          action:input.action,operationId:input.operationId,
          result:result??null},{headers:noStore});
      }
      if(route==="/trust/private-action"){
        const input=z.object({
          action:z.enum(["sign-rights","upload-evidence","assess-content",
            "submit-notice","validate-notice","submit-counter","validate-counter",
            "court-action","resolve-dispute","repeat-policy","review-evidence"]),
          operationId:z.string().regex(/^trust:[a-f0-9-]{36}$/),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const db=env.PRIMARY_DB as PublishingDB;
        const p=input.payload;
        const actor=z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/);
        const staffAction=["validate-notice","validate-counter","court-action",
          "resolve-dispute","repeat-policy","review-evidence"].includes(input.action);
        let staff:StaffContext|null=null;
        if(staffAction){
          const userId=actor.parse(p.actorUserId);
          const account=await db.prepare("SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'")
            .bind(userId).first<{user_id:string}>();
          const perms=(await db.prepare(
            "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
          ).bind(userId).all<{permission:string}>()).results.map(r=>r.permission);
          const expected=input.action==="review-evidence"?"publishing.review":"moderation.copyright.manage";
          if(!account||(!perms.includes(expected)&&!perms.includes("staff.manage")))
            return new Response(null,{status:403,headers:noStore});
          staff={userId,permissions:new Set(perms)} as StaffContext;
        }
        const obj=(value:unknown)=>z.record(z.string(),z.unknown()).parse(value);
        let result:unknown;
        switch(input.action){
          case "sign-rights":{
            // A publisher's self-attestation is not independently verified legal authority.
            return new Response(null,{status:409,headers:noStore});
          }
          case "upload-evidence":{
            const userId=actor.parse(p.actorUserId),value=obj(p.raw);
            const bytes=z.array(z.number().int().min(0).max(255)).max(32768).parse(value.bytes);
            const input={...value,bytes:new Uint8Array(bytes)};
            result=await privateTrust.uploadRightsEvidence({DB:db,BUCKET:env.BUCKET} as PublishingEnv,
              userId,input as Parameters<typeof privateTrust.uploadRightsEvidence>[2]);
            break;
          }
          case "assess-content":{
            const submissionId=z.string().min(3).max(160).parse(p.submissionId);
            result=await privateTrust.assessSubmissionContentPolicy(db,submissionId);
            break;
          }
          case "submit-notice":{
            const userId=p.actorUserId===null?null:actor.parse(p.actorUserId);
            result=await privateTrust.submitCopyrightNotice(db,userId,obj(p.raw));
            break;
          }
          case "validate-notice":{
            const x=obj(p.raw);
            if(x.decision==="compliant_takedown")
              return new Response(null,{status:409,headers:noStore});
            if(!["needs_info","noncompliant"].includes(String(x.decision)))
              return new Response(null,{status:400,headers:noStore});
            result=await privateTrust.validateCopyrightNotice(db,staff!,x);
            break;
          }
          case "submit-counter":{
            const userId=actor.parse(p.actorUserId);
            result=await privateTrust.submitCopyrightCounterNotice(db,userId,obj(p.raw));
            break;
          }
          case "validate-counter":{
            const x=obj(p.raw);
            if(x.decision==="compliant_forward")
              return new Response(null,{status:409,headers:noStore});
            if(!["needs_info","reject"].includes(String(x.decision)))
              return new Response(null,{status:400,headers:noStore});
            result=await privateTrust.validateCopyrightCounterNotice(db,staff!,x);
            break;
          }
          case "court-action":{
            // Requires independently verified court filing evidence. Never
            // turn an unverified self-assertion into statutory authority.
            return new Response(null,{status:409,headers:noStore});
          }
          case "resolve-dispute":{
            const x=obj(p.raw);
            if(x.restoreContent===true||x.royaltyDisposition==="release"||
               x.resolutionCode!=="infringement_confirmed")
              return new Response(null,{status:409,headers:noStore});
            result=await privateTrust.resolveRightsDispute(db,staff!,x);
            break;
          }
          case "repeat-policy":
            // Retiring a publication needs a whole-product legal denial.
            // Overturns may reinstate rights; neither is yet certified.
            return new Response(null,{status:409,headers:noStore});
          case "review-evidence":{
            const x=obj(p.raw);
            if(x.status==="verified")return new Response(null,{status:409,headers:noStore});
            if(!["insufficient","rejected"].includes(String(x.status)))
              return new Response(null,{status:400,headers:noStore});
            result=await privateTrust.reviewRightsEvidence(db,staff!,x);
            break;
          }
        }
        return Response.json({schema:"cove.owner-trust-negative.v1",
          ownerFirst:true,operationId:input.operationId,
          action:input.action,result:result??null},{headers:noStore});
      }
      if(route==="/preorder/private-action"){
        const input=z.object({
          action:z.enum(["ensure-plan","register-paid","update-lowest","customer-cancel",
            "publisher-cancel","lease-refunds","complete-refund","advance"]),
          operationId:z.string().regex(/^preorder:[a-f0-9-]{36}$/),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const p=input.payload;
        let result:unknown;
        switch(input.action){
          case "ensure-plan":{
            const a=z.object({productId:z.string().min(3).max(160),
              actorUserId:z.string().max(180).nullable()}).strict().parse(p);
            result=await privatePreorder.ensurePreorderReleasePlan(db,a.productId,a.actorUserId);
            break;
          }
          case "register-paid":
            // No caller-supplied paid status proves a Stripe settlement.
            return new Response(null,{status:409,headers:noStore});
          case "update-lowest":{
            const a=z.object({productId:z.string().min(3).max(160),
              reason:z.string().max(180)}).strict().parse(p);
            result=await privatePreorder.updatePreorderLowestPrice(db,a.productId,a.reason);
            break;
          }
          case "customer-cancel":{
            const a=z.object({userId:z.string().min(3).max(180),
              preorderId:z.string().min(3).max(180)}).strict().parse(p);
            result=await privatePreorder.customerCancelPreorder(db,a.userId,a.preorderId);
            break;
          }
          case "publisher-cancel":{
            const a=z.object({userId:z.string().min(3).max(180),
              input:z.object({accountId:z.string().min(3).max(180),
                releasePlanId:z.string().min(3).max(180),
                reason:z.string().trim().min(3).max(1000)}).strict()}).strict().parse(p);
            result=await privatePreorder.publisherCancelReleasePlan(db,a.userId,a.input);
            break;
          }
          case "lease-refunds":{
            const a=z.object({input:z.object({workerId:z.string().min(3).max(120),
              limit:z.number().int().min(1).max(100).optional(),
              leaseSeconds:z.number().int().min(30).max(1800).optional()}).strict()}).strict().parse(p);
            result=await privatePreorder.leasePreorderRefundJobs(db,a.input);
            break;
          }
          case "complete-refund":{
            const a=z.object({input:z.object({jobId:z.string().min(3).max(180),
              leaseToken:z.string().min(1).max(300),success:z.boolean(),
              providerRefundId:z.string().nullable().optional(),
              error:z.string().max(2000).optional()}).strict()}).strict().parse(p);
            if(a.input.success) return new Response(null,{status:409,headers:noStore});
            result=await privatePreorder.completePreorderRefundJob(db,a.input);
            break;
          }
          case "advance":{
            z.object({}).strict().parse(p);
            result=await privatePreorder.advancePreorders(db);
            break;
          }
        }
        return Response.json({schema:"cove.owner-preorder-qa.v1",ownerFirst:true,
          operationId:input.operationId,action:input.action,
          result:result??null},{headers:noStore});
      }
      if(route==="/rights/private-configuration") {
        const input=z.object({
          action:z.enum(["upsert-party","upsert-territory-set"]),
          actorUserId:z.string().regex(/^[A-Za-z0-9_-]{3,160}$/),
          operationId:z.string().regex(/^rights:[a-f0-9]{64}$/),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",
          new TextEncoder().encode(JSON.stringify({action:input.action,
            actorUserId:input.actorUserId,payload:input.payload}))));
        const expected="rights:"+Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
        if(expected!==input.operationId)return new Response(null,{status:409,headers:noStore});
        if(this.rightsConfigExecution)return new Response(null,{status:409,headers:noStore});
        this.rightsConfigExecution=true;
        try{
          const staff=await env.PRIMARY_DB.prepare(
            "SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'"
          ).bind(input.actorUserId).first<{user_id:string}>();
          if(!staff)return new Response(null,{status:403,headers:noStore});
          const permissions=(await env.PRIMARY_DB.prepare(
            "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
          ).bind(input.actorUserId).all<{permission:string}>()).results.map(r=>r.permission);
          if(!permissions.includes("commerce.manage")&&!permissions.includes("staff.manage"))
            return new Response(null,{status:403,headers:noStore});
          let result:unknown;
          if(input.action==="upsert-party"){
            const request=z.object({id:z.string().max(160).optional(),
              publisherId:z.string().nullable().optional(),
              contributorId:z.string().nullable().optional(),
              status:z.enum(["active","inactive"]).default("active")}).passthrough().parse(input.payload);
            const existing=request.id?await env.PRIMARY_DB.prepare(
              "SELECT status,publisher_id,contributor_id FROM rights_parties WHERE id=?"
            ).bind(request.id).first<{status:string;publisher_id:string|null;contributor_id:string|null}>():null;
            // Positive creation/reactivation and ownership rebinding require
            // separately verified legal evidence, not a staff-provided claim.
            if(request.status==="active"&&(!existing||existing.status!=="active"||
              String(existing.publisher_id||"")!==String(request.publisherId||"")||
              String(existing.contributor_id||"")!==String(request.contributorId||"")))
              return new Response(null,{status:409,headers:noStore});
            result=await privateRightsConfiguration.upsertRightsParty(
              env.PRIMARY_DB,input.payload,input.operationId);
          }else{
            const request=z.object({id:z.string().min(1).max(180),
              status:z.enum(["inactive","archived"]),
              rules:z.array(z.unknown()).length(0)}).passthrough().parse(input.payload);
            const existing=await env.PRIMARY_DB.prepare(
              "SELECT id,is_system FROM territory_sets WHERE id=?"
            ).bind(request.id).first<{id:string;is_system:number}>();
            if(!existing||Number(existing.is_system)!==0)
              return new Response(null,{status:409,headers:noStore});
            // Negative-only membership removal. No region, nested set, market
            // or positive grant may be introduced through this route.
            result=await privateRightsConfiguration.upsertTerritorySet(
              env.PRIMARY_DB,input.payload,input.operationId);
          }
          return Response.json({schema:"cove.owner-rights-config-qa.v1",ownerFirst:true,
            action:input.action,actorUserId:input.actorUserId,
            operationId:input.operationId,result},{headers:noStore});
        }finally{this.rightsConfigExecution=false;}
      }
      if(route==="/catalog/observe-us"){
        const bookSchema=z.object({
          id:z.string().regex(/^[0-9]{1,10}$/),
          count:z.number().int().min(0).max(1_000_000_000).optional(),
          expectedUpdatedAt:z.string().max(60).optional(),
          expectedProjectionUpdatedAt:z.string().max(60).optional()
        }).strict();
        const input=z.object({
          action:z.enum(["heartbeat","popularity"]),
          books:z.array(bookSchema).min(1).max(100)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const ids=input.books.map(x=>x.id);
        if(new Set(ids).size!==ids.length||
           input.books.some(x=>input.action==="heartbeat"
             ?x.count!==undefined||x.expectedUpdatedAt!==undefined||x.expectedProjectionUpdatedAt!==undefined
             :x.count===undefined||!x.expectedUpdatedAt||!x.expectedProjectionUpdatedAt))
          return new Response(null,{status:409,headers:noStore});
        const observed=(await db.prepare(
          `SELECT c.id FROM gutenberg_source_cache c
            JOIN products p ON p.source_name='gutenberg' AND p.source_external_id=c.id
            WHERE c.id IN (${ids.map(()=>"?").join(",")})
              AND c.source_id='pg_us' AND c.copyright=0
              AND c.ingest_status='active' AND c.rights_status='public-domain'
              AND c.commercial_use_status='approved' AND c.rights_territories_json='["US"]'`
        ).bind(...ids).all<{id:string}>()).results;
        if(observed.length!==ids.length||new Set(observed.map(x=>x.id)).size!==ids.length)
          return new Response(null,{status:409,headers:noStore});
        const at=now();
        if(input.action==="heartbeat"){
          const unchanged=ids;
          await db.prepare(
            `UPDATE gutenberg_source_cache SET last_seen_at=?,source_updated_at=?
         WHERE id IN (${unchanged.map(() => "?").join(",")})`
          ).bind(at,at,...unchanged).run();
        }else{
          const statements:Parameters<typeof db.batch>[0]=[];
          for(const book of input.books){
            const id=book.id;
            const count=book.count!;
            statements.push(db.prepare(
              `UPDATE gutenberg_source_cache
            SET download_count=?,source_updated_at=?,last_seen_at=?,updated_at=?
            WHERE id=? AND updated_at=? AND ingest_status='active'
              AND rights_status='public-domain'
              AND commercial_use_status='approved'
              AND rights_territories_json='["US"]'`
            ).bind(count,at,at,at,id,book.expectedUpdatedAt));
            statements.push(db.prepare(
              `UPDATE catalog_search_documents
            SET download_count=?,updated_at=?
            WHERE product_id=? AND updated_at=?
              AND EXISTS(SELECT 1 FROM gutenberg_source_cache c
                WHERE c.id=? AND c.updated_at=? AND c.download_count=?
                  AND c.rights_status='public-domain'
                  AND c.commercial_use_status='approved'
                  AND c.rights_territories_json='["US"]')`
            ).bind(count,at,`prd_gutenberg_${id}`,book.expectedProjectionUpdatedAt,id,at,count));
          }
          await db.batch(statements);
        }
        return Response.json({schema:"cove.owner-us-catalog-observation.v1",
          ownerFirst:true,action:input.action,checked:ids.length,legalStatePreserved:true},
          {headers:noStore});
      }
      if(route==="/catalog/regional-state") {
        const input=z.object({
          action:z.enum(["acquire","degraded","unchanged","same-snapshot","complete","failed"]),
          sourceId:z.enum(["pg_ca","pg_au","pg_eu"]),leaseToken:z.string().uuid(),
          runId:z.string().regex(/^gir_[a-f0-9-]{36}$/),
          data:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const at=now();
        const nextSchema=z.string().datetime();
        const meta=z.object({
          next:nextSchema,etag:z.string().max(500).nullable().optional(),
          lastModified:z.string().max(500).nullable().optional()
        }).strict();
        const boundedNext=(value:string)=>{
          const distance=Date.parse(value)-Date.now();
          if(!Number.isFinite(distance)||distance<0||distance>8*86400000)
            throw new ApiError(409,"Regional source next-run window is invalid.");
          return value;
        };
        if(input.action==="acquire"){
          z.object({}).strict().parse(input.data);
          const selected=await db.prepare(
            "SELECT s.enabled FROM gutenberg_sources s JOIN gutenberg_source_states st ON st.source_id=s.id WHERE s.id=? AND s.enabled=1 AND (st.next_run_at IS NULL OR st.next_run_at='' OR st.next_run_at<=?) AND (st.lease_until IS NULL OR st.lease_until='' OR st.lease_until<?)"
          ).bind(input.sourceId,at,at).first<{enabled:number}>();
          if(!selected)return Response.json({schema:"cove.owner-regional-state.v1",ownerFirst:true,
            sourceId:input.sourceId,runId:input.runId,action:input.action,acquired:false},{headers:noStore});
          const leaseUntil=new Date(Date.now()+5*60*1000).toISOString();
          const acquired=await db.prepare(
            `UPDATE gutenberg_source_states SET status='running',lease_token=?,lease_until=?,last_run_at=?,last_error='',updated_at=? WHERE source_id=? AND (lease_until IS NULL OR lease_until='' OR lease_until<?) AND (next_run_at IS NULL OR next_run_at='' OR next_run_at<=?) RETURNING source_id`
          ).bind(input.leaseToken,leaseUntil,at,at,input.sourceId,at,at).first<{source_id:string}>();
          return Response.json({schema:"cove.owner-regional-state.v1",ownerFirst:true,
            sourceId:input.sourceId,runId:input.runId,action:input.action,acquired:!!acquired},{headers:noStore});
        }
        // Every completion is bound to the active primary-D1 lease and to the
        // privately checked run record. An unbound caller cannot unlock a source.
        const lease=await db.prepare(
          "SELECT st.source_id,st.content_hash,st.last_success_at FROM gutenberg_source_states st WHERE st.source_id=? AND st.status='running' AND st.lease_token=? AND st.lease_until>?"
        ).bind(input.sourceId,input.leaseToken,at)
         .first<{source_id:string;content_hash:string|null;last_success_at:string|null}>();
        const run=await db.prepare(
          "SELECT id FROM gutenberg_ingest_runs WHERE id=? AND source_id=? AND status='running'"
        ).bind(input.runId,input.sourceId).first<{id:string}>();
        if(!lease||!run)return new Response(null,{status:409,headers:noStore});
        const d=input.data;
        if(input.action==="degraded"){
          const x=z.object({warning:z.string().max(1500),next:nextSchema}).strict().parse(d);
          await db.prepare(
            `UPDATE gutenberg_source_states SET status='degraded',last_error=?,next_run_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE source_id=? AND lease_token=?`
          ).bind(x.warning,boundedNext(x.next),at,input.sourceId,input.leaseToken).run();
        }else if(input.action==="unchanged"){
          const x=meta.parse(d);
          await db.prepare(
            `UPDATE gutenberg_source_states SET status='idle',cursor=NULL,cycle_started_at=NULL,last_success_at=?,attempts=0,next_run_at=?,lease_token=NULL,lease_until=NULL,
        etag=COALESCE(NULLIF(?,''),etag),last_modified=COALESCE(NULLIF(?,''),last_modified),updated_at=? WHERE source_id=? AND lease_token=?`
          ).bind(at,boundedNext(x.next),x.etag||"",x.lastModified||"",at,input.sourceId,input.leaseToken).run();
        }else if(input.action==="same-snapshot"){
          const x=meta.extend({bodyHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(d);
          if(lease.content_hash!==x.bodyHash||!lease.last_success_at)
            return new Response(null,{status:409,headers:noStore});
          await db.prepare(
            `UPDATE gutenberg_source_states SET status='idle',cursor=NULL,cycle_started_at=NULL,last_success_at=?,last_error='',attempts=0,next_run_at=?,lease_token=NULL,lease_until=NULL,
        etag=?,last_modified=?,content_hash=?,updated_at=? WHERE source_id=? AND lease_token=?`
          ).bind(at,boundedNext(x.next),x.etag||"",x.lastModified||"",x.bodyHash,at,
              input.sourceId,input.leaseToken).run();
        }else if(input.action==="complete"){
          const x=meta.extend({
            cursorAfter:z.string().regex(/^\d+$/).nullable(),
            cycleStartedAt:z.string().datetime().nullable(),
            snapshotStart:z.string().datetime(),
            lastSuccessAt:z.string().datetime().nullable(),
            complete:z.boolean(),totalCatalogCount:z.number().int().min(0).max(100000000),
            seenCount:z.number().int().min(0).max(5000),
            acceptedCount:z.number().int().min(0).max(5000),
            quarantinedCount:z.number().int().min(0).max(100000000),
            bodyHash:z.string().regex(/^[a-f0-9]{64}$/)
          }).strict().parse(d);
          if(x.complete!==(x.cursorAfter===null)||
             (x.complete&&x.cycleStartedAt!==null)||
             (!x.complete&&!x.cycleStartedAt)||
             x.acceptedCount>x.seenCount||x.seenCount>x.totalCatalogCount||
             Date.parse(x.snapshotStart)>Date.now()+60000)
            return new Response(null,{status:409,headers:noStore});
          if(x.complete){
            const pending=await db.prepare(
              "SELECT COUNT(*) n FROM gutenberg_source_cache WHERE source_id=? AND last_seen_at<? AND ingest_status NOT IN ('stale','quarantined')"
            ).bind(input.sourceId,x.snapshotStart).first<{n:number}>();
            if(Number(pending?.n||0)>0)return new Response(null,{status:409,headers:noStore});
          }
          await db.prepare(
            `UPDATE gutenberg_source_states SET status='idle',cursor=?,cycle_started_at=?,last_success_at=?,last_error='',attempts=0,total_catalog_count=?,
      seen_count=seen_count+?,accepted_count=accepted_count+?,quarantined_count=quarantined_count+?,next_run_at=?,lease_token=NULL,lease_until=NULL,
      etag=?,last_modified=?,content_hash=?,updated_at=? WHERE source_id=? AND lease_token=?`
          ).bind(x.cursorAfter,x.cycleStartedAt,x.lastSuccessAt,x.totalCatalogCount,
            x.seenCount,x.acceptedCount,x.quarantinedCount,boundedNext(x.next),
            x.etag||"",x.lastModified||"",x.bodyHash,at,input.sourceId,input.leaseToken).run();
        }else if(input.action==="failed"){
          const x=z.object({message:z.string().max(1000),attempts:z.number().int().min(1).max(1000),
            retryAt:nextSchema}).strict().parse(d);
          await db.prepare(
            `UPDATE gutenberg_source_states SET status='failed',last_error=?,attempts=?,next_run_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE source_id=? AND lease_token=?`
          ).bind(x.message,x.attempts,boundedNext(x.retryAt),at,input.sourceId,input.leaseToken).run();
        }
        return Response.json({schema:"cove.owner-regional-state.v1",ownerFirst:true,
          sourceId:input.sourceId,runId:input.runId,action:input.action,acquired:true},{headers:noStore});
      }
      if(route==="/market/private-admin-upsert") {
        const input=z.object({
          operationId:z.string().regex(/^market-admin:[0-9a-f-]{36}$/),
          actor:z.object({userId:z.string().regex(ownerUserIdPattern),
            authProvider:z.string().min(1).max(120),
            authSubject:z.string().min(1).max(240),
            aal:z.enum(["aal1","aal2"])}).strict(),
          market:z.object({
            countryCode:z.string().regex(/^[A-Z]{2}$/),
            displayName:z.string().min(1).max(120),
            defaultLocale:z.string().regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/),
            defaultCurrency:z.string().regex(/^[A-Z]{3}$/),taxInclusive:z.boolean(),
            status:z.enum(["draft","active","paused","retired"]),
            recommendationRegion:z.string().min(1).max(80),
            merchandisingRegion:z.string().min(1).max(80),
            checkoutEnabled:z.boolean()
          }).strict()
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,m=input.market,actor=input.actor;
        const [principal,allowed,territory,locale,prior]=await Promise.all([
          db.prepare("SELECT sso_provider,sso_subject,mfa_required FROM staff_principals WHERE user_id=? AND status='active'")
            .bind(actor.userId).first<{sso_provider:string;sso_subject:string;mfa_required:number}>(),
          db.prepare("SELECT 1 ok FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=? AND p.permission IN ('localization.manage','staff.manage') LIMIT 1")
            .bind(actor.userId).first<{ok:number}>(),
          db.prepare("SELECT 1 ok FROM territories WHERE code=? AND is_sellable=1")
            .bind(m.countryCode).first<{ok:number}>(),
          db.prepare("SELECT 1 ok FROM storefront_locales WHERE locale=? AND status='active'")
            .bind(m.defaultLocale).first<{ok:number}>(),
          db.prepare("SELECT market_status,checkout_enabled,default_currency,default_locale,tax_inclusive_default FROM storefront_markets WHERE country_code=?")
            .bind(m.countryCode).first<{market_status:string;checkout_enabled:number;default_currency:string;default_locale:string;tax_inclusive_default:number}>()
        ]);
        if(!principal||!allowed||!territory||!locale||
           (principal.sso_provider&&principal.sso_provider!==actor.authProvider)||
           (principal.sso_subject&&principal.sso_subject!==actor.authSubject)||
           (Number(principal.mfa_required)===1&&actor.aal!=="aal2"))
          return new Response(null,{status:403,headers:noStore});
        // A D1 market row is never proof of restored legal authority.
        // Only previously-active markets may stay active; a withdrawn market
        // remains blocked by the separate strongly-consistent tombstone.
        if(m.status==="active"&&
           (!prior||prior.market_status!=="active"||
            marketIsWithdrawn(sql,m.countryCode)||
            (m.checkoutEnabled&&Number(prior.checkout_enabled)!==1)||
            (Number(prior.tax_inclusive_default)===1&&!m.taxInclusive)||
            prior.default_currency!==m.defaultCurrency||
            prior.default_locale!==m.defaultLocale))
          return new Response(null,{status:409,headers:noStore});
        if(m.status!=="active"&&m.checkoutEnabled)
          return new Response(null,{status:409,headers:noStore});
        if(["paused","retired"].includes(m.status))
          denyMarket(sql,{territory:m.countryCode,operationId:input.operationId},now());
        const at=now();
        await db.batch([
          db.prepare("INSERT INTO storefront_markets(country_code,display_name,default_locale,default_currency,tax_inclusive_default,market_status,recommendation_region,merchandising_region,payment_provider,checkout_enabled,launched_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?, 'stripe',?,?,?,?) ON CONFLICT(country_code) DO UPDATE SET display_name=excluded.display_name,default_locale=excluded.default_locale,default_currency=excluded.default_currency,tax_inclusive_default=excluded.tax_inclusive_default,market_status=excluded.market_status,recommendation_region=excluded.recommendation_region,merchandising_region=excluded.merchandising_region,checkout_enabled=excluded.checkout_enabled,updated_at=excluded.updated_at")
            .bind(m.countryCode,m.displayName,m.defaultLocale,m.defaultCurrency,m.taxInclusive?1:0,
              m.status,m.recommendationRegion,m.merchandisingRegion,m.checkoutEnabled?1:0,
              m.status==="active"?at:null,at,at),
          db.prepare("INSERT OR IGNORE INTO storefront_market_locales(country_code,locale,priority,active) VALUES(?,?,1,1)")
            .bind(m.countryCode,m.defaultLocale),
          db.prepare("INSERT OR IGNORE INTO storefront_currency_options(country_code,currency,priority,active) VALUES(?,?,1,1)")
            .bind(m.countryCode,m.defaultCurrency),
          db.prepare("INSERT INTO privileged_access_audit(id,request_id,actor_type,actor_id,permission_or_scope,method,path,outcome,response_status,metadata_json,created_at) VALUES(?,?,?,?,?,'INTERNAL','localization.market','completed',200,?,?)")
            .bind("pa_"+crypto.randomUUID(),"internal_"+crypto.randomUUID(),"staff",actor.userId,
              "localization.manage",JSON.stringify({country:m.countryCode,operationId:input.operationId}),at)
        ]);
        return Response.json({schema:"cove.owner-private-market-admin.v1",ownerFirst:true,
          countryCode:m.countryCode,operationId:input.operationId,saved:true},{headers:noStore});
      }
      if(route==="/catalog/private-source-ingest"){
        const x=z.object({records:z.array(z.object({
          cacheId:z.string().regex(/^(?:[0-9]{1,10}|(?:pgca|pgau|pgeu)_[a-z0-9_]{1,90})$/),
          sourceId:z.enum(["pg_us","pg_ca","pg_au","pg_eu"]),
          fields:z.array(z.union([z.string().max(65000),z.number().finite(),z.null()])).length(37)
        }).strict()).min(1).max(50)}).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now();
        if(new Set(x.records.map(r=>r.cacheId)).size!==x.records.length)
          return new Response(null,{status:409,headers:noStore});
        const statements:ReturnType<typeof db.prepare>[]=[];
        for(const rec of x.records){
          const args=[...rec.fields];
          const prefix=rec.sourceId==="pg_ca"?"pgca_":rec.sourceId==="pg_au"?"pgau_":"pgeu_";
          if(args[0]!==rec.cacheId||args[23]!==rec.sourceId||
             (rec.sourceId==="pg_us"?!/^[0-9]{1,10}$/.test(rec.cacheId):
               !rec.cacheId.startsWith(prefix))||
             args[15]!=="active"||typeof args[24]!=="string"||
             typeof args[1]!=="string"||args[1].length>240||
             typeof args[7]!=="string"||args[7].length>24000||
             typeof args[28]!=="string"||args[28].length>4000||
             typeof args[29]!=="string"||
             typeof args[35]!=="string"||args[35].length>24000||
             (args[9]!==0&&args[9]!==1&&args[9]!==null))
            return new Response(null,{status:409,headers:noStore});
          let territories:string[],sourceUrl:URL,evidenceUrl:URL,meta:Record<string,unknown>;
          try{
            const parsed=JSON.parse(String(args[28]));
            if(!Array.isArray(parsed))throw Error("territories");
            territories=parsed.map(String);
            if(territories.length>50||territories.some(t=>!/^[A-Z]{2}$/.test(t)))
              throw Error("territory_code");
            const parsedMeta=JSON.parse(String(args[35]));
            if(!parsedMeta||typeof parsedMeta!=="object"||Array.isArray(parsedMeta))
              throw Error("metadata");
            meta=parsedMeta as Record<string,unknown>;
            sourceUrl=new URL(String(args[10]));evidenceUrl=new URL(String(args[29]));
            if([sourceUrl,evidenceUrl].some(u=>u.protocol!=="https:"||u.username||
               u.password||u.hostname==="localhost"||u.hostname.endsWith(".internal")||
               /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)))
              throw Error("untrusted_origin");
            if(rec.sourceId==="pg_us"&&!/^(?:www\.)?gutenberg\.org$/.test(sourceUrl.hostname))
              throw Error("untrusted_gutenberg_host");
            if(rec.sourceId==="pg_ca"&&!/^(?:www\.)?gutenberg\.ca$/.test(sourceUrl.hostname))
              throw Error("untrusted_canadian_source");
            if(rec.sourceId==="pg_au"&&!/^(?:www\.|mail\.)?gutenberg\.net\.au$/.test(sourceUrl.hostname))
              throw Error("untrusted_australian_source");
          }catch{return new Response(null,{status:409,headers:noStore});}
          const source=await db.prepare("SELECT id,license_url,trademark_cleanup_required FROM gutenberg_sources WHERE id=? AND enabled=1")
            .bind(rec.sourceId).first<{id:string;license_url:string|null;trademark_cleanup_required:number|null}>();
          if(!source||(source.license_url&&args[26]!==source.license_url))
            return new Response(null,{status:409,headers:noStore});
          args[33]=(Number(args[33])===1||Number(source.trademark_cleanup_required)===1)?1:0;
          const prior=await db.prepare("SELECT source_id,source_item_id,source_url,source_license_url,content_hash,copyright,trademark_cleanup_required,rights_status,commercial_use_status,rights_territories_json,rights_evidence_url,formats_json,source_metadata_json FROM gutenberg_source_cache WHERE id=?")
            .bind(rec.cacheId).first<{source_id:string;rights_status:string;commercial_use_status:string;
              source_item_id:string;source_url:string;source_license_url:string;content_hash:string|null;
              copyright:number|null;trademark_cleanup_required:number|null;
              rights_territories_json:string;rights_evidence_url:string;formats_json:string;source_metadata_json:string}>();
          if(prior&&prior.source_id!==rec.sourceId)
            return new Response(null,{status:409,headers:noStore});
          let previousMeta:Record<string,unknown>={};
          try{previousMeta=JSON.parse(prior?.source_metadata_json||"{}");}
          catch{/* No malformed old metadata may justify positive permission. */}
          if(prior?.trademark_cleanup_required===1)args[33]=1;
          const stable=!!prior&&prior.rights_territories_json===args[28]&&
            prior.rights_evidence_url===args[29]&&prior.formats_json===args[7]&&
            prior.source_item_id===args[24]&&prior.source_url===args[10]&&
            prior.source_license_url===args[26]&&
            (!args[36]||prior.content_hash===args[36])&&
            String(previousMeta?.rightsFingerprint||"")===String(meta.rightsFingerprint||"");
          let verified=!!prior&&stable&&prior.copyright===0&&args[9]===0&&
            territories.length>0&&prior.rights_status==="public-domain"&&
            prior.commercial_use_status==="approved"&&
            !territories.some(t=>marketIsWithdrawn(sql,t));
          if(verified){
            for(const country of territories){
              const proof=await db.prepare("SELECT id FROM gutenberg_rights_evidence WHERE cache_id=? AND territory_code=? AND determination='public-domain' AND status='approved' LIMIT 1")
                .bind(rec.cacheId,country).first<{id:string}>();
              if(!proof){verified=false;break;}
            }
          }
          // Source metadata cannot establish legal authority, even if it
          // contains 'approved' or caller-provided rights evidence IDs.
          args[27]="pending";args[30]=null;args[31]=null;args[32]="pending";
          args[11]=at;args[12]=at;args[13]=at;args[14]=at;
          if(!verified){
            statements.push(db.prepare("UPDATE rights_grants SET status='suspended',updated_at=? WHERE edition_id=? AND source=? AND status='active'")
              .bind(at,catalogIds(rec.cacheId).editionId,"gutenberg-"+rec.sourceId+"-public-domain"));
          }
          statements.push(db.prepare(`INSERT INTO gutenberg_source_cache(
        id,title,authors_json,summary,subjects_json,bookshelves_json,languages_json,formats_json,download_count,copyright,
        source_url,source_updated_at,first_ingested_at,updated_at,last_seen_at,ingest_status,ingest_attempts,last_error,
        epub_status,epub_attempts,epub_next_attempt_at,epub_cached_at,epub_last_error,
        source_id,source_item_id,source_project,source_license_url,rights_status,rights_territories_json,rights_evidence_url,
        rights_checked_at,rights_evidence_id,commercial_use_status,trademark_cleanup_required,canonicalization_version,source_metadata_json,content_hash
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        title=excluded.title,authors_json=excluded.authors_json,summary=excluded.summary,subjects_json=excluded.subjects_json,
        bookshelves_json=excluded.bookshelves_json,languages_json=excluded.languages_json,formats_json=excluded.formats_json,
        download_count=excluded.download_count,copyright=excluded.copyright,source_url=excluded.source_url,
        source_updated_at=excluded.source_updated_at,updated_at=excluded.updated_at,last_seen_at=excluded.last_seen_at,
        ingest_status=CASE WHEN gutenberg_source_cache.ingest_status='quarantined' THEN 'quarantined' ELSE 'active' END,ingest_attempts=0,last_error='',source_id=excluded.source_id,source_item_id=excluded.source_item_id,
        source_project=excluded.source_project,source_license_url=excluded.source_license_url,
        rights_territories_json=excluded.rights_territories_json,rights_evidence_url=excluded.rights_evidence_url,
        source_metadata_json=excluded.source_metadata_json,content_hash=CASE WHEN gutenberg_source_cache.formats_json=excluded.formats_json AND gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'') THEN CASE WHEN excluded.content_hash<>'' THEN excluded.content_hash ELSE gutenberg_source_cache.content_hash END ELSE excluded.content_hash END,
        trademark_cleanup_required=excluded.trademark_cleanup_required,
        rights_status=CASE WHEN gutenberg_source_cache.rights_status IN ('quarantined','rejected') THEN gutenberg_source_cache.rights_status WHEN gutenberg_source_cache.commercial_use_status='approved' AND gutenberg_source_cache.rights_status='public-domain' AND EXISTS(SELECT 1 FROM gutenberg_rights_evidence ev WHERE ev.cache_id=gutenberg_source_cache.id AND ev.status='approved' AND ev.determination='public-domain')
          AND gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'')
          THEN gutenberg_source_cache.rights_status ELSE excluded.rights_status END,
        commercial_use_status=CASE WHEN gutenberg_source_cache.commercial_use_status IN ('quarantined','rejected') THEN gutenberg_source_cache.commercial_use_status WHEN gutenberg_source_cache.commercial_use_status='approved' AND gutenberg_source_cache.rights_status='public-domain' AND EXISTS(SELECT 1 FROM gutenberg_rights_evidence ev WHERE ev.cache_id=gutenberg_source_cache.id AND ev.status='approved' AND ev.determination='public-domain')
          AND gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'')
          THEN 'approved' ELSE excluded.commercial_use_status END,
        rights_evidence_id=CASE WHEN gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json
          AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'') THEN COALESCE(gutenberg_source_cache.rights_evidence_id,excluded.rights_evidence_id) ELSE excluded.rights_evidence_id END,
        rights_checked_at=CASE WHEN gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json
          AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'') THEN COALESCE(gutenberg_source_cache.rights_checked_at,excluded.rights_checked_at) ELSE excluded.rights_checked_at END,
        canonicalization_version=CASE WHEN gutenberg_source_cache.formats_json=excluded.formats_json AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'') THEN gutenberg_source_cache.canonicalization_version ELSE excluded.canonicalization_version END,
        epub_status=CASE WHEN gutenberg_source_cache.epub_status='downloading' AND gutenberg_source_cache.formats_json=excluded.formats_json THEN 'downloading' WHEN gutenberg_source_cache.epub_status='completed' AND gutenberg_source_cache.formats_json=excluded.formats_json
          AND gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'')
          THEN 'completed' WHEN excluded.epub_status='unavailable' THEN 'unavailable' ELSE 'pending' END,
        epub_next_attempt_at=CASE WHEN gutenberg_source_cache.epub_status='completed' AND gutenberg_source_cache.formats_json=excluded.formats_json
          AND gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'')
          THEN gutenberg_source_cache.epub_next_attempt_at ELSE '' END,
        epub_last_error=CASE WHEN gutenberg_source_cache.epub_status='completed' AND gutenberg_source_cache.formats_json=excluded.formats_json
          AND gutenberg_source_cache.rights_territories_json=excluded.rights_territories_json AND gutenberg_source_cache.rights_evidence_url=excluded.rights_evidence_url AND COALESCE(json_extract(gutenberg_source_cache.source_metadata_json,'$.rightsFingerprint'),'')=COALESCE(json_extract(excluded.source_metadata_json,'$.rightsFingerprint'),'')
          THEN gutenberg_source_cache.epub_last_error ELSE '' END`).bind(...args));
          if(!verified){
            statements.push(db.prepare("UPDATE gutenberg_source_cache SET rights_status=CASE WHEN rights_status IN ('quarantined','rejected') THEN rights_status ELSE 'pending' END,commercial_use_status=CASE WHEN commercial_use_status IN ('quarantined','rejected') THEN commercial_use_status ELSE 'pending' END,rights_evidence_id=NULL,rights_checked_at=NULL WHERE id=? AND source_id=?")
              .bind(rec.cacheId,rec.sourceId));
          }
        }
        const results=(await db.batch(statements)) as Array<{meta?:{changes?:number}}>;
        if(results.length!==statements.length)
          return new Response(null,{status:409,headers:noStore});
        const persisted=await db.prepare(
          "SELECT COUNT(*) n FROM gutenberg_source_cache WHERE id IN ("+
          x.records.map(()=>"?").join(",")+")"
        ).bind(...x.records.map(r=>r.cacheId)).first<{n:number}>();
        if(Number(persisted?.n||0)!==new Set(x.records.map(r=>r.cacheId)).size)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-catalog-source-ingest.v1",
          ownerFirst:true,saved:true,count:x.records.length},{headers:noStore});
      }
      if(route==="/catalog/private-regional-rights-evidence"){
        // An independently verified regional copyright determination is
        // required in addition to R2 integrity and current source metadata.
        // This never accepts a caller-selected country or an asserted right.
        const x=z.object({
          cacheId:z.string().regex(/^(?:pgca|pgau|pgeu)_[a-z0-9_]{1,90}$/),
          sha256:z.string().regex(/^[a-f0-9]{64}$/),
          canonicalizationVersion:z.enum(["regional-gutenberg-v2","regional-gutenberg-html-v1"])
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now();
        const cache=await db.prepare(
          "SELECT c.id,c.source_id,c.source_item_id,c.source_url,c.rights_evidence_url,c.rights_territories_json,c.source_metadata_json,c.copyright,c.epub_status,c.ingest_status,c.rights_status,c.commercial_use_status FROM gutenberg_source_cache c JOIN gutenberg_sources s ON s.id=c.source_id AND s.enabled=1 WHERE c.id=? AND c.source_id IN ('pg_ca','pg_au','pg_eu') AND c.copyright=0 AND c.ingest_status<>'quarantined' AND c.rights_status<>'quarantined' AND c.epub_status IN ('downloading','completed')"
        ).bind(x.cacheId).first<{
          id:string;source_id:"pg_ca"|"pg_au"|"pg_eu";source_item_id:string;
          source_url:string;rights_evidence_url:string;
          rights_territories_json:string;source_metadata_json:string;
          copyright:number;epub_status:string;ingest_status:string;
          rights_status:string;commercial_use_status:string
        }>();
        if(!cache||!env.BUCKET)return new Response(null,{status:409,headers:noStore});
        let territories:string[],metadata:Record<string,unknown>;
        try{
          const t=JSON.parse(cache.rights_territories_json),m=JSON.parse(cache.source_metadata_json);
          if(!Array.isArray(t)||!m||Array.isArray(m)||typeof m!=="object")
            throw Error("invalid");
          territories=[...new Set(t.map((v:unknown)=>String(v).toUpperCase()))];
          metadata=m as Record<string,unknown>;
          if(!territories.length||territories.length>50||
             territories.some(t=>!/^[A-Z]{2}$/.test(t)||marketIsWithdrawn(sql,t)))
            throw Error("territory_denied");
          const rightsUrl=new URL(cache.rights_evidence_url||cache.source_url);
          if(rightsUrl.protocol!=="https:"||rightsUrl.username||rightsUrl.password)
            throw Error("untrusted_evidence_origin");
        }catch{return new Response(null,{status:409,headers:noStore});}
        const object=await env.BUCKET.get("epubs/"+x.cacheId+".epub");
        if(!object||!Number.isSafeInteger(object.size)||object.size<100||
           object.size>30*1024*1024)return new Response(null,{status:409,headers:noStore});
        const bytes=new Uint8Array(await object.arrayBuffer());
        if(bytes.byteLength!==object.size)return new Response(null,{status:409,headers:noStore});
        await validateStoredEpub(bytes);
        const actualBytes=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        const actual=Array.from(actualBytes,b=>b.toString(16).padStart(2,"0")).join("");
        if(actual!==x.sha256)return new Response(null,{status:409,headers:noStore});
        // The private owner independently inspects the archive, not metadata
        // or MIME type asserted by the regional feed writer.
        const revalidated=await canonicalizeRegionalEpub(bytes,cache.source_id);
        if(!revalidated.metadata?.title||!revalidated.metadata?.authors)
          return new Response(null,{status:409,headers:noStore});
        const settings=env as unknown as{
          COVE_REGIONAL_RIGHTS_VERIFIER_URL?:string;
          COVE_REGIONAL_RIGHTS_VERIFIER_TOKEN?:string
        };
        if(!settings.COVE_REGIONAL_RIGHTS_VERIFIER_URL||
           !settings.COVE_REGIONAL_RIGHTS_VERIFIER_TOKEN)
          return new Response(null,{status:409,headers:noStore});
        let url:URL;
        try{
          url=new URL(settings.COVE_REGIONAL_RIGHTS_VERIFIER_URL);
          if(url.protocol!=="https:"||url.username||url.password||url.hash)
            throw Error("invalid_verifier");
        }catch{return new Response(null,{status:409,headers:noStore});}
        url.searchParams.set("cache_id",x.cacheId);
        url.searchParams.set("source_id",cache.source_id);
        url.searchParams.set("source_item_id",cache.source_item_id);
        url.searchParams.set("epub_sha256",x.sha256);
        const response=await fetch(url.toString(),{
          method:"GET",redirect:"manual",
          headers:{"authorization":"Bearer "+settings.COVE_REGIONAL_RIGHTS_VERIFIER_TOKEN,
            "accept":"application/json","cache-control":"no-store"}
        }).catch(()=>null);
        if(!response||response.status!==200||
           Number(response.headers.get("content-length")||0)>16384)
          return new Response(null,{status:409,headers:noStore});
        const text=await response.text();
        if(text.length>16384)return new Response(null,{status:409,headers:noStore});
        let proof:Record<string,unknown>;
        try{
          const parsed=JSON.parse(text);
          if(!parsed||Array.isArray(parsed)||typeof parsed!=="object")
            throw Error("invalid_proof");
          proof=parsed as Record<string,unknown>;
        }catch{return new Response(null,{status:409,headers:noStore});}
        const verifiedAt=Date.parse(String(proof.verifiedAt||""));
        if(proof.decision!=="public-domain"||proof.status!=="approved"||
           proof.cacheId!==x.cacheId||proof.sourceId!==cache.source_id||
           proof.sourceItemId!==cache.source_item_id||
           proof.epubSha256!==x.sha256||proof.canonicalizationVersion!==x.canonicalizationVersion||
           proof.evidenceUrl!==(cache.rights_evidence_url||cache.source_url)||
           proof.rightsFingerprint!==String(metadata.rightsFingerprint||"")||
           proof.evidenceDigest!==String(metadata.evidenceDigest||"")||
           proof.catalogHash!==String(metadata.catalogHash||"")||
           !Array.isArray(proof.territories)||
           JSON.stringify([...new Set((proof.territories as unknown[]).map(String))].sort())!==
             JSON.stringify([...territories].sort())||
           !Number.isFinite(verifiedAt)||verifiedAt>Date.now()+60_000||
           verifiedAt<Date.now()-60*60_000||
           (cache.source_id==="pg_eu"&&
             (proof.evidenceType!=="operator-review"||
              typeof proof.approverId!=="string"||proof.approverId.length<8)))
          return new Response(null,{status:409,headers:noStore});
        const editionId=catalogIds(x.cacheId).editionId,
          grantSource="gutenberg-"+cache.source_id+"-public-domain";
        // A previously suspended or revoked right can only be reinstated by
        // legally newer evidence. Never automatically reuse an old approval.
        const negatives=(await db.prepare(
          "SELECT status,updated_at FROM rights_grants WHERE edition_id=? AND source=? AND status IN ('suspended','revoked','withdrawn')"
        ).bind(editionId,grantSource).all<{status:string;updated_at:string}>()).results;
        if(negatives.some(r=>!r.updated_at||verifiedAt<=Date.parse(r.updated_at)))
          return new Response(null,{status:409,headers:noStore});
        const evidences:ReturnType<typeof db.prepare>[]=[];
        let firstEvidenceId="";
        for(const territory of territories){
          const material=JSON.stringify({
            sourceId:cache.source_id,sourceItemId:cache.source_item_id,territory,
            evidenceUrl:cache.rights_evidence_url,
            itemFingerprint:metadata.rightsFingerprint||"",
            evidenceDigest:metadata.evidenceDigest||"",
            catalogHash:metadata.catalogHash||"",
            canonicalContentHash:x.sha256
          });
          const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(material)));
          const hash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
          const evidenceId="gre_"+cache.source_id+"_"+territory.toLowerCase()+"_"+x.cacheId+"_"+hash.slice(0,12);
          if(!firstEvidenceId)firstEvidenceId=evidenceId;
          evidences.push(db.prepare(
            "INSERT OR IGNORE INTO gutenberg_rights_evidence(id,source_id,cache_id,source_item_id,determination,territory_code,evidence_url,evidence_type,evidence_hash,parser_version,status,checked_at,created_at) VALUES(?,?,?,?,'public-domain',?,?,?,?,'regional-gutenberg-v1','approved',?,?)"
          ).bind(evidenceId,cache.source_id,x.cacheId,cache.source_item_id,
            territory,cache.rights_evidence_url||cache.source_url,
            cache.source_id==="pg_eu"?"operator-review":"source-catalog",hash,at,at));
        }
        // A single initial transaction retires any old source grant before
        // new positive metadata becomes readable by normalization.
        const claim=(await db.batch([
          db.prepare("UPDATE rights_grants SET status='suspended',updated_at=? WHERE edition_id=? AND source=? AND status='active'")
            .bind(at,editionId,grantSource),
          ...evidences,
          db.prepare("UPDATE gutenberg_source_cache SET rights_status='public-domain',commercial_use_status='approved',rights_checked_at=?,rights_evidence_id=?,canonicalization_version=?,content_hash=?,epub_status='completed',epub_cached_at=?,epub_last_error='',epub_next_attempt_at='',ingest_status='active',last_error='' WHERE id=? AND source_id=? AND copyright=0 AND ingest_status<>'quarantined' AND rights_status<>'quarantined' AND epub_status IN ('downloading','completed')")
            .bind(at,firstEvidenceId,x.canonicalizationVersion,x.sha256,at,x.cacheId,cache.source_id)
        ])) as Array<{meta?:{changes?:number}}>;
        if(claim.length!==territories.length+2||
           Number(claim[claim.length-1].meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        // The same private owner normalizer derives products/editions/grants
        // from the just-approved legal record; no public SQL or cross-owner
        // promise can issue rights before the verified authority is installed.
        await db.batch(commercialCatalogStatements(db,x.cacheId,at));
        if(territories.some(t=>marketIsWithdrawn(sql,t)))
          return new Response(null,{status:409,headers:noStore});
        const activated=await db.prepare(
          "UPDATE rights_grants SET status='active',updated_at=?,source_evidence_id=(SELECT ge.id FROM gutenberg_rights_evidence ge JOIN gutenberg_source_cache c ON c.id=ge.cache_id WHERE ge.cache_id=? AND ge.status='approved' AND ge.determination='public-domain' AND upper(ge.territory_code)=upper(rights_grants.territory_code) AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=upper(ge.territory_code) ) ORDER BY ge.checked_at DESC,ge.created_at DESC,ge.id DESC LIMIT 1) WHERE edition_id=? AND source=? AND status IN ('suspended','pending','active') AND EXISTS(SELECT 1 FROM gutenberg_rights_evidence ge JOIN gutenberg_source_cache c ON c.id=ge.cache_id WHERE ge.cache_id=? AND ge.status='approved' AND ge.determination='public-domain' AND upper(ge.territory_code)=upper(rights_grants.territory_code) AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=upper(ge.territory_code)))"
        ).bind(at,x.cacheId,editionId,grantSource,x.cacheId).run();
        const active=(await db.prepare(
          "SELECT DISTINCT territory_code FROM rights_grants WHERE edition_id=? AND source=? AND status='active' AND source_evidence_id IN (SELECT id FROM gutenberg_rights_evidence WHERE cache_id=? AND status='approved' AND determination='public-domain')"
        ).bind(editionId,grantSource,x.cacheId).all<{territory_code:string}>()).results;
        if(active.length!==territories.length||
           active.some(r=>!territories.includes(String(r.territory_code).toUpperCase()))){
          await db.prepare("UPDATE rights_grants SET status='suspended',updated_at=? WHERE edition_id=? AND source=? AND status='active'")
            .bind(now(),editionId,grantSource).run();
          return new Response(null,{status:409,headers:noStore});
        }
        return Response.json({schema:"cove.owner-regional-rights-evidence.v1",
          ownerFirst:true,cacheId:x.cacheId,sha256:x.sha256,verified:true,
          evidenceId:firstEvidenceId,territories},{headers:noStore});
      }
      if(route==="/catalog/verified-regional-epub-metadata") {
        const input=z.object({
          cacheId:z.string().regex(/^(?:pgca|pgau|pgeu)_[a-z0-9_]{1,90}$/),
          sha256:z.string().regex(/^[a-f0-9]{64}$/)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        if(!env.BUCKET)return new Response(null,{status:503,headers:noStore});
        const eligible=await db.prepare(
          "SELECT source_id FROM gutenberg_source_cache WHERE id=? AND source_id IN ('pg_ca','pg_au','pg_eu') AND ingest_status<>'quarantined' AND rights_status<>'quarantined' AND epub_status='downloading'"
        ).bind(input.cacheId).first<{source_id:"pg_ca"|"pg_au"|"pg_eu"}>();
        if(!eligible)return new Response(null,{status:409,headers:noStore});
        const object=await env.BUCKET.get("epubs/"+input.cacheId+".epub");
        if(!object||!Number.isSafeInteger(object.size)||object.size<100||
           object.size>30*1024*1024)return new Response(null,{status:409,headers:noStore});
        const bytes=new Uint8Array(await object.arrayBuffer());
        if(bytes.byteLength!==object.size)return new Response(null,{status:409,headers:noStore});
        await validateStoredEpub(bytes);
        const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        const actual=Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
        if(actual!==input.sha256)return new Response(null,{status:409,headers:noStore});
        // A separate regional source canonicalizer re-reads metadata from
        // the stored archive. No title, author or language is caller input.
        const revalidated=await canonicalizeRegionalEpub(bytes,eligible.source_id);
        const meta=revalidated.metadata;
        if(!meta||typeof meta.title!=="string"||meta.title.length>240||
           !Array.isArray(meta.authors)||meta.authors.length>100||
           !Array.isArray(meta.languages)||meta.languages.length>40)
          return new Response(null,{status:409,headers:noStore});
        const authors=JSON.stringify(meta.authors),languages=JSON.stringify(meta.languages);
        if(authors.length>12000||languages.length>1500)
          return new Response(null,{status:409,headers:noStore});
        const result=await db.prepare(
          "UPDATE gutenberg_source_cache SET title=CASE WHEN ?<>'' THEN ? ELSE title END,authors_json=CASE WHEN ?<>'[]' THEN ? ELSE authors_json END,languages_json=CASE WHEN ?<>'[]' THEN ? ELSE languages_json END,updated_at=? WHERE id=? AND source_id=? AND ingest_status<>'quarantined' AND rights_status<>'quarantined' AND epub_status='downloading'"
        ).bind(meta.title,meta.title,authors,authors,languages,languages,now(),input.cacheId,eligible.source_id).run();
        if(Number((result as {meta?:{changes?:number}})?.meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-regional-epub-metadata.v1",
          ownerFirst:true,cacheId:input.cacheId,sha256:input.sha256,saved:true},{headers:noStore});
      }
      if(route==="/catalog/complete-us-epub-ingest"){
        const input=z.object({
          cacheId:z.string().regex(/^[0-9]{1,10}$/),
          sha256:z.string().regex(/^[a-f0-9]{64}$/)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        if(!env.BUCKET)return new Response(null,{status:503,headers:noStore});
        const eligible=await db.prepare(
          "SELECT c.id FROM gutenberg_source_cache c JOIN gutenberg_sources s ON s.id=c.source_id AND s.enabled=1 WHERE c.id=? AND c.source_id='pg_us' AND c.copyright=0 AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.epub_status='downloading' AND c.rights_territories_json='[\"US\"]' AND EXISTS(SELECT 1 FROM gutenberg_rights_evidence e WHERE e.cache_id=c.id AND e.status='approved' AND e.determination='public-domain' AND e.territory_code='US') LIMIT 1"
        ).bind(input.cacheId).first<{id:string}>();
        if(!eligible)return new Response(null,{status:409,headers:noStore});
        // Object location and version are fixed by the owner. No caller-supplied
        // storage key, rights determination or metadata can authorize content.
        const object=await env.BUCKET.get("epubs/"+input.cacheId+".epub");
        if(!object||!Number.isSafeInteger(object.size)||object.size<100||
          object.size>25*1024*1024)return new Response(null,{status:409,headers:noStore});
        const bytes=new Uint8Array(await object.arrayBuffer());
        if(bytes.byteLength!==object.size)return new Response(null,{status:409,headers:noStore});
        await validateStoredEpub(bytes);
        const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        const actual=Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
        if(actual!==input.sha256)return new Response(null,{status:409,headers:noStore});
        const at=now();
        const result=await db.prepare(
          "UPDATE gutenberg_source_cache SET epub_status='completed',epub_cached_at=?,epub_last_error='',epub_next_attempt_at='',content_hash=?,canonicalization_version='pgus-upstream-v1' WHERE id=? AND source_id='pg_us' AND copyright=0 AND rights_status='public-domain' AND commercial_use_status='approved' AND ingest_status='active' AND epub_status='downloading' AND rights_territories_json='[\"US\"]' AND EXISTS(SELECT 1 FROM gutenberg_rights_evidence e WHERE e.cache_id=gutenberg_source_cache.id AND e.status='approved' AND e.determination='public-domain' AND e.territory_code='US')"
        ).bind(at,input.sha256,input.cacheId).run();
        if(Number((result as {meta?:{changes?:number}})?.meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-us-epub-ingest.v1",ownerFirst:true,
          cacheId:input.cacheId,sha256:input.sha256,saved:true},{headers:noStore});
      }
      if(route==="/catalog/verified-us-epub-cache"){
        const input=z.object({
          cacheId:z.string().regex(/^[0-9]{1,10}$/),
          assetVersionId:z.string().min(3).max(180),
          sha256:z.string().regex(/^[a-f0-9]{64}$/)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        if(!env.BUCKET)return new Response(null,{status:503,headers:noStore});
        const checked=await db.prepare(
          "SELECT av.object_key FROM gutenberg_source_cache c JOIN products p ON p.source_name='gutenberg' AND p.source_external_id=c.id JOIN digital_assets da ON da.edition_id=p.edition_id AND da.kind='epub' JOIN asset_versions av ON av.asset_id=da.id WHERE c.id=? AND av.id=? AND c.source_id='pg_us' AND c.copyright=0 AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' LIMIT 1"
        ).bind(input.cacheId,input.assetVersionId).first<{object_key:string|null}>();
        if(!checked)return new Response(null,{status:409,headers:noStore});
        const objectKey=checked.object_key||("epubs/"+input.cacheId+".epub");
        if(!/^epubs\/[a-zA-Z0-9_./-]{1,220}\.epub$/.test(objectKey)||
           objectKey.includes("..")||!objectKey.startsWith("epubs/"))
          return new Response(null,{status:409,headers:noStore});
        const object=await env.BUCKET.get(objectKey);
        if(!object||!Number.isSafeInteger(object.size)||object.size<100||
           object.size>25*1024*1024)return new Response(null,{status:409,headers:noStore});
        const bytes=new Uint8Array(await object.arrayBuffer());
        if(bytes.byteLength!==object.size)return new Response(null,{status:409,headers:noStore});
        await validateStoredEpub(bytes);
        const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        const actual=Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
        if(actual!==input.sha256)return new Response(null,{status:409,headers:noStore});
        const at=now();
        // A primary-D1 batch; both statements independently preserve source
        // rights and exact asset linkage after any intervening withdrawal.
        const result=await db.batch([
          db.prepare("UPDATE gutenberg_source_cache SET epub_status='completed',epub_cached_at=?,epub_last_error='',epub_next_attempt_at='',content_hash=?,canonicalization_version='pgus-upstream-v1' WHERE id=? AND source_id='pg_us' AND copyright=0 AND rights_status='public-domain' AND commercial_use_status='approved' AND ingest_status='active'")
            .bind(at,input.sha256,input.cacheId),
          db.prepare("UPDATE asset_versions SET object_key=?,sha256=? WHERE id=? AND EXISTS(SELECT 1 FROM digital_assets da JOIN products p ON p.edition_id=da.edition_id JOIN gutenberg_source_cache c ON c.id=p.source_external_id WHERE da.id=asset_versions.asset_id AND da.kind='epub' AND p.source_name='gutenberg' AND c.id=? AND c.source_id='pg_us' AND c.copyright=0 AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active')")
            .bind(objectKey,input.sha256,input.assetVersionId,input.cacheId)
        ]);
        const outcomes=result as Array<{meta?:{changes?:number}}>;
        if(outcomes.some(x=>Number(x.meta?.changes||0)!==1))
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-us-epub-cache.v1",ownerFirst:true,
          cacheId:input.cacheId,assetVersionId:input.assetVersionId,
          sha256:input.sha256,saved:true},{headers:noStore});
      }
      if(route==="/risk/private-apply-assessment"){
        const x=z.object({domain:z.enum(["buyer","publisher"]),
          subjectId:z.string().min(3).max(180),
          assessmentId:z.string().min(3).max(180)}).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now();
        const subjectType=x.domain==="buyer"?"order":"publishing_account";
        const scope=x.domain==="buyer"?"checkout":"publishing";
        const a=await db.prepare(
          "SELECT score,level,action,policy_version_id FROM risk_assessments WHERE id=? AND domain=? AND subject_type=? AND subject_id=?"
        ).bind(x.assessmentId,x.domain,subjectType,x.subjectId).first<{
          score:number;level:string;action:string;policy_version_id:string
        }>();
        if(!a||!Number.isInteger(a.score)||a.score<0||a.score>100||
           typeof a.level!=="string"||a.level.length<2||a.level.length>32||
           !["allow","monitor","challenge","hold","block"].includes(a.action))
          return new Response(null,{status:409,headers:noStore});
        const currentPolicy=await db.prepare(
          "SELECT id,policy_json FROM risk_policy_versions WHERE domain=? AND status='active' AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY version DESC LIMIT 1"
        ).bind(x.domain,at,at).first<{id:string;policy_json:string}>();
        const latest=await db.prepare(
          "SELECT id FROM risk_assessments WHERE domain=? AND subject_type=? AND subject_id=? ORDER BY created_at DESC,id DESC LIMIT 1"
        ).bind(x.domain,subjectType,x.subjectId).first<{id:string}>();
        if(!currentPolicy||currentPolicy.id!==a.policy_version_id||
           latest?.id!==x.assessmentId)
          return new Response(null,{status:409,headers:noStore});
        // Recompute the outcome from the independently configured policy.
        // A caller-provided or inconsistent lower-risk assessment never
        // materializes into commerce or a publisher account.
        let policy:unknown;
        try{policy=JSON.parse(currentPolicy.policy_json);}catch{ /* Malformed policy must fail closed. */ }
        if(!policy||typeof policy!=="object"||Array.isArray(policy))
          return new Response(null,{status:409,headers:noStore});
        const thresholds=(policy as {thresholds?:Record<string,unknown>}).thresholds||{};
        const t={
          block:Number(thresholds.block??90),hold:Number(thresholds.hold??70),
          challenge:Number(thresholds.challenge??50),monitor:Number(thresholds.monitor??25)
        };
        if(Object.values(t).some(n=>!Number.isFinite(n)||n<0||n>100)||
           !(t.block>=t.hold&&t.hold>=t.challenge&&t.challenge>=t.monitor))
          return new Response(null,{status:409,headers:noStore});
        const expected=a.score>=t.block?{level:"critical",action:"block"}:
          a.score>=t.hold?{level:"high",action:"hold"}:
          a.score>=t.challenge?{level:"elevated",action:"challenge"}:
          a.score>=t.monitor?{level:"elevated",action:"monitor"}:
          {level:"low",action:"allow"};
        if(expected.level!==a.level||expected.action!==a.action)
          return new Response(null,{status:409,headers:noStore});
        // Never allow an optimistic score to clear an active held financial
        // or publishing subject. A hold must pass the separate release gate.
        if(!["hold","block"].includes(a.action)){
          const hold=await db.prepare(
            "SELECT id FROM risk_holds WHERE subject_type=? AND subject_id=? AND hold_scope=? AND status='active' LIMIT 1"
          ).bind(subjectType,x.subjectId,scope).first<{id:string}>();
          if(hold)return new Response(null,{status:409,headers:noStore});
        }
        const latestGuard=
          " AND EXISTS(SELECT 1 FROM risk_assessments a WHERE a.id=? AND a.domain=? AND a.subject_type=? AND a.subject_id=? AND a.policy_version_id=(SELECT id FROM risk_policy_versions p WHERE p.domain=a.domain AND p.status='active' AND p.effective_from<=? AND (p.effective_to IS NULL OR p.effective_to>?) ORDER BY p.version DESC LIMIT 1) AND NOT EXISTS(SELECT 1 FROM risk_assessments newer WHERE newer.domain=a.domain AND newer.subject_type=a.subject_type AND newer.subject_id=a.subject_id AND (newer.created_at>a.created_at OR (newer.created_at=a.created_at AND newer.id>a.id))))";
        const holdGuard=
          " AND (? IN ('hold','block') OR NOT EXISTS(SELECT 1 FROM risk_holds h WHERE h.subject_type=? AND h.subject_id=? AND h.hold_scope=? AND h.status='active'))";
        const statement=x.domain==="buyer"?
          db.prepare("UPDATE commerce_orders SET risk_assessment_id=?,risk_action=?,risk_score=?,risk_level=?,updated_at=? WHERE id=?"+latestGuard+holdGuard)
            .bind(x.assessmentId,a.action,a.score,a.level,at,x.subjectId,
              x.assessmentId,x.domain,subjectType,x.subjectId,at,at,
              a.action,subjectType,x.subjectId,scope):
          db.prepare("UPDATE publishing_accounts SET risk_score=?,risk_level=?,updated_at=? WHERE id=?"+latestGuard+holdGuard)
            .bind(a.score,a.level,at,x.subjectId,
              x.assessmentId,x.domain,subjectType,x.subjectId,at,at,
              a.action,subjectType,x.subjectId,scope);
        const result=await statement.run();
        if(Number((result as {meta?:{changes?:number}}).meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-risk-assessment.v1",ownerFirst:true,
          domain:x.domain,subjectId:x.subjectId,assessmentId:x.assessmentId,
          applied:true},{headers:noStore});
      }
      if(route==="/risk/private-publisher-tax-verification"){
        // A publisher tax decision is financial authority, not status telemetry.
        // Positive verification requires a fresh independent provider bridge
        // configured on the private Worker, never a caller-selected URL.
        const envelope=z.object({request:z.record(z.string(),z.unknown())}).strict().parse(raw);
        const x=z.object({
          profileId:z.string().min(1).max(160),
          provider:z.string().min(1).max(80),
          providerEventId:z.string().min(1).max(240),
          status:z.enum(["pending","verified","failed","expired","manual_review"]),
          providerVerificationStatus:z.string().max(80).default(""),
          formStatus:z.string().max(80).default(""),
          entityType:z.string().max(80).default("unknown"),
          taxResidencyCountry:z.string().regex(/^[A-Za-z]{2}$/).default("US"),
          tinLast4:z.string().regex(/^\d{0,4}$/).default(""),
          reportable:z.boolean().default(true),
          withholdingBps:z.number().int().min(0).max(10000).default(0),
          treatyRateBps:z.number().int().min(0).max(10000).nullable().optional(),
          backupWithholdingBps:z.number().int().min(0).max(10000).default(0),
          reasonCode:z.string().max(120).default(""),
          validFrom:z.string().datetime().nullable().optional(),
          expiresAt:z.string().datetime().nullable().optional(),
          nextReviewAt:z.string().datetime().nullable().optional(),
          normalized:z.record(z.string(),z.unknown()).default({})
        }).strict().parse(envelope.request);
        const db=env.PRIMARY_DB,at=now();
        const profile=await db.prepare(
          "SELECT t.*,a.tax_status FROM publishing_tax_profiles t JOIN publishing_accounts a ON a.id=t.account_id WHERE t.id=?"
        ).bind(x.profileId).first<Record<string,unknown>>();
        if(!profile||typeof profile.account_id!=="string")
          return new Response(null,{status:409,headers:noStore});
        const payload=JSON.stringify(x.normalized);
        if(payload.length>8192)return new Response(null,{status:413,headers:noStore});
        const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload)));
        const payloadHash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
        const previous=await db.prepare(
          "SELECT status,payload_hash FROM publisher_tax_verification_events WHERE tax_profile_id=? AND provider=? AND provider_event_id=? LIMIT 1"
        ).bind(x.profileId,x.provider,x.providerEventId).first<{status:string;payload_hash:string}>();
        if(previous&& (previous.status!==x.status||previous.payload_hash!==payloadHash))
          return new Response(null,{status:409,headers:noStore});
        // A client cannot transform a tax-pending/failed publisher into
        // verified by sending 'verified'. A private verifier independently
        // authenticates the event and all material withholding claims.
        if(x.status==="verified"&&!previous){
          const settings=env as unknown as {
            COVE_TAX_VERIFIER_URL?:string;COVE_TAX_VERIFIER_TOKEN?:string
          };
          const target=settings.COVE_TAX_VERIFIER_URL;
          if(!target||!settings.COVE_TAX_VERIFIER_TOKEN)
            return new Response(null,{status:409,headers:noStore});
          let url:URL;
          try{
            url=new URL(target);
            if(url.protocol!=="https:"||url.username||url.password||url.hash||
               !/^[A-Za-z0-9.:-]+$/.test(url.host))
              throw Error("invalid_verifier");
          }catch{return new Response(null,{status:409,headers:noStore});}
          url.searchParams.set("provider",x.provider);
          url.searchParams.set("event_id",x.providerEventId);
          const verified=await fetch(url.toString(),{
            method:"GET",redirect:"manual",
            headers:{"authorization":"Bearer "+settings.COVE_TAX_VERIFIER_TOKEN,
              "accept":"application/json","cache-control":"no-store"}
          }).catch(()=>null);
          if(!verified||verified.status!==200||
             Number(verified.headers.get("content-length")||0)>8192)
            return new Response(null,{status:409,headers:noStore});
          const rawProof=await verified.text();
          if(rawProof.length>8192)return new Response(null,{status:409,headers:noStore});
          let proof:Record<string,unknown>;
          try{
            const parsed=JSON.parse(rawProof);
            if(!parsed||Array.isArray(parsed)||typeof parsed!=="object")
              throw Error("invalid_proof");
            proof=parsed as Record<string,unknown>;
          }catch{return new Response(null,{status:409,headers:noStore});}
          const verifiedAt=Date.parse(String(proof.verifiedAt||""));
          if(proof.provider!==x.provider||proof.providerEventId!==x.providerEventId||
             proof.profileId!==x.profileId||proof.accountId!==profile.account_id||
             proof.status!=="verified"||proof.taxResidencyCountry!==x.taxResidencyCountry.toUpperCase()||
             proof.withholdingBps!==x.withholdingBps||
             (proof.treatyRateBps??null)!==(x.treatyRateBps??null)||
             proof.backupWithholdingBps!==x.backupWithholdingBps||
             proof.reportable!==x.reportable||
             !Number.isFinite(verifiedAt)||verifiedAt>Date.now()+60_000||
             verifiedAt<Date.now()-24*3600_000||
             (profile.status!=="pending"&&
              verifiedAt<=Date.parse(String(profile.updated_at||""))))
            return new Response(null,{status:409,headers:noStore});
        }
        if(x.status==="verified"&&previous&&profile.tax_status!=="verified")
          return new Response(null,{status:409,headers:noStore});
        if(x.status==="pending"&&String(profile.status)!=="pending"&&!previous)
          return new Response(null,{status:409,headers:noStore});
        const oldEffective=Number(profile.effective_withholding_bps||0);
        const requested=x.status==="verified"
          ? (x.treatyRateBps??x.withholdingBps)
          :Math.max(x.withholdingBps,x.backupWithholdingBps);
        const effective=x.status==="verified"?requested:Math.max(oldEffective,requested);
        if(previous){
          if(profile.tax_status!==x.status)
            return new Response(null,{status:409,headers:noStore});
          return Response.json({schema:"cove.owner-publisher-tax-verification.v1",
            ownerFirst:true,profileId:x.profileId,status:x.status,saved:true,
            effectiveWithholdingBps:Number(profile.effective_withholding_bps||effective),
            replayed:true},{headers:noStore});
        }
        const eventHash=new Uint8Array(await crypto.subtle.digest("SHA-256",
          new TextEncoder().encode(x.profileId+":"+x.provider+":"+x.providerEventId)));
        const eventId="ptaxevt_"+Array.from(eventHash,b=>b.toString(16).padStart(2,"0")).join("").slice(0,48);
        const res=(await db.batch([
          db.prepare("UPDATE publishing_tax_profiles SET status=?,withholding_bps=?,valid_from=?,expires_at=?,validated_at=?,reason_code=?,updated_at=?,entity_type=?,tax_residency_country=?,tin_last4=?,provider_verification_status=?,form_status=?,reportable=?,treaty_rate_bps=?,backup_withholding_bps=?,effective_withholding_bps=?,compliance_snapshot_json=?,next_review_at=? WHERE id=? AND account_id=?")
            .bind(x.status,x.withholdingBps,x.validFrom||profile.valid_from||null,
              x.status==="expired"?at:(x.expiresAt||null),
              x.status==="verified"?at:null,x.reasonCode,at,x.entityType,
              x.taxResidencyCountry.toUpperCase(),x.tinLast4,
              x.providerVerificationStatus||x.status,x.formStatus||x.status,
              x.reportable?1:0,x.treatyRateBps??null,
              x.backupWithholdingBps,effective,payload,x.nextReviewAt||null,
              x.profileId,profile.account_id),
          db.prepare("UPDATE publishing_accounts SET tax_status=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM publishing_tax_profiles t WHERE t.id=? AND t.account_id=publishing_accounts.id AND t.status=?)")
            .bind(x.status,at,profile.account_id,x.profileId,x.status),
          db.prepare("INSERT INTO publisher_tax_verification_events(id,tax_profile_id,provider,provider_event_id,event_type,status,reason_code,payload_hash,normalized_json,occurred_at,created_at) SELECT ?,?,?,?,'verification_update',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM publishing_tax_profiles t WHERE t.id=? AND t.status=? AND t.account_id=?)")
            .bind(eventId,x.profileId,x.provider,x.providerEventId,x.status,x.reasonCode,
              payloadHash,payload,at,at,x.profileId,x.status,profile.account_id)
        ])) as Array<{meta?:{changes?:number}}>;
        if(res.length!==3||res.some(r=>Number(r.meta?.changes||0)!==1))
          return new Response(null,{status:409,headers:noStore});
        // Risk assessments are owner-side. A retried negative decision stays
        // restrictive even if risk notification or policy assessment fails.
        try{await assessPublisherRisk(db as Parameters<typeof assessPublisherRisk>[0],
          String(profile.account_id),"tax_verification_update");}
        catch{/* Tax status remains deny-first; recovery can rescan the account. */}
        return Response.json({schema:"cove.owner-publisher-tax-verification.v1",
          ownerFirst:true,profileId:x.profileId,status:x.status,saved:true,
          effectiveWithholdingBps:effective},{headers:noStore});
      }
      if(route==="/risk/private-release-hold"){
        const x=z.object({
          holdId:z.string().min(3).max(180),
          note:z.string().trim().min(3).max(4000),
          actor:z.object({userId:z.string().regex(ownerUserIdPattern),
            authProvider:z.string().min(1).max(120),
            authSubject:z.string().min(1).max(240),
            aal:z.enum(["aal1","aal2"])}).strict()
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,actor=x.actor;
        const [principal,permitted,hold]=await Promise.all([
          db.prepare("SELECT sso_provider,sso_subject,mfa_required FROM staff_principals WHERE user_id=? AND status='active'")
            .bind(actor.userId).first<{sso_provider:string;sso_subject:string;mfa_required:number}>(),
          db.prepare("SELECT 1 ok FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=? AND p.permission IN ('risk.hold.manage','staff.manage') LIMIT 1")
            .bind(actor.userId).first<{ok:number}>(),
          db.prepare("SELECT * FROM risk_holds WHERE id=?")
            .bind(x.holdId).first<{id:string;status:string;domain:string;subject_type:string;subject_id:string;hold_scope:string}>()
        ]);
        if(!principal||!permitted||!hold||
           (principal.sso_provider&&principal.sso_provider!==actor.authProvider)||
           (principal.sso_subject&&principal.sso_subject!==actor.authSubject)||
           (Number(principal.mfa_required)===1&&actor.aal!=="aal2"))
          return new Response(null,{status:403,headers:noStore});
        if(hold.status!=="active")
          return hold.status==="released"?
            Response.json({schema:"cove.owner-risk-hold-release.v1",ownerFirst:true,
              id:x.holdId,status:"released"},{headers:noStore}):
            new Response(null,{status:409,headers:noStore});
        // Payout releases must repeat the full fraud/tax/rights reassessment
        // inside owner authority, not trust the public application decision.
        if(hold.hold_scope==="payout"&&hold.subject_type==="payout_item"){
          const reassessment=await assessPayoutRisk(db,hold.subject_id);
          if(["hold","block"].includes(reassessment.action))
            return new Response(null,{status:409,headers:noStore});
          const health=await db.prepare(
            "SELECT pi.id FROM payout_items pi JOIN finance_parties fp ON fp.id=pi.party_id LEFT JOIN publishing_accounts pa ON pa.finance_party_id=fp.id WHERE pi.id=? AND (pa.id IS NULL OR (pa.tax_status='verified' AND pa.payout_status='verified' AND COALESCE(pa.risk_score,0)<60)) AND NOT EXISTS(SELECT 1 FROM finance_royalty_allocations a JOIN payout_allocation_links l ON l.royalty_allocation_id=a.id WHERE l.payout_item_id=pi.id AND a.status='held')"
          ).bind(hold.subject_id).first<{id:string}>();
          if(!health)return new Response(null,{status:409,headers:noStore});
        }else{
          // Risk administrators may release a resolved review, but not
          // override the latest independently persisted hold/block decision.
          const latest=await db.prepare(
            "SELECT action FROM risk_assessments WHERE domain=? AND subject_type=? AND subject_id=? ORDER BY created_at DESC,id DESC LIMIT 1"
          ).bind(hold.domain,hold.subject_type,hold.subject_id).first<{action:string}>();
          if(!latest||["hold","block"].includes(latest.action))
            return new Response(null,{status:409,headers:noStore});
        }
        const at=now();
        const update=hold.hold_scope==="payout"&&hold.subject_type==="payout_item"
          ?db.prepare("UPDATE risk_holds SET status='released',released_at=?,released_by_user_id=?,release_note=? WHERE id=? AND status='active' AND EXISTS(SELECT 1 FROM payout_items pi JOIN finance_parties fp ON fp.id=pi.party_id LEFT JOIN publishing_accounts pa ON pa.finance_party_id=fp.id WHERE pi.id=? AND (pa.id IS NULL OR (pa.tax_status='verified' AND pa.payout_status='verified' AND COALESCE(pa.risk_score,0)<60)) AND NOT EXISTS(SELECT 1 FROM finance_royalty_allocations a JOIN payout_allocation_links l ON l.royalty_allocation_id=a.id WHERE l.payout_item_id=pi.id AND a.status='held'))")
             .bind(at,actor.userId,x.note,x.holdId,hold.subject_id)
          :db.prepare("UPDATE risk_holds SET status='released',released_at=?,released_by_user_id=?,release_note=? WHERE id=? AND status='active' AND EXISTS(SELECT 1 FROM risk_assessments a WHERE a.domain=? AND a.subject_type=? AND a.subject_id=? AND a.id=(SELECT id FROM risk_assessments WHERE domain=? AND subject_type=? AND subject_id=? ORDER BY created_at DESC,id DESC LIMIT 1) AND a.action NOT IN ('hold','block'))")
             .bind(at,actor.userId,x.note,x.holdId,hold.domain,hold.subject_type,hold.subject_id,
               hold.domain,hold.subject_type,hold.subject_id);
        // One D1 batch ensures a crash cannot strand a released payout
        // between the hold flag and the conditional money-availability gate.
        const statements=[update];
        if(hold.hold_scope==="payout"&&hold.subject_type==="payout_item")
          statements.push(db.prepare(
            "UPDATE payout_items SET status='pending',hold_reason_code='' WHERE id=? AND status='held' AND EXISTS(SELECT 1 FROM risk_holds WHERE id=? AND status='released' AND released_at=?) AND NOT EXISTS(SELECT 1 FROM risk_holds WHERE subject_type='payout_item' AND subject_id=? AND hold_scope='payout' AND status='active') AND NOT EXISTS(SELECT 1 FROM finance_royalty_allocations a JOIN payout_allocation_links l ON l.royalty_allocation_id=a.id WHERE l.payout_item_id=? AND a.status='held') AND EXISTS(SELECT 1 FROM payout_items pi JOIN finance_parties fp ON fp.id=pi.party_id LEFT JOIN publishing_accounts pa ON pa.finance_party_id=fp.id WHERE pi.id=? AND (pa.id IS NULL OR (pa.tax_status='verified' AND pa.payout_status='verified' AND COALESCE(pa.risk_score,0)<60)))"
          ).bind(hold.subject_id,x.holdId,at,hold.subject_id,hold.subject_id,hold.subject_id));
        statements.push(db.prepare(
          "INSERT INTO risk_case_events(id,case_id,event_type,actor_type,actor_user_id,payload_json,created_at) SELECT ?,id,'hold_released','staff',?,?,? FROM risk_cases WHERE domain=? AND subject_type=? AND subject_id=? AND status NOT IN ('resolved','closed') AND EXISTS(SELECT 1 FROM risk_holds WHERE id=? AND status='released' AND released_at=?) ORDER BY opened_at DESC LIMIT 1"
        ).bind("risk_ce_"+crypto.randomUUID(),actor.userId,
          JSON.stringify({holdId:x.holdId,note:x.note}),at,hold.domain,hold.subject_type,hold.subject_id,x.holdId,at));
        const outcomes=await db.batch(statements) as Array<{meta?:{changes?:number}}>;
        if(Number((outcomes[0] as {meta?:{changes?:number}})?.meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-risk-hold-release.v1",ownerFirst:true,
          id:x.holdId,status:"released"},{headers:noStore});
      }
      if(route==="/risk/private-create-hold"){
        const input=z.object({
          assessmentId:z.string().min(3).max(180),
          scope:z.enum(["checkout","account","publishing","usage_credit","payout","review_ranking"]),
          reasonCode:z.enum(["BUYER_RISK_REVIEW","BUYER_RISK_BLOCK","ACCOUNT_TAKEOVER_REVIEW",
            "PUBLISHER_RISK_REVIEW","PUBLISHER_RISK_BLOCK","SUSPICIOUS_USAGE",
            "PAYOUT_RISK_REVIEW","COMMUNITY_MANIPULATION_REVIEW"])
        }).strict().parse(raw);
        const db=env.PRIMARY_DB, at=now();
        const assessment=await db.prepare(
          "SELECT id,domain,subject_type,subject_id,action,created_at FROM risk_assessments WHERE id=?"
        ).bind(input.assessmentId).first<{
          id:string;domain:string;subject_type:string;subject_id:string;action:string;created_at:string
        }>();
        if(!assessment||!["hold","block"].includes(assessment.action))
          return new Response(null,{status:409,headers:noStore});
        const domainScope:Record<string,[string,string]>={
          checkout:["buyer","order"],account:["buyer","user"],
          publishing:["publisher","publishing_account"],usage_credit:["usage","usage_event"],
          payout:["payout","payout_item"],review_ranking:["community","review"]
        };
        const expected=domainScope[input.scope];
        const allowedReason:Record<string,string>={
          checkout:assessment.action==="block"?"BUYER_RISK_BLOCK":"BUYER_RISK_REVIEW",
          account:"ACCOUNT_TAKEOVER_REVIEW",
          publishing:assessment.action==="block"?"PUBLISHER_RISK_BLOCK":"PUBLISHER_RISK_REVIEW",
          usage_credit:"SUSPICIOUS_USAGE",payout:"PAYOUT_RISK_REVIEW",
          review_ranking:"COMMUNITY_MANIPULATION_REVIEW"
        };
        if(!expected||assessment.domain!==expected[0]||
           assessment.subject_type!==expected[1]||
           input.reasonCode!==allowedReason[input.scope])
          return new Response(null,{status:409,headers:noStore});
        // Never recreate a previously released hold from a stale assessment.
        const latest=await db.prepare(
          "SELECT id FROM risk_assessments WHERE domain=? AND subject_type=? AND subject_id=? ORDER BY created_at DESC,id DESC LIMIT 1"
        ).bind(assessment.domain,assessment.subject_type,assessment.subject_id).first<{id:string}>();
        if(latest?.id!==assessment.id)return new Response(null,{status:409,headers:noStore});
        let active=await db.prepare(
          "SELECT id FROM risk_holds WHERE subject_type=? AND subject_id=? AND hold_scope=? AND status='active' LIMIT 1"
        ).bind(assessment.subject_type,assessment.subject_id,input.scope).first<{id:string}>();
        if(!active){
          let amountMinor:number|null=null,currency:string|null=null;
          if(input.scope==="checkout"){
            const o=await db.prepare("SELECT total_minor,currency FROM commerce_orders WHERE id=?")
              .bind(assessment.subject_id).first<{total_minor:number;currency:string}>();
            if(!o)return new Response(null,{status:409,headers:noStore});
            amountMinor=Number(o.total_minor);currency=o.currency;
          }
          if(input.scope==="payout"){
            const p=await db.prepare("SELECT net_minor,currency FROM payout_items WHERE id=?")
              .bind(assessment.subject_id).first<{net_minor:number;currency:string}>();
            if(!p)return new Response(null,{status:409,headers:noStore});
            amountMinor=Number(p.net_minor);currency=p.currency;
          }
          const newId="risk_hold_"+crypto.randomUUID();
          await db.prepare(
            "INSERT INTO risk_holds(id,assessment_id,domain,subject_type,subject_id,hold_scope,reason_code,status,amount_minor,currency,release_conditions_json,created_by_type,created_at,expires_at) SELECT ?,a.id,a.domain,a.subject_type,a.subject_id,?,?,'active',?,?,?,'system',?,NULL FROM risk_assessments a WHERE a.id=? AND a.action IN ('hold','block') AND NOT EXISTS(SELECT 1 FROM risk_assessments newer WHERE newer.domain=a.domain AND newer.subject_type=a.subject_type AND newer.subject_id=a.subject_id AND (newer.created_at>a.created_at OR (newer.created_at=a.created_at AND newer.id>a.id))) AND NOT EXISTS(SELECT 1 FROM risk_holds h WHERE h.subject_type=a.subject_type AND h.subject_id=a.subject_id AND h.hold_scope=? AND h.status='active')"
          ).bind(newId,input.scope,input.reasonCode,amountMinor,currency,
            JSON.stringify({manualReview:true}),at,assessment.id,input.scope).run();
          active=await db.prepare(
            "SELECT id FROM risk_holds WHERE subject_type=? AND subject_id=? AND hold_scope=? AND status='active' LIMIT 1"
          ).bind(assessment.subject_type,assessment.subject_id,input.scope).first<{id:string}>();
        }
        if(!active)return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-risk-hold-qa.v1",
          ownerFirst:true,assessmentId:assessment.id,holdId:active.id,saved:true},{headers:noStore});
      }
      if(route==="/promotion/private-action"){
        const input=z.object({
          action:z.enum(["price-event","issue-coupon"]),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        if(input.action==="price-event"){
          const x=z.object({campaignId:z.string().min(1).max(180),
            productId:z.string().min(1).max(180)}).strict().parse(input.payload);
          // No price, permission or event body is accepted from the shared caller.
          const row=await db.prepare(
            "SELECT c.id,c.starts_at,c.ends_at,pp.product_id,pr.amount_minor FROM promotion_campaigns c JOIN promotion_campaign_products pp ON pp.campaign_id=c.id JOIN promotions pr ON pr.campaign_id=c.id AND pr.id=('promo_campaign_'||c.id||'_'||pp.product_id) JOIN publishing_publications pub ON pub.product_id=pp.product_id AND pub.publishing_account_id=c.publishing_account_id WHERE c.id=? AND pp.product_id=? AND c.status IN ('approved','scheduled','live') AND pr.active=1 LIMIT 1"
          ).bind(x.campaignId,x.productId).first<{
            id:string;starts_at:string;ends_at:string;product_id:string;amount_minor:number
          }>();
          if(!row)return new Response(null,{status:409,headers:noStore});
          const payload=JSON.stringify({campaignId:row.id,productId:row.product_id,
            startsAt:row.starts_at,endsAt:row.ends_at,promotionalPriceMinor:row.amount_minor});
          const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",
            new TextEncoder().encode(JSON.stringify([row.id,row.product_id,payload]))));
          const eventId="out_"+Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("").slice(0,32);
          const at=now();
          await db.prepare(
            "INSERT OR IGNORE INTO publishing_outbox(id,event_type,aggregate_type,aggregate_id,payload_json,status,attempts,available_at,created_at) VALUES(?,'promotion.price_changed','promotion_campaign',?,?,'pending',0,?,?)"
          ).bind(eventId,row.id,payload,at,at).run();
        }else{
          const x=z.object({
            userId:z.string().min(3).max(180),
            accountId:z.string().min(1).max(180),
            campaignId:z.string().min(1).max(180),
            code:z.string().min(3).max(80),
            kind:z.enum(["percent","amount"]),
            value:z.number().int().min(1).max(1_000_000_000),
            minimumSubtotalMinor:z.number().int().min(0).max(1_000_000_000),
            maxPerUser:z.number().int().min(1).max(100)
          }).strict().parse(input.payload);
          if(x.code!==x.code.trim().toUpperCase().replace(/\s+/g,"")||
             (x.kind==="percent"&&x.value>100))
            return new Response(null,{status:409,headers:noStore});
          // Ownership, campaign approval, and product scope must come from the
          // private primary—not the caller's already checked read.
          const member=await db.prepare(
            "SELECT role FROM publishing_account_members WHERE user_id=? AND account_id=? AND status='active'"
          ).bind(x.userId,x.accountId).first<{role:string}>();
          const campaign=await db.prepare(
            "SELECT currency,max_redemptions,starts_at,ends_at,funding_source,publisher_funding_bps,stackable FROM promotion_campaigns WHERE id=? AND publishing_account_id=? AND campaign_type='coupon' AND status IN ('scheduled','live')"
          ).bind(x.campaignId,x.accountId).first<{
            currency:string|null;max_redemptions:number|null;starts_at:string;ends_at:string;
            funding_source:string;publisher_funding_bps:number;stackable:number
          }>();
          if(!member||!campaign)return new Response(null,{status:403,headers:noStore});
          const products=(await db.prepare(
            "SELECT pp.product_id FROM promotion_campaign_products pp JOIN publishing_publications pub ON pub.product_id=pp.product_id AND pub.publishing_account_id=? WHERE pp.campaign_id=? ORDER BY pp.product_id"
          ).bind(x.accountId,x.campaignId).all<{product_id:string}>()).results.map(r=>r.product_id);
          const expected=await db.prepare(
            "SELECT COUNT(*) n FROM promotion_campaign_products WHERE campaign_id=?"
          ).bind(x.campaignId).first<{n:number}>();
          if(!products.length||products.length!==Number(expected?.n||0))
            return new Response(null,{status:409,headers:noStore});
          const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",
            new TextEncoder().encode(x.code)));
          const hash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
          const existing=await db.prepare(
            "SELECT campaign_id FROM commerce_promo_codes WHERE code_hash=?"
          ).bind(hash).first<{campaign_id:string|null}>();
          if(existing&&existing.campaign_id!==x.campaignId)
            return new Response(null,{status:409,headers:noStore});
          const at=now();
          const eventBytes=new Uint8Array(await crypto.subtle.digest("SHA-256",
            new TextEncoder().encode(JSON.stringify([x.campaignId,hash,x.kind,x.value,
              x.minimumSubtotalMinor,x.maxPerUser]))));
          const eventId="promoevt_"+Array.from(eventBytes,b=>b.toString(16).padStart(2,"0")).join("").slice(0,32);
          const results=await db.batch([
            db.prepare(
              "INSERT INTO commerce_promo_codes(code_hash,code_label,kind,value,currency,minimum_subtotal_minor,max_redemptions,max_per_user,redemptions,active,starts_at,ends_at,created_at,updated_at,campaign_id,funding_source,publisher_funding_bps,eligible_products_json,stackable) VALUES(?,?,?,?,?,?,?,?,0,1,?,?,?,?,?,?,?,?,?) ON CONFLICT(code_hash) DO UPDATE SET campaign_id=excluded.campaign_id,kind=excluded.kind,value=excluded.value,currency=excluded.currency,minimum_subtotal_minor=excluded.minimum_subtotal_minor,max_redemptions=excluded.max_redemptions,max_per_user=excluded.max_per_user,active=excluded.active,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=excluded.updated_at,funding_source=excluded.funding_source,publisher_funding_bps=excluded.publisher_funding_bps,eligible_products_json=excluded.eligible_products_json,stackable=excluded.stackable WHERE commerce_promo_codes.campaign_id=excluded.campaign_id"
            ).bind(hash,x.code,x.kind,x.value,campaign.currency||null,x.minimumSubtotalMinor,
              campaign.max_redemptions||null,x.maxPerUser,campaign.starts_at,campaign.ends_at,at,at,
              x.campaignId,campaign.funding_source,campaign.publisher_funding_bps,JSON.stringify(products),campaign.stackable),
            db.prepare(
              "INSERT OR IGNORE INTO promotion_campaign_events(id,campaign_id,event_type,actor_type,actor_id,event_json,created_at) SELECT ?,?,'coupon_issued','publisher',?,?,? WHERE EXISTS(SELECT 1 FROM commerce_promo_codes WHERE code_hash=? AND campaign_id=?)"
            ).bind(eventId,x.campaignId,x.userId,JSON.stringify({
              codeLabel:x.code,maxPerUser:x.maxPerUser}),at,hash,x.campaignId)
          ]);
          const receipt=results as Array<{meta?:{changes?:number}}>;
          if(Number(receipt[0]?.meta?.changes||0)!==1)
            return new Response(null,{status:409,headers:noStore});
        }
        return Response.json({schema:"cove.owner-promotion-private.v1",
          ownerFirst:true,action:input.action,saved:true},{headers:noStore});
      }
      if(route==="/catalog/private-ingest-state") {
        const input=z.object({
          action:z.enum(["recover-interrupted","mark-unavailable","claim-download",
            "touch-attempt","set-backoff","mark-failure","acquire-regional",
            "mark-degraded","mark-regional-failed"]),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const p=input.payload;
        const source=z.enum(["pg_us","pg_ca","pg_au","pg_eu"]);
        const regional=z.enum(["pg_ca","pg_au","pg_eu"]);
        const cacheId=z.string().regex(/^(?:[0-9]{1,10}|(?:pgca|pgau|pgeu)_[a-z0-9_]{1,90})$/);
        const lease=z.string().uuid();
        let result:{saved?:boolean;claimed?:boolean}={saved:false};
        switch(input.action){
          case "recover-interrupted":{
            z.object({}).strict().parse(p);
            const at=now(),stale=new Date(Date.now()-15*60_000).toISOString();
            await db.prepare("UPDATE gutenberg_source_cache SET epub_status='retry',epub_next_attempt_at='',epub_last_error='Recovered after an interrupted EPUB download.',updated_at=? WHERE epub_status='downloading' AND updated_at<? AND ingest_status<>'quarantined'")
              .bind(at,stale).run();
            result={saved:true};break;
          }
          case "mark-unavailable":{
            const x=z.object({cacheId}).strict().parse(p);
            const row=await db.prepare("SELECT source_id FROM gutenberg_source_cache WHERE id=? AND ingest_status<>'quarantined'")
              .bind(x.cacheId).first<{source_id:string}>();
            if(!row)return new Response(null,{status:409,headers:noStore});
            await db.prepare("UPDATE gutenberg_source_cache SET epub_status='unavailable',epub_last_error='No supported source asset was provided.' WHERE id=? AND ingest_status<>'quarantined'")
              .bind(x.cacheId).run();
            result={saved:true};break;
          }
          case "claim-download":{
            const x=z.object({cacheId}).strict().parse(p),at=now();
            const claimed=await db.prepare("UPDATE gutenberg_source_cache SET epub_status='downloading',epub_last_error='',updated_at=? WHERE id=? AND epub_status IN ('pending','retry') AND (epub_next_attempt_at='' OR epub_next_attempt_at<=?) AND ingest_status<>'quarantined' AND EXISTS(SELECT 1 FROM gutenberg_sources s WHERE s.id=gutenberg_source_cache.source_id AND s.enabled=1) RETURNING id")
              .bind(at,x.cacheId,at).first<{id:string}>();
            result={claimed:!!claimed};break;
          }
          case "touch-attempt":{
            const x=z.object({sourceId:source}).strict().parse(p);
            await db.prepare("UPDATE gutenberg_source_states SET epub_last_attempt_at=? WHERE source_id=? AND EXISTS(SELECT 1 FROM gutenberg_sources s WHERE s.id=gutenberg_source_states.source_id AND s.enabled=1)")
              .bind(now(),x.sourceId).run();
            result={saved:true};break;
          }
          case "set-backoff":{
            const x=z.object({sourceId:source,retryAt:z.string().datetime()}).strict().parse(p);
            const t=Date.parse(x.retryAt),minimum=Date.now()+59_000,maximum=Date.now()+24*3600_000+10_000;
            if(!Number.isFinite(t)||t<minimum||t>maximum)return new Response(null,{status:409,headers:noStore});
            await db.prepare("UPDATE gutenberg_source_states SET epub_retry_after=? WHERE source_id=?")
              .bind(x.retryAt,x.sourceId).run();result={saved:true};break;
          }
          case "mark-failure":{
            const x=z.object({cacheId,attempts:z.number().int().min(1).max(100),
              status:z.enum(["retry","failed"]),retryAt:z.string().max(40),
              message:z.string().max(500)}).strict().parse(p);
            const row=await db.prepare("SELECT epub_attempts FROM gutenberg_source_cache WHERE id=? AND epub_status='downloading' AND ingest_status<>'quarantined'")
              .bind(x.cacheId).first<{epub_attempts:number}>();
            if(!row||Number(row.epub_attempts)+1!==x.attempts)
              return new Response(null,{status:409,headers:noStore});
            if(x.status==="retry"&&(!Number.isFinite(Date.parse(x.retryAt))||Date.parse(x.retryAt)>Date.now()+24*3600_000))
              return new Response(null,{status:409,headers:noStore});
            await db.prepare("UPDATE gutenberg_source_cache SET epub_status=?,epub_attempts=?,epub_next_attempt_at=?,epub_last_error=? WHERE id=? AND epub_status='downloading' AND ingest_status<>'quarantined'")
              .bind(x.status,x.attempts,x.retryAt,x.message,x.cacheId).run();
            result={saved:true};break;
          }
          case "acquire-regional":{
            const x=z.object({sourceId:regional,leaseToken:lease}).strict().parse(p);
            const at=now(),until=new Date(Date.now()+5*60_000).toISOString();
            const eligible=await db.prepare("SELECT id FROM gutenberg_sources WHERE id=? AND enabled=1")
              .bind(x.sourceId).first<{id:string}>();
            if(!eligible)return new Response(null,{status:409,headers:noStore});
            const claimed=await db.prepare("UPDATE gutenberg_source_states SET status='running',lease_token=?,lease_until=?,last_run_at=?,last_error='',updated_at=? WHERE source_id=? AND (lease_until IS NULL OR lease_until='' OR lease_until<?) AND (next_run_at IS NULL OR next_run_at='' OR next_run_at<=?) RETURNING source_id")
              .bind(x.leaseToken,until,at,at,x.sourceId,at,at).first<{source_id:string}>();
            result={claimed:!!claimed};break;
          }
          case "mark-degraded":{
            const x=z.object({sourceId:regional,leaseToken:lease,message:z.string().max(1000)}).strict().parse(p);
            const at=now(),next=new Date(Date.now()+6*3600_000).toISOString();
            const outcome=await db.prepare("UPDATE gutenberg_source_states SET status='degraded',last_error=?,next_run_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE source_id=? AND lease_token=? AND status='running'")
              .bind(x.message,next,at,x.sourceId,x.leaseToken).run();
            result={saved:Number((outcome as {meta?:{changes?:number}})?.meta?.changes||0)>0};break;
          }
          case "mark-regional-failed":{
            const x=z.object({sourceId:regional,leaseToken:lease,
              attempts:z.number().int().min(1).max(100),retryAt:z.string().datetime(),message:z.string().max(1000)}).strict().parse(p);
            const row=await db.prepare("SELECT attempts FROM gutenberg_source_states WHERE source_id=? AND lease_token=? AND status='running'")
              .bind(x.sourceId,x.leaseToken).first<{attempts:number}>();
            if(!row||Number(row.attempts)+1!==x.attempts||Date.parse(x.retryAt)>Date.now()+24*3600_000)
              return new Response(null,{status:409,headers:noStore});
            await db.prepare("UPDATE gutenberg_source_states SET status='failed',last_error=?,attempts=?,next_run_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE source_id=? AND lease_token=? AND status='running'")
              .bind(x.message,x.attempts,x.retryAt,now(),x.sourceId,x.leaseToken).run();
            result={saved:true};break;
          }
        }
        return Response.json({schema:"cove.owner-ingestion-state-qa.v1",ownerFirst:true,
          action:input.action,result},{headers:noStore});
      }
      if(route==="/catalog/private-grant-free-library"){
        const input=z.object({
          userId:z.string().regex(ownerUserIdPattern),
          productId:z.string().regex(/^prd_gutenberg_(?:[0-9]{1,10}|(?:pgca|pgau|pgeu)_[a-z0-9_]{1,90})$/),
          territory:z.string().regex(/^[A-Z]{2}$/)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now(),sourceId=input.productId.slice("prd_gutenberg_".length);
        if(marketIsWithdrawn(sql,input.territory))
          return new Response(null,{status:409,headers:noStore});
        const market=await db.prepare(
          "SELECT default_currency FROM storefront_markets WHERE country_code=? AND market_status='active'"
        ).bind(input.territory).first<{default_currency:string}>();
        if(!market||! /^[A-Z]{3}$/.test(market.default_currency))
          return new Response(null,{status:409,headers:noStore});
        const legal=readAuthorizedPresentations(sql,[input.productId],
          input.territory,market.default_currency);
        if(legal.length!==1||legal[0].product_id!==input.productId)
          return new Response(null,{status:409,headers:noStore});
        const source=await db.prepare(
          "SELECT p.id FROM products p JOIN gutenberg_source_cache c ON c.id=? WHERE p.id=? AND p.source_name='gutenberg' AND c.source_item_id=p.source_external_id AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.rights_evidence_id IS NOT NULL AND c.rights_evidence_id<>'' AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=?) AND (c.source_id='pg_us' AND c.copyright=0 OR (c.source_id IN ('pg_ca','pg_au','pg_eu') AND EXISTS(SELECT 1 FROM gutenberg_rights_evidence e WHERE e.id=c.rights_evidence_id AND e.cache_id=c.id AND e.status='approved' AND e.determination='public-domain' AND e.territory_code=?)))"
        ).bind(sourceId,input.productId,input.territory,input.territory)
         .first<{id:string}>();
        if(!source)return new Response(null,{status:409,headers:noStore});
        // The INSERT repeats source/territory/revocation checks. A revoked
        // record is not silently reactivated; an exact active replay is
        // idempotent. Legal owner proof is checked before this D1 mutation.
        const result=await db.prepare(
          "INSERT INTO entitlements(id,user_id,product_id,entitlement_type,status,source,granted_at,updated_at) SELECT ?,?,p.id,'public-domain','active','gutenberg',?,? FROM products p JOIN gutenberg_source_cache c ON c.id=? WHERE p.id=? AND p.source_name='gutenberg' AND c.source_item_id=p.source_external_id AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.rights_evidence_id IS NOT NULL AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) j WHERE upper(j.value)=?) AND NOT EXISTS(SELECT 1 FROM entitlements prior WHERE prior.user_id=? AND prior.product_id=p.id AND prior.entitlement_type='public-domain' AND prior.status='revoked') ON CONFLICT(user_id,product_id,entitlement_type) WHERE status='active' DO NOTHING"
        ).bind(crypto.randomUUID(),input.userId,at,at,sourceId,input.productId,
          input.territory,input.userId).run();
        const live=await db.prepare(
          "SELECT 1 ok FROM entitlements WHERE user_id=? AND product_id=? AND entitlement_type='public-domain' AND status='active' LIMIT 1"
        ).bind(input.userId,input.productId).first<{ok:number}>();
        if(!live)return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-free-library-entitlement.v1",
          ownerFirst:true,userId:input.userId,productId:input.productId,
          saved:true,applied:Number((result as {meta?:{changes?:number}})?.meta?.changes||0)===1},
          {headers:noStore});
      }
      if(route==="/delivery/private-issue-epub-grant"){
        const x=z.object({
          grantId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          tokenHash:z.string().regex(/^[a-f0-9]{64}$/),
          userId:z.string().regex(ownerUserIdPattern),
          productId:z.string().regex(/^prd_(?!gutenberg_)[A-Za-z0-9_-]{3,120}$/),
          entitlementId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          publicationVersionId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/).nullable(),
          assetVersionId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          deviceId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/).nullable(),
          purpose:z.enum(["read","download","offline_package"]),
          watermarkId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/).nullable(),
          policySnapshotJson:z.string().min(2).max(8192),
          issuedAt:z.string().datetime(),expiresAt:z.string().datetime(),
          maxUses:z.number().int().min(1).max(100),
          territory:z.string().regex(/^[A-Z]{2}$/),
          channel:z.enum(["retail","subscription","library"])
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now(),issued=Date.parse(x.issuedAt),
          expiry=Date.parse(x.expiresAt);
        if(!Number.isFinite(issued)||!Number.isFinite(expiry)||
           issued>Date.now()+30_000||issued<Date.now()-300_000||
           expiry<=Date.now()||expiry-issued>3600_000||
           marketIsWithdrawn(sql,x.territory))
          return new Response(null,{status:409,headers:noStore});
        const positive=readPaidAccess(sql,{
          entitlementId:x.entitlementId,userId:x.userId,productId:x.productId,
          territory:x.territory,channel:x.channel
        });
        if(!positive)return new Response(null,{status:409,headers:noStore});
        let snapshot:Record<string,unknown>;
        try{const parsed=JSON.parse(x.policySnapshotJson);
          if(!parsed||Array.isArray(parsed)||typeof parsed!=="object")
            throw Error("invalid_policy");
          snapshot=parsed as Record<string,unknown>;
        }catch{return new Response(null,{status:400,headers:noStore});}
        const [ent,asset,policy,device,market]=await Promise.all([
          db.prepare("SELECT e.id,e.entitlement_type,e.order_item_id FROM entitlements e JOIN products p ON p.id=e.product_id WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.status='active' AND p.source_name NOT IN ('gutenberg','upload') AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)")
            .bind(x.entitlementId,x.userId,x.productId,at,at)
            .first<{id:string;entitlement_type:string;order_item_id:string|null}>(),
          db.prepare("SELECT av.id,av.object_key,da.downloadable,da.drm_status FROM asset_versions av JOIN digital_assets da ON da.id=av.asset_id JOIN products p ON p.edition_id=da.edition_id WHERE av.id=? AND p.id=? AND da.kind='epub'")
            .bind(x.assetVersionId,x.productId)
            .first<{id:string;object_key:string;downloadable:number;drm_status:string}>(),
          db.prepare("SELECT * FROM commercial_delivery_policies WHERE product_id=?")
            .bind(x.productId).first<Record<string,unknown>>(),
          x.deviceId?db.prepare("SELECT id FROM devices WHERE id=? AND user_id=? AND revoked_at IS NULL")
            .bind(x.deviceId,x.userId).first<{id:string}>():Promise.resolve({id:"no-device"}),
          db.prepare("SELECT 1 ok FROM storefront_markets WHERE country_code=? AND market_status='active'")
            .bind(x.territory).first<{ok:number}>()
        ]);
        if(!ent||!asset?.object_key||!device||!market||
           (x.purpose!=="read"&&Number(asset.downloadable)!==1)||
           (x.purpose==="read"&&Number(policy?.allow_browser_read??1)!==1)||
           (x.purpose!=="read"&&Number(policy?.allow_file_download??1)!==1)||
           (Number(policy?.require_device_registration||0)===1&&!x.deviceId)||
           x.maxUses>Number(policy?.token_max_uses||2)||
           expiry-issued>Number(policy?.token_ttl_seconds||300)*1000||
           Number(snapshot.maxUses)!==x.maxUses||
           Number(snapshot.ttlSeconds)<Math.ceil((expiry-issued)/1000)||
           (x.purpose==="offline_package"&&
            (snapshot.contractPolicy==null||snapshot.encryptionMode!=="none")))
          return new Response(null,{status:409,headers:noStore});
        const channel=ent.entitlement_type==="subscription"?"subscription":
          ent.entitlement_type.includes("library")||ent.entitlement_type.includes("loan")?"library":"retail";
        if(channel!==x.channel)return new Response(null,{status:409,headers:noStore});
        if(ent.order_item_id){
          const hold=await db.prepare("SELECT 1 ok FROM risk_holds h JOIN commerce_order_items oi ON oi.order_id=h.subject_id WHERE h.status='active' AND h.domain='buyer' AND h.subject_type='order' AND h.hold_scope IN ('checkout','entitlement') AND oi.id=? LIMIT 1")
            .bind(ent.order_item_id).first<{ok:number}>();
          if(hold)return new Response(null,{status:409,headers:noStore});
        }
        if(x.publicationVersionId){
          const version=await db.prepare("SELECT pv.id FROM publishing_publication_versions pv JOIN publishing_publications pp ON pp.id=pv.publication_id WHERE pv.id=? AND pp.product_id=?")
            .bind(x.publicationVersionId,x.productId).first<{id:string}>();
          if(!version)return new Response(null,{status:409,headers:noStore});
        }
        // D1 checks are repeated inside the INSERT, so no caller can
        // materialize a bearer grant after entitlement/device withdrawal.
        const done=await db.prepare(
          "INSERT INTO commercial_delivery_grants(id,token_hash,user_id,product_id,entitlement_id,ownership_record_id,publication_version_id,asset_version_id,device_id,purpose,watermark_id,wrapped_key,policy_snapshot_json,issued_at,expires_at,max_uses,uses,status) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,'active' WHERE EXISTS(SELECT 1 FROM entitlements e WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)) AND EXISTS(SELECT 1 FROM asset_versions av JOIN digital_assets da ON da.id=av.asset_id JOIN products p ON p.edition_id=da.edition_id WHERE av.id=? AND p.id=? AND da.kind='epub' AND av.object_key IS NOT NULL) AND (? IS NULL OR EXISTS(SELECT 1 FROM devices d WHERE d.id=? AND d.user_id=? AND d.revoked_at IS NULL))"
        ).bind(x.grantId,x.tokenHash,x.userId,x.productId,x.entitlementId,x.entitlementId,
          x.publicationVersionId,x.assetVersionId,x.deviceId,x.purpose,x.watermarkId,
          null,x.policySnapshotJson,x.issuedAt,x.expiresAt,x.maxUses,
          x.entitlementId,x.userId,x.productId,at,at,
          x.assetVersionId,x.productId,x.deviceId,x.deviceId,x.userId).run();
        if(Number((done as {meta?:{changes?:number}})?.meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-epub-grant.v1",ownerFirst:true,
          grantId:x.grantId,saved:true},{headers:noStore});
      }
      if(route==="/audio/private-offline-license"){
        const audioDigest=async(value:string)=>{
          const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));
          return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
        };
        const x=z.object({
          licenseId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          userId:z.string().regex(ownerUserIdPattern),
          productId:z.string().regex(/^prd_(?!gutenberg_)[A-Za-z0-9_-]{3,120}$/),
          entitlementId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          editionId:z.string().min(3).max(160),
          deviceId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          deviceKeyHash:z.string().regex(/^[a-f0-9]{64}$/),
          tokenHash:z.string().regex(/^[a-f0-9]{64}$/),
          manifestHash:z.string().regex(/^[a-f0-9]{64}$/),
          issuedAt:z.string().datetime(),expiresAt:z.string().datetime(),
          territory:z.string().regex(/^[A-Z]{2}$/)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now(),start=Date.parse(x.issuedAt),
          end=Date.parse(x.expiresAt);
        if(!Number.isFinite(start)||!Number.isFinite(end)||
           start>Date.now()+60_000||start<Date.now()-300_000||
           end<=Date.now()||end-start>30*86400000||
           marketIsWithdrawn(sql,x.territory)||
           !readPaidAccess(sql,{entitlementId:x.entitlementId,userId:x.userId,
             productId:x.productId,territory:x.territory,channel:"retail"}))
          return new Response(null,{status:409,headers:noStore});
        const existing=await db.prepare(
          "SELECT user_id,product_id,entitlement_id,device_id,token_hash,manifest_hash,expires_at,status FROM audio_offline_licenses WHERE id=?"
        ).bind(x.licenseId).first<{
          user_id:string;product_id:string;entitlement_id:string;device_id:string;
          token_hash:string;manifest_hash:string;expires_at:string;status:string
        }>();
        if(existing){
          if(existing.user_id!==x.userId||existing.product_id!==x.productId||
             existing.entitlement_id!==x.entitlementId||existing.device_id!==x.deviceId||
             existing.token_hash!==x.tokenHash||existing.manifest_hash!==x.manifestHash||
             existing.expires_at!==x.expiresAt||existing.status!=="active")
            return new Response(null,{status:409,headers:noStore});
          return Response.json({schema:"cove.owner-offline-audio.v1",ownerFirst:true,
            licenseId:x.licenseId,saved:true,expiresAt:x.expiresAt,replayed:true},
            {headers:noStore});
        }
        // A paid EPUB SKU can also carry an independently published licensed
        // audiobook. Product format is not an audio rights grant: the exact
        // current immutable audio publication, narration agreements, device,
        // entitlement, market and current owner denial fences below are ALL
        // still required before issuing any offline audio receipt.
        const [ent,device,policy,manifestRow,market,riskAccount,riskOrder]=await Promise.all([
          db.prepare("SELECT e.id,e.ends_at,p.format FROM entitlements e JOIN products p ON p.id=e.product_id WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.entitlement_type='purchase' AND e.status='active' AND p.format IN ('ebook','audiobook') AND p.source_name NOT IN ('gutenberg','upload') AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)")
            .bind(x.entitlementId,x.userId,x.productId,at,at).first<{id:string;ends_at:string|null;format:string}>(),
          db.prepare("SELECT id,device_key FROM devices WHERE id=? AND user_id=? AND revoked_at IS NULL")
            .bind(x.deviceId,x.userId).first<{id:string;device_key:string}>(),
          db.prepare("SELECT max_devices FROM licenses WHERE entitlement_id=?")
            .bind(x.entitlementId).first<{max_devices:number}>(),
          db.prepare("SELECT pv.manifest_json,s.edition_id FROM publishing_publications pp JOIN publishing_submission_snapshots s ON s.id=pp.submission_id JOIN publishing_release_lifecycles l ON l.publishing_edition_id=s.edition_id JOIN publishing_publication_versions pv ON pv.id=l.current_publication_version_id WHERE pp.product_id=? ORDER BY pv.version_number DESC LIMIT 1")
            .bind(x.productId).first<{manifest_json:string;edition_id:string}>(),
          db.prepare("SELECT 1 ok FROM storefront_markets WHERE country_code=? AND market_status='active'")
            .bind(x.territory).first<{ok:number}>(),
          db.prepare("SELECT 1 ok FROM risk_holds WHERE domain='buyer' AND subject_type='user' AND subject_id=? AND hold_scope='account' AND status='active' LIMIT 1")
            .bind(x.userId).first<{ok:number}>(),
          db.prepare("SELECT 1 ok FROM entitlements e JOIN commerce_order_items oi ON oi.id=e.order_item_id JOIN risk_holds h ON h.subject_type='order' AND h.subject_id=oi.order_id AND h.hold_scope IN ('checkout','entitlement') AND h.status='active' WHERE e.id=? LIMIT 1")
            .bind(x.entitlementId).first<{ok:number}>()
        ]);
        if(!ent||!device||!manifestRow||!market||riskAccount||riskOrder||
           (ent.ends_at&&Date.parse(ent.ends_at)<end)||
           (await audioDigest(String(device.device_key)))!==x.deviceKeyHash||
           x.editionId!=="ca_"+manifestRow.edition_id.replace(/[^A-Za-z0-9_-]/g,"_"))
          return new Response(null,{status:409,headers:noStore});
        let frozen:{chapters?:unknown;profile?:unknown;narrators?:unknown;agreements?:unknown};
        try{frozen=JSON.parse(manifestRow.manifest_json).sourceSnapshot.commercialAudio;}
        catch{return new Response(null,{status:409,headers:noStore});}
        const profile=(frozen?.profile||{}) as Record<string,unknown>,
          chapters=Array.isArray(frozen?.chapters)?frozen.chapters as Array<Record<string,unknown>>:[],
          narrators=Array.isArray(frozen?.narrators)?frozen.narrators as Array<Record<string,unknown>>:[],
          agreements=Array.isArray(frozen?.agreements)?frozen.agreements as Array<Record<string,unknown>>:[];
        if(profile.offlineEligible!==true||!chapters.length||!narrators.length||!agreements.length||
           chapters.some(c=>typeof c.id!=="string"||! /^[a-f0-9]{64}$/.test(String(c.sha256||"")))||
           (await audioDigest(JSON.stringify(chapters.map(c=>[c.id,c.sha256]))))!==x.manifestHash)
          return new Response(null,{status:409,headers:noStore});
        const terminated=(await db.prepare(
          "SELECT nt.agreement_id FROM narration_agreement_terminations nt JOIN narration_agreements na ON na.id=nt.agreement_id WHERE na.edition_id=? AND nt.effective_at<=?"
        ).bind(manifestRow.edition_id,at).all<{agreement_id:string}>()).results;
        const ended=new Set(terminated.map(t=>String(t.agreement_id)));
        const live=agreements.filter(a=>{
          const uses=Array.isArray(a.permittedUses)?a.permittedUses:
            (()=>{try{return JSON.parse(String(a.permitted_uses_json||"[]"));}catch{return [];}})();
          const territories=Array.isArray(a.territories)?a.territories:
            (()=>{try{return JSON.parse(String(a.territories_json||"[]"));}catch{return [];}})();
          return a.status==="active"&&(!a.expires_at||String(a.expires_at)>at)&&
            !ended.has(String(a.id))&&Array.isArray(uses)&&uses.includes("offline")&&
            uses.includes("retail")&&Array.isArray(territories)&&
            (territories.includes("WORLD")||territories.includes(x.territory));
        });
        if(narrators.some(n=>!live.some(a=>String(a.narrator_id)===String(n.id))))
          return new Response(null,{status:409,headers:noStore});
        const max=Number(policy?.max_devices||0);
        if(max>0){
          const used=await db.prepare(
            "SELECT COUNT(DISTINCT device_id) n FROM audio_offline_licenses WHERE entitlement_id=? AND status='active' AND expires_at>? AND device_id<>?"
          ).bind(x.entitlementId,at,x.deviceId).first<{n:number}>();
          if(Number(used?.n||0)>=max)
            return new Response(null,{status:409,headers:noStore});
        }
        if(marketIsWithdrawn(sql,x.territory)||!readPaidAccess(sql,{
          entitlementId:x.entitlementId,userId:x.userId,productId:x.productId,
          territory:x.territory,channel:"retail"
        }))return new Response(null,{status:409,headers:noStore});
        const results=(await db.batch([
          db.prepare("UPDATE audio_offline_licenses SET status='revoked',revoked_at=?,revocation_reason='license_refreshed' WHERE entitlement_id=? AND device_id=? AND status='active'")
            .bind(at,x.entitlementId,x.deviceId),
          db.prepare("INSERT INTO audio_offline_licenses(id,user_id,product_id,entitlement_id,device_id,token_hash,manifest_hash,status,issued_at,expires_at,last_refreshed_at) SELECT ?,?,?,?,?,?,?,'active',?,?,? WHERE EXISTS(SELECT 1 FROM entitlements e WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.entitlement_type='purchase' AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>=?)) AND EXISTS(SELECT 1 FROM devices d WHERE d.id=? AND d.user_id=? AND d.revoked_at IS NULL) AND NOT EXISTS(SELECT 1 FROM risk_holds h WHERE h.domain='buyer' AND h.subject_type='user' AND h.subject_id=? AND h.hold_scope='account' AND h.status='active') AND (?<=0 OR (SELECT COUNT(DISTINCT device_id) FROM audio_offline_licenses WHERE entitlement_id=? AND status='active' AND expires_at>? AND device_id<>?)<?)")
            .bind(x.licenseId,x.userId,x.productId,x.entitlementId,x.deviceId,
              x.tokenHash,x.manifestHash,x.issuedAt,x.expiresAt,at,
              x.entitlementId,x.userId,x.productId,at,x.expiresAt,
              x.deviceId,x.userId,x.userId,max,x.entitlementId,at,x.deviceId,max)
        ])) as Array<{meta?:{changes?:number}}>;
        if(results.length!==2||
           Number((results[1] as {meta?:{changes?:number}})?.meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-offline-audio.v1",ownerFirst:true,
          licenseId:x.licenseId,saved:true,expiresAt:x.expiresAt},{headers:noStore});
      }
      if(route==="/delivery/private-consume-epub-grant"){
        // Private bearer use accounting. A token hash is not sufficient:
        // current strongly consistent paid legal authority and every primary
        // entitlement/device/risk/market fence are independently rechecked.
        const x=z.object({
          grantId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          tokenHash:z.string().regex(/^[a-f0-9]{64}$/),
          territory:z.string().regex(/^[A-Z]{2}$/),
          channel:z.enum(["retail","subscription","library"])
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now();
        const grant=await db.prepare(
          "SELECT g.id,g.token_hash,g.user_id,g.product_id,g.entitlement_id,g.asset_version_id,g.publication_version_id,g.device_id,g.purpose,g.status,g.uses,g.max_uses,g.expires_at,g.policy_snapshot_json,e.entitlement_type,e.order_item_id FROM commercial_delivery_grants g JOIN entitlements e ON e.id=g.entitlement_id AND e.user_id=g.user_id AND e.product_id=g.product_id JOIN products p ON p.id=g.product_id WHERE g.id=? AND g.token_hash=? AND g.status='active' AND g.uses<g.max_uses AND g.expires_at>? AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?) AND p.source_name NOT IN ('gutenberg','upload')"
        ).bind(x.grantId,x.tokenHash,at,at,at).first<{
          id:string;token_hash:string;user_id:string;product_id:string;entitlement_id:string;
          asset_version_id:string;publication_version_id:string|null;device_id:string|null;
          purpose:string;status:string;uses:number;max_uses:number;expires_at:string;
          policy_snapshot_json:string;entitlement_type:string;order_item_id:string|null
        }>();
        if(!grant||marketIsWithdrawn(sql,x.territory))
          return new Response(null,{status:409,headers:noStore});
        const channel=grant.entitlement_type==="subscription"?"subscription":
          grant.entitlement_type.includes("library")||grant.entitlement_type.includes("loan")?"library":"retail";
        if(channel!==x.channel||!readPaidAccess(sql,{
          entitlementId:grant.entitlement_id,userId:grant.user_id,productId:grant.product_id,
          territory:x.territory,channel:x.channel
        }))return new Response(null,{status:409,headers:noStore});
        const [policy,market,asset,device,hold]=await Promise.all([
          db.prepare("SELECT max_downloads_per_entitlement,allow_browser_read,allow_file_download,token_max_uses FROM commercial_delivery_policies WHERE product_id=?")
            .bind(grant.product_id).first<{max_downloads_per_entitlement:number;allow_browser_read:number;allow_file_download:number;token_max_uses:number}>(),
          db.prepare("SELECT 1 ok FROM storefront_markets WHERE country_code=? AND market_status='active'")
            .bind(x.territory).first<{ok:number}>(),
          db.prepare("SELECT av.id FROM asset_versions av JOIN digital_assets da ON da.id=av.asset_id JOIN products p ON p.edition_id=da.edition_id WHERE av.id=? AND p.id=? AND da.kind='epub' AND av.object_key IS NOT NULL")
            .bind(grant.asset_version_id,grant.product_id).first<{id:string}>(),
          grant.device_id?db.prepare("SELECT id FROM devices WHERE id=? AND user_id=? AND revoked_at IS NULL")
            .bind(grant.device_id,grant.user_id).first<{id:string}>():Promise.resolve({id:"unbound"}),
          grant.order_item_id?db.prepare("SELECT 1 ok FROM risk_holds h JOIN commerce_order_items oi ON oi.order_id=h.subject_id WHERE h.status='active' AND h.domain='buyer' AND h.subject_type='order' AND h.hold_scope IN ('checkout','entitlement') AND oi.id=? LIMIT 1")
            .bind(grant.order_item_id).first<{ok:number}>():Promise.resolve(null)
        ]);
        let snapshot:Record<string,unknown>;
        try{
          const parsed=JSON.parse(grant.policy_snapshot_json);
          if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw Error("invalid");
          snapshot=parsed as Record<string,unknown>;
        }catch{return new Response(null,{status:409,headers:noStore});}
        const download=grant.purpose!=="read";
        const limit=Math.min(Number(snapshot.maxDownloads||0),
          Number(policy?.max_downloads_per_entitlement??50));
        if(!market||!asset||!device||hold||
           Number(grant.max_uses)>Number(policy?.token_max_uses??2)||
           (download?Number(policy?.allow_file_download??1)!==1:
            Number(policy?.allow_browser_read??1)!==1)||
           (download&&(!Number.isSafeInteger(limit)||limit<1||limit>1000000)))
          return new Response(null,{status:409,headers:noStore});
        // Interleaving rights withdrawals take precedence before any D1
        // mutation. The primary D1 SQL repeats all canonical row predicates.
        if(marketIsWithdrawn(sql,x.territory)||!readPaidAccess(sql,{
          entitlementId:grant.entitlement_id,userId:grant.user_id,productId:grant.product_id,
          territory:x.territory,channel:x.channel
        }))return new Response(null,{status:409,headers:noStore});
        const claim=db.prepare(
          "UPDATE commercial_delivery_grants SET uses=uses+1,status=CASE WHEN uses+1>=max_uses THEN 'exhausted' ELSE 'active' END,last_used_at=? WHERE id=? AND token_hash=? AND status='active' AND uses<max_uses AND expires_at>? AND EXISTS(SELECT 1 FROM entitlements e WHERE e.id=commercial_delivery_grants.entitlement_id AND e.user_id=commercial_delivery_grants.user_id AND e.product_id=commercial_delivery_grants.product_id AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)) AND (? IS NULL OR EXISTS(SELECT 1 FROM devices d WHERE d.id=? AND d.user_id=? AND d.revoked_at IS NULL)) AND NOT EXISTS(SELECT 1 FROM risk_holds h JOIN commerce_order_items oi ON oi.order_id=h.subject_id JOIN entitlements e ON e.order_item_id=oi.id WHERE e.id=commercial_delivery_grants.entitlement_id AND h.status='active' AND h.domain='buyer' AND h.subject_type='order' AND h.hold_scope IN ('checkout','entitlement')) AND (?=0 OR COALESCE((SELECT u.download_count FROM commercial_entitlement_delivery_usage u WHERE u.entitlement_id=commercial_delivery_grants.entitlement_id),0)<?)"
        ).bind(at,x.grantId,x.tokenHash,at,at,at,grant.device_id,grant.device_id,grant.user_id,
          download?1:0,download?limit:0);
        const statements=download?[claim,db.prepare(
          "INSERT INTO commercial_entitlement_delivery_usage(entitlement_id,download_count,last_download_at,updated_at) SELECT g.entitlement_id,1,?,? FROM commercial_delivery_grants g WHERE g.id=? AND g.token_hash=? AND g.last_used_at=? AND g.uses>0 AND g.status IN ('active','exhausted') ON CONFLICT(entitlement_id) DO UPDATE SET download_count=download_count+1,last_download_at=excluded.last_download_at,updated_at=excluded.updated_at WHERE commercial_entitlement_delivery_usage.download_count<?"
        ).bind(at,at,x.grantId,x.tokenHash,at,limit)]:[claim];
        // D1 batch is transactional and serializes the protected pair. Never
        // return the paid bytes unless BOTH guarded mutations committed.
        const applied=(await db.batch(statements)) as Array<{meta?:{changes?:number}}>;
        if(applied.length!==statements.length||applied.some(r=>
          Number((r as {meta?:{changes?:number}})?.meta?.changes||0)!==1))
          return new Response(null,{status:409,headers:noStore});
        const committed=await db.prepare(
          "SELECT uses FROM commercial_delivery_grants WHERE id=? AND token_hash=? AND last_used_at=?"
        ).bind(x.grantId,x.tokenHash,at).first<{uses:number}>();
        if(!committed)return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-epub-consumption.v1",ownerFirst:true,
          grantId:x.grantId,consumed:true,uses:Number(committed.uses)},{headers:noStore});
      }
      if(route==="/delivery/private-record-ownership"){
        const x=z.object({entitlementId:z.string().regex(/^[A-Za-z0-9_-]{8,160}$/),
          userId:z.string().regex(ownerUserIdPattern),
          productId:z.string().regex(/^prd_[A-Za-z0-9_-]{3,120}$/)
        }).strict().parse(raw);
        const protectedItem=await env.PRIMARY_DB.prepare(
          "SELECT e.entitlement_type FROM entitlements e JOIN products p ON p.id=e.product_id WHERE e.id=? AND e.user_id=? AND e.product_id=? AND p.source_name NOT IN ('gutenberg','upload') AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)"
        ).bind(x.entitlementId,x.userId,x.productId,now(),now())
         .first<{entitlement_type:string}>();
        if(!protectedItem)return new Response(null,{status:409,headers:noStore});
        // A persistent purchase, gift or publisher record can preserve
        // post-termination access. Require positive strongly-consistent
        // paid owner proof in at least one exact authorized contract scope.
        if(["purchase","gift","publisher"].includes(protectedItem.entitlement_type)){
          const scopes=sql.exec<{territory:string;channel:string}>(
            "SELECT territory,channel FROM cove_paid_entitlement_scopes WHERE entitlement_id=? LIMIT 30",
            x.entitlementId).toArray();
          const valid=scopes.some(scope=>!!readPaidAccess(sql,{
            ...x,territory:scope.territory,channel:scope.channel
          }));
          if(!valid)return new Response(null,{status:409,headers:noStore});
        }
        const result=await materializeOwnerOwnershipRecord(env.PRIMARY_DB,x);
        if(!result.saved)return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-ownership-snapshot.v1",
          ownerFirst:true,entitlementId:x.entitlementId,saved:true},{headers:noStore});
      }
      if(route==="/delivery/register-entitlement-device"){
        const x=z.object({
          userId:z.string().min(3).max(180),
          entitlementId:z.string().min(3).max(180),
          productId:z.string().min(3).max(180),
          deviceId:z.string().min(3).max(180),
          maxActiveDevices:z.number().int().min(1).max(100)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB,at=now();
        const [ent,device,policy]=await Promise.all([
          db.prepare("SELECT id FROM entitlements WHERE id=? AND user_id=? AND product_id=? AND status='active' AND (starts_at IS NULL OR starts_at<=?) AND (ends_at IS NULL OR ends_at>?)")
            .bind(x.entitlementId,x.userId,x.productId,at,at).first<{id:string}>(),
          db.prepare("SELECT id FROM devices WHERE id=? AND user_id=? AND revoked_at IS NULL")
            .bind(x.deviceId,x.userId).first<{id:string}>(),
          db.prepare("SELECT max_active_devices FROM commercial_delivery_policies WHERE product_id=?")
            .bind(x.productId).first<{max_active_devices:number}>()
        ]);
        if(!ent||!device)return new Response(null,{status:409,headers:noStore});
        const dbMax=Math.max(1,Math.min(100,Number(policy?.max_active_devices||6))),
          max=Math.min(dbMax,x.maxActiveDevices);
        const current=await db.prepare(
          "SELECT 1 ok FROM commercial_entitlement_devices WHERE entitlement_id=? AND device_id=?"
        ).bind(x.entitlementId,x.deviceId).first<{ok:number}>();
        let changed=0;
        if(current){
          const done=await db.prepare(
            "UPDATE commercial_entitlement_devices SET last_used_at=? WHERE entitlement_id=? AND device_id=? AND EXISTS(SELECT 1 FROM entitlements e WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?))"
          ).bind(at,x.entitlementId,x.deviceId,x.entitlementId,x.userId,x.productId,at,at).run();
          changed=Number((done as {meta?:{changes?:number}})?.meta?.changes||0);
        }else{
          const used=await db.prepare(
            "SELECT COUNT(*) c FROM commercial_entitlement_devices ced JOIN devices d ON d.id=ced.device_id WHERE ced.entitlement_id=? AND d.user_id=? AND d.revoked_at IS NULL"
          ).bind(x.entitlementId,x.userId).first<{c:number}>();
          if(Number(used?.c||0)>=max)return new Response(null,{status:409,headers:noStore});
          const done=await db.prepare(
            "INSERT INTO commercial_entitlement_devices(entitlement_id,product_id,device_id,activated_at,last_used_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM entitlements e WHERE e.id=? AND e.user_id=? AND e.product_id=? AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?)) AND EXISTS(SELECT 1 FROM devices d WHERE d.id=? AND d.user_id=? AND d.revoked_at IS NULL) AND (SELECT COUNT(*) FROM commercial_entitlement_devices ced JOIN devices d ON d.id=ced.device_id WHERE ced.entitlement_id=? AND d.user_id=? AND d.revoked_at IS NULL)<?"
          ).bind(x.entitlementId,x.productId,x.deviceId,at,at,x.entitlementId,x.userId,x.productId,at,at,x.deviceId,x.userId,x.entitlementId,x.userId,max).run();
          changed=Number((done as {meta?:{changes?:number}})?.meta?.changes||0);
        }
        if(changed!==1)return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-entitlement-device.v1",ownerFirst:true,
          entitlementId:x.entitlementId,deviceId:x.deviceId,saved:true},{headers:noStore});
      }
      if(route==="/delivery/private-negative") {
        const request=z.object({
          action:z.enum(["revoke-grant","withdraw-version","restrict-policy","expire-grant","exhaust-grant"]),
          payload:z.record(z.string(),z.unknown())
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const payload=request.payload;
        let result:unknown;
        if(request.action==="revoke-grant"){
          const x=z.object({userId:z.string().min(3).max(180),
            grantId:z.string().min(3).max(180)}).strict().parse(payload);
          const grant=await db.prepare(
            "SELECT id,user_id,status FROM commercial_delivery_grants WHERE id=? AND user_id=?"
          ).bind(x.grantId,x.userId).first<{id:string;user_id:string;status:string}>();
          if(!grant)return new Response(null,{status:404,headers:noStore});
          if(grant.status==="active")await db.prepare(
            "UPDATE commercial_delivery_grants SET status='revoked',revoked_at=?,revocation_reason='customer_revoked' WHERE id=? AND user_id=? AND status='active'"
          ).bind(now(),x.grantId,x.userId).run();
          result={revoked:true};
        }else if(request.action==="expire-grant"||request.action==="exhaust-grant"){
          const x=z.object({grantId:z.string().min(3).max(180)}).strict().parse(payload);
          // A token cannot request expiration/exhaustion: the private owner
          // independently compares its own current clock and usage counter.
          const current=await db.prepare(
            "SELECT status,expires_at,uses,max_uses FROM commercial_delivery_grants WHERE id=?"
          ).bind(x.grantId).first<{status:string;expires_at:string;uses:number;max_uses:number}>();
          if(!current)return new Response(null,{status:404,headers:noStore});
          const target=request.action==="expire-grant"?"expired":"exhausted";
          if(current.status!==target){
            if(current.status!=="active"||
               (target==="expired"&&Date.parse(current.expires_at)>Date.now())||
               (target==="exhausted"&&Number(current.uses)<Number(current.max_uses)))
              return new Response(null,{status:409,headers:noStore});
            const at=now();
            const statement=target==="expired"
              ?db.prepare("UPDATE commercial_delivery_grants SET status='expired' WHERE id=? AND status='active' AND expires_at<=?")
                .bind(x.grantId,at)
              :db.prepare("UPDATE commercial_delivery_grants SET status='exhausted' WHERE id=? AND status='active' AND uses>=max_uses")
                .bind(x.grantId);
            const outcome=await statement.run();
            if(Number((outcome as {meta?:{changes?:number}})?.meta?.changes||0)!==1)
              return new Response(null,{status:409,headers:noStore});
          }
          result={saved:true};
        }else{
          const actor=z.object({actorUserId:z.string().min(3).max(180)});
          const actorId=actor.parse(payload).actorUserId;
          const staff=await db.prepare(
            "SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'"
          ).bind(actorId).first<{user_id:string}>();
          if(!staff)return new Response(null,{status:403,headers:noStore});
          const perms=(await db.prepare(
            "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
          ).bind(actorId).all<{permission:string}>()).results.map(p=>p.permission);
          if(!perms.includes("commerce.manage")&&!perms.includes("staff.manage"))
            return new Response(null,{status:403,headers:noStore});
          const at=now();
          if(request.action==="withdraw-version"){
            const x=z.object({actorUserId:z.string().min(3).max(180),
              distribution:z.object({publicationVersionId:z.string().min(3).max(180),
                status:z.enum(["blocked","recalled"]),allowExistingOwners:z.literal(false),
                reasonCode:z.string().min(1).max(120),reasonDetail:z.string().max(2000)}).strict()
            }).strict().parse(payload);
            const d=x.distribution;
            const pv=await db.prepare("SELECT id FROM publishing_publication_versions WHERE id=?")
              .bind(d.publicationVersionId).first<{id:string}>();
            if(!pv)return new Response(null,{status:404,headers:noStore});
            const previous=await db.prepare(
              "SELECT distribution_status FROM publication_version_distribution_controls WHERE publication_version_id=?"
            ).bind(d.publicationVersionId).first<{distribution_status:string}>();
            if(previous?.distribution_status==="recalled"&&d.status!=="recalled")
              return new Response(null,{status:409,headers:noStore});
            const eventBytes=new Uint8Array(await crypto.subtle.digest("SHA-256",
              new TextEncoder().encode(JSON.stringify([actorId,d.publicationVersionId,d.status,d.reasonCode,d.reasonDetail]))));
            const eventId="dist_"+Array.from(eventBytes,b=>b.toString(16).padStart(2,"0")).join("").slice(0,32);
            await db.batch([
              db.prepare("INSERT INTO publication_version_distribution_controls(publication_version_id,distribution_status,allow_existing_owners,reason_code,reason_detail,effective_at,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(publication_version_id) DO UPDATE SET distribution_status=excluded.distribution_status,allow_existing_owners=excluded.allow_existing_owners,reason_code=excluded.reason_code,reason_detail=excluded.reason_detail,effective_at=excluded.effective_at,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
                .bind(d.publicationVersionId,d.status,0,d.reasonCode,d.reasonDetail,at,actorId,at),
              db.prepare("INSERT OR IGNORE INTO publication_version_distribution_events(id,publication_version_id,from_status,to_status,allow_existing_owners,reason_code,reason_detail,actor_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
                .bind(eventId,d.publicationVersionId,previous?.distribution_status||null,d.status,0,d.reasonCode,d.reasonDetail,actorId,at),
              db.prepare("UPDATE commercial_delivery_grants SET status='revoked',revoked_at=?,revocation_reason=? WHERE publication_version_id=? AND status='active'")
                .bind(at,`distribution_${d.status}`,d.publicationVersionId)
            ]);
            result={saved:true};
          }else{
            const x=z.object({actorUserId:z.string().min(3).max(180),
              policy:z.object({productId:z.string().min(3).max(180),
                requireDeviceRegistration:z.boolean(),maxActiveDevices:z.number().int().min(1).max(100),
                maxDownloadsPerEntitlement:z.number().int().min(1).max(100000),
                tokenTtlSeconds:z.number().int().min(30).max(3600),
                tokenMaxUses:z.number().int().min(1).max(20),
                watermarkMode:z.enum(["none","license_marker"]),
                encryptionMode:z.enum(["none","external_wrapped_key"]),
                allowBrowserRead:z.boolean(),allowFileDownload:z.boolean()}).strict()
            }).strict().parse(payload);
            const p=x.policy;
            const exists=await db.prepare("SELECT id FROM products WHERE id=?")
              .bind(p.productId).first<{id:string}>();
            if(!exists)return new Response(null,{status:404,headers:noStore});
            const old=await db.prepare("SELECT * FROM commercial_delivery_policies WHERE product_id=?")
              .bind(p.productId).first<Record<string,unknown>>();
            // Positive relaxation and turning on public delivery need a fresh,
            // independently established paid-rights grant. Never derive it
            // from the staff request or an older policy snapshot.
            if(p.allowBrowserRead||p.allowFileDownload||!p.requireDeviceRegistration||
              p.maxActiveDevices>Number(old?.max_active_devices??6)||
              p.maxDownloadsPerEntitlement>Number(old?.max_downloads_per_entitlement??50)||
              p.tokenTtlSeconds>Number(old?.token_ttl_seconds??300)||
              p.tokenMaxUses>Number(old?.token_max_uses??2)||
              (old?.watermark_mode==="license_marker"&&p.watermarkMode!=="license_marker")||
              (old?.encryption_mode==="external_wrapped_key"&&p.encryptionMode!=="external_wrapped_key"))
              return new Response(null,{status:409,headers:noStore});
            await db.prepare("INSERT INTO commercial_delivery_policies(product_id,require_device_registration,max_active_devices,max_downloads_per_entitlement,token_ttl_seconds,token_max_uses,watermark_mode,encryption_mode,allow_browser_read,allow_file_download,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET require_device_registration=excluded.require_device_registration,max_active_devices=excluded.max_active_devices,max_downloads_per_entitlement=excluded.max_downloads_per_entitlement,token_ttl_seconds=excluded.token_ttl_seconds,token_max_uses=excluded.token_max_uses,watermark_mode=excluded.watermark_mode,encryption_mode=excluded.encryption_mode,allow_browser_read=excluded.allow_browser_read,allow_file_download=excluded.allow_file_download,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
              .bind(p.productId,1,p.maxActiveDevices,p.maxDownloadsPerEntitlement,p.tokenTtlSeconds,p.tokenMaxUses,p.watermarkMode,p.encryptionMode,0,0,actorId,at,at).run();
            result={saved:true,productId:p.productId,policy:p};
          }
        }
        return Response.json({schema:"cove.owner-negative-delivery-qa.v1",ownerFirst:true,
          action:request.action,result},{headers:noStore});
      }
      if(route==="/catalog/withdraw-stale") {
        const x=z.object({
          sourceId:z.enum(["pg_ca","pg_au","pg_eu"]),
          cycleStartedAt:z.string().datetime(),
          leaseToken:z.string().uuid(),
          runId:z.string().regex(/^gir_[0-9a-f-]{36}$/)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const [lease,run]=await Promise.all([
          db.prepare("SELECT source_id,lease_token,lease_until,status FROM gutenberg_source_states WHERE source_id=? AND status='running' AND lease_token=? AND lease_until>?")
            .bind(x.sourceId,x.leaseToken,now()).first<{source_id:string;lease_token:string;lease_until:string;status:string}>(),
          db.prepare("SELECT source_id,status,started_at FROM gutenberg_ingest_runs WHERE id=? AND source_id=? AND status='running'")
            .bind(x.runId,x.sourceId).first<{source_id:string;status:string;started_at:string}>()
        ]);
        if(!lease||!run||x.cycleStartedAt>now()||x.cycleStartedAt>String(run.started_at))
          return new Response(null,{status:409,headers:noStore});
        // Independently count before mutating; the owner derives which catalog
        // rows must be denied, never trusts caller-provided product IDs.
        const candidate=await db.prepare(
          "SELECT COUNT(*) n FROM gutenberg_source_cache WHERE source_id=? AND last_seen_at<? AND ingest_status NOT IN ('stale','quarantined')"
        ).bind(x.sourceId,x.cycleStartedAt).first<{n:number}>();
        const staleCount=Number(candidate?.n||0);
        if(staleCount){
          // Batch is a single primary D1 transaction. Every effect is
          // subtractive, including source-derived grant suspension.
          await db.batch([
            db.prepare("UPDATE gutenberg_source_cache SET ingest_status='stale',rights_status='quarantined',commercial_use_status='quarantined',epub_status='pending',epub_next_attempt_at='',last_error='Source item was absent from the latest complete catalog snapshot.',updated_at=? WHERE source_id=? AND last_seen_at<? AND ingest_status NOT IN ('stale','quarantined')")
              .bind(now(),x.sourceId,x.cycleStartedAt),
            db.prepare("UPDATE products SET storefront_status='inactive',updated_at=? WHERE source_name='gutenberg' AND source_external_id IN (SELECT id FROM gutenberg_source_cache WHERE source_id=? AND ingest_status='stale')")
              .bind(now(),x.sourceId),
            db.prepare("UPDATE offers SET active=0,updated_at=? WHERE product_id IN (SELECT p.id FROM products p JOIN gutenberg_source_cache c ON c.id=p.source_external_id WHERE p.source_name='gutenberg' AND c.source_id=? AND c.ingest_status='stale')")
              .bind(now(),x.sourceId),
            db.prepare("UPDATE editions SET release_status='unavailable',updated_at=? WHERE id IN (SELECT p.edition_id FROM products p JOIN gutenberg_source_cache c ON c.id=p.source_external_id WHERE p.source_name='gutenberg' AND c.source_id=? AND c.ingest_status='stale')")
              .bind(now(),x.sourceId),
            db.prepare("UPDATE rights_grants SET status='suspended',updated_at=? WHERE source=? AND edition_id IN (SELECT p.edition_id FROM products p JOIN gutenberg_source_cache c ON c.id=p.source_external_id WHERE p.source_name='gutenberg' AND c.source_id=? AND c.ingest_status='stale')")
              .bind(now(),`gutenberg-${x.sourceId}-public-domain`,x.sourceId)
          ]);
        }
        return Response.json({schema:"cove.owner-catalog-stale-denial.v1",ownerFirst:true,
          sourceId:x.sourceId,runId:x.runId,denied:true,staleCount},{headers:noStore});
      }
      if(route==="/catalog/negative-source") {
        const x=z.object({
          action:z.enum(["quarantine-regional","mark-us-retry"]),
          cacheId:z.string().regex(/^(?:[0-9]{1,10}|(?:pgca|pgau|pgeu)_[a-z0-9_]{1,90})$/),
          reason:z.string().max(500)
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const row=await db.prepare("SELECT source_id FROM gutenberg_source_cache WHERE id=?")
          .bind(x.cacheId).first<{source_id:string}>();
        if(!row|| (x.action==="quarantine-regional"
          ? !["pg_ca","pg_au","pg_eu"].includes(row.source_id)
          : row.source_id!=="pg_us"||!/^[0-9]{1,10}$/.test(x.cacheId)))
          return new Response(null,{status:409,headers:noStore});
        const result=x.action==="quarantine-regional"
          ?await db.prepare("UPDATE gutenberg_source_cache SET rights_status='quarantined',commercial_use_status='quarantined',ingest_status='quarantined',epub_status='failed',epub_last_error=?,last_error=?,updated_at=? WHERE id=? AND source_id IN ('pg_ca','pg_au','pg_eu')")
            .bind(x.reason,x.reason,now(),x.cacheId).run()
          :await db.prepare("UPDATE gutenberg_source_cache SET epub_status='retry',epub_next_attempt_at='',epub_last_error='Stored EPUB failed validation; repair required.' WHERE id=? AND source_id='pg_us' AND ingest_status<>'quarantined'")
            .bind(x.cacheId).run();
        return Response.json({schema:"cove.owner-catalog-negative-source.v1",ownerFirst:true,
          cacheId:x.cacheId,action:x.action,denied:true,
          changed:Number((result as {meta?:{changes?:number}})?.meta?.changes||0)>0},{headers:noStore});
      }
      if(route==="/moderation/private-action") {
        const actionSchema=z.object({
          caseId:z.string().min(1).max(160),
          actionType:z.enum(["no_action","hide_review","show_review","warn_publisher",
            "restrict_publisher","suspend_publisher","suppress_title","restore_title",
            "takedown_title","retire_title","reject_submission","approve_submission",
            "escalate","copyright_takedown","copyright_restore","impersonation_remove"]),
          reasonCode:z.string().max(120).default(""),
          rationale:z.string().max(8000).default("")
        }).strict();
        const input=z.object({
          staffUserId:z.string().regex(/^[A-Za-z0-9_-]{3,160}$/),
          operationId:z.string().regex(/^moderation:[a-f0-9]{64}$/),
          action:actionSchema
        }).strict().parse(raw);
        const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",
          new TextEncoder().encode(JSON.stringify({staffUserId:input.staffUserId,action:input.action}))));
        const expected="moderation:"+Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
        if(expected!==input.operationId)return new Response(null,{status:409,headers:noStore});
        // Positive restoration cannot be inferred from a previous moderation event:
        // it requires a separately verified fresh contract/territory/legal proof.
        if(["restore_title","copyright_restore","approve_submission"].includes(input.action.actionType))
          return new Response(null,{status:409,headers:noStore});
        if(this.moderationExecution)return new Response(null,{status:409,headers:noStore});
        this.moderationExecution=true;
        try {
          const staff=await env.PRIMARY_DB.prepare(
            "SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'"
          ).bind(input.staffUserId).first<{user_id:string}>();
          if(!staff)return new Response(null,{status:403,headers:noStore});
          const rows=(await env.PRIMARY_DB.prepare(
            "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
          ).bind(input.staffUserId).all<{permission:string}>()).results;
          const permissions=new Set(rows.map(x=>String(x.permission)));
          const context:StaffContext={userId:input.staffUserId,email:"",displayName:"",
            permissions,roles:[],mfaRequired:false};
          const result=await privateModeration.executeModerationAction(
            env.PRIMARY_DB as ModerationDB,context,input.action,input.operationId);
          return Response.json({schema:"cove.owner-moderation-qa.v1",ownerFirst:true,
            operationId:input.operationId,staffUserId:input.staffUserId,
            caseId:input.action.caseId,actionType:input.action.actionType,result},
            {headers:noStore});
        } finally {this.moderationExecution=false;}
      }
      if(route==="/support/private-action") {
        const input=z.object({
          staffUserId:z.string().regex(/^[A-Za-z0-9_-]{3,160}$/),
          operationId:z.string().regex(/^support:[a-f0-9]{64}$/),
          action:z.object({
            caseId:z.string().min(1),actionType:z.enum([
              "resend_receipt","refund","restore_entitlement","revoke_entitlement",
              "reset_publication","requeue_download","revoke_device","security_recovery","note_only"
            ]),
            targetId:z.string().min(1),reasonCode:z.string().min(2).max(120),
            rationale:z.string().trim().min(10).max(5000),
            idempotencyKey:z.string().min(16).max(200),
            amountMinor:z.number().int().positive().optional()
          }).strict()
        }).strict().parse(raw);
        if(input.operationId!=="support:"+(await sha256(input.action.idempotencyKey)))
          return new Response(null,{status:400,headers:noStore});
        const staff=await env.PRIMARY_DB.prepare(
          "SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'"
        ).bind(input.staffUserId).first<{user_id:string}>();
        const perms=(await env.PRIMARY_DB.prepare(
          "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
        ).bind(input.staffUserId).all<{permission:string}>()).results.map(r=>r.permission);
        if(!staff||!perms.length)return new Response(null,{status:403,headers:noStore});
        const expected={
          refund:"support.refund",restore_entitlement:"support.entitlement.manage",
          revoke_entitlement:"support.entitlement.manage",reset_publication:"support.publication.manage",
          requeue_download:"support.device.manage",revoke_device:"support.device.manage",
          security_recovery:"account.recovery.manage",resend_receipt:"support.receipt.resend",
          note_only:"support.case.manage"
        }[input.action.actionType];
        if(!expected||!perms.includes(expected))return new Response(null,{status:403,headers:noStore});
        const previous=await env.PRIMARY_DB.prepare(
          "SELECT * FROM support_actions WHERE idempotency_key=?"
        ).bind(input.action.idempotencyKey).first<{staff_user_id:string;case_id:string;action_type:string;target_id:string}>();
        if(previous&&(
          previous.staff_user_id!==input.staffUserId||
          previous.case_id!==input.action.caseId||
          previous.action_type!==input.action.actionType||
          previous.target_id!==input.action.targetId
        ))return new Response(null,{status:409,headers:noStore});
        const result=previous||await executeSupportActionOwned(
          {DB:env.PRIMARY_DB,COVE_SSR_STAGING:"1"} as unknown as CoveEnv,
          {userId:input.staffUserId} as StaffContext,
          p=>perms.includes(p),input.action,sql,
          fn=>(this.ctx.storage as typeof this.ctx.storage & {
            transactionSync<T>(fn:()=>T):T
          }).transactionSync(fn)
        );
        return Response.json({
          schema:"cove.owner-support-action.v1",ownerFirst:true,
          operationId:input.operationId,actionType:input.action.actionType,
          staffUserId:input.staffUserId,caseId:input.action.caseId,
          result
        },{headers:noStore});
      }
      if(route==="/publishing/onboarding/review") {
        const input=z.object({
          reviewerUserId:z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/),
          accountId:z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/),
          recordId:z.string().regex(/^[a-zA-Z0-9_-]{3,160}$/),
          kind:z.enum(["identity","tax","payout"]),
          status:z.enum(["verified","failed","expired","manual_review","restricted"]),
          reasonCode:z.string().max(120),
          withholdingBps:z.number().int().min(0).max(10000).optional(),
          requirementsDue:z.array(z.string().max(240)).max(100).optional(),
          operationId:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/)
        }).strict().parse(raw);
        // The service-binding secret is not a staff grant. The owner repeats
        // the staff principal + permission check in its own QA database.
        const principal=await env.PRIMARY_DB.prepare(
          "SELECT user_id FROM staff_principals WHERE user_id=? AND status='active'"
        ).bind(input.reviewerUserId).first<{user_id:string}>();
        const roles=(await env.PRIMARY_DB.prepare(
          "SELECT p.permission FROM staff_principal_roles pr JOIN staff_role_permissions p ON p.role_id=pr.role_id WHERE pr.user_id=?"
        ).bind(input.reviewerUserId).all<{permission:string}>()).results;
        if(!principal||!roles.some(r=>["publishing.review","staff.manage"].includes(r.permission)))
          return new Response(null,{status:403,headers:noStore});
        // These three positive statuses confer publisher identity, tax and
        // payout authority. No evidence provider is bound yet: deny them.
        if(input.status==="verified"||input.withholdingBps!==undefined||
           (input.kind!=="payout"&&input.status==="restricted"))
          return new Response(null,{status:409,headers:noStore});
        const tables={identity:"publishing_identity_verifications",
          tax:"publishing_tax_profiles",payout:"publishing_payout_accounts"} as const;
        // This identifier is from an internal constant, never dynamic SQL
        // sourced from a request; both IDs must match the existing record.
        const record=await env.PRIMARY_DB.prepare(
          "SELECT id,account_id,status FROM "+tables[input.kind]+" WHERE id=? AND account_id=?"
        ).bind(input.recordId,input.accountId).first<{id:string;account_id:string;status:string}>();
        const account=await env.PRIMARY_DB.prepare(
          "SELECT id,identity_status,tax_status,payout_status FROM publishing_accounts WHERE id=?"
        ).bind(input.accountId).first<Record<string,string>>();
        if(!record||!account)return new Response(null,{status:409,headers:noStore});
        const status=input.kind==="payout"&&
          ["expired","manual_review"].includes(input.status)?"restricted":input.status;
        const applied=record.status!==status||account[input.kind+"_status"]!==status;
        if(applied){
          const at=new Date().toISOString();
          const statements=input.kind==="identity"?[
            env.PRIMARY_DB.prepare(
              "UPDATE publishing_identity_verifications SET status=?,reason_code=?,decided_at=? WHERE id=? AND account_id=?"
            ).bind(status,input.reasonCode,at,input.recordId,input.accountId),
            env.PRIMARY_DB.prepare("UPDATE publishing_accounts SET identity_status=?,updated_at=? WHERE id=?")
              .bind(status,at,input.accountId)
          ]:input.kind==="tax"?[
            env.PRIMARY_DB.prepare(
              "UPDATE publishing_tax_profiles SET status=?,reason_code=?,withholding_bps=COALESCE(?,withholding_bps),validated_at=CASE WHEN ?='verified' THEN ? ELSE validated_at END,updated_at=? WHERE id=? AND account_id=?"
            ).bind(status,input.reasonCode,null,status,at,at,input.recordId,input.accountId),
            env.PRIMARY_DB.prepare("UPDATE publishing_accounts SET tax_status=?,updated_at=? WHERE id=?")
              .bind(status,at,input.accountId)
          ]:[
            env.PRIMARY_DB.prepare(
              "UPDATE publishing_payout_accounts SET status=?,requirements_due_json=?,verified_at=CASE WHEN ?='verified' THEN ? ELSE verified_at END,updated_at=? WHERE id=? AND account_id=?"
            ).bind(status,JSON.stringify(input.requirementsDue||[]),status,at,at,input.recordId,input.accountId),
            env.PRIMARY_DB.prepare("UPDATE publishing_accounts SET payout_status=?,updated_at=? WHERE id=?")
              .bind(status,at,input.accountId)
          ];
          statements.push(env.PRIMARY_DB.prepare(
            "INSERT INTO publishing_audit_events(id,account_id,actor_user_id,entity_type,entity_id,action,metadata_json,created_at) VALUES(?,?,?,?,?,?,?,?)"
          ).bind("pubaudit_"+crypto.randomUUID(),input.accountId,input.reviewerUserId,
            input.kind+"_verification",input.recordId,"reviewed",
            JSON.stringify({status:input.status,reasonCode:input.reasonCode,operationId:input.operationId}),at));
          await env.PRIMARY_DB.batch(statements);
        }
        return Response.json({schema:"cove.owner-publishing-onboarding-negative.v1",
          ownerFirst:true,operationId:input.operationId,accountId:input.accountId,
          recordId:input.recordId,kind:input.kind,status:input.status,
          applied,saved:true},{headers:noStore});
      }
      if(route==="/publishing/contract/save-version") {
        const storage=this.ctx.storage as typeof this.ctx.storage & {transactionSync<T>(fn:()=>T):T};
        const receipt=await executeOwnerContractVersion({primary:env.PRIMARY_DB,sql,
          executing:this.contractExecutions,transactionSync:fn=>storage.transactionSync(fn),
          saveVersion:writeContractVersionPrimary},raw);
        return Response.json(receipt,{headers:noStore});
      }
      if(route==="/publication/materialize-submission") {
        const storage=this.ctx.storage as typeof this.ctx.storage & {transactionSync<T>(fn:()=>T):T};
        return await executePublicationMaterialization({primary:env.PRIMARY_DB,bucket:env.BUCKET,sql,
          autoApprove:env.FORE_PUBLISHING_AUTO_APPROVE_LOW_RISK,
          executing:this.publicationExecutions,transactionSync:fn=>storage.transactionSync(fn),
          materialize:materializePublishingSubmissionOwned,
          publish:(path,body)=>this.fetch(new Request("https://legal-authority.internal"+path,{
            method:"POST",headers:{authorization:"Bearer "+env.COVE_RIGHTS_OWNER_SECRET,
              "content-type":"application/json"},body:JSON.stringify(body)
          }))},raw);
      }
      if(route==="/publication/open-preorder") {
        const storage=this.ctx.storage as typeof this.ctx.storage & {transactionSync<T>(fn:()=>T):T};
        return await executePublicationPreorder({primary:env.PRIMARY_DB,sql,
          executing:this.publicationExecutions,transactionSync:fn=>storage.transactionSync(fn),
          openPreorder:openPublicationPreorderOwned,
          publish:(path,input)=>this.fetch(new Request("https://legal-authority.internal"+path,{
            method:"POST",headers:{authorization:"Bearer "+env.COVE_RIGHTS_OWNER_SECRET,
              "content-type":"application/json"},body:JSON.stringify(input)
          }))},raw);
      }
      if(route==="/publication/activate-version") {
        const input=raw as {operationId?:unknown;publicationVersionId?:unknown;
          actorUserId?:unknown;triggerType?:unknown;territory?:unknown;currency?:unknown}|null;
        if(!input||typeof input.operationId!=="string"||
          !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(input.operationId)||
          typeof input.publicationVersionId!=="string"||
          !/^[a-zA-Z0-9_-]{3,180}$/.test(input.publicationVersionId)||
          !(input.actorUserId===null||typeof input.actorUserId==="string"&&
            /^[a-zA-Z0-9_-]{3,180}$/.test(input.actorUserId))||
          !["staff","schedule","rollback"].includes(String(input.triggerType))||
          typeof input.territory!=="string"||!/^[A-Z]{2}$/.test(input.territory)||
          typeof input.currency!=="string"||!/^[A-Z]{3}$/.test(input.currency))
          return new Response(null,{status:400,headers:noStore});
        if(input.triggerType!=="schedule") {
          if(input.actorUserId===null)return new Response(null,{status:403,headers:noStore});
          const permitted=await env.PRIMARY_DB.prepare(
            "SELECT 1 ok FROM staff_principals p JOIN staff_principal_roles r ON r.user_id=p.user_id JOIN staff_role_permissions permission ON permission.role_id=r.role_id WHERE p.user_id=? AND p.status='active' AND permission.permission IN (?, 'publishing.lifecycle.manage','staff.manage') LIMIT 1"
          ).bind(input.actorUserId,input.triggerType==="rollback"?"publishing.rollback":"publishing.review")
            .first<{ok:number}>();
          if(!permitted)return new Response(null,{status:403,headers:noStore});
        }
        const version=await env.PRIMARY_DB.prepare(
          "SELECT pv.manifest_json,pv.snapshot_sha256,pv.submission_id,pv.version_number,pv.lifecycle_id,l.state,l.current_publication_version_id,l.pending_publication_version_id,p.product_id,p.edition_id,p.work_id,s.snapshot_json,s.snapshot_sha256 submission_sha256,s.status submission_status,a.status account_status,a.identity_status,a.tax_status,a.payout_status FROM publishing_publication_versions pv JOIN publishing_release_lifecycles l ON l.id=pv.lifecycle_id JOIN publishing_publications p ON p.id=pv.publication_id JOIN publishing_submission_snapshots s ON s.id=pv.submission_id AND s.id=p.submission_id AND s.edition_id=l.publishing_edition_id AND s.account_id=p.publishing_account_id JOIN publishing_accounts a ON a.id=s.account_id WHERE pv.id=?"
        ).bind(input.publicationVersionId).first<{
          manifest_json:string;snapshot_sha256:string;submission_id:string;snapshot_json:string;
          submission_sha256:string;version_number:number;lifecycle_id:string;
          state:string;current_publication_version_id:string|null;pending_publication_version_id:string|null;product_id:string;edition_id:string;work_id:string;
          submission_status:string;account_status:string;identity_status:string;tax_status:string;payout_status:string
        }>();
        if(!version||["suppressed","takedown","retired"].includes(version.state)||
          version.submission_status!=="published"||version.account_status!=="active"||
          [version.identity_status,version.tax_status,version.payout_status].some(s=>s!=="verified"))
          return new Response(null,{status:409,headers:noStore});
        let manifest:{schemaVersion?:unknown;snapshotSha256?:unknown;submissionId?:unknown;
          productId?:unknown;catalogEditionId?:unknown;workId?:unknown;
          metadata?:{releaseDate?:unknown}};
        try{manifest=JSON.parse(version.manifest_json);}
        catch{return new Response(null,{status:409,headers:noStore});}
        if(!manifest||manifest.schemaVersion!==4||manifest.submissionId!==version.submission_id||
          manifest.snapshotSha256!==version.snapshot_sha256||
          !/^[a-f0-9]{64}$/.test(version.snapshot_sha256)||
          version.snapshot_sha256!==version.submission_sha256||typeof manifest.productId!=="string"||
          !commercialProductId.test(manifest.productId)||manifest.productId.startsWith("prd_gutenberg_")||
          manifest.productId!==version.product_id||manifest.catalogEditionId!==version.edition_id||
          manifest.workId!==version.work_id)
          return new Response(null,{status:409,headers:noStore});
        const snapshotDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(version.snapshot_json));
        if([...new Uint8Array(snapshotDigest)].map(b=>b.toString(16).padStart(2,"0")).join("")!==version.snapshot_sha256)
          return new Response(null,{status:409,headers:noStore});
        if(input.triggerType==="schedule") {
          const releaseAt=typeof manifest.metadata?.releaseDate==="string"?
            Date.parse(manifest.metadata.releaseDate):NaN;
          if(!Number.isFinite(releaseAt)||releaseAt>Date.now())
            return new Response(null,{status:409,headers:noStore});
        }
        const productId=manifest.productId;
        // Hash the canonical immutable manifest as well as every command
        // argument. Reusing an operation ID for changed evidence is invalid.
        const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({
          publicationVersionId:input.publicationVersionId,actorUserId:input.actorUserId,
          triggerType:input.triggerType,territory:input.territory,currency:input.currency,
          manifest:version.manifest_json
        })));
        const identity={operationId:input.operationId,productId,
          commandSha256:[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("")};
        const storage=this.ctx.storage as typeof this.ctx.storage&{
          transactionSync<T>(fn:()=>T):T;
        };
        if(this.publicationExecutions.has(productId))
          return new Response(null,{status:409,headers:noStore});
        this.publicationExecutions.add(productId);
        try {
        const pending=sql.exec<{operation_id:string;command_sha256:string}>(
          "SELECT operation_id,command_sha256 FROM cove_publication_commands WHERE product_id=? AND state='pending' LIMIT 1",
          productId).toArray()[0];
        // A caller that lost the response may have generated a new transport
        // ID. Reconcile only the SAME immutable command against its complete
        // canonical activation marker; never start a second primary executor.
        if(pending&&pending.command_sha256===identity.commandSha256&&
          version.current_publication_version_id===input.publicationVersionId)
          identity.operationId=pending.operation_id;
        const resuming=readPublicationCommand(sql,identity.operationId)!==null;
        // A delayed scheduler command cannot activate an old version after
        // a different release became current. Exact recorded-command replay
        // remains available for a completed initial/scheduled activation.
        if(input.triggerType==="schedule"&&!resuming&&
          (!["scheduled","preorder"].includes(version.state)||
            (version.pending_publication_version_id||version.current_publication_version_id)!==input.publicationVersionId))
          return new Response(null,{status:409,headers:noStore});
        if(!resuming&&version.current_publication_version_id===input.publicationVersionId) {
          const state=sql.exec<{epoch:number;verdict:string}>(
            "SELECT epoch,verdict FROM cove_commercial_authority WHERE product_id=?",productId).toArray()[0];
          const lastDenial=state?sql.exec<{operation_id:string}>(
            "SELECT operation_id FROM cove_commercial_withdrawal_ops WHERE product_id=? AND epoch=?",
            productId,state.epoch).toArray()[0]:null;
          if(state?.verdict==="deny"&&
            !lastDenial?.operation_id.startsWith("retail:publication:"))
            return new Response(null,{status:409,headers:noStore});
        }
        // Canonical activation retires the prior manifest's grants and may
        // terminate its publication-managed contract. Those identities can
        // cover OTHER products: withdraw their owner proofs before any write,
        // rather than relying only on this product's edit hold.
        const retiring:{subjectKind:"grant"|"contract";subjectId:string}[]=[];
        if(!resuming&&version.current_publication_version_id&&
          version.current_publication_version_id!==input.publicationVersionId) {
          const previous=await env.PRIMARY_DB.prepare(
            "SELECT manifest_json FROM publishing_publication_versions WHERE id=? AND lifecycle_id=?"
          ).bind(version.current_publication_version_id,version.lifecycle_id)
            .first<{manifest_json:string}>();
          if(!previous)return new Response(null,{status:409,headers:noStore});
          const prior=JSON.parse(previous.manifest_json) as {
            rightsGrantIds?:unknown;rightsContractManagedByPublication?:unknown;rightsContractId?:unknown
          };
          if(!prior||typeof prior!=="object")return new Response(null,{status:409,headers:noStore});
          let grants=Array.isArray(prior.rightsGrantIds)?prior.rightsGrantIds.map(String).filter(Boolean):[];
          if(!grants.length&&prior.rightsContractManagedByPublication&&prior.rightsContractId)
            grants=(await env.PRIMARY_DB.prepare("SELECT id FROM rights_grants WHERE contract_id=?")
              .bind(prior.rightsContractId).all<{id:string}>()).results.map(row=>row.id);
          const next=manifest as typeof manifest&{rightsGrantIds?:unknown;rightsContractId?:unknown;
            rightsContractManagedByPublication?:unknown};
          let nextGrants=Array.isArray(next.rightsGrantIds)?next.rightsGrantIds.map(String).filter(Boolean):[];
          if(!nextGrants.length&&next.rightsContractManagedByPublication&&next.rightsContractId)
            nextGrants=(await env.PRIMARY_DB.prepare("SELECT id FROM rights_grants WHERE contract_id=?")
              .bind(next.rightsContractId).all<{id:string}>()).results.map(row=>row.id);
          const retained=new Set(nextGrants);
          for(const subjectId of new Set(grants))
            if(!retained.has(subjectId))retiring.push({subjectKind:"grant",subjectId});
          if(prior.rightsContractManagedByPublication&&typeof prior.rightsContractId==="string"&&
            prior.rightsContractId!==next.rightsContractId)
            retiring.push({subjectKind:"contract",subjectId:prior.rightsContractId});
        }
        const command=storage.transactionSync(()=>{
          const pending=beginPublicationCommand(sql,identity);
          if(!resuming)recordPublicationRecovery(sql,identity,"/publication/activate-version",{
            publicationVersionId:input.publicationVersionId,actorUserId:input.actorUserId,
            triggerType:input.triggerType,territory:input.territory,currency:input.currency
          });
          retiring.forEach((subject,index)=>denyCommercialSubject(sql,{
            ...subject,operationId:"publication:"+identity.operationId+":retire:"+index
          }));
          return pending;
        });
        let result:{publicationVersionId:string;state:string;versionNumber:number};
        if(version.current_publication_version_id===input.publicationVersionId&&
          ["live","updated"].includes(version.state)) {
          const marker=await env.PRIMARY_DB.prepare(
            "SELECT id FROM publishing_publication_activations WHERE publication_version_id=? AND lifecycle_id=? LIMIT 1"
          ).bind(input.publicationVersionId,version.lifecycle_id).first<{id:string}>();
          if(!marker||!["live","updated"].includes(version.state))
            return new Response(null,{status:503,headers:noStore});
          result={publicationVersionId:input.publicationVersionId,state:version.state,
            versionNumber:Number(version.version_number)};
        } else {
          // A committed old operation cannot rerun an old version after a
          // newer publication became current. A new rollback command is
          // required and must independently reverify current legal evidence.
          if(command.state==="committed")
            return new Response(null,{status:409,headers:noStore});
          // A restarted owner cannot infer how much of an interrupted
          // multi-table primary command committed. Only a complete canonical
          // activation marker can reconcile it. Never blindly replay writes.
          if(resuming)return new Response(null,{status:503,headers:noStore});
          result=await activatePublicationVersionOwned(env.PRIMARY_DB,
            input.publicationVersionId,input.actorUserId as string|null,
            input.triggerType as "staff"|"schedule"|"rollback");
        }
        const completion=await env.PRIMARY_DB.prepare(
          "SELECT p.storefront_status,l.state,l.current_publication_version_id FROM products p JOIN publishing_release_lifecycles l ON l.id=? WHERE p.id=? AND EXISTS (SELECT 1 FROM publishing_publication_activations a WHERE a.lifecycle_id=l.id AND a.publication_version_id=?)"
        ).bind(version.lifecycle_id,productId,input.publicationVersionId).first<{
          storefront_status:string;state:string;current_publication_version_id:string|null
        }>();
        if(!completion||completion.storefront_status!=="active"||
          completion.current_publication_version_id!==input.publicationVersionId||
          !["live","updated"].includes(completion.state))
          return new Response(null,{status:503,headers:noStore});
        storage.transactionSync(()=>commitPublicationCommand(sql,identity,result));
        // Ending the write hold grants NOTHING. Both legal and offer
        // publication perform their own fresh canonical reads and epoch CAS.
        let publishedEpoch:number|null=null;
        for(const path of ["/commercial/publish-verified","/storefront/publish-commercial"]) {
          const verify=await this.fetch(new Request("https://legal-authority.internal"+path,{
            method:"POST",headers:{authorization:"Bearer "+env.COVE_RIGHTS_OWNER_SECRET,
              "content-type":"application/json"},body:JSON.stringify({productId,
              territory:input.territory,currency:input.currency,channel:"retail"})
          }));
          if(verify.status!==200)return new Response(null,{status:503,headers:noStore});
          const proof=await verify.json() as {applied?:unknown;epoch?:unknown};
          if(proof.applied!==true||!Number.isSafeInteger(proof.epoch)||Number(proof.epoch)<=0||
            publishedEpoch!==null&&proof.epoch!==publishedEpoch)
            return new Response(null,{status:503,headers:noStore});
          publishedEpoch=Number(proof.epoch);
        }
        storage.transactionSync(()=>markPublicationPublished(sql,identity,publishedEpoch!));
        return Response.json({schema:"cove.publication-activation.v1",ownerFirst:true,
          operationId:input.operationId,...result},{headers:noStore});
        } finally {this.publicationExecutions.delete(productId);}
      }
      if(route==="/market/deny-next"){
        const storage=this.ctx.storage as typeof this.ctx.storage&{
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>denyMarket(sql,raw));
        return Response.json(receipt,{status:200,headers:noStore});
      }
      // All territory-sensitive owner decisions, including historical paid
      // entitlements, are blocked by one durable market tombstone. This is
      // deliberately NOT an asynchronous fanout across product grants.
      const marketScopedRoutes=new Set([
        "/verify","/authorize-batch","/publish-allow",
        "/commercial/authorize-batch","/commercial/publish-verified",
        "/storefront/authorize-batch","/storefront/publish-commercial",
        "/commercial/entitlement/authorize",
        "/commercial/entitlement/publish-verified"
      ]);
      if(marketScopedRoutes.has(route) &&
         marketIsWithdrawn(sql,(raw as {territory?:unknown})?.territory))
        return new Response(null,{status:409,headers:noStore});
      if(route==="/commercial/order/verify"){
        return Response.json(readPaidOrderPermission(sql,raw),{headers:noStore});
      }
      if(route==="/commercial/order/deny-next"){
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>denyPaidOrder(sql,raw));
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/order/revoke"){
        // This command owns the canonical reconciliation, rather than
        // delegating raw SQL to an independently privileged QA writer.
        // Neither a buyer ID, entitlement list nor arbitrary SQL is accepted.
        const input=raw as {orderId?:unknown;operationId?:unknown}|null;
        if(!input||Array.isArray(input)||
           Object.keys(input).sort().join(",")!=="operationId,orderId"||
           typeof input.orderId!=="string"||
           !/^[a-zA-Z0-9_-]{8,160}$/.test(input.orderId)||
           typeof input.operationId!=="string"||
           !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(input.operationId))
          return new Response(null,{status:400,headers:noStore});
        const order=await env.PRIMARY_DB.prepare(
          "SELECT id,user_id FROM commerce_orders WHERE id=?"
        ).bind(input.orderId).first<{id:string;user_id:string}>();
        if(!order||order.id!==input.orderId||
           !ownerUserIdPattern.test(order.user_id))
          return new Response(null,{status:409,headers:noStore});
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        // ONE durable terminal order tombstone denies every old buyer proof
        // before the first canonical write, including a concurrent grant
        // whose D1 verification was already in flight. D1 failure leaves
        // this denial committed; the exact command can safely reconcile on
        // retry. An operation ID cannot be replayed for a different order.
        storage.transactionSync(()=>denyPaidOrder(sql,input));
        // A refunded buyer must not retain an active EPUB delivery token or
        // audio offline-license record. Reconcile all three canonical tables
        // atomically AFTER the durable owner veto. An interrupted D1 batch
        // leaves the whole order denied and is repairable with the same ID.
        await env.PRIMARY_DB.batch([
          env.PRIMARY_DB.prepare(
            "UPDATE entitlements SET status='revoked' WHERE user_id=? AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?) AND entitlement_type='purchase' AND status='active'"
          ).bind(order.user_id,input.orderId),
          env.PRIMARY_DB.prepare(
            "UPDATE audio_offline_licenses SET status='revoked',revoked_at=COALESCE(revoked_at,?),revocation_reason='order_refunded' WHERE entitlement_id IN (SELECT id FROM entitlements WHERE user_id=? AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?) AND entitlement_type='purchase') AND status='active'"
          ).bind(new Date().toISOString(),order.user_id,input.orderId),
          env.PRIMARY_DB.prepare(
            "UPDATE commercial_delivery_grants SET status='revoked' WHERE user_id=? AND entitlement_id IN (SELECT id FROM entitlements WHERE user_id=? AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?) AND entitlement_type='purchase') AND status='active'"
          ).bind(order.user_id,order.user_id,input.orderId)
        ]);
        return Response.json({schema:"cove.paid-order-revocation.v1",
          orderDenied:true,reconciled:true,orderId:input.orderId,
          operationId:input.operationId},{status:200,headers:noStore});
      }
      if(route==="/commercial/checkout/prepare-draft"){
        // PRE-PAYMENT OWNER ONLY. A failed conditional balance reservation
        // makes the whole batch abort (SQLite JSON1 error sentinel), including
        // quote consumption and ALL earlier tender/promo inserts. Never
        // return ready based on a preflight balance read alone.
        if(!raw||typeof raw!=="object"||Array.isArray(raw))
          return new Response(null,{status:400,headers:noStore});
        const input=raw as {userId?:unknown;orderId?:unknown;quoteId?:unknown};
        if(Object.keys(input).sort().join(",")!=="orderId,quoteId,userId"||
           typeof input.userId!=="string"||!ownerUserIdPattern.test(input.userId)||
           typeof input.orderId!=="string"||!/^ord_[a-f0-9-]{36}$/.test(input.orderId)||
           typeof input.quoteId!=="string"||!/^[A-Za-z0-9_-]{8,160}$/.test(input.quoteId))
          return new Response(null,{status:400,headers:noStore});
        const db=env.PRIMARY_DB,at=new Date().toISOString();
        const order=await db.prepare(
          "SELECT * FROM commerce_orders WHERE id=? AND user_id=? AND quote_id=?"
        ).bind(input.orderId,input.userId,input.quoteId)
          .first<{id:string;user_id:string;quote_id:string;territory_code:string;status:string;capture_method:string;
            risk_assessment_id:string|null;risk_action:string|null;
            gift_card_minor:number;store_credit_minor:number;promo_discount_minor:number;
            stripe_due_minor:number;currency:string;
            total_minor:number;stripe_payment_intent_id:string|null}>();
        const quote=await db.prepare(
          "SELECT * FROM commerce_checkout_quotes WHERE id=? AND user_id=?"
        ).bind(input.quoteId,input.userId)
          .first<{id:string;user_id:string;gift_card_hash:string|null;promo_code_hash:string|null;
            consumed_at:string|null;expires_at:string}>();
        if(!order||!quote||order.status!=="pending_payment"||
           order.stripe_payment_intent_id!==null||
           !Number.isSafeInteger(Number(order.stripe_due_minor))||
           !ownerCheckoutPreparationMatchesQuote(order,quote))
          return new Response(null,{status:409,headers:noStore});
        // A durable fraud/refund/withdrawal denial wins over every retry.
        // The private owner must check its own tombstone rather than relying
        // only on an earlier API-layer /commercial/order/verify request.
        if(readPaidOrderPermission(sql,{orderId:order.id}).allowed!==true)
          return new Response(null,{status:409,headers:noStore});
        const verified=async()=>{
          const counts=await db.prepare(
            "SELECT COUNT(*) n,COALESCE(SUM(CASE WHEN source_type='gift_card' THEN amount_minor ELSE 0 END),0) gift,COALESCE(SUM(CASE WHEN source_type='store_credit' THEN amount_minor ELSE 0 END),0) store FROM commerce_balance_reservations WHERE order_id=? AND status='reserved'"
          ).bind(order.id).first<{n:number;gift:number;store:number}>();
          const promo=await db.prepare(
            "SELECT COUNT(*) n,COALESCE(SUM(amount_minor),0) amount FROM commerce_promo_redemptions WHERE order_id=? AND status='reserved'"
          ).bind(order.id).first<{n:number;amount:number}>();
          return !!(counts&&promo&&
            Number(counts.n)===(Number(order.gift_card_minor)>0?1:0)+(Number(order.store_credit_minor)>0?1:0)&&
            Number(counts.gift)===Number(order.gift_card_minor)&&
            Number(counts.store)===Number(order.store_credit_minor)&&
            Number(promo.n)===(Number(order.promo_discount_minor)>0?1:0)&&
            Number(promo.amount)===Number(order.promo_discount_minor));
        };
        if(quote.consumed_at){
          if(!order.risk_assessment_id||!order.risk_action||
             !["allow","monitor","challenge","hold"].includes(order.risk_action)||
             !(await verified()))
            return new Response(null,{status:409,headers:noStore});
          return Response.json({schema:"cove.owner-checkout-preparation.v1",
            userId:input.userId,orderId:input.orderId,quoteId:input.quoteId,
            ready:true,blocked:false,riskAction:order.risk_action,
            captureMethod:order.capture_method,tenderReserved:true,quoteConsumed:true,
            applied:false},{headers:noStore});
        }
        if(quote.expires_at<=at)
          return new Response(null,{status:409,headers:noStore});
        // Persisted buyer risk is reused across retries. The first evaluation
        // is owner-invoked, rather than a stale caller-supplied risk verdict.
        const risk=order.risk_assessment_id&&order.risk_action?
          {action:order.risk_action}:
          // This invocation is already inside the authenticated private owner.
          // Brand only this request's D1 facade with a service-local owner port:
          // the risk engine's fixed apply-assessment/hold commands must return
          // to the SAME owner and independently recheck current policy, rather
          // than attempting unenrolled backend SQL or accepting a fake receipt.
          await assessBuyerOrderRisk(
            bindPublicationOwner(db as unknown as CatalogDB,{
              owner:{fetch:(request:Request)=>this.fetch(request)},
              secret:env.COVE_RIGHTS_OWNER_SECRET||"",
              territory:order.territory_code,
              currency:order.currency
            }),order.id);
        if(!["allow","monitor","challenge","hold","block"].includes(risk.action))
          throw Error("owner_checkout_unknown_risk_action");
        if(risk.action==="block"||
           (risk.action==="hold"&&Number(order.stripe_due_minor)===0)){
          await db.prepare(
            "UPDATE commerce_orders SET status='canceled',canceled_at=?,failure_code='RISK_BLOCK',failure_message='Checkout requires fraud review.',updated_at=? WHERE id=? AND user_id=? AND status='pending_payment' AND stripe_payment_intent_id IS NULL"
          ).bind(at,at,order.id,input.userId).run();
          return Response.json({schema:"cove.owner-checkout-preparation.v1",
            userId:input.userId,orderId:input.orderId,quoteId:input.quoteId,
            ready:false,blocked:true,riskAction:risk.action,
            tenderReserved:false,quoteConsumed:false,applied:false},{headers:noStore});
        }
        const expires=new Date(Date.parse(at)+24*60*60_000).toISOString();
        const stmts=[];
        if(Number(order.gift_card_minor)>0){
          if(!quote.gift_card_hash)throw Error("owner_checkout_gift_identity_missing");
          stmts.push(db.prepare(
            "INSERT INTO commerce_balance_reservations(id,user_id,order_id,source_type,source_key,amount_minor,currency,status,expires_at,created_at,updated_at) SELECT ?,?,?,'gift_card',?,?,?,'reserved',?,?,? WHERE ? <= (SELECT balance_minor-COALESCE((SELECT SUM(amount_minor) FROM commerce_balance_reservations WHERE source_type='gift_card' AND source_key=? AND status='reserved'),0) FROM commerce_gift_cards WHERE code_hash=? AND status='active' AND currency=?)"
          ).bind(crypto.randomUUID(),input.userId,order.id,quote.gift_card_hash,
            order.gift_card_minor,order.currency,expires,at,at,
            order.gift_card_minor,quote.gift_card_hash,quote.gift_card_hash,order.currency));
        }
        if(Number(order.store_credit_minor)>0){
          stmts.push(db.prepare(
            "INSERT INTO commerce_balance_reservations(id,user_id,order_id,source_type,source_key,amount_minor,currency,status,expires_at,created_at,updated_at) SELECT ?,?,?,'store_credit',?,?,?,'reserved',?,?,? WHERE ? <= ((SELECT COALESCE(SUM(amount_minor),0) FROM commerce_store_credit_ledger WHERE user_id=? AND currency=?)-COALESCE((SELECT SUM(amount_minor) FROM commerce_balance_reservations WHERE source_type='store_credit' AND source_key=? AND currency=? AND status='reserved'),0))"
          ).bind(crypto.randomUUID(),input.userId,order.id,input.userId,
            order.store_credit_minor,order.currency,expires,at,at,
            order.store_credit_minor,input.userId,order.currency,input.userId,order.currency));
        }
        if(Number(order.promo_discount_minor)>0){
          if(!quote.promo_code_hash)throw Error("owner_checkout_promo_identity_missing");
          stmts.push(db.prepare(
            "INSERT INTO commerce_promo_redemptions(id,code_hash,user_id,order_id,quote_id,amount_minor,status,created_at,updated_at) SELECT ?,p.code_hash,?,?,?,?, 'reserved',?,? FROM commerce_promo_codes p WHERE p.code_hash=? AND p.active=1 AND (p.starts_at IS NULL OR p.starts_at<=?) AND (p.ends_at IS NULL OR p.ends_at>?) AND (p.max_redemptions IS NULL OR (SELECT COUNT(*) FROM commerce_promo_redemptions r WHERE r.code_hash=p.code_hash AND r.status IN ('reserved','applied'))<p.max_redemptions) AND (SELECT COUNT(*) FROM commerce_promo_redemptions r WHERE r.code_hash=p.code_hash AND r.user_id=? AND r.status IN ('reserved','applied'))<p.max_per_user"
          ).bind(crypto.randomUUID(),input.userId,order.id,input.quoteId,
            order.promo_discount_minor,at,at,quote.promo_code_hash,at,at,input.userId));
        }
        stmts.push(db.prepare(
          "UPDATE commerce_orders SET capture_method=?,updated_at=? WHERE id=? AND user_id=? AND quote_id=? AND risk_assessment_id IS NOT NULL AND risk_action=? AND status='pending_payment' AND stripe_payment_intent_id IS NULL"
        ).bind(risk.action==="hold"?"manual":order.capture_method,
          at,order.id,input.userId,input.quoteId,risk.action));
        stmts.push(db.prepare(
          "UPDATE commerce_checkout_quotes SET consumed_at=? WHERE id=? AND user_id=? AND consumed_at IS NULL AND expires_at>?"
        ).bind(at,input.quoteId,input.userId,at));
        // SQLite's CASE is lazy; the malformed JSON branch raises an error
        // that rolls back the ENTIRE D1 batch when any reservation or quote
        // invariant failed. No partial gift, credit or promotion hold can
        // become externally visible on an unsuccessful attempt.
        stmts.push(db.prepare(
          "SELECT CASE WHEN (SELECT consumed_at FROM commerce_checkout_quotes WHERE id=? AND user_id=?)=? AND (SELECT COUNT(*) FROM commerce_balance_reservations WHERE order_id=? AND status='reserved')=? AND (SELECT COALESCE(SUM(amount_minor),0) FROM commerce_balance_reservations WHERE order_id=? AND status='reserved' AND source_type='gift_card')=? AND (SELECT COALESCE(SUM(amount_minor),0) FROM commerce_balance_reservations WHERE order_id=? AND status='reserved' AND source_type='store_credit')=? AND (SELECT COUNT(*) FROM commerce_promo_redemptions WHERE order_id=? AND status='reserved')=? AND (SELECT COALESCE(SUM(amount_minor),0) FROM commerce_promo_redemptions WHERE order_id=? AND status='reserved')=? AND (SELECT COUNT(*) FROM commerce_orders WHERE id=? AND user_id=? AND status='pending_payment' AND risk_assessment_id IS NOT NULL AND risk_action=? AND capture_method=? AND stripe_payment_intent_id IS NULL)=1 THEN 1 ELSE json_extract('invalid-checkout-preparation','$') END verified"
        ).bind(input.quoteId,input.userId,at,order.id,
          (Number(order.gift_card_minor)>0?1:0)+(Number(order.store_credit_minor)>0?1:0),
          order.id,order.gift_card_minor,order.id,order.store_credit_minor,
          order.id,Number(order.promo_discount_minor)>0?1:0,
          order.id,order.promo_discount_minor,order.id,input.userId,risk.action,
          risk.action==="hold"?"manual":order.capture_method));
        await db.batch(stmts);
        if(!(await verified()))
          throw Error("owner_checkout_preparation_commit_unconfirmed");
        return Response.json({schema:"cove.owner-checkout-preparation.v1",
          userId:input.userId,orderId:input.orderId,quoteId:input.quoteId,
          ready:true,blocked:false,riskAction:risk.action,
          captureMethod:risk.action==="hold"?"manual":order.capture_method,
          tenderReserved:true,quoteConsumed:true,applied:true},{headers:noStore});
      }
      if(route==="/publishing/audio/biosync-verify"){
        const input=z.object({
          actorUserId:z.string().min(8).max(160),
          request:z.object({
            ebookProductId:z.string().min(1).max(180),
            audiobookProductId:z.string().min(1).max(180),
            ebookAssetVersionId:z.string().min(1).max(180),
            audioManifestHash:z.string().regex(/^[a-f0-9]{64}$/),
            timingManifestObjectKey:z.string().min(1).max(1000),
            timingManifestSha256:z.string().regex(/^[a-f0-9]{64}$/),
            precision:z.enum(["sentence","word"]).optional(),
            coverageBps:z.number().int().min(0).max(10000).optional(),
            verifiedBy:z.string().min(1).max(120).optional()
          }).strict()
        }).strict().parse(raw);
        const db=env.PRIMARY_DB;
        const staff=await db.prepare(
          "SELECT 1 ok FROM staff_principals sp JOIN staff_principal_roles roles ON roles.user_id=sp.user_id JOIN staff_role_permissions perms ON perms.role_id=roles.role_id WHERE sp.user_id=? AND sp.status='active' AND perms.permission IN ('audio.qc.review','staff.manage') LIMIT 1"
        ).bind(input.actorUserId).first<{ok:number}>();
        if(!staff||!env.BUCKET)return new Response(null,{status:403,headers:noStore});
        // Entire manifest, linked active publication, version and cue checks
        // are rerun with the owner's independent PRIMARY_DB and BUCKET.
        const ownerEnv={DB:db,BUCKET:env.BUCKET} as CoveEnv;
        const verified=await saveCommercialBiosyncLink(
          ownerEnv,input.actorUserId,input.request,async row=>{
            const fingerprint=new TextEncoder().encode(JSON.stringify([
              row.ebookProductId,row.audiobookProductId,row.ebookAssetVersionId,
              row.audioManifestHash,row.timingManifestSha256
            ]));
            const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",fingerprint));
            const linkId="biosync_"+Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("").slice(0,40);
            await db.prepare(
              "INSERT OR IGNORE INTO commercial_biosync_links(id,ebook_product_id,audiobook_product_id,ebook_asset_version_id,audio_manifest_hash,timing_manifest_object_key,timing_manifest_sha256,precision,coverage_bps,verification_status,verified_by,verified_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,'verified',?,?,?)"
            ).bind(linkId,row.ebookProductId,row.audiobookProductId,row.ebookAssetVersionId,
              row.audioManifestHash,row.timingManifestObjectKey,row.timingManifestSha256,
              row.precision,row.coverageBps,row.verifiedBy,row.verifiedAt,row.verifiedAt).run();
            const committed=await db.prepare(
              "SELECT id FROM commercial_biosync_links WHERE id=? AND ebook_product_id=? AND audiobook_product_id=? AND ebook_asset_version_id=? AND audio_manifest_hash=? AND timing_manifest_sha256=? AND verification_status='verified'"
            ).bind(linkId,row.ebookProductId,row.audiobookProductId,row.ebookAssetVersionId,
              row.audioManifestHash,row.timingManifestSha256).first<{id:string}>();
            if(committed?.id!==linkId)throw Error("verified_biosync_owner_commit_mismatch");
            return linkId;
          });
        return Response.json({...verified,schema:"cove.owner-biosync-verified.v1",
          ownerFirst:true,actorUserId:input.actorUserId,verified:true},{headers:noStore});
      }
      if(route==="/commercial/tax/confirm"){
        const input=z.object({
          kind:z.enum(["transaction","reversal"]),
          orderId:z.string().min(8).max(160),
          refundId:z.string().min(8).max(160).optional(),
          taxTransactionId:z.string().regex(/^tax_[a-zA-Z0-9_]{4,180}$/)
        }).strict().parse(raw);
        if((input.kind==="transaction"&&input.refundId)||
           (input.kind==="reversal"&&!input.refundId))
          return new Response(null,{status:409,headers:noStore});
        // QA-only independent provider retrieval. Never use a LIVE secret
        // for a migration staging owner or authorize a caller-provided ID.
        const key=String(env.STRIPE_SECRET_KEY||"").trim();
        if(!/^(?:sk|rk|rkcs)_test_/.test(key))
          return new Response(null,{status:503,headers:noStore});
        const db=env.PRIMARY_DB;
        const order=await db.prepare(
          "SELECT id,currency,status,stripe_tax_calculation_id,stripe_tax_transaction_id FROM commerce_orders WHERE id=?"
        ).bind(input.orderId).first<{
          id:string;currency:string;status:string;
          stripe_tax_calculation_id:string|null;stripe_tax_transaction_id:string|null
        }>();
        if(!order||!["paid","partially_refunded","refunded"].includes(order.status))
          return new Response(null,{status:409,headers:noStore});
        let refund:{id:string;order_id:string;status:string;succeeded_at:string|null;tax_reversal_id:string|null}|null=null;
        if(input.kind==="transaction"){
          if(!order.stripe_tax_calculation_id||
             (order.stripe_tax_transaction_id&&order.stripe_tax_transaction_id!==input.taxTransactionId))
            return new Response(null,{status:409,headers:noStore});
        }else{
          refund=await db.prepare(
            "SELECT id,order_id,status,succeeded_at,tax_reversal_id FROM commerce_refunds WHERE id=? AND order_id=?"
          ).bind(input.refundId,input.orderId).first<{id:string;order_id:string;status:string;succeeded_at:string|null;tax_reversal_id:string|null}>();
          if(!refund||!refund.succeeded_at||!order.stripe_tax_transaction_id||
             (refund.tax_reversal_id&&refund.tax_reversal_id!==input.taxTransactionId))
            return new Response(null,{status:409,headers:noStore});
        }
        const provider=await fetch(
          "https://api.stripe.com/v1/tax/transactions/"+encodeURIComponent(input.taxTransactionId),
          {method:"GET",headers:{Authorization:"Bearer "+key},
           signal:AbortSignal.timeout(12000)}
        );
        if(!provider.ok)return new Response(null,{status:503,headers:noStore});
        const tx=await provider.json() as {
          id?:string;object?:string;type?:string;livemode?:boolean;reference?:string;
          currency?:string;metadata?:Record<string,string>|null;
          reversal?:{original_transaction?:string|null}|null
        };
        const expectedRef=input.kind==="transaction"
          ?input.orderId:input.orderId+"-"+input.refundId;
        if(tx.id!==input.taxTransactionId||tx.object!=="tax.transaction"||
           tx.type!==input.kind||tx.livemode!==false||
           tx.reference!==expectedRef||tx.currency!==order.currency.toLowerCase()||
           tx.metadata?.fore_order_id!==input.orderId||
           (input.kind==="reversal"&&(
             tx.metadata?.fore_refund_id!==input.refundId||
             tx.reversal?.original_transaction!==order.stripe_tax_transaction_id)))
          return new Response(null,{status:409,headers:noStore});
        const at=now();
        const result=input.kind==="transaction"
          ?await db.prepare(
            "UPDATE commerce_orders SET stripe_tax_transaction_id=?,updated_at=? WHERE id=? AND stripe_tax_calculation_id IS NOT NULL AND (stripe_tax_transaction_id IS NULL OR stripe_tax_transaction_id=?) AND NOT EXISTS(SELECT 1 FROM commerce_orders other WHERE other.stripe_tax_transaction_id=? AND other.id<>?)"
          ).bind(input.taxTransactionId,at,input.orderId,input.taxTransactionId,
            input.taxTransactionId,input.orderId).run()
          :await db.prepare(
            "UPDATE commerce_refunds SET tax_reversal_id=?,updated_at=? WHERE id=? AND order_id=? AND succeeded_at IS NOT NULL AND (tax_reversal_id IS NULL OR tax_reversal_id=?) AND NOT EXISTS(SELECT 1 FROM commerce_refunds other WHERE other.tax_reversal_id=? AND other.id<>?)"
          ).bind(input.taxTransactionId,at,input.refundId,input.orderId,input.taxTransactionId,
            input.taxTransactionId,input.refundId).run();
        if(Number((result as {meta?:{changes?:number}}).meta?.changes||0)!==1)
          return new Response(null,{status:409,headers:noStore});
        return Response.json({schema:"cove.owner-stripe-tax-confirmation-qa.v1",
          ownerFirst:true,kind:input.kind,orderId:input.orderId,
          refundId:input.refundId||null,taxTransactionId:input.taxTransactionId,
          saved:true},{headers:noStore});
      }
      if(route==="/commercial/checkout/create-quote"){
        // Only the isolated QA owner persists the quote, billing geography and
        // Stripe Tax evidence. Recompute the cart and pricing against the
        // canonical database: the caller supplies NO prices, SQL or rights proof.
        const command=raw as {userId?:unknown;request?:unknown}|null;
        if(!command||typeof command!=="object"||Array.isArray(command)||
           Object.keys(command).sort().join(",")!=="request,userId"||
           typeof command.userId!=="string"||
           !ownerUserIdPattern.test(command.userId))
          return new Response(null,{status:400,headers:noStore});
        const ownerEnv={
          DB:env.PRIMARY_DB,STRIPE_SECRET_KEY:env.STRIPE_SECRET_KEY,
          STRIPE_LIVEMODE:env.STRIPE_LIVEMODE,
          STRIPE_TAX_ENABLED:env.STRIPE_TAX_ENABLED,
          STRIPE_MINIMUM_CHARGE_MINOR:env.STRIPE_MINIMUM_CHARGE_MINOR,
          // This flag is minted *inside* the independently authorized QA owner,
          // never by a public backend request or its D1 capability.
          COVE_LEGAL_CONSUMER_STAGE_ENABLED:"1",
          COVE_SSR_STAGING:"1",
          COVE_CANONICAL_LEGAL_WRITE_LOCK:"1",
          COVE_LEGAL_WRITER_PRIMARY_ID:env.COVE_RIGHTS_OWNER_PRIMARY_ID,
          COVE_RIGHTS_OWNER_SECRET:env.COVE_RIGHTS_OWNER_SECRET,
          // The shared pricing function independently rechecks the exact
          // grant/version. Resolve ONLY its read-only proofs at this same
          // owner, not another Durable Object or an unguarded D1 fallback.
          LEGAL_AUTHORITY:{getByName:(name:string)=>{
            if(name!=="cove-staged-legal-global-v1")throw Error("quote_owner_namespace_invalid");
            return {fetch:(request:Request)=>{
              const url=new URL(request.url);
              if(request.method!=="POST"||url.hostname!=="legal-authority.internal"||
                 url.search||!["/commercial/authorize-batch","/authorize-batch"].includes(url.pathname))
                return Promise.resolve(new Response(null,{status:404,headers:noStore}));
              return this.fetch(request);
            }};
          }},
        } as CoveEnv;
        const quote=await checkoutQuote(ownerEnv,{id:command.userId},command.request,async row=>{
          // Only this private owner writes canonical quotes after it has
          // recomputed prices, tax and available payment balances.
          const saved=await env.PRIMARY_DB.prepare(
            "INSERT INTO commerce_checkout_quotes(id,user_id,cart_id,cart_fingerprint,territory_code,currency,items_json,billing_address_json,subtotal_minor,promo_discount_minor,tax_minor,tax_inclusive_minor,gift_card_minor,store_credit_minor,total_minor,stripe_due_minor,promo_code_hash,gift_card_hash,stripe_tax_calculation_id,tax_breakdown_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
          ).bind(row.id,row.userId,row.cartId,row.cartFingerprint,row.territoryCode,
            row.currency,row.itemsJson,row.billingAddressJson,row.subtotalMinor,
            row.promoDiscountMinor,row.taxMinor,row.taxInclusiveMinor,row.giftCardMinor,
            row.storeCreditMinor,row.totalMinor,row.stripeDueMinor,row.promoCodeHash,
            row.giftCardHash,row.stripeTaxCalculationId,row.taxBreakdownJson,
            row.expiresAt,row.createdAt).run();
          if(Number((saved as {meta?:{changes?:number}}).meta?.changes||0)!==1)
            throw Error("private_checkout_quote_insert_unconfirmed");
        });
        // The quote, tax evidence and provider calculation were persisted
        // by the canonical owner. It cannot ACK a caller-supplied amount.
        const stored=await env.PRIMARY_DB.prepare(
          "SELECT id, user_id, currency,total_minor,stripe_due_minor FROM commerce_checkout_quotes WHERE id=? AND user_id=?"
        ).bind(quote.id,command.userId).first<{id:string;user_id:string;currency:string;
          total_minor:number;stripe_due_minor:number}>();
        if(!stored||stored.currency!==quote.currency||
           Number(stored.total_minor)!==quote.totalMinor||
           Number(stored.stripe_due_minor)!==quote.stripeDueMinor)
          throw Error("owner_checkout_quote_commit_unconfirmed");
        return Response.json({...quote,schema:"cove.owner-checkout-quote.v1",
          userId:command.userId,persisted:true},{headers:noStore});
      }
      if(route==="/commercial/checkout/materialize-draft"){
        // A *pre-payment* isolated QA building block, NOT a completed
        // checkout: no risk verdict, tender reservation, quote consumption,
        // Stripe intent or entitlement is created by this command.
        // Production owner enablement remains hard disabled by the QA lease.
        const command=checkoutDraftCommand.parse(raw),db=env.PRIMARY_DB;
        const old=await db.prepare(
          "SELECT * FROM commerce_orders WHERE user_id=? AND (idempotency_key=? OR quote_id=?) LIMIT 2"
        ).bind(command.userId,command.idempotencyKey,command.quoteId)
          .all<{id:string;quote_id:string;idempotency_key:string;currency:string;stripe_due_minor:number}>();
        if(old.results.length){
          const existing=old.results[0];
          // A second client idempotency key for the SAME canonical quote may
          // resume that already-created order; a key linked to another quote
          // is always rejected by this exact owner-and-quote check.
          if(old.results.length!==1||existing.quote_id!==command.quoteId)
            return new Response(null,{status:409,headers:noStore});
          if(readPaidOrderPermission(sql,{orderId:existing.id}).allowed!==true)
            return new Response(null,{status:409,headers:noStore});
          const lines=await db.prepare(
            "SELECT COUNT(*) n FROM commerce_order_items WHERE order_id=?"
          ).bind(existing.id).first<{n:number}>();
          if(!lines||Number(lines.n)<1||Number(lines.n)>25)
            return new Response(null,{status:409,headers:noStore});
          return Response.json({schema:"cove.owner-checkout-draft.v1",
            userId:command.userId,quoteId:command.quoteId,
            idempotencyKey:command.idempotencyKey,orderId:existing.id,
            currency:existing.currency,stripeDueMinor:Number(existing.stripe_due_minor),
            lineCount:Number(lines.n),created:false,riskAssessed:false,
            tenderReserved:false,quoteConsumed:false,paymentAuthorized:false},
            {headers:noStore});
        }
        const quote=await db.prepare(
          "SELECT * FROM commerce_checkout_quotes WHERE id=? AND user_id=?"
        ).bind(command.quoteId,command.userId).first<Record<string,unknown>>();
        if(!quote)return new Response(null,{status:409,headers:noStore});
        const plan=planOwnerCheckoutDraft(command,quote,new Date().toISOString(),
          ()=>crypto.randomUUID());
        const q=plan.quote,at=plan.at;
        const statements=[
          db.prepare(
            "INSERT INTO commerce_orders(id,user_id,quote_id,invoice_number,status,currency,territory_code,subtotal_minor,promo_discount_minor,tax_minor,tax_inclusive_minor,gift_card_minor,store_credit_minor,total_minor,stripe_due_minor,billing_address_json,stripe_tax_calculation_id,capture_method,idempotency_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
          ).bind(plan.orderId,command.userId,command.quoteId,plan.invoice,
            "pending_payment",q.currency,q.territory_code,q.subtotal_minor,
            q.promo_discount_minor,q.tax_minor,q.tax_inclusive_minor,
            q.gift_card_minor,q.store_credit_minor,q.total_minor,
            q.stripe_due_minor,q.billing_address_json,q.stripe_tax_calculation_id||null,
            command.captureMethod,command.idempotencyKey,at,at),
          ...plan.lines.map(line=>db.prepare(
            "INSERT INTO commerce_order_items(id,order_id,product_id,offer_id,title_snapshot,sku_snapshot,unit_amount_minor,discount_minor,tax_minor,total_minor,source_surface,source_request_id,pricing_decision_id,rights_decision_id,rights_grant_id,rights_snapshot_json,sales_channel,fulfillment_type,fulfillment_status,promotion_campaign_id,publisher_discount_funding_minor,fore_discount_funding_minor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'immediate','pending',?,?,?,?)"
          ).bind(line.id,plan.orderId,line.productId,line.offerId,line.title,
            line.sku,line.amountMinor,line.discountMinor,line.taxMinor,line.totalMinor,
            line.sourceSurface,line.sourceRequestId,line.pricingDecisionId,
            line.rightsDecisionId,line.rightsGrantId,line.rightsSnapshotJson,
            line.salesChannel,line.promotionCampaignId,line.publisherFunding,
            line.foreFunding,at))
        ];
        if(command.soundsStation&&stationBySlug(command.soundsStation)){
          statements.push(db.prepare(
            "INSERT OR IGNORE INTO commerce_sounds_purchase_attribution(order_id,station_slug,recording_id,captured_at) VALUES(?,?,?,?)"
          ).bind(plan.orderId,command.soundsStation,command.soundsRecording||null,at));
        }
        await db.batch(statements);
        const confirmed=await db.prepare(
          "SELECT COUNT(*) n FROM commerce_order_items WHERE order_id=?"
        ).bind(plan.orderId).first<{n:number}>();
        if(Number(confirmed?.n)!==plan.lines.length)
          throw Error("owner_checkout_draft_line_commit_unconfirmed");
        return Response.json({schema:"cove.owner-checkout-draft.v1",
          userId:command.userId,quoteId:command.quoteId,
          idempotencyKey:command.idempotencyKey,orderId:plan.orderId,
          currency:q.currency,stripeDueMinor:q.stripe_due_minor,
          lineCount:plan.lines.length,created:true,riskAssessed:false,
          tenderReserved:false,quoteConsumed:false,paymentAuthorized:false},
          {headers:noStore});
      }
      if(route==="/commercial/checkout/register-stripe-customer"){
        if(!raw||typeof raw!=="object"||Array.isArray(raw))
          throw Error("owner_stripe_customer_invalid");
        const c=raw as {userId?:unknown;customerId?:unknown};
        if(Object.keys(c).sort().join(",")!=="customerId,userId"||
          typeof c.userId!=="string"||!ownerUserIdPattern.test(c.userId)||
          typeof c.customerId!=="string"||!/^cus_[a-zA-Z0-9_-]{4,150}$/.test(c.customerId))
          throw Error("owner_stripe_customer_invalid");
        const live=env.STRIPE_LIVEMODE==="true",secret=env.STRIPE_SECRET_KEY||"";
        if(!(live?/^(sk|rk)_live_/:/^(sk|rk|rkcs)_test_/).test(secret))
          throw Error("owner_stripe_customer_verifier_unavailable");
        const reply=await fetch(
          "https://api.stripe.com/v1/customers/"+encodeURIComponent(c.customerId),
          {headers:{authorization:"Bearer "+secret},redirect:"manual",signal:AbortSignal.timeout(15_000)}
        );
        if(reply.status!==200)throw Error("owner_stripe_customer_provider_unavailable");
        const bytes=await reply.text();
        if(bytes.length>32768)throw Error("owner_stripe_customer_provider_receipt_oversize");
        let customer:{object?:unknown;id?:unknown;livemode?:unknown;deleted?:unknown;
          metadata?:{fore_user_id?:unknown};email?:unknown};
        try{customer=JSON.parse(bytes);}catch{throw Error("owner_stripe_customer_provider_receipt_invalid");}
        if(customer.object!=="customer"||customer.deleted===true||
          customer.id!==c.customerId||customer.livemode!==live||
          customer.metadata?.fore_user_id!==c.userId)
          throw Error("owner_stripe_customer_provider_identity_mismatch");
        const email=typeof customer.email==="string"?customer.email.trim().toLowerCase():"";
        if(email.length>254)throw Error("owner_stripe_customer_provider_email_invalid");
        const already=await env.PRIMARY_DB.prepare(
          "SELECT user_id FROM commerce_customers WHERE stripe_customer_id=?"
        ).bind(c.customerId).first<{user_id:string}>();
        if(already&&already.user_id!==c.userId)
          throw Error("owner_stripe_customer_already_assigned");
        const present=await env.PRIMARY_DB.prepare(
          "SELECT stripe_customer_id FROM commerce_customers WHERE user_id=?"
        ).bind(c.userId).first<{stripe_customer_id:string|null}>();
        if(present?.stripe_customer_id&&present.stripe_customer_id!==c.customerId)
          throw Error("owner_stripe_customer_identity_immutable");
        const at=new Date().toISOString();
        const changed=await env.PRIMARY_DB.prepare(
          "INSERT INTO commerce_customers(user_id,stripe_customer_id,email,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,updated_at=excluded.updated_at,stripe_customer_id=excluded.stripe_customer_id WHERE commerce_customers.stripe_customer_id IS NULL OR commerce_customers.stripe_customer_id=excluded.stripe_customer_id"
        ).bind(c.userId,c.customerId,email,at,at).run() as {meta?:{changes?:number}};
        const confirmed=await env.PRIMARY_DB.prepare(
          "SELECT stripe_customer_id FROM commerce_customers WHERE user_id=?"
        ).bind(c.userId).first<{stripe_customer_id:string|null}>();
        if(confirmed?.stripe_customer_id!==c.customerId)
          throw Error("owner_stripe_customer_binding_unconfirmed");
        return Response.json({schema:"cove.owner-stripe-customer.v1",
          userId:c.userId,customerId:c.customerId,bound:true,applied:!present&&changed.meta?.changes===1},
          {headers:noStore});
      }
      if(route==="/commercial/checkout/attach-payment-intent"){
        const receipt=await executeOwnerCheckoutPaymentBinding(env,raw,async input=>{
          const {command:c,order,at,paymentAttemptId,stripeStatus,paymentMethodTypes}=input;
          const db=env.PRIMARY_DB;
          const results=await db.batch([
            db.prepare(
              "UPDATE commerce_orders SET stripe_customer_id=?,stripe_payment_intent_id=?,updated_at=? WHERE id=? AND user_id=? AND quote_id=? AND status IN ('pending_payment','processing','authorized','payment_failed') AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id=?) AND (stripe_customer_id IS NULL OR stripe_customer_id=?)"
            ).bind(c.customerId,c.paymentIntentId,at,c.orderId,c.userId,order.quote_id,c.paymentIntentId,c.customerId),
            db.prepare(
              "INSERT INTO commerce_payment_attempts(id,order_id,provider,provider_payment_id,status,amount_minor,currency,provider_payload_json,created_at,updated_at) SELECT ?,o.id,'stripe',?,?,?,?,?,?,? FROM commerce_orders o WHERE o.id=? AND o.user_id=? AND o.stripe_payment_intent_id=? AND o.stripe_customer_id=? AND NOT EXISTS (SELECT 1 FROM commerce_payment_attempts pa WHERE pa.order_id=o.id AND pa.provider_payment_id=?)"
            ).bind(paymentAttemptId,c.paymentIntentId,stripeStatus,Number(order.stripe_due_minor),
              order.currency,JSON.stringify({payment_method_types:paymentMethodTypes,
                capture_method:order.capture_method}),at,at,
              c.orderId,c.userId,c.paymentIntentId,c.customerId,c.paymentIntentId)
          ]) as Array<{meta?:{changes?:number}}>;
          const bound=await db.prepare(
            "SELECT stripe_payment_intent_id,stripe_customer_id FROM commerce_orders WHERE id=? AND user_id=?"
          ).bind(c.orderId,c.userId).first<{stripe_payment_intent_id:string;stripe_customer_id:string}>();
          const attempt=await db.prepare(
            "SELECT id FROM commerce_payment_attempts WHERE order_id=? AND provider_payment_id=?"
          ).bind(c.orderId,c.paymentIntentId).first<{id:string}>();
          if(bound?.stripe_payment_intent_id!==c.paymentIntentId||
             bound.stripe_customer_id!==c.customerId||!attempt)
            throw Error("owner_checkout_payment_binding_unconfirmed");
          return {applied:results[1]?.meta?.changes===1};
        });
        return Response.json(receipt,{headers:noStore});
      }
      if(route==="/commercial/payment/update-state"){
        // Only exact signed-Stripe adapters on the private QA lease may call
        // this fixed state machine; the owner independently verifies the
        // canonical order/PI mapping. Paid/refunded/withdrawn orders are
        // never reset to pending, authorized or canceled by stale webhooks.
        if(!raw||typeof raw!=="object"||Array.isArray(raw))
          throw Error("invalid_owner_payment_state_command");
        const q=raw as Record<string,unknown>,
          validId=/^[a-zA-Z0-9_-]{8,160}$/;
        if(Object.keys(q).sort().join(",")!=="failureCode,orderId,paymentIntentId,state"||
           typeof q.orderId!=="string"||!validId.test(q.orderId)||
           typeof q.paymentIntentId!=="string"||!/^pi_[a-zA-Z0-9_-]{4,150}$/.test(q.paymentIntentId)||
           !["processing","authorized","payment_failed","canceled"].includes(String(q.state))||
           (q.failureCode!==null&&(typeof q.failureCode!=="string"||
              !/^[a-zA-Z0-9_]{0,100}$/.test(q.failureCode)))||
           (q.state!=="payment_failed"&&q.failureCode!==null))
          throw Error("invalid_owner_payment_state_command");
        const existing=await env.PRIMARY_DB.prepare(
          "SELECT id,status FROM commerce_orders WHERE id=? AND stripe_payment_intent_id=?"
        ).bind(q.orderId,q.paymentIntentId).first<{id:string;status:string}>();
        if(!existing||existing.id!==q.orderId)
          throw Error("owner_payment_intent_order_mismatch");
        const at=new Date().toISOString();
        let applied=false;
        if(q.state==="authorized"){
          const result=await env.PRIMARY_DB.prepare(
            "UPDATE commerce_orders SET status='authorized',authorized_at=COALESCE(authorized_at,?),updated_at=? WHERE id=? AND stripe_payment_intent_id=? AND status IN ('pending_payment','processing','authorized')"
          ).bind(at,at,q.orderId,q.paymentIntentId).run() as {meta?:{changes?:number}};
          applied=result.meta?.changes===1;
        }else if(q.state==="processing"){
          const result=await env.PRIMARY_DB.prepare(
            "UPDATE commerce_orders SET status='processing',updated_at=? WHERE id=? AND stripe_payment_intent_id=? AND status='pending_payment'"
          ).bind(at,q.orderId,q.paymentIntentId).run() as {meta?:{changes?:number}};
          applied=result.meta?.changes===1;
        }else if(q.state==="payment_failed"){
          const result=await env.PRIMARY_DB.prepare(
            "UPDATE commerce_orders SET status='payment_failed',failure_code=?,failure_message='Payment failed',updated_at=? WHERE id=? AND stripe_payment_intent_id=? AND status IN ('pending_payment','processing','authorized','payment_failed')"
          ).bind(q.failureCode,at,q.orderId,q.paymentIntentId).run() as {meta?:{changes?:number}};
          applied=result.meta?.changes===1;
        }else{
          // Cancellation and tender release must be one D1 batch. A retry
          // against an already canceled order repairs reserved tender but
          // can never release funds for a paid/refunded successor.
          const results=await env.PRIMARY_DB.batch([
            env.PRIMARY_DB.prepare(
              "UPDATE commerce_orders SET status='canceled',canceled_at=COALESCE(canceled_at,?),updated_at=? WHERE id=? AND stripe_payment_intent_id=? AND status IN ('pending_payment','processing','authorized','payment_failed')"
            ).bind(at,at,q.orderId,q.paymentIntentId),
            env.PRIMARY_DB.prepare(
              "UPDATE commerce_balance_reservations SET status='released',updated_at=? WHERE order_id=? AND status='reserved' AND EXISTS(SELECT 1 FROM commerce_orders WHERE id=? AND stripe_payment_intent_id=? AND status='canceled')"
            ).bind(at,q.orderId,q.orderId,q.paymentIntentId),
            env.PRIMARY_DB.prepare(
              "UPDATE commerce_promo_redemptions SET status='released',updated_at=? WHERE order_id=? AND status='reserved' AND EXISTS(SELECT 1 FROM commerce_orders WHERE id=? AND stripe_payment_intent_id=? AND status='canceled')"
            ).bind(at,q.orderId,q.orderId,q.paymentIntentId)
          ]) as Array<{meta?:{changes?:number}}>;
          applied=results[0]?.meta?.changes===1;
        }
        return Response.json({schema:"cove.owner-payment-state.v1",
          orderId:q.orderId,paymentIntentId:q.paymentIntentId,state:q.state,
          ownerRecorded:true,applied},{headers:noStore});
      }
      if(route==="/commercial/webhook/claim"){
        // Only a private, stage-leased owner sees this command. The public
        // caller must have already verified Stripe HMAC and livemode. The
        // owner leases the canonical event using a conditional SQL claim;
        // repeated event IDs with altered payload digests never pass.
        if(!raw||typeof raw!=="object"||Array.isArray(raw))
          throw Error("owner_webhook_claim_invalid");
        const q=raw as Record<string,unknown>;
        if(Object.keys(q).sort().join(",")!=="eventId,eventType,livemode,payloadSha256"||
          typeof q.eventId!=="string"||!/^evt_[a-zA-Z0-9_-]{4,150}$/.test(q.eventId)||
          typeof q.eventType!=="string"||!/^[a-z0-9_.]{3,120}$/.test(q.eventType)||
          typeof q.livemode!=="boolean"||
          typeof q.payloadSha256!=="string"||!/^[a-f0-9]{64}$/.test(q.payloadSha256))
          throw Error("owner_webhook_claim_invalid");
        const at=new Date().toISOString(),token=crypto.randomUUID(),
          lease=new Date(Date.now()+300_000).toISOString();
        const claimed=await env.PRIMARY_DB.prepare(
          "INSERT INTO commerce_webhook_events(provider_event_id,event_type,livemode,payload_sha256,status,received_at,processing_token,processing_lease_until) VALUES(?,?,?,?,'received',?,?,?) ON CONFLICT(provider_event_id) DO UPDATE SET status='received',error='',processing_token=excluded.processing_token,processing_lease_until=excluded.processing_lease_until WHERE commerce_webhook_events.payload_sha256=excluded.payload_sha256 AND commerce_webhook_events.event_type=excluded.event_type AND commerce_webhook_events.livemode=excluded.livemode AND commerce_webhook_events.status<>'processed' AND (commerce_webhook_events.status='failed' OR commerce_webhook_events.processing_lease_until<=?) RETURNING provider_event_id"
        ).bind(q.eventId,q.eventType,q.livemode?1:0,q.payloadSha256,at,token,lease,at)
          .first<{provider_event_id:string}>();
        if(!claimed){
          const existing=await env.PRIMARY_DB.prepare(
            "SELECT event_type,livemode,status,payload_sha256 FROM commerce_webhook_events WHERE provider_event_id=?"
          ).bind(q.eventId).first<{event_type:string;livemode:number;status:string;payload_sha256:string}>();
          if(!existing||existing.payload_sha256!==q.payloadSha256||
             existing.event_type!==q.eventType||Boolean(existing.livemode)!==q.livemode)
            throw Error("owner_webhook_event_identity_collision");
          if(existing.status!=="processed")throw Error("owner_webhook_lease_active");
          return Response.json({schema:"cove.owner-webhook-claim.v1",
            eventId:q.eventId,payloadSha256:q.payloadSha256,
            claimed:false,duplicate:true,token:null},{headers:noStore});
        }
        return Response.json({schema:"cove.owner-webhook-claim.v1",
          eventId:q.eventId,payloadSha256:q.payloadSha256,
          claimed:true,duplicate:false,token},{headers:noStore});
      }
      if(route==="/commercial/webhook/finish"){
        if(!raw||typeof raw!=="object"||Array.isArray(raw))
          throw Error("owner_webhook_finish_invalid");
        const q=raw as Record<string,unknown>;
        if(Object.keys(q).sort().join(",")!=="eventId,outcome,payloadSha256,token"||
          typeof q.eventId!=="string"||!/^evt_[a-zA-Z0-9_-]{4,150}$/.test(q.eventId)||
          typeof q.payloadSha256!=="string"||!/^[a-f0-9]{64}$/.test(q.payloadSha256)||
          typeof q.token!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(q.token)||
          (q.outcome!=="processed"&&q.outcome!=="failed"))
          throw Error("owner_webhook_finish_invalid");
        const at=new Date().toISOString();
        const changed=await env.PRIMARY_DB.prepare(
          "UPDATE commerce_webhook_events SET status=?,processed_at=?,error=CASE WHEN ?='failed' THEN 'webhook_processing_failed' ELSE '' END,processing_lease_until='' WHERE provider_event_id=? AND payload_sha256=? AND processing_token=? AND status='received'"
        ).bind(q.outcome,at,q.outcome,q.eventId,q.payloadSha256,q.token)
          .run() as {meta?:{changes?:number}};
        if(changed.meta?.changes!==1)throw Error("owner_webhook_finish_lease_lost");
        return Response.json({schema:"cove.owner-webhook-finish.v1",
          eventId:q.eventId,payloadSha256:q.payloadSha256,token:q.token,
          outcome:q.outcome,finished:true},{headers:noStore});
      }
      if(route==="/commercial/refund/reserve"){
        // This reservation is the ONLY allowed enrolled refund intent writer.
        // The owner computes tender splits; no caller can supply a SQL string.
        const receipt=await executeOwnerRefundReservation(env.PRIMARY_DB,raw,async row=>{
          const write=await env.PRIMARY_DB.prepare(
            "INSERT INTO commerce_refunds(id,order_id,amount_minor,stripe_amount_minor,gift_card_amount_minor,store_credit_amount_minor,currency,reason,status,idempotency_key,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,'pending',?,?,? FROM commerce_orders o WHERE o.id=? AND o.status IN ('paid','partially_refunded','disputed') AND ?<=o.total_minor-COALESCE((SELECT SUM(amount_minor) FROM commerce_refunds WHERE order_id=o.id AND status IN ('pending','succeeded')),0) AND ?<=o.stripe_due_minor-COALESCE((SELECT SUM(stripe_amount_minor) FROM commerce_refunds WHERE order_id=o.id AND status IN ('pending','succeeded')),0) AND ?<=o.gift_card_minor-COALESCE((SELECT SUM(gift_card_amount_minor) FROM commerce_refunds WHERE order_id=o.id AND status IN ('pending','succeeded')),0) AND ?<=o.store_credit_minor-COALESCE((SELECT SUM(store_credit_amount_minor) FROM commerce_refunds WHERE order_id=o.id AND status IN ('pending','succeeded')),0)"
          ).bind(row.refundId,row.orderId,row.amount,row.stripe,row.gift,row.store,
            row.currency,row.reason,row.idempotencyKey,row.at,row.at,row.orderId,
            row.amount,row.stripe,row.gift,row.store).run() as {meta?:{changes?:number}};
          return write;
        });
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/checkout/cancel-unpaid"){
        const receipt=await executeOwnerUnpaidCancellation(env,raw);
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/admin/monetary"){
        const receipt=await executeOwnerMonetaryAdmin(env,raw);
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/reconciliation/record"){
        const receipt=await recordOwnerReconciliationRun(env.PRIMARY_DB,raw);
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/dispute/sync-verified"){
        // Private legal owner independently fetches live Stripe evidence.
        // The signed webhook supplies only a dispute ID and event kind.
        const input=raw as {disputeId?:unknown;eventType?:unknown}|null;
        if(!input||Array.isArray(input)||
           Object.keys(input).sort().join(",")!=="disputeId,eventType"||
           typeof input.disputeId!=="string"||
           !/^dp_[A-Za-z0-9_-]{4,150}$/.test(input.disputeId)||
           !["charge.dispute.created","charge.dispute.updated",
             "charge.dispute.closed","charge.dispute.funds_withdrawn","charge.dispute.funds_reinstated"].includes(String(input.eventType)))
          throw Error("owner_dispute_command_invalid");
        const dispute=await verifyOwnerStripeDispute(env,input.disputeId);
        const db=env.PRIMARY_DB;
        const order=await db.prepare(
          "SELECT id,user_id,currency,stripe_due_minor,stripe_charge_id,status FROM commerce_orders WHERE stripe_charge_id=?"
        ).bind(dispute.chargeId).first<{id:string;user_id:string;currency:string;
          stripe_due_minor:number;stripe_charge_id:string;status:string}>();
        if(order&&(order.stripe_charge_id!==dispute.chargeId||
           order.currency!==dispute.currency||
           !Number.isSafeInteger(Number(order.stripe_due_minor))||
           Number(order.stripe_due_minor)<dispute.amountMinor||
           !["paid","partially_refunded","refunded","disputed","chargeback_lost"].includes(order.status)))
          throw Error("owner_dispute_original_order_mismatch");
        if(order){
          // Durable whole-order veto FIRST. No bank win auto-restores grants.
          const storage=this.ctx.storage as typeof this.ctx.storage&{
            transactionSync<T>(fn:()=>T):T
          };
          storage.transactionSync(()=>denyPaidOrder(sql,{
            orderId:order.id,operationId:"dispute:"+dispute.id
          }));
          if(readPaidOrderPermission(sql,{orderId:order.id}).allowed!==false)
            throw Error("owner_dispute_denial_uncommitted");
        }
        const at=new Date().toISOString(),lost=dispute.status==="lost",
          won=dispute.status==="won",closed=lost||won||dispute.status==="warning_closed";
        const statements:Parameters<CatalogDB["batch"]>[0]=[];
        // Explicit rollback assertion: a repeat ID cannot change original
        // order, charge, currency or disputed amount.
        statements.push(db.prepare(
          "SELECT CASE WHEN EXISTS(SELECT 1 FROM commerce_disputes WHERE provider_dispute_id=? AND (COALESCE(order_id,'')<>? OR charge_id<>? OR amount_minor<>? OR currency<>?)) THEN json_extract('immutable_dispute_scope_conflict','$.deny') ELSE 1 END ok"
        ).bind(dispute.id,order?.id||"",dispute.chargeId,dispute.amountMinor,dispute.currency));
        statements.push(db.prepare(
          "INSERT INTO commerce_disputes(provider_dispute_id,order_id,charge_id,amount_minor,currency,reason,status,evidence_due_at,created_at,updated_at,closed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(provider_dispute_id) DO UPDATE SET reason=excluded.reason,status=excluded.status,evidence_due_at=excluded.evidence_due_at,updated_at=excluded.updated_at,closed_at=COALESCE(commerce_disputes.closed_at,excluded.closed_at)"
        ).bind(dispute.id,order?.id||null,dispute.chargeId,dispute.amountMinor,
          dispute.currency,dispute.reason,dispute.status,dispute.evidenceDueAt,
          at,at,closed?at:null));
        if(order){
          statements.push(db.prepare(lost?
            "UPDATE commerce_orders SET status='chargeback_lost',updated_at=? WHERE id=? AND stripe_charge_id=? AND status IN ('paid','partially_refunded','refunded','disputed','chargeback_lost')":
            "UPDATE commerce_orders SET status='disputed',updated_at=? WHERE id=? AND stripe_charge_id=? AND status IN ('paid','partially_refunded','refunded','disputed')"
          ).bind(at,order.id,dispute.chargeId));
          statements.push(db.prepare(
            "UPDATE entitlements SET status='revoked' WHERE user_id=? AND entitlement_type='purchase' AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?) AND status='active'"
          ).bind(order.user_id,order.id));
          statements.push(db.prepare(
            "UPDATE audio_offline_licenses SET status='revoked',revoked_at=COALESCE(revoked_at,?),revocation_reason='order_disputed' WHERE status='active' AND entitlement_id IN (SELECT id FROM entitlements WHERE user_id=? AND entitlement_type='purchase' AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?))"
          ).bind(at,order.user_id,order.id));
          statements.push(db.prepare(
            "UPDATE commercial_delivery_grants SET status='revoked' WHERE status='active' AND user_id=? AND entitlement_id IN (SELECT id FROM entitlements WHERE user_id=? AND entitlement_type='purchase' AND order_item_id IN (SELECT id FROM commerce_order_items WHERE order_id=?))"
          ).bind(order.user_id,order.user_id,order.id));
          const postings:Array<[string,string,number]>=[
            ["dispute_open","dispute_receivable",dispute.amountMinor],
            ["dispute_open","stripe_receivable",-dispute.amountMinor]
          ];
          if(lost)postings.push(["dispute_lost","chargeback_loss",dispute.amountMinor],
            ["dispute_lost","dispute_receivable",-dispute.amountMinor]);
          if(won)postings.push(["dispute_won","stripe_receivable",dispute.amountMinor],
            ["dispute_won","dispute_receivable",-dispute.amountMinor]);
          for(const [type,account,amount] of postings){
            const marker="led_dispute:"+dispute.id+":"+type+":"+account;
            statements.push(db.prepare(
              "INSERT INTO commerce_ledger_entries(id,order_id,refund_id,user_id,entry_type,account_code,amount_minor,currency,external_reference,metadata_json,created_at) SELECT ?,?,NULL,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM commerce_ledger_entries WHERE id=?)"
            ).bind(marker,order.id,order.user_id,type,account,amount,dispute.currency,
              dispute.id,JSON.stringify({disputeId:dispute.id}),at,marker));
          }
        }
        await db.batch(statements);
        const recorded=await db.prepare(
          "SELECT provider_dispute_id,order_id,charge_id,amount_minor,currency,status FROM commerce_disputes WHERE provider_dispute_id=?"
        ).bind(dispute.id).first<{provider_dispute_id:string;order_id:string|null;
          charge_id:string;amount_minor:number;currency:string;status:string}>();
        if(!recorded||recorded.provider_dispute_id!==dispute.id||
           (recorded.order_id||"")!==(order?.id||"")||
           recorded.charge_id!==dispute.chargeId||
           recorded.amount_minor!==dispute.amountMinor||
           recorded.currency!==dispute.currency||
           recorded.status!==dispute.status)
          throw Error("owner_dispute_canonical_commit_unconfirmed");
        if(order){
          const expected:Array<[string,string,number]>=[
            ["dispute_open","dispute_receivable",dispute.amountMinor],
            ["dispute_open","stripe_receivable",-dispute.amountMinor]
          ];
          if(lost)expected.push(["dispute_lost","chargeback_loss",dispute.amountMinor],
            ["dispute_lost","dispute_receivable",-dispute.amountMinor]);
          if(won)expected.push(["dispute_won","stripe_receivable",dispute.amountMinor],
            ["dispute_won","dispute_receivable",-dispute.amountMinor]);
          for(const [type,account,amount] of expected){
            const marker="led_dispute:"+dispute.id+":"+type+":"+account;
            const entry=await db.prepare(
              "SELECT order_id,entry_type,account_code,amount_minor,currency,external_reference FROM commerce_ledger_entries WHERE id=?"
            ).bind(marker).first<{order_id:string;entry_type:string;account_code:string;
              amount_minor:number;currency:string;external_reference:string}>();
            if(!entry||entry.order_id!==order.id||entry.entry_type!==type||
               entry.account_code!==account||entry.amount_minor!==amount||
               entry.currency!==dispute.currency||entry.external_reference!==dispute.id)
              throw Error("owner_dispute_ledger_unreconciled");
          }
          if(lost)await reverseRoyaltiesForChargeback(db,order.id,dispute.id);
          if(readPaidOrderPermission(sql,{orderId:order.id}).allowed!==false)
            throw Error("owner_dispute_denial_lost");
        }
        return Response.json({schema:"cove.owner-dispute-sync.v1",
          disputeId:dispute.id,synced:true,linked:!!order,ownerDenied:!!order,
          accountingReconciled:true},{status:200,headers:noStore});
      }
      if(route==="/commercial/refund/record-provider"){
        // Synthetic QA owner lease + private DO bearer are enforced above.
        // Production must separately certify provider evidence provenance.
        if(!raw||typeof raw!=="object"||Array.isArray(raw))
          throw Error("invalid_refund_provider_command");
        const q=raw as Record<string,unknown>;
        const validId=/^[a-zA-Z0-9_-]{8,160}$/;
        const provider=/^re_[a-zA-Z0-9_-]{4,200}$/;
        const payment=/^pi_[a-zA-Z0-9_-]{4,200}$/;
        const accepted=new Set(["pending","requires_action","succeeded","failed","canceled"]);
        if(Object.keys(q).sort().join(",")!==
             "amountMinor,currency,orderId,paymentIntentId,providerRefundId,refundId,status"||
           typeof q.orderId!=="string"||!validId.test(q.orderId)||
           typeof q.refundId!=="string"||!validId.test(q.refundId)||
           typeof q.providerRefundId!=="string"||!provider.test(q.providerRefundId)||
           typeof q.paymentIntentId!=="string"||!payment.test(q.paymentIntentId)||
           typeof q.currency!=="string"||!/^[A-Z]{3}$/.test(q.currency)||
           typeof q.status!=="string"||!accepted.has(q.status)||
           !Number.isSafeInteger(q.amountMinor)||Number(q.amountMinor)<=0||
           Number(q.amountMinor)>1_000_000_000_000)
          throw Error("invalid_refund_provider_command");
        const refund=await env.PRIMARY_DB.prepare(
          "SELECT id,order_id,provider_refund_id,stripe_amount_minor,currency,status,succeeded_at FROM commerce_refunds WHERE id=?"
        ).bind(q.refundId).first<{id:string;order_id:string;provider_refund_id:string|null;
          stripe_amount_minor:number;currency:string;status:string;succeeded_at:string|null}>();
        const order=await env.PRIMARY_DB.prepare(
          "SELECT id,stripe_payment_intent_id,currency FROM commerce_orders WHERE id=?"
        ).bind(q.orderId).first<{id:string;stripe_payment_intent_id:string|null;currency:string}>();
        if(!refund||refund.id!==q.refundId||refund.order_id!==q.orderId||
           !order||order.id!==q.orderId||
           order.stripe_payment_intent_id!==q.paymentIntentId||
           order.currency!==q.currency||refund.currency!==q.currency||
           Number(refund.stripe_amount_minor)!==q.amountMinor||
           (refund.provider_refund_id&&refund.provider_refund_id!==q.providerRefundId))
          throw Error("owner_refund_provider_scope_mismatch");
        if(readPaidOrderPermission(sql,{orderId:q.orderId}).allowed!==false)
          throw Error("owner_refund_denial_required");
        // The private owner independently GETs Stripe's current refund
        // using its own credential. An adapter may not forge financial proof.
        const providerStatus=await independentlyVerifyOwnerStripeRefund(env,{
          orderId:q.orderId as string,refundId:q.refundId as string,
          providerRefundId:q.providerRefundId as string,
          paymentIntentId:q.paymentIntentId as string,
          amountMinor:q.amountMinor as number,currency:q.currency as string,
          status:q.status as string
        });
        if((refund.succeeded_at||refund.status==="succeeded")&&
           providerStatus!=="succeeded")
          throw Error("owner_refund_provider_regressed_after_success");
        // A late pending webhook cannot downgrade a Stripe-verified success.
        const state=refund.succeeded_at||refund.status==="succeeded"?
          "succeeded":providerStatus;
        if(refund.provider_refund_id!==q.providerRefundId||refund.status!==state){
          const write=await env.PRIMARY_DB.prepare(
            "UPDATE commerce_refunds SET provider_refund_id=?,status=CASE WHEN succeeded_at IS NOT NULL OR status='succeeded' THEN 'succeeded' ELSE ? END,updated_at=? WHERE id=? AND order_id=? AND (provider_refund_id IS NULL OR provider_refund_id=?)"
          ).bind(q.providerRefundId,state,new Date().toISOString(),
            q.refundId,q.orderId,q.providerRefundId).run() as {meta?:{changes?:number}};
          if((write.meta?.changes??0)===0)
            throw Error("owner_refund_provider_write_conflict");
        }
        const confirmed=await env.PRIMARY_DB.prepare(
          "SELECT id,order_id,provider_refund_id,status FROM commerce_refunds WHERE id=?"
        ).bind(q.refundId).first<{
          id:string;order_id:string;provider_refund_id:string|null;status:string}>();
        if(!confirmed||confirmed.id!==q.refundId||
           confirmed.order_id!==q.orderId||
           confirmed.provider_refund_id!==q.providerRefundId||
           confirmed.status!==state)
          throw Error("owner_refund_provider_confirmation_failed");
        return Response.json({schema:"cove.owner-refund-provider.v1",
          orderId:q.orderId,refundId:q.refundId,
          providerRefundId:q.providerRefundId,status:confirmed.status,
          ownerDenied:true,providerRecorded:true},
          {status:200,headers:noStore});
      }
      if(route==="/commercial/refund/post-accounting"){
        // Canonical finance posting is never delegated to caller-supplied SQL.
        // Only a persisted Stripe-success (or internal tender) refund under
        // the already durable whole-order owner veto can post. No rollback of
        // the owner denial occurs when D1 fails or a retry is interrupted.
        const receipt=await executeOwnerRefundAccounting(env.PRIMARY_DB,sql,raw,postRefundAccountingPrivate);
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/entitlement/deny-batch"){
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>
          denyPaidEntitlementsBatch(sql,raw)
        );
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/entitlement/deny-next"){
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const verdict=storage.transactionSync(()=>denyPaidEntitlement(sql,raw));
        return Response.json(verdict,{status:verdict.applied?200:409,headers:noStore});
      }
      if(route==="/commercial/entitlement/authorize"){
        const row=readPaidAccess(sql,raw);
        return Response.json({schema:"cove.paid-access.v1",allowed:!!row,proof:row},
          {headers:noStore});
      }
      if(route==="/commercial/entitlement/publish-order-verified"){
        // No caller-supplied entitlement list is trusted. The strong owner
        // discovers ALL canonical lines for this exact paid order and
        // verifies their immutable purchase scopes against its own legal
        // grants. One DO transaction then publishes the entire cart or none.
        const q=raw as {orderId?:unknown;userId?:unknown;
          territory?:unknown;channel?:unknown}|null;
        if(!q||typeof q.orderId!=="string"||
           !/^[a-zA-Z0-9_-]{8,160}$/.test(q.orderId)||
           typeof q.userId!=="string"||
           !ownerUserIdPattern.test(q.userId)||
           typeof q.territory!=="string"||!/^[A-Z]{2}$/.test(q.territory)||
           q.channel!=="retail")
          return new Response(null,{status:400,headers:noStore});
        const order=await env.PRIMARY_DB.prepare(
          "SELECT id,user_id,territory_code,status FROM commerce_orders WHERE id=? AND user_id=?"
        ).bind(q.orderId,q.userId).first<{
          id:string;user_id:string;territory_code:string;status:string
        }>();
        if(!order||order.status!=="paid"||order.territory_code!==q.territory)
          return new Response(null,{status:409,headers:noStore});
        const items=(await env.PRIMARY_DB.prepare(
          `SELECT oi.id,oi.product_id,oi.sales_channel,oi.preorder_id,
                  oi.entitlement_status,oi.rights_grant_id,oi.rights_snapshot_json,
                  e.id entitlement_id,e.status entitlement_state,e.source entitlement_source,
                  e.starts_at entitlement_starts_at,e.ends_at entitlement_ends_at
             FROM commerce_order_items oi LEFT JOIN entitlements e
               ON e.order_item_id=oi.id AND e.user_id=? AND
                  e.product_id=oi.product_id AND e.entitlement_type='purchase'
            WHERE oi.order_id=? ORDER BY oi.id LIMIT 26`
        ).bind(q.userId,q.orderId).all<{
          id:string;product_id:string;sales_channel:string;
          preorder_id:string|null;entitlement_status:string;
          rights_grant_id:string|null;rights_snapshot_json:string|null;
          entitlement_id:string|null;entitlement_state:string|null;
          entitlement_source:string|null;entitlement_starts_at:string|null;
          entitlement_ends_at:string|null;
        }>()).results;
        if(!items.length||items.length>25||
           new Set(items.map(x=>x.product_id)).size!==items.length)
          return new Response(null,{status:409,headers:noStore});
        // Preorders never mint a downloadable entitlement in this path.
        const delivered=items.filter(x=>!x.preorder_id);
        if(!delivered.length)
          return new Response(null,{status:409,headers:noStore});
        if(delivered.some(x=>x.entitlement_status!=="granted"||
           x.entitlement_state!=="active"||x.entitlement_source!=="commerce"||
           x.sales_channel!=="retail"||!x.entitlement_id))
          return new Response(null,{status:409,headers:noStore});
        // Read-only canonical buyer risk gate. Each denied/held line
        // invalidates the full cart, not just an individual ebook.
        const hold=await env.PRIMARY_DB.prepare(
          "SELECT 1 ok FROM risk_holds WHERE domain='buyer' AND subject_type='order' AND subject_id=? AND status='active' AND hold_scope IN ('checkout','entitlement') LIMIT 1"
        ).bind(q.orderId).first<{ok:number}>();
        if(hold)return new Response(null,{status:409,headers:noStore});
        const lines:VerifiedPaidOrderLine[]=[];
        const now=Date.now();
        for(const item of delivered){
          // A multi-book cart obeys the same time window as a single
          // purchase. Invalid canonical timestamps fail closed rather than
          // issuing a fresh five-minute owner lease for an expired line.
          const starts=item.entitlement_starts_at===null?null:
            Date.parse(item.entitlement_starts_at);
          const ends=item.entitlement_ends_at===null?null:
            Date.parse(item.entitlement_ends_at);
          if((starts!==null&&(!Number.isFinite(starts)||starts>now))||
             (ends!==null&&(!Number.isFinite(ends)||ends<=now)))
            return new Response(null,{status:409,headers:noStore});
          const rows=readCommercialProofs(sql,[item.product_id],
            q.territory,"retail");
          if(rows.length!==1)return new Response(null,{status:409,headers:noStore});
          const rights=rows[0]!;
          let purchased:unknown;
          try{purchased=JSON.parse(item.rights_snapshot_json||"null");}
          catch{return new Response(null,{status:409,headers:noStore});}
          const acquired=purchased as {
            grantId?:unknown;editionId?:unknown;territory?:unknown;
            salesChannel?:unknown;contractId?:unknown;contractVersionId?:unknown
          }|null;
          if(!acquired||acquired.grantId!==item.rights_grant_id||
             acquired.grantId!==rights.grant_id||
             acquired.editionId!==rights.edition_id||
             acquired.contractId!==rights.contract_id||
             acquired.contractVersionId!==rights.contract_version_id||
             acquired.territory!==q.territory||acquired.salesChannel!=="retail")
            return new Response(null,{status:409,headers:noStore});
          const expiry=Math.min(now+5*60_000,Date.parse(rights.valid_until),
            ends??Number.POSITIVE_INFINITY);
          if(!Number.isFinite(expiry)||expiry<=now)
            return new Response(null,{status:409,headers:noStore});
          const scope={
            entitlementId:item.entitlement_id!,userId:q.userId,
            productId:item.product_id
          };
          lines.push({...scope,territory:q.territory,channel:"retail",
            orderId:q.orderId,productEpoch:rights.epoch,
            validUntil:new Date(expiry).toISOString(),
            expectedEpoch:captureEntitlementEpoch(sql,scope)});
        }
        const storage=this.ctx.storage as typeof this.ctx.storage&{
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>
          publishVerifiedPaidOrderAtomic(sql,lines,Date.now())
        );
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/entitlement/publish-verified"){
        const scope=validatePaidEntitlementScope(raw);
        const input=raw as {territory?:unknown;channel?:unknown};
        if(typeof input.territory!=="string" ||
           !/^[A-Z]{2}$/.test(input.territory)||
           !["retail","subscription","library"].includes(String(input.channel)))
          return new Response(null,{status:400,headers:noStore});
        // Product permission must already be published. Entitlement alone
        // NEVER overrides a global paid-contract withdrawal.
        const rights=readCommercialProofs(sql,[scope.productId],
          input.territory,input.channel as CommercialChannel);
        if(rights.length!==1)return new Response(null,{status:409,headers:noStore});
        const expected=captureEntitlementEpoch(sql,scope);
        const ent=await env.PRIMARY_DB.prepare(
          "SELECT id,user_id,product_id,status,entitlement_type,source,starts_at,ends_at,order_item_id FROM entitlements WHERE id=? AND user_id=? AND product_id=?"
        ).bind(scope.entitlementId,scope.userId,scope.productId)
          .first<{id:string;user_id:string;product_id:string;status:string;
            entitlement_type:string;source:string;starts_at:string|null;
            ends_at:string|null;order_item_id:string|null}>();
        if(!ent||ent.status!=="active"||ent.entitlement_type!=="purchase"||
           ent.source!=="commerce"||!ent.order_item_id)
          return new Response(null,{status:409,headers:noStore});
        const now=Date.now();
        const starts=ent.starts_at===null?null:Date.parse(ent.starts_at);
        const ends=ent.ends_at===null?null:Date.parse(ent.ends_at);
        if((starts!==null&&(!Number.isFinite(starts)||starts>now))||
           (ends!==null&&(!Number.isFinite(ends)||ends<=now)))
          return new Response(null,{status:409,headers:noStore});
        const order=await env.PRIMARY_DB.prepare(
          "SELECT co.id order_id,co.territory_code,coi.sales_channel,coi.preorder_id,coi.entitlement_status,co.status order_status,coi.rights_grant_id,coi.rights_snapshot_json FROM commerce_order_items coi JOIN commerce_orders co ON co.id=coi.order_id WHERE coi.id=? AND coi.product_id=? AND co.user_id=?"
        ).bind(ent.order_item_id,scope.productId,scope.userId)
          .first<{order_id:string;territory_code:string;sales_channel:string;preorder_id:string|null;
          entitlement_status:string;order_status:string;
          rights_grant_id:string|null;rights_snapshot_json:string|null}>();
        if(!order||order.entitlement_status!=="granted"||
           order.order_status!=="paid" ||order.preorder_id!==null||
           order.territory_code!==input.territory||
           order.sales_channel!==input.channel||
           order.rights_grant_id!==rights[0].grant_id)
          return new Response(null,{status:409,headers:noStore});
        // This compatibility endpoint may only publish a genuinely
        // single-delivery order. Otherwise a caller could expose the first
        // valid line of a cart whose second line fails atomic certification.
        // Preorders are financial reservations and do not deliver here.
        const inventory=await env.PRIMARY_DB.prepare(
          "SELECT COUNT(*) delivery_count FROM commerce_order_items WHERE order_id=? AND preorder_id IS NULL"
        ).bind(order.order_id).first<{delivery_count:number}>();
        if(!inventory||inventory.delivery_count!==1)
          return new Response(null,{status:409,headers:noStore});
        let purchased:unknown=null;
        try{purchased=JSON.parse(order.rights_snapshot_json||"");}
        catch{return new Response(null,{status:409,headers:noStore});}
        // The paid order's original acquisition identity must match ALL
        // dimensions of the fresh legal proof, not only a contract version.
        // An unrelated grant, edition, contract or market cannot launder
        // a settled buyer entitlement into a new legal scope.
        const acquired=purchased as {
          grantId?:unknown;editionId?:unknown;territory?:unknown;
          salesChannel?:unknown;contractId?:unknown;contractVersionId?:unknown
        }|null;
        if(!acquired ||
           acquired.grantId!==rights[0].grant_id ||
           acquired.editionId!==rights[0].edition_id ||
           acquired.territory!==input.territory ||
           acquired.salesChannel!==input.channel ||
           acquired.contractId!==rights[0].contract_id ||
           acquired.contractVersionId!==rights[0].contract_version_id)
          return new Response(null,{status:409,headers:noStore});
        const hold=await env.PRIMARY_DB.prepare(
          "SELECT 1 ok FROM risk_holds rh JOIN commerce_order_items oi ON oi.order_id=rh.subject_id WHERE rh.domain='buyer' AND rh.subject_type='order' AND rh.status='active' AND rh.hold_scope IN ('checkout','entitlement') AND oi.id=? LIMIT 1"
        ).bind(ent.order_item_id).first<{ok:number}>();
        if(hold)return new Response(null,{status:409,headers:noStore});
        const expiry=Math.min(Date.now()+5*60000,
          ends??Number.POSITIVE_INFINITY,
          Date.parse(rights[0].valid_until));
        if(!Number.isFinite(expiry)||expiry<=Date.now())
          return new Response(null,{status:409,headers:noStore});
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>{
          if(marketIsWithdrawn(sql,input.territory))
            throw Error("market_withdrawn_during_paid_entitlement_verification");
          return publishFreshEntitlement(sql,{...scope,
            // The owner core must receive the exact acquisition market.
            // Omitting either field rejects all positive buyer publication.
            territory:input.territory,channel:input.channel as CommercialChannel,
            orderId:order.order_id,productEpoch:rights[0].epoch,
            validUntil:new Date(expiry).toISOString()
          },expected);
        });
        return Response.json(receipt,{status:receipt.applied?200:409,headers:noStore});
      }
      if(route==="/commercial/subject/deny-next"){
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>denyCommercialSubject(sql,raw));
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/deny-batch"){
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>
          denyCommercialProductsBatch(sql,raw)
        );
        return Response.json(receipt,{status:200,headers:noStore});
      }
      if(route==="/commercial/deny-next"){
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const verdict=storage.transactionSync(()=>
          denyCommercialProduct(sql,raw)
        );
        return Response.json(verdict,{status:verdict.applied?200:409,headers:noStore});
      }
      // Mixed free and contract-backed paid shelf. The entire authorization
      // happens under one strongly consistent SQLite owner, never primary D1.
      // Missing/unpublished rows are absent, not inferred from KV/R2.
      // QA lease only, never exposed by the disabled production legal owner.
      // Source-controlled native primary D1 SQL, followed by owner fences.
      // No arbitrary SQL, cache, or competing native D1 reader binding.
      if(route==="/qa/transport-owner-ping"){
        // No native D1 query, entitlement lookup or external call. Still
        // traverses the same private service binding and owner DO creation
        // behind the expiring QA lease and independent owner bearer key.
        const routeStarted=performance.now();
        if(!raw||typeof raw!=="object"||Array.isArray(raw)||
           Object.keys(raw).length!==0)
          return new Response(null,{status:400,headers:noStore});
        const elapsed=Math.max(0,performance.now()-routeStarted);
        const headers=new Headers(noStore);
        if(Number.isFinite(elapsed)&&elapsed<=12000)
          headers.set("x-cove-qa-owner-route-ms",elapsed.toFixed(2));
        return Response.json({schema:"cove.qa.transport-owner-ping.v1"},{headers});
      }
      if(route==="/qa/native-first-paint"){
        // Only a short-lived QA lease can reach this private branch. Report
        // bounded enum diagnostics so Worker exceptions remain non-sensitive.
        let qaPhase="start";
        try {
        // QA-only numeric phase timings: no identifiers, SQL text, secrets,
        // query parameters or user data. This does not run in disabled prod.
        const qaStarted=performance.now();
        let qaMarketMs:number|undefined,qaSelectMs:number|undefined,
          qaProviderSqlMs:number|undefined;
        const safeMs=(ms:number|undefined)=>
          typeof ms==="number"&&Number.isFinite(ms)&&ms>=0&&ms<=12000
            ?Math.round(ms*100)/100:null;
        const evidence=await readOwnerNativeFirstPaintQa(raw,{
          readPrimary:async (ids,territory,currency)=>{
            // Both legal prerequisites execute in one fresh primary
            // statement. No replica fallback or cached market receipt.
            qaPhase="primary-statement";
            const measurements:FirstPaintD1QueryMetrics={};
            const started=performance.now();
            const result=await readNativePrimaryMarketQa(
              env.PRIMARY_DB as CatalogDB,ids,territory,currency,measurements
            );
            // These fields intentionally describe the SAME shared wall time.
            // Never add them as if two independent D1 requests occurred.
            qaMarketMs=qaSelectMs=performance.now()-started;
            qaProviderSqlMs=measurements.sqlDurationMs;
            return result;
          },
          readOwner:(ids,territory,currency)=>{
            qaPhase="owner";
            const free=ids.filter(id=>id.startsWith("prd_gutenberg_"));
            const paid=ids.filter(id=>!id.startsWith("prd_gutenberg_"));
            return [
              ...readAuthorizedPresentations(sql,free,territory,currency),
              ...readCommercialStorefront(sql,paid,territory,currency)
            ];
          },
          marketWithdrawn:territory=>marketIsWithdrawn(sql,territory)
        });
        return Response.json({...evidence,diagnostics:{
          marketReadMs:safeMs(qaMarketMs),
          canonicalSelectMs:safeMs(qaSelectMs),
          providerSqlMs:safeMs(qaProviderSqlMs),
          ownerTotalMs:safeMs(performance.now()-qaStarted)
        }},{headers:noStore});
        } catch(error) {
          // Never expose a provider error, SQL text, identity or raw message.
          const known=new Set([
            "native_qa_primary_unverified",
            "native_qa_owner_primary_disagree",
            "native_qa_market_withdrawn",
            "native_qa_invalid_offer",
            "native_qa_malformed_authority_row",
            "native_qa_duplicate_primary",
            "native_qa_duplicate_owner",
            "qa_native_primary_session_unavailable"
          ]);
          const reason=error instanceof Error&&known.has(error.message)
            ?error.message:"internal";
          const headers=new Headers(noStore);
          headers.set("x-cove-qa-native-failure",reason);
          headers.set("x-cove-qa-native-phase",qaPhase);
          return new Response(null,{status:503,headers});
        }
      }
      if(route==="/storefront/authorize-batch"){
        const input=raw as {ids?:unknown;territory?:unknown;currency?:unknown};
        if(!input||!Array.isArray(input.ids)||input.ids.length>128||
           new Set(input.ids).size!==input.ids.length||
           input.ids.some(id=>typeof id!=="string"||
             !/^prd_[a-zA-Z0-9_-]{3,120}$/.test(id))||
           typeof input.territory!=="string"||!/^[A-Z]{2}$/.test(input.territory)||
           typeof input.currency!=="string"||!/^[A-Z]{3}$/.test(input.currency))
          return new Response(null,{status:400,headers:noStore});
        const free=input.ids.filter((id):id is string=>
          typeof id==="string"&&id.startsWith("prd_gutenberg_"));
        const paid=input.ids.filter((id):id is string=>
          typeof id==="string"&&!id.startsWith("prd_gutenberg_"));
        const rows=[
          ...readAuthorizedPresentations(sql,free,input.territory,input.currency),
          ...readCommercialStorefront(sql,paid,input.territory,input.currency)
        ];
        const position=new Map(input.ids.map((id,i)=>[id,i]));
        rows.sort((a,b)=>(position.get(a.product_id)??129)-(position.get(b.product_id)??129));
        return Response.json({schema:"cove.storefront-owner.v1",rows:rows.slice(0,25)},
          {headers:noStore});
      }
      if(route==="/storefront/publish-commercial"){
        const input=raw as {productId?:unknown;territory?:unknown;currency?:unknown};
        if(!input||typeof input.productId!=="string"||
           !commercialProductId.test(input.productId)||
           input.productId.startsWith("prd_gutenberg_")||
           typeof input.territory!=="string"||!/^[A-Z]{2}$/.test(input.territory)||
           typeof input.currency!=="string"||!/^[A-Z]{3}$/.test(input.currency))
          return new Response(null,{status:400,headers:noStore});
        const rights=readCommercialProofs(sql,[input.productId],
          input.territory,"retail");
        if(rights.length!==1)return new Response(null,{status:409,headers:noStore});
        const row=(await authorizeStorefrontPresentationIds(
          env.PRIMARY_DB,[input.productId],input.territory,input.currency
        ))[0];
        if(!row||row.product_id!==input.productId||
           row.edition_id!==rights[0].edition_id||
           !row.offer_json)
          return new Response(null,{status:409,headers:noStore});
        const now=Date.now();
        const expires=Math.min(now+5*60_000,Date.parse(rights[0].valid_until));
        const storage=this.ctx.storage as typeof this.ctx.storage&{
          transactionSync<T>(fn:()=>T):T;
        };
        const receipt=storage.transactionSync(()=>{
          if(marketIsWithdrawn(sql,input.territory))
            throw Error("market_withdrawn_during_offer_verification");
          return publishCommercialStorefront(sql,{
            product_id:row.product_id,edition_id:row.edition_id,
            product_public_id:row.product_public_id,
            edition_public_id:row.edition_public_id,
            territory:input.territory as string,currency:input.currency as string,
            rights_epoch:rights[0].epoch,
            grant_id:rights[0].grant_id,contract_id:rights[0].contract_id!,
            contract_version_id:rights[0].contract_version_id!,
            offer_json:row.offer_json!,
            valid_until:new Date(expires).toISOString()
          });
        });
        return Response.json(receipt,{headers:noStore});
      }
      if(route==="/commercial/authorize-batch"){
        const input=raw as {ids?:unknown;territory?:unknown;channel?:unknown};
        if(!input||!Array.isArray(input.ids)||
           typeof input.territory!=="string"||typeof input.channel!=="string")
          return new Response(null,{status:400,headers:noStore});
        const rows=readCommercialProofs(
          sql,input.ids,input.territory,input.channel as CommercialChannel
        );
        return Response.json({schema:"cove.commercial-legal.v1",rows},
          {headers:noStore});
      }
      if(route==="/commercial/publish-verified"){
        const input=raw as {productId?:unknown;territory?:unknown;channel?:unknown};
        if(!input||typeof input.productId!=="string"||
           !commercialProductId.test(input.productId) ||
           input.productId.startsWith("prd_gutenberg_")||
           typeof input.territory!=="string"||
           !/^[A-Z]{2}$/.test(input.territory)||
           !["retail","subscription","library"].includes(String(input.channel)))
          return new Response(null,{status:400,headers:noStore});
        if(sql.exec("SELECT 1 pending FROM cove_publication_commands WHERE product_id=? AND state='pending' LIMIT 1",
          input.productId).toArray().length)
          return new Response(null,{status:409,headers:noStore});
        const startEpoch=captureCommercialEpoch(sql,input);
        const product=await env.PRIMARY_DB.prepare(
          "SELECT id,source_name,edition_id FROM products WHERE id=?"
        ).bind(input.productId).first<{
          id:string;source_name:string;edition_id:string
        }>();
        if(!product || ["gutenberg","upload"].includes(product.source_name))
          return new Response(null,{status:409,headers:noStore});
        // The canonical evaluator checks territorial grant priority, contract
        // version scope, license language, DRM, channel and current status.
        // Persist=false: owner publication does NOT add primary D1 writes.
        const evaluatedAtMs=Date.now();
        const decision=await resolveProductRights(
          env.PRIMARY_DB,input.productId,input.territory,{
            salesChannel:input.channel as CommercialChannel,persist:false
          }
        );
        if(!decision.allowed || !decision.grantId ||
           decision.editionId!==product.edition_id ||
           decision.productId!==product.id)
          return new Response(null,{status:409,headers:noStore});
        // A future explicit DENY, contract/version/language transition,
        // offer change or release schedule must expire the old paid proof
        // BEFORE that event. The canonical resolver's current positivity
        // alone cannot authorize its former 30-minute blanket lease.
        // This is a publication-time PRIMARY-D1 read; no D1 on hot reads.
        const sourceUntil=await canonicalCommercialLeaseUntil(
          env.PRIMARY_DB,input.productId,evaluatedAtMs
        );
        const now=Date.now();
        const ends=[decision.endsAt,
          (decision.contractPolicy as {effectiveTo?:unknown}|null)?.effectiveTo]
          .filter((v):v is string=>typeof v==="string"&&v.length>0)
          .map(v=>Date.parse(v));
        if(ends.some(t=>!Number.isFinite(t) || t<=now))
          return new Response(null,{status:409,headers:noStore});
        const expiresAt=Math.min(Date.parse(sourceUntil),...ends);
        if(!(expiresAt>now))
          return new Response(null,{status:409,headers:noStore});
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const verdict=storage.transactionSync(()=>{
          if(marketIsWithdrawn(sql,input.territory))
            throw Error("market_withdrawn_during_commercial_verification");
          return publishFreshCommercialProof(sql,{
            productId:product.id,editionId:product.edition_id,
            territory:input.territory as string,channel:input.channel as CommercialChannel,
            grantId:decision.grantId!,contractId:decision.contractId,
            contractVersionId:decision.contractVersionId,
            validUntil:new Date(expiresAt).toISOString(),
          },startEpoch);
        });
        return Response.json(verdict,{status:verdict.applied?200:409,headers:noStore});
      }
      if(route==="/verify") {
        const input=raw as {sourceId?:unknown;territory?:unknown};
        if(!input||typeof input.sourceId!=="string"||typeof input.territory!=="string")
          return new Response(null,{status:400,headers:noStore});
        return Response.json(readAuthority(sql,input.sourceId,input.territory),
          {headers:noStore});
      }
      if(route==="/authorize-batch") {
        const input=raw as {ids?:unknown;territory?:unknown;currency?:unknown};
        if(!input||!Array.isArray(input.ids)||
           typeof input.territory!=="string"||typeof input.currency!=="string")
          return new Response(null,{status:400,headers:noStore});
        const rows=readAuthorizedPresentations(sql,input.ids,input.territory,input.currency);
        return Response.json({schema:"cove.legal-authorized.v1",rows},
          {headers:noStore});
      }
      if(route==="/deny-next-batch") {
        // Transaction boundary is mandatory even when an unexpected receipt
        // throws mid-batch: all owner fences persist or none persist.
        const storage=this.ctx.storage as typeof this.ctx.storage & {
          transactionSync<T>(fn:()=>T):T;
        };
        const verdict=storage.transactionSync(()=>
          persistSourceWithdrawalsBatch(sql,raw)
        );
        return Response.json(verdict,{status:verdict.applied?200:409,headers:noStore});
      }
      if(route==="/deny-next") {
        const verdict=persistSourceWithdrawal(sql,raw);
        return Response.json(verdict,{status:verdict.applied?200:409,headers:noStore});
      }
      const command=validateAuthorityCommand(raw);
      if(route==="/deny") {
        if(command.action!=="deny") return new Response(null,{status:400,headers:noStore});
        const verdict=applyAuthorityCommand(sql,command);
        // A stale/failed deny is NOT acknowledged as successful.
        return Response.json(verdict,{status:verdict.applied?200:409,headers:noStore});
      }
      if(command.action!=="allow"||command.territory==="*")
        return new Response(null,{status:400,headers:noStore});
      const input=raw as {currency?:unknown};
      if(typeof input.currency!=="string"||!/^[A-Z]{3}$/.test(input.currency))
        return new Response(null,{status:400,headers:noStore});
      // Positive transitions alone contact canonical primary D1. This
      // verifies a current retail grant, exact source/evidence/territory and
      // active market offer; the hot /verify path never consults D1.
      // It is NOT sufficient to enable production until ALL canonical legal
      // mutation writers have been enclosed in deny-first owner fencing.
      const proofStartRevision=capturePositiveVerificationFence(sql,command);
      const authorized=await authorizeStorefrontPresentationIds(
        env.PRIMARY_DB,["prd_gutenberg_"+command.sourceId],
        command.territory,input.currency
      );
      if(authorized.length!==1 ||
          authorized[0].product_id!=="prd_gutenberg_"+command.sourceId ||
          !authorized[0].offer_json)
        return new Response(null,{status:409,headers:noStore});
      const storage=this.ctx.storage as typeof this.ctx.storage&{
        transactionSync<T>(fn:()=>T):T;
      };
      const verdict=storage.transactionSync(()=>{
        if(marketIsWithdrawn(sql,command.territory))
          throw Error("market_withdrawn_during_source_verification");
        return commitFreshPositiveVerification(
        sql,command,proofStartRevision,input.currency as string,{
          productId:authorized[0].product_id,
          editionId:authorized[0].edition_id,
          productPublicId:authorized[0].product_public_id || null,
          editionPublicId:authorized[0].edition_public_id || null,
          offerJson:authorized[0].offer_json!,
        });
      });
      if(!verdict.applied)
        return Response.json(verdict,{status:409,headers:noStore});
      return Response.json(verdict,{status:200,headers:noStore});
    } catch(error) {
      console.error("cove_legal_authority_closed",error instanceof Error?error.name:"unknown");
      // Synthetic, bearer-gated QA only. Report a fixed non-sensitive reason
      // for failed positive publication; never expose raw SQL, IDs or errors.
      // Production mode cannot enter this route (owner disabled).
      const qaRetail=route==="/commercial/publish-verified" &&
        QA_PAID_PRIMARIES.has(env.COVE_RIGHTS_OWNER_PRIMARY_ID||"") &&
        qaOwnerLeaseLive(env);
      const reason=error instanceof Error?error.message:"";
      const safeReasons=new Set([
        "canonical_lease_unfresh_evaluation",
        "canonical_lease_primary_unverified",
        "canonical_lease_invalid_transition",
        "canonical_lease_transition_imminent",
      ]);
      const qaHeaders=qaRetail?{
        ...noStore,
        "x-cove-qa-retail-owner-reason":safeReasons.has(reason)?reason:"unclassified",
      }:noStore;
      return new Response(null,{status:503,headers:route==="/commercial/order/settle"?
        {...noStore,"x-cove-owner-settlement-failure":ownerSettlementDiagnostic(error)}:qaHeaders});
    }
  }
}
// Service-binding-only entrypoint for the separately authenticated QA caller.
// workers_dev=false, routes=[], no preview URLs; even this private entrypoint
// is disabled unless the dedicated QA primary ID and secret match exactly.
// The Durable Object remains the single legal serialization point.
export default {
  async fetch(request:Request,env:LegalAuthorityEnv):Promise<Response> {
    // Private service-binding proof only. The production owner stays
    // disabled for every existing rights, publication and payment route.
    if(new URL(request.url).pathname===DISABLED_OWNER_ATTEST_ROUTE){
      if(!isDisabledProductionOwner(env)||!env.LEGAL_AUTHORITY?.getByName)
        return new Response(null,{status:503,headers:{"cache-control":"no-store"}});
      if(request.headers.get("authorization")!=="Bearer "+env.COVE_RIGHTS_OWNER_SECRET)
        return new Response(null,{status:401,headers:{"cache-control":"no-store"}});
      return env.LEGAL_AUTHORITY.getByName(PRODUCTION_OWNER_OBJECT).fetch(request);
    }
    if(new URL(request.url).pathname===QA_OWNER_PRIMARY_READ_ROUTE){
      if(!qaOwnerLeaseLive(env)||!env.LEGAL_AUTHORITY?.getByName||
         env.COVE_RIGHTS_OWNER_PRIMARY_ID===BIOSYNC_QA_PRIMARY)
        return new Response(null,{status:503,headers:{"cache-control":"no-store"}});
      if(request.headers.get("authorization")!=="Bearer "+env.COVE_RIGHTS_OWNER_SECRET)
        return new Response(null,{status:401,headers:{"cache-control":"no-store"}});
      return env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1").fetch(request);
    }
    if(!qaOwnerLeaseLive(env) || !env.LEGAL_AUTHORITY?.getByName)
      return new Response(null,{status:503,headers:{"cache-control":"no-store"}});
    // The synthetic BioSync owner must never become a general-purpose legal,
    // commerce, catalog, entitlement or account writer by abusing its QA lease.
    if(env.COVE_RIGHTS_OWNER_PRIMARY_ID===BIOSYNC_QA_PRIMARY &&
       new URL(request.url).pathname!=="/biosync/publish-checked")
      return new Response(null,{status:404,headers:{"cache-control":"no-store"}});
    if(request.headers.get("authorization")!=="Bearer "+env.COVE_RIGHTS_OWNER_SECRET)
      return new Response(null,{status:401,headers:{"cache-control":"no-store"}});
    return env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1").fetch(request);
  }
};
