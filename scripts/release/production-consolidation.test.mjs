/* eslint-disable prettier/prettier -- native production topology test, no remote calls */
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {build} from "esbuild";
const dir=mkdtempSync(join(tmpdir(),"cove-prod-enrollment-"));
await build({entryPoints:["src/storefront-strangler/production-persistence-enrollment.ts"],
  outfile:join(dir,"policy.mjs"),bundle:true,format:"esm",platform:"node"});
const p=await import(pathToFileURL(join(dir,"policy.mjs")).href);
test("Stripe-configured production schedules acknowledge only an actually empty preorder refund queue",async()=>{
 const input={action:"lease-refunds",operationId:"preorder:11111111-1111-4111-8111-111111111111",payload:{input:{workerId:"fixture-worker",limit:20,leaseSeconds:300}}};
 const empty=await p.emptyProductionPreorderRefundLease(input,async()=>false);
 assert.deepEqual(empty.result,{jobs:[]});
 await assert.rejects(()=>p.emptyProductionPreorderRefundLease(input,async()=>true),/require_provider_enrollment/);
 for(const changed of [{...input,action:"complete-refund"},{...input,payload:{input:{...input.payload.input,success:true}}}])assert.throws(()=>p.emptyProductionPreorderRefundLease(changed,async()=>false),/lease_invalid/);
});
const config=path=>JSON.parse(readFileSync(path,"utf8"));
const owner=config("wrangler.consolidated-owner.production-candidate.jsonc");
const gateway=config("wrangler.consolidated-gateway.production-candidate.jsonc");
const db=()=>({prepare(){},batch(){}});
const env={
  COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED:"1",FORE_ENVIRONMENT:"production",FORE_AUTH_MODE:"supabase",
  COVE_RIGHTS_OWNER_ENABLED:"0",COVE_RIGHTS_OWNER_PRIMARY_ID:p.PRODUCTION_PRIMARY,
  COVE_LEGAL_WRITER_PRIMARY_ID:p.PRODUCTION_PRIMARY,FORE_BACKEND_TOKEN_SHA256:"a".repeat(64),
  COVE_RIGHTS_OWNER_SECRET:"b".repeat(64),PRIMARY_DB:db(),LITERARY_CONTENT_DB:db(),
  LEGAL_AUTHORITY:{getByName(){}}
};
test("production binding roles, same namespace, no automatic activation",()=>{
  assert.equal(owner.name,"cove-legal-authority-production");
  assert.deepEqual(owner.durable_objects.bindings,[{name:"LEGAL_AUTHORITY",class_name:"CoveLegalAuthority"}]);
  assert.deepEqual(owner.migrations,[{tag:"legal-authority-production-locked-v1",new_sqlite_classes:["CoveLegalAuthority"]}]);
  assert.equal(owner.workers_dev,false);assert.equal(owner.preview_urls,false);
  assert.deepEqual(owner.routes,[]);
  assert.equal(owner.d1_databases.filter(x=>x.database_id===p.PRODUCTION_PRIMARY).length,1);
  assert.equal(owner.d1_databases.find(x=>x.binding==="LITERARY_CONTENT_DB").database_id,"400c3af3-5d40-41fd-83cc-98228e40ddac");
  assert.equal(owner.vars.COVE_RIGHTS_OWNER_ENABLED,"0");
  for(const name of ["OWNER","CRON","BIOSYNC"])assert.equal(owner.vars["COVE_PRODUCTION_PERSISTENCE_"+name+"_ENABLED"],"0");
  assert.equal(gateway.name,"cove-persistence-backend");
  assert.equal(gateway.d1_databases,undefined);assert.equal(gateway.durable_objects,undefined);
  assert.equal(gateway.r2_buckets,undefined);assert.equal(gateway.triggers,undefined);
  assert.deepEqual(gateway.services,[{binding:"BUSINESS_OWNER",service:owner.name,entrypoint:"CoveBusinessEntrypoint"}]);
  assert.equal(gateway.vars.COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED,"0");
  assert.equal(owner.triggers,undefined);
  assert.deepEqual(p.PRODUCTION_SCHEDULES,JSON.parse(readFileSync("wrangler.backend.production.toml","utf8").match(/^crons = (\[[^\n]+\])$/m)[1]));
});
test("production enrollment never accepts QA, positive grants, a competing database or plaintext backend token",()=>{
  assert.equal(p.productionPersistenceEnrolled(env),true);
  for(const x of [
    {COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED:"0"},{FORE_ENVIRONMENT:"staging"},
    {COVE_SSR_STAGING:"1"},{COVE_RIGHTS_OWNER_ENABLED:"1"},
    {COVE_RIGHTS_OWNER_PRIMARY_ID:"969f1ea0-5f57-4f3a-aa25-9c74e58f5af3"},
    {COVE_RIGHTS_OWNER_TEST_EXPIRES_AT:String(Date.now()+60000)},
    {FORE_BACKEND_TOKEN:"plaintext"},{FORE_AUTH_MODE:"development"},
    {FORE_BACKEND_TOKEN_SHA256:"b".repeat(64)},{DB:db()},{EXTRA:db()},
    {LITERARY_CONTENT_DB:env.PRIMARY_DB},{COVE_QA_OWNER_UNBOUND_READ_ENABLED:"1"},
    {COVE_PUBLICATION_COMMANDS_ENABLED:"1"},{COVE_LEGAL_CONSUMER_STAGE_ENABLED:"1"}
  ])assert.equal(p.productionPersistenceEnrolled({...env,...x}),false,JSON.stringify(Object.keys(x)));
});
test("only exact nonauthorizing operations; storefront, delivery and payments denied",()=>{
  const req=(path,method="GET")=>new Request("https://fixture.invalid"+path,{method});
  assert.equal(p.maintenanceBusinessRoute(req("/__cove/health")),true);
  for(const path of ["/api/fore/health/live","/api/fore/health/ready","/api/fore/service-status"]){
    assert.equal(p.maintenanceBusinessRoute(req(path)),true,path);
    assert.equal(p.maintenanceBusinessRoute(req(path,"POST")),false,path);
    assert.equal(p.maintenanceBusinessRoute(req(path+"?x=1")),false,path);
  }
  assert.equal(p.maintenanceBusinessRoute(req("/api/fore/reader/settings","POST")),true);
  for(const path of ["/api/fore/catalog","/api/fore/storefront/context","/api/fore/commerce/checkout","/api/fore/library","/api/fore/reader/content","/api/fore/reader/settings?x=1","/__cove/health/","/api/fore/admin/rights","/api/fore/reader%2fsettings"])
    assert.equal(p.maintenanceBusinessRoute(req(path)),false,path);
  assert.equal(p.maintenanceBusinessRoute(req("/api/fore/reader/settings","DELETE")),false);
});
test("BioSync distinct credential and fixed request shape",async()=>{
  const key="synthetic-biosync-client-credential";
  const digest=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key))).toString("hex");
  assert.equal(await p.checkToken(key,digest),true);
  assert.equal(await p.checkToken(key+"x",digest),false);
  assert.equal(p.productionBiosyncEnrolled({...env,COVE_PRODUCTION_PERSISTENCE_BIOSYNC_ENABLED:"1",
    COVE_BIOSYNC_CLIENT_TOKEN_SHA256:digest,BUCKET:{get(){}}}),true);
  assert.equal(p.productionBiosyncEnrolled({...env,COVE_PRODUCTION_PERSISTENCE_BIOSYNC_ENABLED:"1",
    COVE_BIOSYNC_CLIENT_TOKEN_SHA256:env.FORE_BACKEND_TOKEN_SHA256,BUCKET:{get(){}}}),false);
  const req=new Request("https://fixture.invalid"+p.BIOSYNC_PATH,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+key},body:"{}"});
  assert.equal(p.productionBiosyncRequest(req),true);
  assert.equal(p.productionBiosyncRequest(new Request(req.url)),false);
  assert.equal(p.productionOwnerInternalRequest(req,env.COVE_RIGHTS_OWNER_SECRET),false);
});
process.on("exit",()=>rmSync(dir,{recursive:true,force:true}));

