import type { BaselineScope } from "./current-legal-owner-baseline";

// Each entry covers one reviewed rendition only. Unlisted translations, recordings,
// covers and contracts cannot inherit the text's public-domain determination.
export const persuasionUS = Object.freeze({
  basis: "public-domain",
  evidence: "https://www.gutenberg.org/ebooks/105",
  sourceId: "pg_us",
  sourceItemId: "105",
  productId: "prd_gutenberg_105",
  editionId: "ed_gutenberg_105",
  grantId: "right_gutenberg_us_105",
  evidenceId: "gre_pgus_us_105",
  territory: "US",
  language: "en",
  format: "ebook",
  channel: "retail",
  sourceSha256: "c2944825e550ed06052bfba620f7efc43a449a81d0f248220951ec96e048aef7",
  distributionSha256: "cf4f9496acf9503d5db8cefb35328990a9327126d3b10d7637c20e686b1dc0c2",
});

export function publicDomainEdition(
  scope: BaselineScope,
  facts: {
    artifactSha256: string | null;
    canonicalAllowed: boolean;
    outstandingHold: boolean;
    edition?: Record<string, unknown> | null;
  },
) {
  const p = persuasionUS;
  const e = facts.edition;
  if (
    !e ||
    facts.canonicalAllowed !== true ||
    facts.outstandingHold !== false ||
    facts.artifactSha256 !== p.sourceSha256 ||
    scope.productId !== p.productId ||
    scope.territory !== p.territory ||
    scope.format !== p.format ||
    scope.channel !== p.channel ||
    e.sourceId !== p.sourceId ||
    e.sourceItemId !== p.sourceItemId ||
    e.editionId !== p.editionId ||
    e.language !== p.language ||
    e.grantId !== p.grantId ||
    e.evidenceId !== p.evidenceId ||
    e.licenseType !== p.basis ||
    e.contractId !== null ||
    e.contractVersionId !== null ||
    e.sourceApproved !== 1
  )
    return null;
  return p;
}
