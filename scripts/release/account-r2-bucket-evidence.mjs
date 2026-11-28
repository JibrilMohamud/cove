// Evidence for a single known object-storage mutation, never a read-only alias.
// Scope: primary D1 / owner write authority only. Media integrity and broader
// release certification remain separate. Caller claims cannot forge this proof.
const account = "d26430caa63ec55f6612e32f36aca5e9";
const id = "2efd5506f9c8494dacb1fa10a3e7d5b6";
const name = "Workers R2 Storage Bucket Item Write";
const scope = "com.cloudflare.edge.r2.bucket";
export const accountBucketCatalogPath =
  "/accounts/" + account + "/tokens/permission_groups?scope=" + scope;
const proofs = new WeakMap();
const concreteBucket = new RegExp(
  "^com\\.cloudflare\\.edge\\.r2\\.bucket\\." +
    account +
    "_default_[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$",
);
const canonical = (x) =>
  Array.isArray(x)
    ? x.map(canonical)
    : x && typeof x === "object"
      ? Object.fromEntries(
          Object.entries(x)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : x;
const fingerprint = (p) => JSON.stringify(canonical(p));
export const isBucketWriteCandidate = (group) => group?.id === id || group?.name === name;
function fixedBucketPolicy(policy) {
  if (policy?.effect !== "allow" || policy.permission_groups?.length !== 1) return false;
  const group = policy.permission_groups[0];
  if (group.id !== id || group.name !== name) return false;
  const resources = policy.resources;
  return (
    resources &&
    typeof resources === "object" &&
    !Array.isArray(resources) &&
    Object.keys(resources).length > 0 &&
    Object.entries(resources).every(([key, value]) => concreteBucket.test(key) && value === "*")
  );
}
export async function inspectAccountBucketWriteEvidence(get, credential, tokens) {
  const candidates = Array.isArray(tokens)
    ? tokens
        .filter((t) => t?.status === "active")
        .flatMap((t) => (Array.isArray(t.policies) ? t.policies : []))
        .filter((p) => p?.permission_groups?.some(isBucketWriteCandidate))
    : [];
  const evidence = Object.freeze({
    verifiedPolicyCount: 0,
    mutationClass: "r2-bucket-object-write",
    providerVerified: false,
  });
  if (!candidates.length) return evidence;
  let catalog;
  try {
    catalog = await get(accountBucketCatalogPath, credential);
  } catch {
    return evidence;
  }
  const rows = catalog?.result;
  if (!Array.isArray(rows) || rows.length > 2048) return evidence;
  const matches = rows.filter((g) => g?.id === id || g?.name === name);
  if (
    matches.length !== 1 ||
    matches[0].id !== id ||
    matches[0].name !== name ||
    !Array.isArray(matches[0].scopes) ||
    matches[0].scopes.length !== 1 ||
    matches[0].scopes[0] !== scope
  )
    return evidence;
  const verified = candidates.filter(fixedBucketPolicy);
  const result = Object.freeze({
    verifiedPolicyCount: verified.length,
    mutationClass: "r2-bucket-object-write",
    providerVerified: true,
  });
  const bindings = new WeakMap(verified.map((p) => [p, fingerprint(p)]));
  proofs.set(result, bindings);
  return result;
}
export function verifiedAccountBucketGroup(evidence, policy, group) {
  const recorded = evidence && proofs.get(evidence)?.get(policy);
  return (
    typeof recorded === "string" &&
    group?.id === id &&
    group?.name === name &&
    recorded === fingerprint(policy)
  );
}
