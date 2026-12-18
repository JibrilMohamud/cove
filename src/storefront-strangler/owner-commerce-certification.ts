import { isReviewedPaidQaPrimary } from "./reviewed-paid-qa-primary";
import { hasProductionPositiveCommerceDb } from "./production-quarantine-owner";

/** The owner-first commerce writers are certified in exactly two contexts:
 *  - the isolated paid QA primary (staging, write lock, reviewed QA ID), or
 *  - an enrolled positive production owner, proven by the capability the
 *    owner mints on its own business facade (never by a configurable ID).
 * Every caller still requires the owner secret and named owner binding. */
export function ownerCommerceCertified(env: {
  COVE_SSR_STAGING?: string;
  COVE_CANONICAL_LEGAL_WRITE_LOCK?: string;
  COVE_LEGAL_WRITER_PRIMARY_ID?: string;
  DB?: unknown;
}): boolean {
  return (
    (env.COVE_SSR_STAGING === "1" &&
      env.COVE_CANONICAL_LEGAL_WRITE_LOCK === "1" &&
      isReviewedPaidQaPrimary(env.COVE_LEGAL_WRITER_PRIMARY_ID)) ||
    hasProductionPositiveCommerceDb(env.DB)
  );
}
