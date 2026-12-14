/* eslint-disable prettier/prettier -- Protected, run-scoped native D1 acceptance. */
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {execFileSync} from "node:child_process";
import {mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from "node:fs";
import {build} from "esbuild";
import {PROTOCOL,PROTOCOL_HEADER,commandOptions,classifyUnauthorizedResponse} from "./workload-native-protocol.mjs";
import {DOCUMENTS,DIMENSIONS,ACTIVITY_SOURCE_SCHEMA,seedBatch} from "./workload-native-fixture.mjs";
const account="f51e8ccbc394e2d6016ff8c2c303d54b";
const env=process.env,run=env.GITHUB_RUN_ID,attempt=env.GITHUB_RUN_ATTEMPT;
assert.equal(env.GITHUB_REPOSITORY,"JibrilMohamud/cove");
assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
assert.equal(env.GITHUB_REF,"refs/heads/main");
assert.equal(env.CLOUDFLARE_ACCOUNT_ID,account);
assert.equal(env.COVE_WORKLOAD_REVIEWED_SHA,env.GITHUB_SHA);
assert.match(env.GITHUB_SHA||"",/^[a-f0-9]{40}$/);
assert.equal(execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),env.GITHUB_SHA);
assert.equal(env.COVE_WORKLOAD_CONFIRM,"true");
assert.match(run||"",/^[0-9]{8,15}$/);assert.match(attempt||"",/^[1-9][0-9]{0,2}$/);
const name="cove-workload-qa-"+run+"-a"+attempt;
const workerToken=env.COVE_CF_QA_WORKERS_DEPLOY_TOKEN,d1Token=env.COVE_CF_QA_D1_MUTATION_TOKEN;
assert.ok(workerToken?.length>=24&&d1Token?.length>=24&&workerToken!==d1Token,"Separate protected QA credentials required");
const dir=".output/workload-native-"+run+"-a"+attempt,artifact="artifacts/workload-native";
mkdirSync(dir,{recursive:true});mkdirSync(artifact,{recursive:true});
const statePath=dir+"/resources.json",reportPath=artifact+"/receipt.json";
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,"utf8")):{name,databases:{},worker:false};
assert.equal(state.name,name);
const report={schema:"cove.workload-native-acceptance.v1",sha:env.GITHUB_SHA,run,attempt,synthetic:true,productionCertified:false,passed:false,cleanupVerified:false,checks:{}};
const save=()=>writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n");
const persist=()=>writeFileSync(statePath,JSON.stringify(state,null,2),{mode:0o600});
const apiBase="https://api.cloudflare.com/client/v4/accounts/"+account;
const safeName=role=>{assert.ok(["source","catalog","reader"].includes(role));return name+"-"+role;};
const pathOf=role=>{const id=state.databases[role];assert.match(id||"",/^[a-f0-9-]{36}$/);return "/d1/database/"+id;};
async function api(method,path,token,body,absent=false){
  const r=await fetch(apiBase+path,{method,headers:{authorization:"Bearer "+token,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(60000)});
  if(absent&&r.status===404)return null;
  if(!r.ok)throw Error("qa_api_"+method+"_"+r.status);
  const j=await r.json();if(j.success!==true)throw Error("qa_api_rejected");return j.result;
}
async function sql(role,sql,params=[]){
  const rows=await api("POST",pathOf(role)+"/query",d1Token,{sql,params});
  assert.ok(Array.isArray(rows)&&rows.length&&rows.every(x=>x.success===true),"QA D1 statement failed");return rows[0].results;
}
const one=async(role,query)=>(await sql(role,query))[0];
const catalog=n=>readFileSync("infra/catalog-query/"+n,"utf8");
const reader=n=>readFileSync("infra/reader-state/"+n,"utf8");
async function cleanup(){
  const failures=[];
  // Only exact names created in this run and verified QA IDs are removable.
  if(state.worker){
    try{
      await api("POST","/workers/scripts/"+name+"/subdomain",workerToken,{enabled:false,previews_enabled:false});
      await api("DELETE","/workers/scripts/"+name,workerToken,undefined,true);
      assert.equal(await api("GET","/workers/scripts/"+name+"/settings",workerToken,undefined,true),null);
      state.worker=false;persist();
    }catch{failures.push("worker");}
  }
  if(!state.worker)for(const role of Object.keys(state.databases)){
    try{
      const path=pathOf(role),d=await api("GET",path,d1Token,undefined,true);
      if(d){assert.equal(d.name,safeName(role));assert.equal(d.uuid,state.databases[role]);await api("DELETE",path,d1Token);}
      assert.equal(await api("GET",path,d1Token,undefined,true),null);
      delete state.databases[role];persist();
    }catch{failures.push(role);}
  }
  report.cleanupVerified=!failures.length&&!state.worker&&Object.keys(state.databases).length===0;
  report.cleanupFailures=failures;
  save();
  if(!report.cleanupVerified)throw Error("qa_cleanup_incomplete");
}
if(process.argv.includes("--cleanup")){
  if(existsSync(reportPath))Object.assign(report,JSON.parse(readFileSync(reportPath,"utf8")));
  await cleanup();
  rmSync(dir,{recursive:true,force:true});
}else{
  save();
  try{
    assert.equal(Object.keys(state.databases).length,0);assert.equal(state.worker,false);
    for(const role of ["source","catalog","reader"]){
      const d=await api("POST","/d1/database",d1Token,{name:safeName(role),primary_location_hint:"enam"});
      assert.equal(d.name,safeName(role));assert.match(d.uuid||"",/^[a-f0-9-]{36}$/);
      assert.ok(!Object.values(state.databases).includes(d.uuid));
      state.databases[role]=d.uuid;persist();
      const check=await api("GET",pathOf(role),d1Token);
      assert.equal(check.name,safeName(role));assert.equal(check.uuid,d.uuid);
    }
    await build({entryPoints:["scripts/staging/workload-native.worker.mjs"],bundle:true,format:"esm",platform:"browser",target:"es2022",outfile:dir+"/worker.mjs"});
    const gate=randomBytes(32).toString("hex"),expires=Date.now()+55*60000;
    const config={name,account_id:account,main:"worker.mjs",compatibility_date:"2026-11-15",workers_dev:true,preview_urls:false,routes:[],observability:{enabled:false},vars:{QA_ONLY:"1",EXPIRES:String(expires)},d1_databases:Object.entries(state.databases).map(([role,database_id])=>({binding:role.toUpperCase(),database_id,database_name:safeName(role)}))};
    writeFileSync(dir+"/wrangler.jsonc",JSON.stringify(config),{mode:0o600});
    writeFileSync(dir+"/secrets.json",JSON.stringify({GATE:gate}),{mode:0o600});
    // Track before deployment: cleanup is run-scoped even if Wrangler returns an error.
    state.worker=true;persist();
    try{execFileSync("npm",["exec","--yes","--package=wrangler@4.151.0","--","wrangler","deploy","--config",dir+"/wrangler.jsonc","--secrets-file",dir+"/secrets.json"],{env:{...env,CLOUDFLARE_API_TOKEN:workerToken,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_SEND_METRICS:"false"},stdio:"pipe",timeout:180000});}
    catch{throw Error("qa_worker_deploy_failed");}
    const settings=await api("GET","/workers/scripts/"+name+"/settings",workerToken);
    const actual=settings.bindings.filter(b=>b.type==="d1").map(b=>[b.name,b.database_id]).sort();
    assert.deepEqual(actual,config.d1_databases.map(b=>[b.binding,b.database_id]).sort());
    assert.ok(settings.bindings.every(b=>["d1","plain_text","secret_text"].includes(b.type)));
    assert.ok(settings.bindings.some(b=>b.name==="GATE"&&b.type==="secret_text"));
    assert.ok(settings.bindings.some(b=>b.name==="QA_ONLY"&&b.type==="plain_text"&&b.text==="1"));
    assert.ok(settings.bindings.some(b=>b.name==="EXPIRES"&&b.type==="plain_text"&&b.text===String(expires)));
    const origin="https://"+name+".cove-qa-reads.workers.dev";
    const call=async(path)=>{
      const r=await fetch(origin+path,{...commandOptions(path,gate),signal:AbortSignal.timeout(30000)});
      const marker=r.headers.get(PROTOCOL_HEADER);
      // Distinguish a provider/intermediary rejection or wrong deployed
      // module from an explicit rejection by the current QA Worker.
      if(marker!==PROTOCOL)throw Error("qa_transport_"+path.slice(1)+"_unmarked_http_"+r.status);
      const body=await r.json().catch(()=>null);
      if(r.status!==200||!body)throw Error("qa_worker_"+path.slice(1)+"_http_"+r.status+"_"+String(body?.error||"invalid_response").slice(0,200));
      return body;
    };
    let ready=false,last="unavailable";
    for(let i=0;i<20&&!ready;i++){
      try{const response=await call("/ready");ready=response.ready===true&&response.protocol===PROTOCOL;if(!ready)throw Error("qa_readiness_protocol_mismatch");}
      catch(e){
        last=String(e?.message||"transport");
        // Do not retry authenticated protocol denials or application errors.
        if(last.startsWith("qa_worker_")||last==="qa_readiness_protocol_mismatch")throw e;
      }
      if(!ready)await new Promise(r=>setTimeout(r,1000));
    }
    assert.ok(ready,"native QA readiness: "+last);
    report.checks.transport={protocol:PROTOCOL,authenticatedPost:true};save();
    const unauthorized=await fetch(origin+"/ready",{...commandOptions("/ready","invalid-token"),signal:AbortSignal.timeout(5000)});
    const unauthorizedLayer=await classifyUnauthorizedResponse(unauthorized);
    Object.assign(report.checks.transport,{unauthorizedDenied:true,unauthorizedLayer,unauthorizedWorkerVerified:unauthorizedLayer==="worker-http-404"});save();
    console.log("Native unauthorized denial: "+unauthorizedLayer);
    const malformed=await fetch(origin+"/ready",{...commandOptions("/ready",gate),body:"{}",signal:AbortSignal.timeout(5000)});
    assert.equal(malformed.status,400,"authenticated malformed command HTTP status");
    assert.equal(malformed.headers.get(PROTOCOL_HEADER),PROTOCOL,"authenticated malformed command must reach the Worker");
    assert.equal((await malformed.json()).error,"native_command_protocol_body");
    Object.assign(report.checks.transport,{malformedDenied:true});save();
    // The negative request may be rejected before the Worker. Re-establish
    // authenticated application identity and readiness on the very same URL.
    const afterDenial=await call("/ready");
    assert.deepEqual(afterDenial,{ready:true,protocol:PROTOCOL});
    report.checks.transport.authenticatedPostAfterDenials=true;save();
    console.log("Authenticated native POST protocol passed; seeding full-size synthetic catalog");
    for(const role of ["source","catalog"]){
      await sql(role,catalog("0001_candidate.sql"));await sql(role,DIMENSIONS);
      for(let lo=1;lo<=DOCUMENTS;lo+=2000)await sql(role,seedBatch(lo,Math.min(lo+1999,DOCUMENTS)));
      assert.equal((await one(role,"SELECT COUNT(*) n FROM catalog_search_documents")).n,DOCUMENTS);
    }
    await sql("source","ALTER TABLE asset_versions ADD COLUMN asset_id TEXT");
    await sql("source",ACTIVITY_SOURCE_SCHEMA);
    await sql("source",catalog("0002_source_revision.sql"));
    await sql("source",catalog("0006_source_document_delta.sql"));
    await sql("source",reader("0004_activity_source.sql"));
    const stamp=await one("source","SELECT epoch,revision FROM cove_query_revision");
    await sql("catalog",catalog("0004_candidate_summary.sql"));
    await sql("catalog","UPDATE cove_query_build SET state='verified',source_epoch=?,source_revision=0,verified_at=1 WHERE singleton=1",[stamp.epoch]);
    await sql("catalog",catalog("0003_candidate_seal.sql"));await sql("catalog",catalog("0005_revision_refresh.sql"));await sql("catalog",catalog("0007_target_document_delta.sql"));
    await sql("catalog",catalog("0008_target_filter_indexes.sql"));
    await sql("reader",reader("0001_target.sql"));
    await sql("reader","UPDATE cove_reader_cutover SET state='active',verified_at=1");
    await sql("reader",reader("0003_activity_target.sql"));
    await sql("source",reader("0005_projection_source.sql"));
    await sql("reader",reader("0006_projection_target.sql"));
    const readerStamp=await one("source","SELECT epoch FROM cove_reader_revision");
    await sql("reader","INSERT INTO cove_reader_projection VALUES(1,?,0,'candidate')",[readerStamp.epoch]);
    report.checks.fullSizeSeed=DOCUMENTS;save();
    console.log("Full-size fixture seeded; beginning native D1 acceptance");
    // Record an actual native current-generation tick before any mutation.
    assert.equal((await call("/tick")).refresh.state,"current");
    report.checks.nativeCurrentTick=true;save();
    console.log("Native current-generation tick passed; starting bounded delta");
    await sql("source","UPDATE catalog_search_documents SET title='Updated visible' WHERE product_id='prd_gutenberg_82246'");
    await sql("source","UPDATE catalog_search_documents SET title='Updated hidden',suppressed=1 WHERE product_id='prd_gutenberg_82247'");
    const delta=await call("/tick");assert.equal(delta.refresh.state,"delta-published");assert.equal(delta.refresh.documents,2);
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_documents")).n,DOCUMENTS);
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_fts")).n,DOCUMENTS-1);
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'updated'")).n,1);
    report.checks.delta={...delta,ftsCount:DOCUMENTS-1};save();
    console.log("Native delta passed; starting structural rebuild and restart");
    // A structural change forces a full verified rebuild. A second mutation
    // while the generation is building must restart rather than publish stale.
    await sql("source","UPDATE editions SET title='Intermediate' WHERE id='ed_gutenberg_1'");
    const first=await call("/tick");assert.notEqual(first.refresh.state,"published");
    assert.equal((await one("catalog","SELECT state FROM cove_query_build")).state,"building");
    await sql("source","UPDATE editions SET title='Final' WHERE id='ed_gutenberg_1'");
    let published=false,ticks=0;
    for(;ticks<180;ticks++){
      const x=await call("/tick");if(x.refresh.state==="published"){published=true;break;}
      if(ticks%10===0){report.checks.rebuildProgress={ticks:ticks+1,state:x.refresh.state,pages:x.refresh.pages};save();console.log("Native rebuild checkpoint",JSON.stringify(report.checks.rebuildProgress));}
      assert.ok(x.refresh.pages<=16,"bounded refresh");
      if(Date.now()>expires-120000)throw Error("qa_refresh_deadline");
    }
    assert.ok(published,"full corpus never republished");
    const live=await one("source","SELECT epoch,revision FROM cove_query_revision"),receipt=await one("catalog","SELECT state,source_epoch,source_revision FROM cove_query_build");
    assert.equal(receipt.state,"verified");assert.equal(receipt.source_epoch,live.epoch);assert.equal(receipt.source_revision,live.revision);
    assert.equal((await one("catalog","SELECT title FROM editions WHERE id='ed_gutenberg_1'")).title,"Final");
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_documents")).n,DOCUMENTS);
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_fts")).n,DOCUMENTS-1);
    assert.equal((await one("catalog","SELECT total FROM cove_query_summary")).total,DOCUMENTS-1);
    report.checks.fullRebuild={ticks:ticks+1,revision:live.revision,exactRowVerification:true,restarted:true};save();
    console.log("Native full rebuild passed; starting reading activity acceptance");
    const activity=await call("/activity");
    assert.equal(Object.values(activity.activity).length,9);
    assert.ok(Object.values(activity.activity).every(v=>v===true));report.checks.activity=activity.activity;save();
    report.passed=true;
  }catch(e){report.error=String(e?.message||"qa_failed").slice(0,300);throw e;}
  finally{save();await cleanup();rmSync(dir,{recursive:true,force:true});}
}
