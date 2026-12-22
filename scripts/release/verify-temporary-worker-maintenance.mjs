/* eslint-disable prettier/prettier -- Provider-resolved, bounded production maintenance credential. */
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
export const account="d26430caa63ec55f6612e32f36aca5e9";
const owner="6e9c789f211145b0a01cae2dce20745d";
const ingress="9fd58acf99854aa2908b2159e885191e";
const handoff="c1299777099247d3b86e2e469b8e37e9";
export const profiles=Object.freeze({
  owner:[owner],
  "disabled-owner-handshake":["422892c2209c4542bda33ef488167d26"],
  // Positive owner release: the owner plus its private release verifier.
  "positive-release":[owner,"422892c2209c4542bda33ef488167d26"],
  "disabled-backend-deploy":["8737ad3ed26b459a84ce1c5bc50aeb8a","422892c2209c4542bda33ef488167d26"],
  "sounds-disable":["8737ad3ed26b459a84ce1c5bc50aeb8a","4cd2947cb2fd421a9be1e03ec9639910"],
  // Only the private Sounds snapshot publisher (cove-sounds-publication).
  "sounds-publisher":["4cd2947cb2fd421a9be1e03ec9639910"],
  "biosync-activate":[owner,ingress],
  gateway:["9695f5250e7c490b9d80b586f547afc7"],
  // Public edge Worker (cove-app-production) and the full application behind it.
  "full-app":["e843ee512c4f4dbcabf958700948e62e","3780e66e0dbf44a3a4ea87f84143de20"],
  "literary-drain":[handoff,"82356ab1166f42d9a26a66f2f791ed32"],
  "literary-replay":[handoff],
  "literary-dormant":["41482394f424482ba74c90fe77ca65f6","5c6395a21c4c4633b891dd6a24bfb5c8","40a6b1dcb556451eb2573c2c5f4c4e"],
  "literary-publisher":["fa87170e33c0416b8f022a933dd6fcd5"],
  "native-ssr-stage":["961673f8a5ed4c26b92dab9d3e3731e8"],
  "canonical-phase-stage":["fbeb848836fc43bb8e45888453ef54c2","2e162091770844f189b99c93d13fe28d"],
  "continuous-publication":["3e0628299bc6495683da396a85f291c8","d0b0b926d4704af0b061e7b87555d490"],
  "owned-canary":["1025df702cd243279b2a892f979e414f","d7777d8d52c646869675647777fdab82","0e31058390864a5a87f4538572b17ce2","90248ad20b994273b8e3f0e5eb09b6f4","82f7255e5a6e405e92bec2279e9a2bbb","f86b32d1dbb8474bbbe2928ce282fde3","aba422fa6eca43edb31e5cd7fecd80f8"]
});
// Only these separately provisioned, exact-Worker deployment identities may
// be durable. Owner, gateway, ingestion, and emergency profiles remain bounded.
export const durableDeploymentNames=Object.freeze({
  "full-app":"COVE_CF_FULL_APP_DEPLOY_TOKEN",
  "native-ssr-stage":"COVE_CF_NATIVE_SSR_STAGE_MAINTENANCE_TOKEN",
  "canonical-phase-stage":"COVE_CF_CANONICAL_PHASE_STAGE_MAINTENANCE_TOKEN",
});
export const editor="7e79ec33834341f28dd431ab73884400";
export const accountKey="com.cloudflare.api.account."+account;
const workerKey=id=>"com.cloudflare.edge.worker.script."+id;
const idPattern=/^[a-f0-9]{32}$/;
const MAX_LIFETIME_MS=2*60*60*1000;
// Temporary performance-certification exception: only the exact native SSR
// staging Worker, never any production or other staging maintenance profile.
const NATIVE_SSR_STAGE_MAX_LIFETIME_MS=7*24*60*60*1000;
const MIN_REMAINING_MS=40*60*1000;
class MaintenanceExpiryError extends Error {
  constructor(code){super(code);this.name="MaintenanceExpiryError";}
}
// Names the failing step (never values) so an operator can fix the credential.
let stage="policy_shape";
export function maintenanceFailureCode(error){
  return error instanceof MaintenanceExpiryError?error.message:"maintenance_authority_unverified:"+stage;
}
export function checkMaintenancePolicy(verified,details,profile,now=Date.now()){
  assert.ok(Object.hasOwn(profiles,profile),"Unknown maintenance profile");
  stage="token_must_be_active";
  assert.match(verified?.id||"",idPattern);
  assert.equal(verified.status,"active");
  assert.equal(details?.id,verified.id);
  assert.equal(details.status,"active");
  const durable=Object.hasOwn(durableDeploymentNames,profile)&&
    details.name===durableDeploymentNames[profile];
  const noExpiry=(value)=>value===undefined||value===null;
  const permanent=durable&&noExpiry(details.expires_on)&&noExpiry(verified.expires_on);
  const expiry=Date.parse(details.expires_on||"");
  const minimum=Math.max(MIN_REMAINING_MS,({"canonical-phase-stage":65,"continuous-publication":55,"owned-canary":50}[profile]||0)*60*1000);
  if(!permanent){
  if(!Number.isFinite(expiry)||!Number.isFinite(Date.parse(verified.expires_on||"")))throw new MaintenanceExpiryError("maintenance_expiry_missing");
  if(Date.parse(verified.expires_on||"")!==expiry)throw new MaintenanceExpiryError("maintenance_expiry_mismatch");
  if(expiry-now<minimum)throw new MaintenanceExpiryError("maintenance_expiry_insufficient_remaining");
  const nativeStage=profile==="native-ssr-stage";
  const maximum=nativeStage?NATIVE_SSR_STAGE_MAX_LIFETIME_MS:MAX_LIFETIME_MS;
  if(!durable&&expiry-now>maximum)throw new MaintenanceExpiryError(nativeStage?"maintenance_expiry_exceeds_seven_days":"maintenance_expiry_exceeds_two_hours");
  }
  // A provider token can carry multiple policies; no companion grant, deny
  // exception, account-wide selector or additional Worker is accepted.
  stage="exactly_one_policy_individual_workers_editor";
  assert.equal(details.policies?.length,1);
  const p=details.policies[0];
  assert.equal(p.effect,"allow");
  assert.equal(p.permission_groups?.length,1);
  assert.equal(p.permission_groups[0].id,editor);
  assert.equal(p.permission_groups[0].name,"Individual Workers Editor");
  assert.deepEqual(Object.keys(p.resources||{}),[accountKey]);
  stage="resources_exactly_the_profile_workers";
  const resource=p.resources[accountKey];
  assert.ok(resource&&typeof resource==="object"&&!Array.isArray(resource));
  const expected=profiles[profile].map(workerKey).sort();
  assert.deepEqual(Object.keys(resource).sort(),expected,"Exact existing Worker UUID set required");
  assert.ok(Object.values(resource).every(x=>x==="*"));
  return {profile,workerCount:expected.length,expiresOn:permanent?null:new Date(expiry).toISOString(),temporary:!durable};
}
// Account inventory classification is descriptive only. Editor access still
// permits changing bindings, so this is NEVER a physical writer audit exemption.
export function classifyDurableDeploymentToken(details,now=Date.now()){
  for(const [profile,name] of Object.entries(durableDeploymentNames)){
    if(details?.name!==name)continue;
    try{
      const verified={id:details.id,status:details.status,expires_on:details.expires_on};
      const result=checkMaintenancePolicy(verified,details,profile,now);
      if(result.temporary===false)return profile;
    }catch{/* malformed or expanded authority is not recognized */}
  }
  return null;
}
export function verifyNativeSsrCampaignWindow(summary,now=Date.now()){
  assert.equal(summary.profile,"native-ssr-stage");
  if(summary.temporary===false&&summary.expiresOn===null)
    return {...summary,campaignMinutes:90};
  const expiry=Date.parse(summary.expiresOn||"");
  if(!Number.isFinite(expiry)||expiry-now<90*60*1000)
    throw new MaintenanceExpiryError("maintenance_campaign_requires_ninety_minutes");
  return {...summary,campaignMinutes:90};
}
export async function verifyMaintenance(profile,env=process.env,send=fetch,now=Date.now()){
  assert.equal(env.GITHUB_REPOSITORY,"JibrilMohamud/cove");
  assert.equal(env.GITHUB_REF,"refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.ok(Object.hasOwn(profiles,profile));
  const write=env.COVE_CF_PROD_MAINTENANCE_TOKEN||"";
  const read=env.COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN||"";
  if(write.length<20)throw new MaintenanceExpiryError("maintenance_credential_missing");
  if(read.length<20)throw new MaintenanceExpiryError("maintenance_inventory_credential_missing");
  if(write===read)throw new MaintenanceExpiryError("maintenance_principals_not_distinct");
  async function get(path,token){
    const response=await send("https://api.cloudflare.com/client/v4/accounts/"+account+path,{
      method:"GET",headers:{authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(20000)
    });
    if(!response.ok)throw new MaintenanceExpiryError((response.status===401||response.status===403?"maintenance_credential_rejected":"maintenance_provider_unavailable")+":"+stage+":"+response.status);
    const body=await response.json();
    if(body.success!==true||!body.result)throw Error("Maintenance authorization metadata incomplete");
    return body.result;
  }
  stage="verify_maintenance_token_against_account";
  const verified=await get("/tokens/verify",write);
  assert.match(verified?.id||"",idPattern);
  stage="lookup_token_in_account_inventory";
  const details=await get("/tokens/"+verified.id,read);
  stage="policy_shape";
  return checkMaintenancePolicy(verified,details,profile,now);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  // Never print provider policy objects or bearer values, including on error.
  try{const summary=await verifyMaintenance(process.argv[2]);
    console.log(JSON.stringify(process.argv[3]==="--campaign"?verifyNativeSsrCampaignWindow(summary):summary));}
  catch(error){console.error("NO-GO: temporary exact-Worker maintenance authorization not verified ("+maintenanceFailureCode(error)+")");process.exitCode=1;}
}
