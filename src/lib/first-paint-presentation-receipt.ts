import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";

export const presentationSchema = "cove.owner-first-paint-presentation.v1";
export const presentationPath = "https://owner.internal/first-paint/presentation";
export const presentationPrimary = "4bd657ac-8789-403e-a28c-93aba8d0a989";
export const presentationDigestPattern = /^[a-f0-9]{64}$/;
export const presentationMaxBytes = 1_048_576;

// Only per-request timestamp and search diagnostic timing/ID are omitted.
// All presentation, market, rights, inventory and control fields participate.
// The interactive renderer does not read these three diagnostic fields.
export async function presentationDigest(value: StorefrontBootstrap) {
  const { at: _at, ...presentation } = value;
  const catalog = presentation.catalog;
  const search = catalog.search;
  const stable = search
    ? {
        ...presentation,
        catalog: { ...catalog, search: { ...search, queryId: null, processingTimeMs: 0 } },
      }
    : presentation;
  const bytes = new TextEncoder().encode(JSON.stringify(stable));
  if (bytes.length > presentationMaxBytes) throw Error("presentation_oversize");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
