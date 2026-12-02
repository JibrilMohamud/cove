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
        /\b(?:recoveryGrant|recoveryFile|reconcileStoredUsEpub)\b/,
        "Only the physical owner can import the entitlement or EPUB repair executor",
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
  assert.ok(
    admission < owner.indexOf("returnawaitrecoveryFile(env,storage.sql,input)"),
    "EPUB reconciliation must remain behind authenticated owner admission",
  );
  const start = source.indexOf("asyncfunctionreconcileStoredUsEpub(");
  const end = source.indexOf("exportasyncfunctionrecoveryFile(", start);
  assert.ok(start >= 0 && end > start);
  const repair = source.slice(start, end);
  for (const guard of [
    'scope.territory!=="US"',
    "row.versionNumber!==1",
    'row.objectKey!=="epubs/"+row.sourceId+".epub"',
    "c.content_hash=?",
    "c.epub_cached_atISNOTNULL",
    "da.current_version_id=?",
    "ge.status='approved'",
    "ge.territory_code='US'",
    "WHEREid=?ANDversion_number=1ANDobject_key=?ANDsha256=?",
    "awaitdb.batch([",
    "repaired.assetHash===actualHash",
  ])
    assert.ok(repair.includes(guard), "Missing guarded EPUB reconciliation: " + guard);
  assert.equal((repair.match(/awaitrecoveryFreeRows\(env,sql,scope\)/g) || []).length, 2);
  assert.match(
    source.slice(end),
    /awaitvalidateStoredEpub\(bytes\);constactualHash=awaitsha256Hex\(bytes\);if\(actualHash!==row.assetHash\)/,
  );
  return true;
}