test("consolidated transition preserves named BioSync and literary budget without enrolling both modes",()=>{
  const configured={...env,COVE_PRODUCTION_PERSISTENCE_BIOSYNC_ENABLED:"1",
    COVE_BIOSYNC_CLIENT_TOKEN_SHA256:"c".repeat(64),BUCKET:{get(){}}};
  assert.equal(p.productionNamedBiosyncEnrolled(configured),true);
  assert.equal(p.productionLiteraryBudgetEnrolled(configured),true);
  assert.equal(p.productionLiteraryBudgetEnrolled(env),true);
  assert.equal(p.productionNamedBiosyncEnrolled(env),false);
  for(const patch of [{COVE_PRODUCTION_BIOSYNC_BRIDGE_ENABLED:"1"},
    {COVE_RIGHTS_OWNER_ENABLED:"1"},{COVE_SSR_STAGING:"1"},{DB:db()},
    {LITERARY_CONTENT_DB:env.PRIMARY_DB},{COVE_QA_SCHEDULE_OWNER_ENABLED:"1"}]){
    assert.equal(p.productionNamedBiosyncEnrolled({...configured,...patch}),false);
    assert.equal(p.productionLiteraryBudgetEnrolled({...configured,...patch}),false);
  }
});

test("maintenance publication recovery proves absence and cannot claim pending positive work",()=>{
  const operationId="publication-recovery:00000000-0000-4000-8000-000000000001";
  let checks=0;
  assert.deepEqual(p.emptyProductionPublicationRecovery({operationId},()=>{checks++;return false;}),{
    schema:"cove.publication-recovery.v1",ownerFirst:true,operationId,checked:0,recovered:0,blocked:0
  });
  assert.equal(checks,1);
  assert.throws(()=>p.emptyProductionPublicationRecovery({operationId},()=>true),/requires_authority/);
  assert.throws(()=>p.emptyProductionPublicationRecovery({operationId},()=>{throw Error("missing journal");}),/missing journal/);
  for(const raw of [null,[],{}, {operationId:""},{operationId:"x".repeat(97)},{operationId,sql:"SELECT 1"}]){
    assert.throws(()=>p.emptyProductionPublicationRecovery(raw,()=>{checks++;return false;}),/invalid/);
  }
  assert.equal(checks,1);
  const source=readFileSync("src/storefront-strangler/production-consolidated-owner.worker.ts","utf8");
  assert.ok(source.includes("WHERE state='pending' OR published_epoch IS NULL LIMIT 1"));
  assert.match(source,/if\s*\(\s*route\s*===\s*OWNER_PUBLICATION_RECOVERY_PATH\s*\)/);
  assert.match(source,/if\s*\(\s*x\.cron\s*!==\s*"41 4 \* \* \*"/);
  assert.match(source,/new URL\(request\.url\)\.origin\s*!==\s*"https:\/\/legal-authority\.internal"/);
});

test("recovery detail reads use one fenced native batch with no cross-request reuse",async()=>{
  await build({entryPoints:["src/storefront-strangler/production-recovery-read-batch.ts"],outfile:join(dir,"read-batch.mjs"),bundle:true,format:"esm",platform:"node"});
  const {recoveryReadBatch}=await import(pathToFileURL(join(dir,"read-batch.mjs")).href);
  const calls=[];
  const make=(sql,values=[])=>({
    sql,values,bind:(...next)=>make(sql,next),
    first:async()=>{throw Error("unexpected singleton read")},
    all:async()=>{throw Error("unexpected singleton read")},
    run:async()=>{calls.push("run");return {success:true}}
  });
  const db={prepare:sql=>make(sql),batch:async statements=>{calls.push(statements.map(s=>s.values[0]));return statements.map(s=>({success:true,results:[{value:s.values[0]}]}))}};
  const left=recoveryReadBatch(db),right=recoveryReadBatch(db);
  const values=await Promise.all([left.prepare("SELECT ?").bind(1).first(),left.prepare("SELECT ?").bind(2).all(),right.prepare("SELECT ?").bind(3).first()]);
  assert.deepEqual(values,[{value:1},{success:true,results:[{value:2}]},{value:3}]);
  assert.deepEqual(calls,[[1,2],[3]]);
  await left.prepare("UPDATE fixture SET value=?").bind(4).run();
  assert.deepEqual(calls.at(-1),"run");
  const broken=recoveryReadBatch({...db,batch:async()=>[]});
  const failures=await Promise.allSettled([broken.prepare("SELECT ?").bind(1).first(),broken.prepare("SELECT ?").bind(2).all()]);
  assert.ok(failures.every(f=>f.status==="rejected"));
});

test("recovery literary access cannot be forged or reused across books or markets",async()=>{
  await build({entryPoints:["src/storefront-strangler/production-recovery-literary-access.ts"],outfile:join(dir,"literary-read.mjs"),bundle:true,format:"esm",platform:"node"});
  const {mintRecoveryLiteraryRead,hasRecoveryLiteraryRead}=await import(pathToFileURL(join(dir,"literary-read.mjs")).href);
  const receipt=mintRecoveryLiteraryRead("prd_gutenberg_84","US");
  assert.equal(hasRecoveryLiteraryRead(receipt,"prd_gutenberg_84","US"),true);
  for(const [token,id,territory] of [[{},"prd_gutenberg_84","US"],[receipt,"prd_gutenberg_85","US"],[receipt,"prd_gutenberg_84","AU"]])
    assert.equal(hasRecoveryLiteraryRead(token,id,territory),false);
  assert.throws(()=>mintRecoveryLiteraryRead("prd_paid","US"));
});

test("quarantine permits only exact soundtrack operations and the public verification key",async()=>{
  await build({entryPoints:["src/storefront-strangler/production-quarantine-owner.ts"],outfile:join(dir,"quarantine-routes.mjs"),bundle:true,format:"esm",platform:"node"});
  const {quarantineBusinessRoute}=await import(pathToFileURL(join(dir,"quarantine-routes.mjs")).href);
  const request=(path,method="GET")=>new Request("https://fixture.invalid"+path,{method});
  for(const path of ["/api/fore/admin/soundtracks?status=pending_review&automation=1&limit=8","/api/fore/admin/soundtracks/recordings/cm_42","/api/fore/admin/music-profiles/status","/api/fore/admin/music-profiles/scene-due","/api/fore/offline-epub/verification-key","/api/fore/soundtracks/recordings/cm_42/profile"])
    assert.equal(quarantineBusinessRoute(request(path)),true,path);
  for(const path of ["/api/fore/admin/soundtracks/seed-commons","/api/fore/admin/soundtracks/import-next","/api/fore/admin/soundtracks/recordings/cm_42",...["seed","claim","complete","fail","scene-complete"].map(x=>"/api/fore/admin/music-profiles/"+x)])
    assert.equal(quarantineBusinessRoute(request(path,"POST")),true,path);
  for(const [path,method] of [["/api/fore/admin/rights","GET"],["/api/fore/reader/content","GET"],["/api/fore/offline-epub/verification-key","POST"],["/api/fore/admin/music-profiles/claim","GET"],["/api/fore/admin/music-profiles/scene-complete","GET"],["/api/fore/admin/music-profiles/scene-due","POST"],["/api/fore/admin/music-profiles/scene-due?x=1","GET"],["/api/fore/admin/soundtracks/import-next?x=1","POST"],["/api/fore/admin/soundtracks/recordings/cm_42/audio","GET"],["/api/fore/admin/soundtracks/recordings/cm_42","DELETE"],["/api/fore/admin/soundtracks/recordings/cm_42/extra","POST"],["/api/fore/admin/soundtracks/recordings/cm_%34%32","POST"]])
    assert.equal(quarantineBusinessRoute(request(path,method)),false,path);
});

test("large EPUB transport admits above 25 MiB but rejects oversized or truncated streams",async()=>{
  await build({entryPoints:["src/features/fore/epub-limits.ts"],outfile:join(dir,"epub-limits.mjs"),bundle:true,format:"esm",platform:"node"});
  const {readReaderEpub,MAX_READER_EPUB_BYTES}=await import(pathToFileURL(join(dir,"epub-limits.mjs")).href);
  const stream=(count)=>new ReadableStream({pull(c){if(count-- >0)c.enqueue(new Uint8Array(1024*1024).fill(7));else c.close();}});
  const bytes=await readReaderEpub(new Response(stream(26),{headers:{"content-length":String(26*1024*1024)}}));
  assert.equal(bytes.length,26*1024*1024);
  assert.equal(bytes.at(-1),7);
  await assert.rejects(()=>readReaderEpub(new Response(stream(1),{headers:{"content-length":String(MAX_READER_EPUB_BYTES+1)}})),{status:413});
  await assert.rejects(()=>readReaderEpub(new Response(stream(1),{headers:{"content-length":String(2*1024*1024)}})),{status:400});
  await assert.rejects(()=>readReaderEpub(new Response(stream(61))),{status:413});
});
test("reader recovery admits private state and exact legacy audio routes, not compute or paid grants",async()=>{
  const {quarantineBusinessRoute,quarantineLegacyAudioRoute}=await import(pathToFileURL(join(dir,"quarantine-routes.mjs")).href);
  const req=(p,m="GET")=>new Request("https://fixture.invalid/api/fore"+p,{method:m});
  assert.equal(quarantineBusinessRoute(req("/account/collection?kind=annotations")),true);
  assert.equal(quarantineBusinessRoute(req("/annotations/00000000-0000-4000-8000-000000000029","PATCH")),true);
  for(const [p,m] of [["/audiobooks?bookId=1342","GET"],["/audio/pg-20686","GET"],["/audio/pg-20686/tracks/01","HEAD"],["/audio/pg-20686/text","GET"],["/biosync/1342","PUT"],["/audio/pg-20686/playback","PUT"]])assert.equal(quarantineLegacyAudioRoute(req(p,m)),true,p);
  for(const [p,m] of [["/pipeline/claim","POST"],["/audio/ca_paid/tracks/01","GET"],["/audio/pg-20686/prepare/01","POST"],["/audio/pg-20686/text","POST"],["/audio/pg-20686/tracks/01?territory=US","GET"]])assert.equal(quarantineLegacyAudioRoute(req(p,m)),false,p);
});
