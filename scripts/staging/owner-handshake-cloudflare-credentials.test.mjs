/* eslint-disable prettier/prettier -- Negative exact-scope and workflow admission tests. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {COVE_ACCOUNT,VERIFIER,checkedOwnerHandshakeTokens,ownerHandshakeTokenFor} from "./owner-handshake-cloudflare-credentials.mjs";
const read="meta-read-test-token-"+"m".repeat(32),write="temporary-editor-test-token-"+"w".repeat(32);
const root="/accounts/"+COVE_ACCOUNT,base=root+"/workers/scripts/",fixed=base+VERIFIER;
const credentials={read,write};
test("metadata and mutations require distinct principals",()=>{
  const env={COVE_CF_WORKERS_METADATA_READ_TOKEN:read,COVE_CF_PROD_MAINTENANCE_TOKEN:write};
  assert.deepEqual(checkedOwnerHandshakeTokens(env),credentials);
  for(const x of [{},{...env,COVE_CF_PROD_MAINTENANCE_TOKEN:read},{COVE_CF_WORKERS_METADATA_READ_TOKEN:read,COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN:write}])
    assert.throws(()=>checkedOwnerHandshakeTokens(x),/scoped_cloudflare_credentials_required/);
});
test("only fixed verifier may be uploaded, activated and parked; no generic write, deletion or D1",()=>{
  for(const path of [base.slice(0,-1),base+"cove-legal-authority-production/settings",base+"cove-persistence-backend/settings",fixed+"/settings",fixed+"/deployments",fixed+"/subdomain",fixed+"/schedules",root+"/workers/subdomain"])
    assert.equal(ownerHandshakeTokenFor("GET",path,VERIFIER,credentials),read);
  for(const path of [root+"/workers/workers/"+VERIFIER+"/versions",fixed+"/deployments",fixed+"/subdomain"])
    assert.equal(ownerHandshakeTokenFor("POST",path,VERIFIER,credentials),write);
  for(const [method,path] of [["PUT",fixed],["DELETE",fixed],["PATCH",fixed+"/settings"],["POST",base+"cove-legal-authority-production/deployments"],["POST",base+"cove-persistence-backend/deployments"],["POST",root+"/workers/workers/cove-persistence-backend/versions"],["POST",root+"/d1/database/4bd657ac-8789-403e-a28c-93aba8d0a989/query"],["GET",root+"/tokens"],["GET",base+"cove-legal-authority-production/script"]])
    assert.throws(()=>ownerHandshakeTokenFor(method,path,VERIFIER,credentials),/operation_not_reviewed/);
  assert.throws(()=>ownerHandshakeTokenFor("POST",fixed+"/deployments","cove-owner-handshake-forged",credentials),/fixed_worker_required/);
});
test("both protected workflows use temporary exact-scope guard, independent metadata and no standing writer",()=>{
  for(const [file,profile] of [["verify-production-disabled-owner-handshake","disabled-owner-handshake"],["deploy-persistence-backend","disabled-backend-deploy"]]){
    const workflow=readFileSync(".github/workflows/"+file+".yml","utf8");
    assert.doesNotMatch(workflow,/secrets\.(?:CLOUDFLARE_API_TOKEN|COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN|COVE_CF_WORKERS_VERSION_UPLOAD_TOKEN)/);
    for(const token of ["COVE_CF_WORKERS_METADATA_READ_TOKEN","COVE_CF_PROD_MAINTENANCE_TOKEN","COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN"])assert.ok(workflow.includes("secrets."+token));
    assert.match(workflow,/environment: cove-production-release-audit/);
    assert.match(workflow,/inputs\.reviewed_main_sha == github\.sha/);
    assert.ok(workflow.includes("node scripts/release/verify-temporary-worker-maintenance.mjs "+profile));
  }
  const script=readFileSync("scripts/prove-production-owner-handshake.mjs","utf8");
  assert.match(script,/ownerHandshakeTokenFor/);
  assert.match(script,/await verifyMaintenance\(/);
  assert.match(script,/await activate\(PARKED_VERSION/);
  assert.doesNotMatch(script,/process\.env\.CLOUDFLARE_API_TOKEN/);
});
