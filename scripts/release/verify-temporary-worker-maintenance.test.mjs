/* eslint-disable prettier/prettier -- Exact privilege and expiry adversarial cases. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {account,accountKey,editor,profiles,checkMaintenancePolicy,verifyMaintenance,maintenanceFailureCode,verifyNativeSsrCampaignWindow,durableDeploymentNames,classifyDurableDeploymentToken} from "./verify-temporary-worker-maintenance.mjs";
const now=Date.parse("2026-11-28T12:00:00Z");
const expiry=new Date(now+90*60*1000).toISOString();
const verified={id:"a".repeat(32),status:"active",expires_on:expiry};
const make=profile=>({...verified,policies:[{effect:"allow",permission_groups:[{id:editor,name:"Individual Workers Editor"}],resources:{[accountKey]:Object.fromEntries(profiles[profile].map(id=>["com.cloudflare.edge.worker.script."+id,"*"]))}}]});
test("temporary exact Worker scopes only",()=>{
  for(const profile of Object.keys(profiles))assert.equal(checkMaintenancePolicy(verified,make(profile),profile,now).temporary,true);
  const mutations=[
    x=>delete x.expires_on,x=>x.expires_on=new Date(now+3*60*60*1000).toISOString(),
    x=>x.status="disabled",x=>x.id="b".repeat(32),x=>x.policies[0].resources[accountKey]="*",
    x=>x.policies[0].effect="deny",x=>x.policies[0].permission_groups.push({id:"d1"}),
    x=>x.policies.push(structuredClone(x.policies[0])),
    x=>x.policies[0].permission_groups[0].id="e086da7e2179491d91ee5f35b3ca210a",
    x=>x.policies[0].resources[accountKey]["com.cloudflare.edge.worker.script."+"f".repeat(32)]="*"
  ];
  for(const mutate of mutations){const x=make("owner");mutate(x);assert.throws(()=>checkMaintenancePolicy(verified,x,"owner",now));}
  assert.throws(()=>checkMaintenancePolicy(verified,make("owner"),"gateway",now));
  const short=new Date(now+45*60*1000).toISOString();
  for(const profile of ["canonical-phase-stage","continuous-publication"])assert.throws(()=>checkMaintenancePolicy({...verified,expires_on:short},{...make(profile),expires_on:short},profile,now));
});
test("only GET metadata with independently authenticated token",async()=>{
  const env={GITHUB_REPOSITORY:"JibrilMohamud/cove",GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",COVE_CF_PROD_MAINTENANCE_TOKEN:"w".repeat(32),COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN:"r".repeat(32)};
  const calls=[];
  const send=async(url,init)=>{
    calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"error");
    assert.equal(init.headers.authorization,"Bearer "+(url.endsWith("/verify")?env.COVE_CF_PROD_MAINTENANCE_TOKEN:env.COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN));
    return Response.json({success:true,result:url.endsWith("/verify")?verified:make("owner")});
  };
  assert.equal((await verifyMaintenance("owner",env,send,now)).workerCount,1);
  assert.deepEqual(calls,["https://api.cloudflare.com/client/v4/accounts/"+account+"/tokens/verify","https://api.cloudflare.com/client/v4/accounts/"+account+"/tokens/"+verified.id]);
  await assert.rejects(verifyMaintenance("owner",{...env,GITHUB_REF:"refs/heads/pr"},send,now));
  await assert.rejects(verifyMaintenance("owner",{...env,COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN:env.COVE_CF_PROD_MAINTENANCE_TOKEN},send,now));
  assert.equal(calls.length,2);
});
test("all migrated production workflows require verified maintenance before mutation",()=>{
  const cases=[["verify-production-disabled-owner-handshake","disabled-owner-handshake","Prove live disabled owner against parked verifier, then restore it"],["deploy-persistence-backend","disabled-backend-deploy","Deploy persistence Worker"],["production-positive-owner-release","positive-release","Release positive owner (prepare, seal with activation, rehearse rollback)"],["production-biosync-bridge-activation","biosync-activate","Activate archived owner and narrow ingress, verify production replay or restore original owner"],["production-biosync-bridge-version-upload","owner","Upload archived owner version only; retain every existing binding"],["production-literary-budget-owner-activation","owner","Archive, activate, prove a real native scheduled receipt and preserve BioSync replay"],["production-legal-owner-locked","owner","Require independent scoped Workers deploy and read-only auditors"],["deploy-locked-fast-storefront-gateway","gateway","Deploy disabled customer gateway with no route bindings"],["literary-drain-worker-deploy","literary-drain","Require separate Worker deploy, D1/R2 read and Worker metadata principals"],["literary-isolated-replay-handoff-deploy","literary-replay","Require separate Worker deploy, D1/R2 read and Worker metadata principals"],["literary-prod-handoff-dormant-deploy","literary-dormant","Reject reused or missing dormant publisher principals"],["literary-prod-publisher-dormant-deploy","literary-publisher","Reject reused or missing dormant publisher principals"]];
  for(const [file,profile,anchor] of cases){
    const source=readFileSync(".github/workflows/"+file+".yml","utf8");
    assert.ok(!source.includes("secrets.COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN"),file);
    assert.ok(source.includes("secrets.COVE_CF_PROD_MAINTENANCE_TOKEN"),file);
    assert.ok(source.includes("environment: cove-production-release-audit"),file);
    const guard=source.indexOf("node scripts/release/verify-temporary-worker-maintenance.mjs "+profile);
    assert.ok(guard>=0&&guard<source.indexOf("- name: "+anchor),file);
  }
});

test("native SSR expiry admission has explicit safe diagnostics and exact boundary behavior",()=>{
  const at=minutes=>new Date(now+minutes*60*1000).toISOString();
  const check=(verifiedExpiry,detailExpiry)=>checkMaintenancePolicy({...verified,expires_on:verifiedExpiry},{...make("native-ssr-stage"),expires_on:detailExpiry},"native-ssr-stage",now);
  for(const [a,b,code] of [
    [at(20),at(20),"maintenance_expiry_insufficient_remaining"],
    [at(39),at(39),"maintenance_expiry_insufficient_remaining"],
    [at(7*24*60+1),at(7*24*60+1),"maintenance_expiry_exceeds_seven_days"],
    [undefined,undefined,"maintenance_expiry_missing"],
    [at(90),at(91),"maintenance_expiry_mismatch"]
  ])assert.throws(()=>check(a,b),error=>maintenanceFailureCode(error)===code);
  for(const minutes of [40,90,120,121,24*60,7*24*60])assert.equal(check(at(minutes),at(minutes)).temporary,true);
  assert.match(maintenanceFailureCode(new Error("provider secret details")),/^maintenance_authority_unverified(:[a-z_]+)?$/);
});

test("entire native SSR campaign must start with ninety minutes, while each cohort keeps its own guard",()=>{
 const at=n=>new Date(now+n*60000).toISOString();
 assert.throws(()=>verifyNativeSsrCampaignWindow({profile:"native-ssr-stage",expiresOn:at(89)},now),e=>maintenanceFailureCode(e)==="maintenance_campaign_requires_ninety_minutes");
 assert.equal(verifyNativeSsrCampaignWindow({profile:"native-ssr-stage",expiresOn:at(90)},now).campaignMinutes,90);
 assert.equal(verifyNativeSsrCampaignWindow({profile:"native-ssr-stage",expiresOn:at(7*24*60)},now).campaignMinutes,90);
 for(const expiresOn of [undefined,"invalid"])assert.throws(()=>verifyNativeSsrCampaignWindow({profile:"native-ssr-stage",expiresOn},now),e=>maintenanceFailureCode(e)==="maintenance_campaign_requires_ninety_minutes");
 assert.throws(()=>verifyNativeSsrCampaignWindow({profile:"owner",expiresOn:at(90)},now));
 const source=readFileSync(".github/workflows/cloudflare-native-ssr-staging.yml","utf8");
 assert.match(source,/needs: \[verify, admit-campaign\]/);
 assert.match(source,/native-ssr-stage --campaign/);
});

test("seven-day exception is exclusive to exact native SSR staging scope",()=>{
  const check=(profile,minutes,mutate)=>{
    const expires_on=new Date(now+minutes*60*1000).toISOString();
    const details={...make(profile),expires_on};
    mutate?.(details);
    return checkMaintenancePolicy({...verified,expires_on},details,profile,now);
  };
  for(const profile of Object.keys(profiles).filter(x=>x!=="native-ssr-stage")){
    assert.equal(check(profile,120).temporary,true,profile);
    for(const minutes of [121,24*60,7*24*60])assert.throws(()=>check(profile,minutes),error=>maintenanceFailureCode(error)==="maintenance_expiry_exceeds_two_hours",profile);
  }
  assert.equal(check("native-ssr-stage",7*24*60).workerCount,1);
  for(const mutate of [
    x=>x.policies[0].resources[accountKey]="*",
    x=>x.policies[0].resources[accountKey]["com.cloudflare.edge.worker.script."+profiles.owner[0]]="*",
    x=>x.policies[0].permission_groups.push({id:"d1"}),
    x=>x.policies.push(structuredClone(x.policies[0])),
    x=>x.status="disabled",
  ])assert.throws(()=>check("native-ssr-stage",7*24*60,mutate));
  assert.throws(()=>checkMaintenancePolicy({...verified,expires_on:new Date(now+90*60*1000).toISOString()},make("native-ssr-stage"),"owner",now));
});


test("dedicated durable deployment credentials keep every exact-scope guard",()=>{
  for(const [profile,name] of Object.entries(durableDeploymentNames)){
    const v={id:verified.id,status:"active"};
    const details={...make(profile),name,expires_on:null};
    const result=checkMaintenancePolicy(v,details,profile,now);
    assert.equal(result.temporary,false);
    assert.equal(result.expiresOn,null);
    assert.equal(classifyDurableDeploymentToken(details,now),profile);
    const long=new Date(now+365*86400000).toISOString();
    assert.equal(checkMaintenancePolicy({...v,expires_on:long},{...details,expires_on:long},profile,now).temporary,false);
    for(const change of [
      x=>x.name="arbitrary",
      x=>x.status="disabled",
      x=>x.id="b".repeat(32),
      x=>x.expires_on=long,
      x=>x.policies.push(structuredClone(x.policies[0])),
      x=>x.policies[0].resources[accountKey]="*",
      x=>x.policies[0].resources[accountKey]["com.cloudflare.edge.worker.script."+profiles.owner[0]]="*",
      x=>x.policies[0].permission_groups.push({id:"d1",name:"D1 Write"}),
    ]){
      const changed=structuredClone(details);change(changed);
      assert.throws(()=>checkMaintenancePolicy(v,changed,profile,now));
    }
    if(profile==="native-ssr-stage")assert.equal(verifyNativeSsrCampaignWindow(result,now).campaignMinutes,90);
    assert.throws(()=>checkMaintenancePolicy(v,{...make("owner"),name,expires_on:null},"owner",now));
  }
  assert.equal(classifyDurableDeploymentToken({...make("owner"),name:durableDeploymentNames["full-app"],expires_on:null},now),null);
});
