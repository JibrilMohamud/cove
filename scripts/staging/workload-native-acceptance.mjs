/* eslint-disable prettier/prettier -- Protected, run-scoped native D1 acceptance. */
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {execFileSync} from "node:child_process";
import {mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from "node:fs";
import {build} from "esbuild";
import {createQaApi} from "./workload-native-api.mjs";
import {MAILBOX_PROTOCOL,CRON,REBUILD_BATCH,COMMAND_INSERT,COMMAND_READ,decodeCommandReceipt} from "./workload-native-mailbox.mjs";
import {DOCUMENTS} from "./workload-native-fixture.mjs";
import {SEED_ROLES,seedDatabaseName,seedDigest,sealIsCurrent,seedFullFixture,verifySeededState,MARKER_SCHEMA,MARKER_READ,SEED_ROWS_WRITTEN,RUN_ROWS_WRITTEN} from "./workload-native-seed.mjs";
import {checkAccount} from "../billing/spend-guard.mjs";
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
const pathOf=role=>{const id=state.databases[role];assert.match(id||"",/^[a-f0-9-]{36}$/);return "/d1/database/"+id;};
let apiDeadline=Date.now()+63*60000;
const controlApi=createQaApi({base:apiBase,onThrottle:event=>{
  const info=report.apiThrottle??={count:0,recent:[]};
  info.count++;info.recent.push(event);if(info.recent.length>20)info.recent.shift();
  console.warn("Protected QA API throttle",JSON.stringify(event));save();
}});
const api=(method,path,token,body,absent=false,options={})=>controlApi(method,path,token,body,absent,{...options,deadline:Math.min(apiDeadline,options.deadline??Infinity)});
async function sql(role,sql,params=[],options={}){
  const rows=await api("POST",pathOf(role)+"/query",d1Token,{sql,params},false,{operation:role+"_query",...options});
  assert.ok(Array.isArray(rows)&&rows.length&&rows.every(x=>x.success===true),"QA D1 statement failed");return rows[0].results;
}
const one=async(role,query)=>(await sql(role,query,[],{replaySafe:true,operation:role+"_read"}))[0];
// The full-size corpus lives in three persistent QA databases sealed once
// (~5.2M rows written) and restored with D1 Time Travel before every run, so
// a run writes only its own ~3.7M rows instead of ~8.6M.
async function seededDatabases(){
  const digest=seedDigest(),found={};
  for(const role of SEED_ROLES){
    const listed=await api("GET","/d1/database?name="+encodeURIComponent(seedDatabaseName(role))+"&per_page=100",d1Token);
    const exact=(listed||[]).filter(d=>d.name===seedDatabaseName(role));
    assert.ok(exact.length<=1,"duplicate seed database "+role);
    if(exact[0]){assert.match(exact[0].uuid||"",/^[a-f0-9-]{36}$/);found[role]=exact[0].uuid;}
  }
  const markers=[];
  if(Object.keys(found).length===SEED_ROLES.length){
    for(const role of SEED_ROLES){
      state.databases[role]=found[role];
      try{markers.push((await sql(role,MARKER_READ,[],{replaySafe:true,operation:role+"_seal_read"}))[0]);}catch{markers.push(null);}
    }
  }
  const reuse=sealIsCurrent(markers,digest,Date.now());
  // Spend guard: this run (plus a reseed if needed) must fit in the QA
  // account's included D1 writes, so it can never create an overage.
  const budget=await checkAccount({name:"qa",token:env.CLOUDFLARE_ANALYTICS_TOKEN,maxCycleUsd:0,reserve:{d1RowsWritten:RUN_ROWS_WRITTEN+(reuse?0:SEED_ROWS_WRITTEN)}});
  report.checks.spendGuard={cycleStart:budget.cycleStart,cycleUsd:Number(budget.cycleUsd.toFixed(2)),reseed:!reuse};save();
  if(!budget.ok)throw Error("qa_spend_guard: "+budget.problems.join("; "));
  if(reuse){
    const restoreAt=markers[0].restore_at,timestamp=new Date(restoreAt).toISOString();
    for(const role of SEED_ROLES)
      await api("POST",pathOf(role)+"/time_travel/restore?timestamp="+encodeURIComponent(timestamp),d1Token,undefined,false,{replaySafe:true,operation:"seed_restore_"+role});
    // A previous run leaves mailbox rows and mutated titles behind, so this
    // proves the restore happened (retried in case it completes async).
    for(let attempt=1;;attempt++){
      try{
        for(const role of SEED_ROLES){
          const m=(await sql(role,MARKER_READ,[],{replaySafe:true,operation:role+"_seal_verify"}))[0];
          assert.ok(m&&m.digest===digest&&m.restore_at===restoreAt,"restored seal mismatch "+role);
        }
        await verifySeededState({one});break;
      }catch(e){if(attempt>=12)throw e;await new Promise(r=>setTimeout(r,10000));}
    }
    report.checks.seed={mode:"restored",digest,restoreAt:timestamp};save();
    console.log("Sealed full-size fixture restored from",timestamp);
    return;
  }
  // Reseed: replace only the exact persistent seed databases.
  for(const role of SEED_ROLES){
    const id=found[role];
    if(id){
      const d=await api("GET","/d1/database/"+id,d1Token,undefined,true);
      if(d){assert.equal(d.name,seedDatabaseName(role));await api("DELETE","/d1/database/"+id,d1Token,undefined,true,{replaySafe:true,operation:"seed_replace_delete"});}
    }
    const d=await api("POST","/d1/database",d1Token,{name:seedDatabaseName(role),primary_location_hint:"enam"});
    assert.equal(d.name,seedDatabaseName(role));assert.match(d.uuid||"",/^[a-f0-9-]{36}$/);
    state.databases[role]=d.uuid;persist();
  }
  console.log("Seeding full-size synthetic catalog once; later runs restore it");
  await seedFullFixture({sql,one,progress:p=>{report.checks.seedProgress=p;save();console.log("Synthetic seed checkpoint",JSON.stringify(p));}});
  await verifySeededState({one});
  // Seal: every database records the same restore point, taken after the
  // seal is written and before this run's first mutation.
  const restoreAt=Date.now()+60000;
  for(const role of SEED_ROLES){
    await sql(role,MARKER_SCHEMA);
    await sql(role,"INSERT INTO cove_workload_seed_marker VALUES(1,?,?)",[digest,restoreAt]);
  }
  await new Promise(r=>setTimeout(r,Math.max(0,restoreAt-Date.now())+5000));
  report.checks.seed={mode:"reseeded",digest,restoreAt:new Date(restoreAt).toISOString()};save();
}
async function cleanup(){
  apiDeadline=Date.now()+5*60000;
  const failures=[];
  // Only exact names created in this run and verified QA IDs are removable.
  if(state.worker){
    try{
      const settings=await api("GET","/workers/scripts/"+name+"/settings",workerToken,undefined,true);
      if(settings){
        await api("POST","/workers/scripts/"+name+"/subdomain",workerToken,{enabled:false,previews_enabled:false},false,{replaySafe:true,operation:"cleanup_disable"});
        await api("PUT","/workers/scripts/"+name+"/schedules",workerToken,[],false,{replaySafe:true,operation:"cleanup_schedules"});
        const schedules=await api("GET","/workers/scripts/"+name+"/schedules",workerToken);
        assert.deepEqual(schedules.schedules,[]);
        await api("DELETE","/workers/scripts/"+name,workerToken,undefined,true,{replaySafe:true,operation:"cleanup_worker_delete"});
      }
      assert.equal(await api("GET","/workers/scripts/"+name+"/settings",workerToken,undefined,true),null);
      state.worker=false;persist();
    }catch{failures.push("worker");}
  }
  // The sealed seed databases persist across runs; the next run restores them.
  report.cleanupVerified=!failures.length&&!state.worker;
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
    await seededDatabases();
    for(const role of SEED_ROLES){
      const check=await api("GET",pathOf(role),d1Token);
      assert.equal(check.name,seedDatabaseName(role));assert.equal(check.uuid,state.databases[role]);
    }
    await build({entryPoints:["scripts/staging/workload-native.worker.mjs"],bundle:true,format:"esm",platform:"browser",target:"es2022",outfile:dir+"/worker.mjs"});
    const runKey=randomBytes(32).toString("hex"),expires=Date.now()+62*60000;
    apiDeadline=Math.min(apiDeadline,expires-120000);
    const config={name,account_id:account,main:"worker.mjs",compatibility_date:"2026-11-15",workers_dev:false,preview_urls:false,routes:[],observability:{enabled:false},vars:{QA_ONLY:"1",EXPIRES:String(expires),QA_RUN_KEY:runKey},d1_databases:Object.entries(state.databases).map(([role,database_id])=>({binding:role.toUpperCase(),database_id,database_name:seedDatabaseName(role)}))};
    writeFileSync(dir+"/wrangler.jsonc",JSON.stringify(config),{mode:0o600});
    // Track before deployment: cleanup is run-scoped even if Wrangler returns an error.
    state.worker=true;persist();
    try{execFileSync("npm",["exec","--yes","--package=wrangler@4.151.0","--","wrangler","deploy","--config",dir+"/wrangler.jsonc"],{env:{...env,CLOUDFLARE_API_TOKEN:workerToken,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_SEND_METRICS:"false"},stdio:"pipe",timeout:180000});}
    catch{throw Error("qa_worker_deploy_failed");}
    const settings=await api("GET","/workers/scripts/"+name+"/settings",workerToken);
    const actual=settings.bindings.filter(b=>b.type==="d1").map(b=>[b.name,b.database_id]).sort();
    assert.deepEqual(actual,config.d1_databases.map(b=>[b.binding,b.database_id]).sort());
    assert.equal(settings.bindings.length,6);
    assert.ok(settings.bindings.every(b=>["d1","plain_text"].includes(b.type)));
    assert.ok(settings.bindings.some(b=>b.name==="QA_RUN_KEY"&&b.type==="plain_text"&&b.text===runKey));
    assert.ok(settings.bindings.some(b=>b.name==="QA_ONLY"&&b.type==="plain_text"&&b.text==="1"));
    assert.ok(settings.bindings.some(b=>b.name==="EXPIRES"&&b.type==="plain_text"&&b.text===String(expires)));
    // No workers.dev endpoint or preview URL: the native Worker is invoked
    // by a Cloudflare control-plane Cron Trigger, not public HTTP.
    const subdomain=await api("GET","/workers/scripts/"+name+"/subdomain",workerToken);
    assert.equal(subdomain.enabled,false);assert.equal(subdomain.previews_enabled,false);
    const schedules=await api("PUT","/workers/scripts/"+name+"/schedules",workerToken,[{cron:CRON}]);
    assert.deepEqual(schedules.schedules.map(s=>s.cron),[CRON]);
    const scheduled=await api("GET","/workers/scripts/"+name+"/schedules",workerToken);
    assert.deepEqual(scheduled.schedules.map(s=>s.cron),[CRON]);
    report.checks.transport={protocol:MAILBOX_PROTOCOL,workersDevDisabled:true,previewDisabled:true,scheduleVerified:true};save();
    let seq=0;
    const call=async(path)=>{
      const command=path.slice(1),id=++seq;
      assert.ok(["ready","tick","rebuild","activity"].includes(command));
      const until=Math.min(expires-120000,Date.now()+(command==="ready"?18*60000:4*60000));
      await sql("source",COMMAND_INSERT+" ON CONFLICT(id) DO NOTHING",[id,runKey,command],{replaySafe:true,deadline:until,operation:"mailbox_insert_"+command});
      let last="pending";
      while(Date.now()<until){
        const rows=await sql("source",COMMAND_READ,[id,runKey],{replaySafe:true,deadline:until,operation:"mailbox_poll_"+command});
        assert.equal(rows.length,1,"native mailbox command missing");
        const row=rows[0];last=row.state;
        const result=decodeCommandReceipt(row,id,command);
        if(result!==null)return result;
        await new Promise(r=>setTimeout(r,4000));
      }
      throw Error("native_mailbox_timeout_"+command+"_"+last);
    };
    const ready=await call("/ready");assert.deepEqual(ready,{ready:true,protocol:MAILBOX_PROTOCOL});
    report.checks.transport.nativeScheduledReady=true;save();
    console.log("Private scheduled native bindings verified on the sealed full-size fixture");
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
    const deltaLanguage=await one("catalog","SELECT categories,source_revision FROM cove_query_language_categories WHERE language='en'");
    assert.equal(deltaLanguage.source_revision,delta.refresh.revision);
    assert.deepEqual(JSON.parse(deltaLanguage.categories),[{value:"Fiction",count:DOCUMENTS-1}]);
    report.checks.delta={...delta,ftsCount:DOCUMENTS-1,languageSummaryVerified:true};save();
    console.log("Native delta passed; starting structural rebuild and restart");
    // A structural change forces a full verified rebuild. A second mutation
    // while the generation is building must restart rather than publish stale.
    await sql("source","UPDATE editions SET title='Intermediate' WHERE id='ed_gutenberg_1'");
    const first=await call("/tick");assert.notEqual(first.refresh.state,"published");
    assert.equal((await one("catalog","SELECT state FROM cove_query_build")).state,"building");
    await sql("source","UPDATE editions SET title='Final' WHERE id='ed_gutenberg_1'");
    let published=false,ticks=0;
    while(!published&&ticks<180){
      const batch=await call("/rebuild");
      assert.ok(Array.isArray(batch.ticks)&&batch.ticks.length>=1&&batch.ticks.length<=REBUILD_BATCH);
      for(const [i,x] of batch.ticks.entries()){
        ticks++;assert.ok(ticks<=180,"full corpus rebuild tick budget");
        assert.ok(Number.isInteger(x.refresh.pages)&&x.refresh.pages>=0&&x.refresh.pages<=16,"bounded refresh");
        if(x.refresh.state==="published"){assert.equal(i,batch.ticks.length-1);published=true;}
      }
      const last=batch.ticks.at(-1);
      report.checks.rebuildProgress={ticks,state:last.refresh.state,pages:last.refresh.pages};save();
      console.log("Native rebuild checkpoint",JSON.stringify(report.checks.rebuildProgress));
      if(Date.now()>expires-120000)throw Error("qa_refresh_deadline");
    }
    assert.ok(published,"full corpus never republished");
    const live=await one("source","SELECT epoch,revision FROM cove_query_revision"),receipt=await one("catalog","SELECT state,source_epoch,source_revision FROM cove_query_build");
    assert.equal(receipt.state,"verified");assert.equal(receipt.source_epoch,live.epoch);assert.equal(receipt.source_revision,live.revision);
    assert.equal((await one("catalog","SELECT title FROM editions WHERE id='ed_gutenberg_1'")).title,"Final");
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_documents")).n,DOCUMENTS);
    assert.equal((await one("catalog","SELECT COUNT(*) n FROM catalog_search_fts")).n,DOCUMENTS-1);
    assert.equal((await one("catalog","SELECT total FROM cove_query_summary")).total,DOCUMENTS-1);
    const finalLanguage=await one("catalog","SELECT categories,source_epoch,source_revision FROM cove_query_language_categories WHERE language='en'");
    assert.equal(finalLanguage.source_epoch,live.epoch);assert.equal(finalLanguage.source_revision,live.revision);
    assert.deepEqual(JSON.parse(finalLanguage.categories),[{value:"Fiction",count:DOCUMENTS-1}]);
    report.checks.fullRebuild={ticks,revision:live.revision,exactRowVerification:true,restarted:true,languageSummaryVerified:true};save();
    console.log("Native full rebuild passed; starting reading activity acceptance");
    const activity=await call("/activity");
    assert.equal(Object.values(activity.activity).length,9);
    assert.ok(Object.values(activity.activity).every(v=>v===true));report.checks.activity=activity.activity;save();
    report.passed=true;
  }catch(e){report.error=String(e?.message||"qa_failed").slice(0,300);throw e;}
  finally{save();await cleanup();rmSync(dir,{recursive:true,force:true});}
}
