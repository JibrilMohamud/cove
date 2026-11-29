/* eslint-disable prettier/prettier -- Exact, independently provisioned deny-only version pins. */
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {account,profiles} from "../release/verify-temporary-worker-maintenance.mjs";
export const parked=Object.freeze({
  "cove-asset-auth-gateway": [
    "f757cfe2-b254-42ea-a170-fea864122beb",
    "1025df702cd243279b2a892f979e414f"
  ],
  "cove-asset-auth-stage": [
    "0ea32295-507c-4138-8541-186043ddfe63",
    "d7777d8d52c646869675647777fdab82"
  ],
  "cove-owned-homepage-stage": [
    "4c45f8e2-69e0-4aeb-b882-9c78a7b4d182",
    "0e31058390864a5a87f4538572b17ce2"
  ],
  "cove-owned-homepage-authority": [
    "ca457aea-3465-4bf6-9d84-0bc5fa8f5835",
    "90248ad20b994273b8e3f0e5eb09b6f4"
  ],
  "cove-owned-geo-measurement": [
    "1afb3678-4218-4f03-8942-fb9001c18dc5",
    "82f7255e5a6e405e92bec2279e9a2bbb"
  ],
  "cove-owned-presentation-publish": [
    "77883946-b464-418d-9e59-e10d3f2a9d05",
    "f86b32d1dbb8474bbbe2928ce282fde3"
  ],
  "cove-owned-presentation-cleanup": [
    "08ef89b0-04dc-4532-88cd-d8c772ea663b",
    "aba422fa6eca43edb31e5cd7fecd80f8"
  ]
});
const root="https://api.cloudflare.com/client/v4/accounts/"+account;
const names=Object.keys(parked);
function guard(env,mutate=false){
  assert.equal(env.GITHUB_REPOSITORY,"JibrilMohamud/cove");
  assert.equal(env.GITHUB_REF,"refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID,account);
  assert.equal(env.COVE_OWNED_PARKED_MAINTENANCE,"1");
  assert.deepEqual(names.map(n=>parked[n][1]).sort(),[...profiles["owned-canary"]].sort());
  const read=env.COVE_CF_STAGE_DATA_PLANE_READ_TOKEN||"";
  const write=env.CLOUDFLARE_API_TOKEN||"";
  assert.ok(read.length>=20&&write.length>=20&&read!==write);
  if(mutate)assert.equal(env.COVE_OWNED_MAINTENANCE_PREFLIGHT_PASSED,"1");
  return {read,write};
}
async function api(send,token,path,method="GET",body){
  const r=await send(root+path,{method,headers:{authorization:"Bearer "+token,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(20000)});
  assert.ok(r.ok,"Owned parked control-plane request rejected: "+r.status);
  const j=await r.json();assert.equal(j.success,true);return j.result;
}
export async function verifyOwnedCanaryDomain(env=process.env,send=fetch){
  const {read}=guard(env);
  const domains=await api(send,read,"/workers/domains");
  assert.ok(Array.isArray(domains));
  const selected=domains.filter(d=>d.hostname==="ssr-canary.covereads.com"||names.includes(d.service));
  assert.equal(selected.length,1,"Exactly one fixed owned canary domain required");
  assert.equal(selected[0].hostname,"ssr-canary.covereads.com");
  assert.equal(selected[0].service,"cove-asset-auth-gateway");
  assert.equal(selected[0].zone_id,"07e218b2e74bc522122e0994b8e37576");
}
async function verifyOne(name,read,send){
  assert.ok(Object.hasOwn(parked,name));
  const base="/workers/scripts/"+name;
  const [version,tag]=parked[name];
  const [d,v,s,c]=await Promise.all([api(send,read,base+"/deployments"),api(send,read,base+"/versions/"+version),api(send,read,base+"/subdomain"),api(send,read,base+"/schedules")]);
  assert.equal(d.deployments?.[0]?.versions?.length,1);
  assert.equal(d.deployments[0].versions[0].version_id,version);
  assert.equal(d.deployments[0].versions[0].percentage,100);
  assert.equal(v.id,version);
  assert.deepEqual(v.resources?.bindings,[]);
  assert.equal(s.enabled,false);assert.equal(s.previews_enabled,false);
  assert.deepEqual(c.schedules??c,[]);
  return {name,version,tag};
}
export async function verifyOwnedParked(env=process.env,send=fetch){
  const {read}=guard(env);
  await verifyOwnedCanaryDomain(env,send);
  return Promise.all(names.map(n=>verifyOne(n,read,send)));
}
export async function parkOwnedWorkers(selected,env=process.env,send=fetch,wait=ms=>new Promise(r=>setTimeout(r,ms))){
  const {read,write}=guard(env,true);
  assert.ok(Array.isArray(selected)&&selected.length>0&&new Set(selected).size===selected.length&&selected.every(n=>Object.hasOwn(parked,n)));
  const failures=[];
  for(const name of selected){
    try{
      const base="/workers/scripts/"+name;
      await api(send,write,base+"/deployments?force=true","POST",{strategy:"percentage",versions:[{version_id:parked[name][0],percentage:100}]});
      await api(send,write,base+"/subdomain","POST",{enabled:false,previews_enabled:false});
      for(let attempt=0;;attempt++){
        try{await verifyOne(name,read,send);break;}
        catch(e){if(attempt>=5)throw e;await wait(2000);}
      }
    }catch{failures.push(name);}
  }
  assert.deepEqual(failures,[],"Failed to restore exact deny-only Worker versions");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const action=process.argv[2];
    if(action==="verify")await verifyOwnedParked();
    else if(action==="domain")await verifyOwnedCanaryDomain();
    else if(action==="park-gateway")await parkOwnedWorkers([names[0]]);
    else if(action==="park-all"){await parkOwnedWorkers(names);await verifyOwnedParked();}
    else throw Error("Unknown owned parked operation");
    console.log("PASS: owned canary "+action);
  }catch(e){console.error("NO-GO: owned canary parked control-plane verification failed: "+e.message);process.exitCode=1;}
}
