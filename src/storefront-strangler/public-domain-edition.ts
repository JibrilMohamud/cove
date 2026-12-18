import { baselineDigest, type BaselineScope } from "./current-legal-owner-baseline";

/**
 * Public-domain eligibility is a determination about ONE edition in ONE
 * territory, not a licence. It needs no publisher or reviewer signature,
 * because no rights holder exists to sign. Instead every element of the
 * determination must come from canonical, territory-specific evidence:
 *
 *  - the edition is Cove's canonical public-domain rendition of an approved
 *    source item, with no contract and a public-domain grant for the territory;
 *  - the source evidence is approved with determination "public-domain" for
 *    that exact territory, and the territory is in the source's rights list;
 *  - the exact distributed artifact is hash-pinned;
 *  - nothing withholds the scope (holds, withdrawals, denials, retirements).
 *
 * Translations, recordings, covers and other derivatives do not inherit the
 * text's status: each needs its own determination or licence. Licensed
 * (publisher/aggregator) scopes use independently signed review instead.
 */
export const PUBLIC_DOMAIN_SOURCES = Object.freeze(["pg_us", "pg_ca", "pg_au", "pg_eu"]);
export const PUBLIC_DOMAIN_BASIS = "public-domain" as const;

export type PublicDomainEditionFacts = {
  artifactSha256: string | null;
  canonicalAllowed: boolean;
  outstandingHold: boolean;
  edition?: Record<string, unknown> | null;
};
export type PublicDomainDetermination = {
  basis: typeof PUBLIC_DOMAIN_BASIS;
  productId: string;
  editionId: string;
  sourceId: string;
  sourceItemId: string;
  grantId: string;
  evidenceId: string;
  territory: string;
  language: string;
  format: "ebook";
  channel: string;
  distributionSha256: string;
};

const identity = (x: unknown): x is string =>
  typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,179}$/.test(x);

export function publicDomainEdition(
  scope: BaselineScope,
  facts: PublicDomainEditionFacts,
): PublicDomainDetermination | null {
  const e = facts?.edition;
  if (
    !e ||
    !scope ||
    facts.canonicalAllowed !== true ||
    facts.outstandingHold !== false ||
    !baselineDigest(facts.artifactSha256) ||
    !identity(scope.productId) ||
    !/^[A-Z]{2}$/.test(scope.territory) ||
    // A text determination never covers a recording or narration.
    scope.format !== "ebook" ||
    !["retail", "subscription", "library"].includes(scope.channel) ||
    e.licenseType !== PUBLIC_DOMAIN_BASIS ||
    e.contractId !== null ||
    e.contractVersionId !== null ||
    e.sourceApproved !== 1 ||
    e.territory !== scope.territory ||
    typeof e.sourceId !== "string" ||
    !PUBLIC_DOMAIN_SOURCES.includes(e.sourceId) ||
    typeof e.language !== "string" ||
    !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(e.language) ||
    ![e.editionId, e.sourceItemId, e.grantId, e.evidenceId].every(identity)
  )
    return null;
  return {
    basis: PUBLIC_DOMAIN_BASIS,
    productId: scope.productId,
    editionId: e.editionId as string,
    sourceId: e.sourceId,
    sourceItemId: e.sourceItemId as string,
    grantId: e.grantId as string,
    evidenceId: e.evidenceId as string,
    territory: scope.territory,
    language: e.language,
    format: "ebook",
    channel: scope.channel,
    distributionSha256: facts.artifactSha256 as string,
  };
}
