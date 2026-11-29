/* eslint-disable prettier/prettier -- Detached advisory transfer adversarial cases. */
import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {verifyAdvisorySnapshot,createDetachedCaptureMirror,DETACHED_ACCOUNT,PRODUCTION_CAPTURE_ACCOUNT,PRODUCTION_CAPTURE_D1} from "./detached-publication-capture-mirror.mjs";
const now=1000000;
function row(change=()=>{}){
  const p={schema:"cove.home.presentation.v2",candidates:{country:"US",expiresAt:now+60000,productIds:["public-book"]},contexts:[{rightsCountry:"US"}],displayBooks:[{id:"public-book",title:"Book"}]};
  change(p);
  const body=JSON.stringify(p);
  return {country:"US",generation:1,created_at:now-1000,expires_at:now+60000,sha256:createHash("sha256").update(body).digest("hex"),body};
}
test("only original digest-bound public advisory snapshots can cross account",()=>{
  assert.equal(verifyAdvisorySnapshot(row(),now).country,"US");
  for(const r of [row(p=>p.displayBooks[0].offer={amount:1}),row(p=>p.candidates.expiresAt++),row(p=>p.contexts[0].rightsCountry="CA"),{...row(),sha256:"a".repeat(64)},{...row(),generation:0},{...row(),expires_at:now}])assert.throws(()=>verifyAdvisorySnapshot(r,now));
});
test("live source receives only exact read-only requests under its distinct read credential",async()=>{
  const env={CLOUDFLARE_ACCOUNT_ID:DETACHED_ACCOUNT,GITHUB_REPOSITORY:"JibrilMohamud/cove",GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ID:"12345678",COVE_CF_STAGE_DATA_PLANE_READ_TOKEN:"a".repeat(32),COVE_CF_QA_DATA_PLANE_READ_TOKEN:"b".repeat(32),COVE_CF_QA_D1_MUTATION_TOKEN:"c".repeat(32),CLOUDFLARE_API_TOKEN:"d".repeat(32)};
  let calls=0;
  const mirror=createDetachedCaptureMirror(env,async(url,init)=>{
    calls++;assert.equal(url,"https://api.cloudflare.com/client/v4/accounts/"+PRODUCTION_CAPTURE_ACCOUNT+"/d1/database/"+PRODUCTION_CAPTURE_D1+"/query");assert.equal(init.headers.authorization,"Bearer "+env.COVE_CF_STAGE_DATA_PLANE_READ_TOKEN);assert.match(JSON.parse(init.body).sql,/^SELECT /);return Response.json({success:true,result:[{success:true,results:[]}]});
  });
  await mirror.readRows();await mirror.readState();assert.equal(calls,2);
  assert.throws(()=>createDetachedCaptureMirror({...env,CLOUDFLARE_ACCOUNT_ID:PRODUCTION_CAPTURE_ACCOUNT}));
  assert.throws(()=>createDetachedCaptureMirror({...env,COVE_CF_QA_D1_MUTATION_TOKEN:env.COVE_CF_STAGE_DATA_PLANE_READ_TOKEN}));
});
