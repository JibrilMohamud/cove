import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
export const RECOVERY_EXECUTOR = "src/storefront-strangler/production-existing-free-recovery.ts";
export function assertProductionRecoverySourceBoundary() {
  const ownerPath = "src/storefront-strangler/production-consolidated-owner.worker.ts";
  const owner = readFileSync(ownerPath, "utf8").replace(/\s+/g, "");
  const source = readFileSync(RECOVERY_EXECUTOR, "utf8").replace(/\s+/g, "");
  // This capability stays within the existing physical primary owner. A generic
  // customer route, staging RPC or unrelated bundle must never import it.
  const imports = [];
  function walk(path) {
    for (const f of readdirSync(path, { withFileTypes: true })) {
      const p = path + "/" + f.name;
      if (f.isDirectory()) walk(p);
      else if (
        /\.[cm]?[jt]sx?$/.test(p) &&
        p !== RECOVERY_EXECUTOR &&
        /\bimport[\s\S]*?from\s*["'][^"']*production-existing-free-recovery["']/.test(
          readFileSync(p, "utf8"),
        )
      )
        imports.push(p);
    }
  }
  walk("src");
  // Read-only presentation modules can use scoped owner reads, never the grant.
  for (const path of imports)
    if (path !== ownerPath)
      assert.doesNotMatch(
        readFileSync(path, "utf8"),
        /\brecoveryGrant\b/,
        "Only the physical owner can import the entitlement executor",
      );
  assert.match(owner, /productionOwnerInternalRequest\(request,env.COVE_RIGHTS_OWNER_SECRET!/);
  const admission = owner.indexOf(
    "if(!route.startsWith(CURRENT_LEGAL_BASELINE_PREFIX)&&!productionQuarantineReady",
  );
  assert.ok(
    admission > 0 && admission < owner.indexOf("returnawaitrecoveryGrant(env,storage.sql,input)"),
  );
  assert.match(owner, /origin===\"https:\/\/legal-authority.internal\"/);
  assert.match(source, /prior.status='revoked'/);
  assert.match(source, /constrow=\(awaitrecoveryFreeRows\(env,sql,scope\)\)\[0\]/);
  assert.match(source, /!live\|\|!\(awaitrecoveryFreeRows\(env,sql,scope\)\)\.length/);
  assert.match(source, /c.rights_evidence_idISNOTNULL/);
  return true;
}
