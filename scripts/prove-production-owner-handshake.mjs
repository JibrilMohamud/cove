/* eslint-disable prettier/prettier -- Fixed parked verifier and provider-confirmed restoration. */
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdirSync,writeFileSync} from "node:fs";
import {verifyProductionOwnerBinding,PRODUCTION_OWNER_SCRIPT} from "./check-production-owner-binding.mjs";
import {requireWorkerCredentialDenial} from "./staging/strict-credential-denial.mjs";
import {requirePrivateVerifierNotFound} from "./staging/strict-ephemeral-route-denial.mjs";
import {COVE_ACCOUNT,VERIFIER,VERIFIER_TAG,PARKED_VERSION,checkedOwnerHandshakeTokens,ownerHandshakeTokenFor} from "./staging/owner-handshake-cloudflare-credentials.mjs";
import {verifyMaintenance} from "./release/verify-temporary-worker-maintenance.mjs";
import {codeModule} from "./release/production-owner-secret-transfer.mjs";
const account=process.env.CLOUDFLARE_ACCOUNT_ID;
assert.equal(account,COVE_ACCOUNT);
const credentials=checkedOwnerHandshakeTokens(process.env);
const profile=process.argv.includes("--backend-deploy")?"disabled-backend-deploy":"disabled-owner-handshake";
await verifyMaintenance(profile);
const gate=randomBytes(32).toString("hex");
console.log("::add-mask::"+gate);
const expires=Date.now()+180000;
const root="/accounts/"+account,base=root+"/workers/scripts/",fixed=base+VERIFIER;
const evidence={schema:"cove.production-owner-handshake.v1",startedAt:new Date().toISOString(),worker:VERIFIER,productionOwnerEnabled:false,authorizing:false,passed:false,cleanedUp:false};
const tokenFor=(method,path)=>ownerHandshakeTokenFor(method,path,VERIFIER,credentials);
async function api(method,path,body){
  const r=await fetch("https://api.cloudflare.com/client/v4"+path,{method,headers:{authorization:"Bearer "+tokenFor(method,path),...(body===undefined?{}:{"content-type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(20000)});
  const j=await r.json();
  assert.ok(r.ok&&j.success===true,"Cloudflare "+method+" "+r.status+" for "+path);
  return j.result;
}
async function active(){
  const v=(await api("GET",fixed+"/deployments")).deployments?.[0]?.versions;
  assert.ok(v?.length===1&&v[0].percentage===100);
  assert.match(v[0].version_id,/^[a-f0-9-]{36}$/);
  return v[0].version_id;
}
async function checkParked(){
  const worker=(await api("GET",base.slice(0,-1))).filter(x=>x.id===VERIFIER);
  assert.equal(worker.length,1);assert.equal(worker[0].tag,VERIFIER_TAG);
  assert.ok(worker[0].routes===null||Array.isArray(worker[0].routes)&&worker[0].routes.length===0);
  const settings=await api("GET",fixed+"/settings");
  assert.deepEqual(settings.bindings||[],[]);
  const domain=await api("GET",fixed+"/subdomain");
  assert.equal(domain.enabled,false);assert.equal(domain.previews_enabled,false);
  assert.deepEqual((await api("GET",fixed+"/schedules")).schedules,[]);
  assert.equal(await active(),PARKED_VERSION);
}
async function activate(next,expected){
  assert.equal(await active(),expected,"Unexpected verifier deployment; do not overwrite");
  try{await api("POST",fixed+"/deployments",{strategy:"percentage",versions:[{version_id:next,percentage:100}]});}
  catch(error){if(await active()!==next)throw error;}
  assert.equal(await active(),next);
}
let staged=null,touched=false;
try{
  await checkParked();
  verifyProductionOwnerBinding(await api("GET",base+PRODUCTION_OWNER_SCRIPT+"/settings"),await api("GET",base+"cove-persistence-backend/settings"));
  const domain=await api("GET",root+"/workers/subdomain");
  assert.equal(domain.subdomain,"cove-jibrilmohamud");
  const origin="https://"+VERIFIER+"."+domain.subdomain+".workers.dev";
  const source=`export default {async fetch(request,env){
    const headers={"cache-control":"no-store"};
    if(Date.now()>=${expires})return new Response(null,{status:410,headers});
    if(request.headers.get("authorization")!=="Bearer "+env.PROBE_GATE)
      return new Response(null,{status:401,headers});
    const url=new URL(request.url);
    if(request.method!=="POST"||url.pathname!=="/attest-disabled"||url.search||request.headers.has("cookie"))
      return new Response(null,{status:404,headers});
    try{return Response.json(await env.BACKEND.attestDisabledOwner(),{headers});}
    catch{return new Response(null,{status:503,headers});}
  }};`;
  const version=await api("POST",root+"/workers/workers/"+VERIFIER+"/versions",{main_module:"probe.mjs",modules:[codeModule("probe.mjs",source)],compatibility_date:"2026-11-28",bindings:[{name:"PROBE_GATE",type:"secret_text",text:gate},{name:"BACKEND",type:"service",service:"cove-persistence-backend",entrypoint:"BackendOwnerAttestation"}]});
  staged=version.id;assert.match(staged,/^[a-f0-9-]{36}$/);assert.notEqual(staged,PARKED_VERSION);
  touched=true;
  await activate(staged,PARKED_VERSION);
  const bindings=(await api("GET",fixed+"/settings")).bindings;
  assert.equal(bindings?.length,2);
  assert.ok(bindings.some(x=>x.name==="PROBE_GATE"&&x.type==="secret_text"));
  assert.ok(bindings.some(x=>x.name==="BACKEND"&&x.type==="service"&&x.service==="cove-persistence-backend"&&x.entrypoint==="BackendOwnerAttestation"));
  await api("POST",fixed+"/subdomain",{enabled:true,previews_enabled:false});
  const probe=(key=gate,method="POST",path="/attest-disabled")=>fetch(origin+path,{method,headers:{authorization:"Bearer "+key},redirect:"manual",signal:AbortSignal.timeout(15000)});
  let response;
  for(let attempt=0;attempt<12;attempt++){
    response=await probe();if(response.status===200)break;
    if(![404,503].includes(response.status))break;
    await new Promise(r=>setTimeout(r,1000));
  }
  assert.equal(response.status,200,"Actual backend-to-production-DO handshake must succeed");
  evidence.receipt=await response.json();
  assert.deepEqual(evidence.receipt,{attested:true,ownerEnabled:false,authorizing:false});
  await requireWorkerCredentialDenial(()=>probe("forged"));
  await requirePrivateVerifierNotFound(()=>probe(gate,"GET"));
  await requirePrivateVerifierNotFound(()=>probe(gate,"POST","/commercial/publish-verified"));
  const publicAttempt=await fetch("https://api.covereads.com/__cove/legal-owner/attest-disabled",{method:"POST",headers:{"content-type":"application/json"},body:"{}",redirect:"manual",signal:AbortSignal.timeout(15000)});
  assert.equal(publicAttempt.status,401);
  verifyProductionOwnerBinding(await api("GET",base+PRODUCTION_OWNER_SCRIPT+"/settings"),await api("GET",base+"cove-persistence-backend/settings"));
  evidence.passed=true;
}finally{
  try{
    if(touched){
      const errors=[];
      try{await api("POST",fixed+"/subdomain",{enabled:false,previews_enabled:false});}catch{errors.push("disable");}
      try{const current=await active();if(current!==PARKED_VERSION)await activate(PARKED_VERSION,staged);}catch{errors.push("restore");}
      assert.equal(errors.length,0,"Fixed verifier cleanup incomplete: "+errors.join(","));
    }
    await checkParked();evidence.cleanedUp=true;
  }finally{
    evidence.finishedAt=new Date().toISOString();
    mkdirSync("artifacts/production-owner-handshake",{recursive:true});
    writeFileSync("artifacts/production-owner-handshake/result.json",JSON.stringify(evidence,null,2)+"\n");
  }
}
console.log("PASS: actual disabled owner handshake and public denial; fixed verifier restored and unrouted; rights authority and cutover remain uncertified.");
