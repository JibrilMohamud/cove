/* eslint-disable prettier/prettier -- Ephemeral private paid-owner proof; never route production or trust caller price. */
import {waitForBindingPropagation,reportBindingFailure} from "./qa-binding-preflight.mjs";
import assert from "node:assert/strict";
import {cohortTimesPass} from "../performance/canonical-stage-thresholds.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {randomBytes,createHash,generateKeyPairSync} from "node:crypto";
import {pathToFileURL} from "node:url";
import {readPaidOwnerFence,paidOwnerRollbackEvidence} from "./paid-owner-rollback-evidence.mjs";
import {checkedPaidQaCredentials,paidQaApiTokenFor,paidQaWranglerTokenFor,QA_ACCOUNT,QA_PAID_D1,QA_SCHEMA_SOURCE_D1,PRODUCTION_ACCOUNT,PRODUCTION_D1} from "./paid-qa-cloudflare-credentials.mjs";
import {syntheticD1GatewayConfig} from "./synthetic-qa-d1-gateway-config.mjs";
import {awaitPaidQaGatewayReadiness,retryableQaBootstrapRead} from "./paid-qa-gateway-readiness.mjs";
import {stabilizePrivatePaidQaIngress} from "./paid-qa-ingress-readiness.mjs";
import {bindPaidQaTemplateToIsolatedPrimary} from "./paid-qa-template-binding.mjs";
import {isPaidOwnerQaSchemaTable} from "./paid-owner-schema-policy.mjs";
import {preparePaidQaRetailCatalog} from "./paid-qa-retail-catalog.mjs";
import {prepareConsolidatedBusinessFixture,consolidatedPaidConfigs,proveHostedBusiness} from "./paid-consolidated-business-qa.mjs";
import {provisionPublishedQaAudio} from "./provision-original-audio-qa.mjs";
import JSZip from "jszip";
import {build} from "esbuild";
import {spawnSync,spawn} from "node:child_process";
import {createServer} from "node:http";

// A GitHub Actions rerun reuses GITHUB_RUN_ID. Isolate fresh synthetic
// payments, owners and order idempotency keys by the actual attempt as well.
// Never reuse a prior attempt's potentially paid or refunded QA order.
const runId=process.env.GITHUB_RUN_ID+"-"+(process.env.GITHUB_RUN_ATTEMPT||"1");
const qaCredentials=checkedPaidQaCredentials(process.env);
const account=process.env.CLOUDFLARE_ACCOUNT_ID;
assert.match(runId||"",/^\d{8,15}-\d{1,5}$/);
assert.match(account||"",/^[a-f0-9]{32}$/);
assert.equal(account,QA_ACCOUNT);
assert.notEqual(account,PRODUCTION_ACCOUNT);
assert.notEqual(QA_PAID_D1,PRODUCTION_D1);
assert.notEqual(QA_SCHEMA_SOURCE_D1,PRODUCTION_D1);
assert.equal(qaCredentials.run,runId);
const stripeSecret=process.env.COVE_SANDBOX_SECRET_KEY||"";
assert.match(stripeSecret,/^(?:sk|rk|rkcs)_test_[A-Za-z0-9]+$/,"Independent owner requires a real TEST Stripe credential");
const interruptTrigger="qa_settlement_interrupt_"+runId.replaceAll("-","_");
let interruptTriggerCreated=false;
const ownerName="cove-paid-legal-owner-"+runId;
const callerName="cove-paid-legal-caller-"+runId;
const businessName="cove-paid-business-gateway-"+runId;
const businessToken=randomBytes(32).toString("hex");
const businessHash=createHash("sha256").update(businessToken).digest("hex");
const businessOrigin="https://"+businessName+".cove-qa-reads.workers.dev";
const writerName="cove-paid-legal-writer-"+runId;
const settlementName="cove-paid-settlement-qa-"+runId;
const gatewayName="cove-paid-d1-gateway-"+runId;
const gatewayOrigin="https://"+gatewayName+".cove-qa-reads.workers.dev";
const gatewayGate=randomBytes(32).toString("hex");
const mediaBucketName="cove-paid-private-media-qa";
const mediaKey=name=>"qa/"+runId+"/"+name;
const settlementOrigin="https://"+settlementName+".cove-qa-reads.workers.dev";
const origin="https://"+callerName+".cove-qa-reads.workers.dev";
const primary=QA_PAID_D1;
const primaryName="cove-qa-paid-owner-primary-20261122";
const gate=randomBytes(32).toString("hex");
const secret=randomBytes(32).toString("hex");
const journalVersion=randomBytes(32).toString("hex");
const rehearseRollback=process.env.COVE_QA_REHEARSE_OWNER_ROLLBACK==="1";
if(rehearseRollback){
  assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(process.env.GITHUB_REF,"refs/heads/main");
  assert.equal(process.env.GITHUB_REPOSITORY,"JibrilMohamud/cove");
  assert.match(process.env.GITHUB_SHA||"",/^[a-f0-9]{40}$/);
  assert.equal(process.env.COVE_REVIEWED_MAIN_SHA,process.env.GITHUB_SHA);
  assert.equal(process.env.COVE_PAID_ROLLBACK_PROTECTED,"cove-production-release-audit");
}
const writerSecret=randomBytes(32).toString("hex");
let expires=Date.now()+12*60_000;
const temp=fs.mkdtempSync(path.join(process.cwd(),".cove-paid-proof-"));
const ownerCfg=path.join(process.cwd(),".cove-paid-owner-proof-"+runId+".jsonc");
const callerCfg=path.join(process.cwd(),".cove-paid-caller-proof-"+runId+".jsonc");
const businessCfg=path.join(process.cwd(),".cove-paid-business-gateway-"+runId+".jsonc");
const writerCfg=path.join(process.cwd(),".cove-paid-writer-proof-"+runId+".jsonc");
const settlementCfg=path.join(process.cwd(),".cove-paid-settlement-proof-"+runId+".jsonc");
const gatewayCfg=path.join(process.cwd(),".cove-paid-d1-gateway-"+runId+".jsonc");
const test={
  productId:"prd_paid_qa_20261027",
  entitlementId:"ent_paid_qa_20261027",
  userId:"user_paid_qa_20261027",
  orderId:"order_paid_qa_20261027",
};
const cli=(args)=>{
  const result=spawnSync("npm",["exec","--yes","--package=wrangler@4.151.0","--","wrangler",...args],{
    encoding:"utf8",timeout:160000,env:{...process.env,
      CLOUDFLARE_API_TOKEN:paidQaWranglerTokenFor(args,qaCredentials),CLOUDFLARE_SEND_METRICS:"false"}
  });
  if(result.status!==0)throw Error("wrangler_"+args[0]+"_failed "+
    String(result.stderr||"").replace(/Bearer\s+\S+/g,"Bearer [redacted]").slice(-450));
};
// Exact approved source-schema SELECT: the ONLY query allowed a bounded 404
// propagation retry; mutating SQL is never replayed on uncertain transport.
const qaReadinessSchemaSql="SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('table','index') ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END,name LIMIT 40 OFFSET ?";
const api=async(method,resource,body)=>{
  // Synthetic database access is executed through the temporary, signed
  // Worker binding. No D1 Write account token is present in this QA job.
  if(resource.startsWith("/d1/")){
    const source="/d1/database/"+schemaSource+"/query";
    const target="/d1/database/"+primary+"/query";
    assert.equal(method,"POST");
    assert.ok(resource===source||resource===target,
      "Only the two fixed synthetic D1 fixtures can be queried");
    // Routes may propagate across colos after one initial positive POST.
    // Retry only the two reviewed exact first-contact sqlite_master SELECTs.
    // Any uncertain DDL, INSERT, UPDATE, refund or owner write fails closed.
    const retryableRead=retryableQaBootstrapRead(resource,body,
      source,target,qaReadinessSchemaSql);
    for(let attempt=0;attempt<5;attempt++){
      const response=await fetch(gatewayOrigin+"/__query",{
        method:"POST",headers:{"authorization":"Bearer "+gatewayGate,
          "content-type":"application/json"},
        body:JSON.stringify({database:resource===source?"schema":"qa",
          sql:body?.sql,params:body?.params||[]}),
        signal:AbortSignal.timeout(20000)
      });
      const result=await response.json().catch(()=>null);
      if(response.status===200&&result?.success===true)return result.result;
      if(response.status===404&&retryableRead&&attempt<4){
        await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
        continue;
      }
      throw Error("isolated_qa_d1_gateway_unavailable:HTTP_"+response.status);
    }
    throw Error("isolated_qa_d1_gateway_read_retries_exhausted");
  }
  const r=await fetch("https://api.cloudflare.com/client/v4/accounts/"+account+resource,{
    method,headers:{authorization:"Bearer "+paidQaApiTokenFor(method,resource,qaCredentials),
      "content-type":"application/json"},
    ...(body?{body:JSON.stringify(body)}:{}),
    signal:AbortSignal.timeout(18000)
  });
  const j=await r.json().catch(()=>null);
  if(!r.ok||!j?.success)throw Error("Cloudflare control plane "+method+" "+r.status+" "+JSON.stringify((j?.errors||[]).map(e=>({code:e.code,message:String(e.message).slice(0,220)}))).slice(0,400));
  return j.result;
};
const deploy=async(file,secrets)=>{
  const keyfile=path.join(temp,path.basename(file)+".secrets.json");
  fs.writeFileSync(keyfile,JSON.stringify(secrets),{mode:0o600});
  try {
    for(let attempt=1;attempt<=3;attempt++){
      try {
        cli(["deploy","--config",file,"--secrets-file",keyfile]);
        return;
      }catch(e){
        // Cloudflare's Worker versions API briefly returns 10007 for a
        // brand-new script immediately after creation. Retry ONLY this
        // pre-traffic provisioning race, never a paid owner mutation.
        if(attempt===3||!/Worker does not exist|code:\s*10007/i.test(String(e)))throw e;
        console.warn("QA Worker provisioning delayed (10007); retry "+attempt);
        await new Promise(r=>setTimeout(r,1500*attempt));
      }
    }
  }finally { fs.rmSync(keyfile,{force:true}); }
};
const qaSql=async(sql,params=[])=>{
  const results=await api("POST","/d1/database/"+primary+"/query",{sql,params});
  assert.equal(results?.[0]?.success,true,"Only the dedicated synthetic legal QA D1 may be used");
  return results[0];
};
/**
 * QA ONLY: copy schema, never rows, from the separate synthetic catalog
 * acceptance D1 into the isolated paid legal QA primary. The paid fixture
 * formerly had only 45 tables, which prevented a first Stripe settlement:
 * no ledger, royalties, outbox, retail events or reader state schema.
 * This is a strict source/destination allowlist; never use a production D1.
 */
const schemaSource=QA_SCHEMA_SOURCE_D1;
async function prepareInitialCommerceQaSchema(){
  // Read the pinned synthetic schema in bounded, deterministic pages. One
  // unbounded response used to hide gateway/secondary-binding failures.
  const schemaSql=qaReadinessSchemaSql;
  const schemaRows=[];
  let completed=false;
  for(let offset=0;offset<1200;offset+=40){
    const page=await api("POST","/d1/database/"+schemaSource+"/query",{
      sql:schemaSql,params:[offset]
    });
    assert.equal(page?.[0]?.success,true);
    const rows=page[0].results;
    assert.ok(Array.isArray(rows)&&rows.length<=40,
      "Synthetic schema source returned an invalid page");
    schemaRows.push(...rows);
    if(rows.length<40){completed=true;break;}
  }
  assert.ok(completed,"Synthetic schema metadata exceeds reviewed 1200-row bound");
  assert.equal(new Set(schemaRows.map(x=>x.type+":"+x.name)).size,schemaRows.length,
    "Synthetic source schema changed during paginated read");
  const records=[{results:schemaRows}];
  const present=(await qaSql("SELECT type,name FROM sqlite_master WHERE type IN ('table','index')")).results;
  const existing=new Set(present.map(x=>x.type+":"+x.name));
  const allowed=isPaidOwnerQaSchemaTable;
  const targetTables=new Set(records[0].results
    .filter(x=>x.type==="table"&&allowed(x.name)&&!x.name.startsWith("sqlite_"))
    .map(x=>x.name));
  assert.ok(targetTables.has("commerce_ledger_entries") &&
    targetTables.has("publishing_outbox") &&
    targetTables.has("royalty_holds") &&
    targetTables.has("reading_states"),"Synthetic schema source missing real payment dependencies");
  let installed=0;
  for(const row of records[0].results){
    if(row.type==="table"&&!targetTables.has(row.name))continue;
    if(row.type==="index"&&!targetTables.has(row.tbl_name))continue;
    if(existing.has(row.type+":"+row.name))continue;
    // Schema source is a pinned synthetic Cloudflare fixture, not user SQL.
    // Never import source rows or execute arbitrary statements.
    assert.match(row.sql,/^CREATE (?:UNIQUE )?(?:TABLE|INDEX)\s/i);
    assert.ok(row.sql.length<20000);
    await qaSql(row.sql);
    installed++;
  }
  // Apply the exact new recovery schema ONLY to this fixed, distinct QA D1.
  const settlementDdl=fs.readFileSync("drizzle/0089_atomic_paid_settlement.sql","utf8").replace(/--[^\n]*/g,"");
  for(const statement of settlementDdl.split(";").map(x=>x.trim()).filter(Boolean))await qaSql(statement);
  console.log("QA schema-only dependencies ready: "+installed+" missing tables/indexes added");
  const catalog=await preparePaidQaRetailCatalog(qaSql);
  assert.equal(catalog.productId,test.productId);
  assert.equal(catalog.legalViewChecked,true);
  assert.equal(catalog.canonicalQueryChecked,true);
  console.log("PASS: separate QA D1 owns source-exact retail legal view and synthetic paid search projection; real storefront authorization query returns exact canonical USD 399 offer");
}
const initialOrder="order_initial_qa_"+runId;
const initialBuyer="user_initial_qa_"+runId;
const initialItem="item_initial_qa_"+runId;
async function seedInitialPendingOrder(){
  const quote=name=>'"'+name.replaceAll('"','""')+'"';
  async function clone(table,sourceId,sourceKey,overrides){
    const columns=(await qaSql("PRAGMA table_info("+table+")")).results.map(x=>x.name);
    assert.ok(columns.length>5&&columns.includes(sourceKey));
    const replacements=Object.keys(overrides);
    for(const key of replacements)assert.ok(columns.includes(key),table+" missing "+key);
    const expressions=columns.map(name=>
      Object.hasOwn(overrides,name)?"?":quote(name));
    const params=columns.filter(name=>Object.hasOwn(overrides,name))
      .map(name=>overrides[name]);
    const result=await qaSql(
      "INSERT INTO "+table+"("+columns.map(quote).join(",")+") SELECT "+
      expressions.join(",")+" FROM "+table+" WHERE "+quote(sourceKey)+"=?",
      [...params,sourceId]
    );
    assert.equal(result.meta?.changes,1,table+" initial transaction clone failed");
  }
  await clone("commerce_orders",test.orderId,"id",{
    id:initialOrder,user_id:initialBuyer,
    invoice_number:"QA-"+runId,idempotency_key:"qa:initial:"+runId,
    status:"pending_payment",
    stripe_payment_intent_id:null,stripe_charge_id:null,
    receipt_url:null,paid_at:null
  });
  const sourceLines=(await qaSql(
    "SELECT id FROM commerce_order_items WHERE order_id=? ORDER BY id LIMIT 2",
    [test.orderId]
  )).results;
  assert.equal(sourceLines.length,1,
    "Synthetic QA source must have exactly one immutable purchase line");
  await clone("commerce_order_items",sourceLines[0].id,"id",{
    id:initialItem,order_id:initialOrder,
    entitlement_status:"pending",fulfillment_status:"pending"
  });
  const state=await qaSql(
    "SELECT status,stripe_due_minor,currency FROM commerce_orders WHERE id=?",
    [initialOrder]);
  assert.deepEqual(state.results?.[0],
    {status:"pending_payment",stripe_due_minor:399,currency:"USD"});
  const line=await qaSql(
    "SELECT id,product_id,rights_snapshot_json FROM commerce_order_items WHERE id=?",
    [initialItem]);
  assert.equal(line.results?.[0]?.product_id,test.productId);
  assert.ok(line.results?.[0]?.rights_snapshot_json,
    "Pending order must preserve the original exact purchased legal scope");
}

const pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
const post=async(route,body)=>{
  const started=performance.now();
  const response=await fetch(origin+route,{
    method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+gate},
    body:JSON.stringify(body),signal:AbortSignal.timeout(12000)
  });
  // Measure receipt of headers separately from full JSON consumption.
  // Both are caller observed, not provider phase execution timestamps.
  const headersMs=Math.round((performance.now()-started)*100)/100;
  const bodyStarted=performance.now();
  const parsed=response.status===200?await response.json():null;
  const bodyMs=Math.round((performance.now()-bodyStarted)*100)/100;
  const metric=name=>{
    const raw=response.headers.get(name);
    if(!raw||!/^(?:0|[1-9][0-9]{0,4})(?:\.[0-9]{1,2})?$/.test(raw))
      return null;
    const ms=Number(raw);
    return Number.isFinite(ms)&&ms>=0&&ms<=12000?ms:null;
  };
  const colo=response.headers.get("x-cove-qa-ingress-colo");
  const placement=response.headers.get("cf-placement");
  return {status:response.status,body:parsed,headersMs,bodyMs,
    bindingHeadersMs:metric("x-cove-qa-binding-header-ms"),
    ownerRouteMs:metric("x-cove-qa-owner-route-ms"),
    ingressColo:typeof colo==="string"&&/^[A-Z]{3}$/.test(colo)?colo:null,
    cfPlacement:typeof placement==="string"&&/^(local|remote)-[A-Z]{3}$/.test(placement)?placement:null,
    ray:response.headers.get("cf-ray"),
    unavailableLayer:response.headers.get("x-cove-qa-unavailable-layer"),
    retailFailurePhase:(()=>{
      const x=response.headers.get("x-cove-qa-retail-phase");
      return ["preflight","rights","offer","epoch"].includes(x||"")?x:null;
    })(),
    retailOwnerStatus:(()=>{
      const x=response.headers.get("x-cove-qa-retail-owner-status");
      return ["400","401","403","404","409","429","500","502","503","504","other","unknown"].includes(x||"")?x:null;
    })(),
    retailOwnerReason:(()=>{
      const x=response.headers.get("x-cove-qa-retail-owner-reason");
      return ["canonical_lease_unfresh_evaluation","canonical_lease_primary_unverified",
        "canonical_lease_invalid_transition","canonical_lease_transition_imminent",
        "unclassified"].includes(x||"")?x:null;
    })(),
    nativeFailure:response.headers.get("x-cove-qa-native-failure"),
    nativePhase:response.headers.get("x-cove-qa-native-phase")};
};
const read=async(route,body)=>{
  let result;
  for(let i=0;i<10;i++){
    try {result=await post(route,body);}
    catch(e){if(i===9)throw e;await pause(800);continue;}
    // One QA journal challenge is read-only, carries no positive authority,
    // and has a signed nonce checked by readPaidOwnerFence. Transient DO
    // bootstrap HTTP 500 may be retried ONLY for that exact audit route.
    // Never retry ambiguous 500s for payments, rights or owner mutations.
    const journalRead=route==="/qa/current-mutation-fence" &&
      typeof body?.challenge==="string" && /^[a-f0-9]{32}$/.test(body.challenge);
    if(result.status===200||
       ![404,503,...(journalRead?[500]:[])].includes(result.status))return result;
    if(i<9)await pause(800);
  }
  return result;
};
// During initial deployment, Workers metadata can be visible before the
// per-colo route/service-binding/DO activation has propagated. This bounded
// readiness probe is NOT a paid owner mutation and NOT a latency benchmark.
// Count every HTTP 500, 404 and 503; require an exact positive 200/read result
// before issuing ANY irreversible legal publication request.
const verifySecrets=async(name,keys)=>{
  let present=[];
  for(let i=0;i<8;i++){
    const config=await api("GET","/workers/scripts/"+name+"/settings");
    present=(config?.bindings||[]).filter(x=>x.type==="secret_text").map(x=>x.name);
    if(keys.every(x=>present.includes(x)))return;
    await pause(700);
  }
  throw Error("private_paid_qa_secret_binding_not_ready:"+
    keys.filter(x=>!present.includes(x)).join(","));
};
const readyOwner=async()=>{
  const statusCounts=new Map();
  const input={ids:[test.productId],territory:"US",channel:"retail"};
  // Budget 48s for propagation, independently of the 12-minute expiry.
  for(let i=0;i<24;i++){
    await pause(2000);
    try{
      const result=await post("/commercial/authorize-batch",input);
      if(result.status===200){
        assert.deepEqual(result.body,{schema:"cove.commercial-legal.v1",rows:[]},
          "New DO must start without a fabricated paid grant");
        if(statusCounts.size)console.log("QA provisioning preflight recovered: "+
          JSON.stringify(Object.fromEntries(statusCounts)));
        return;
      }
      const key="HTTP_"+result.status;
      statusCounts.set(key,(statusCounts.get(key)||0)+1);
      // A non-transient 4xx signals a broken contract/authorization, not
      // Workers route propagation. Never turn it into a green QA run.
      if(![404,500,502,503,504].includes(result.status))break;
    }catch(e){
      const key="NETWORK_"+(e instanceof Error?e.name:"unknown");
      statusCounts.set(key,(statusCounts.get(key)||0)+1);
    }
  }
  throw Error("paid_owner_readiness_failed:"+JSON.stringify(Object.fromEntries(statusCounts)));
};
const assertNoRoute=(config)=>{
  assert.equal(config.workers_dev,false);
  assert.equal(config.preview_urls,false);
  assert.deepEqual(config.routes,[]);
  assert.equal(config.d1_databases?.[0]?.database_id,primary);
  assert.equal(config.d1_databases?.[0]?.database_name,primaryName);
  assert.equal(config.vars?.COVE_RIGHTS_OWNER_ENABLED,"0");
};
let ownerCreated=false,callerCreated=false,writerCreated=false,settlementCreated=false;
let gatewayCreated=false,businessCreated=false;
let cleanupError=null,primaryFailure=null,listener=null,webhookServer=null,webhookSigningSecret="";
let paymentIntentId=null,initialPaymentIntentId=null,mediaUploadAttempted=false;
const qaMedia=async(action,name,bytes)=>{
  assert.ok(["book.epub","chapter.wav","rights.txt"].includes(name));
  assert.ok(["put","delete","head"].includes(action));
  if(action==="put")mediaUploadAttempted=true;
  const response=await fetch(gatewayOrigin+"/__media-"+action,{
    method:"POST",headers:{"authorization":"Bearer "+gatewayGate,
      "content-type":"application/json"},
    body:JSON.stringify({name,...(action==="put"?{base64:Buffer.from(bytes).toString("base64")}:{})}),
    signal:AbortSignal.timeout(20000)
  });
  const payload=await response.json().catch(()=>null);
  if(response.status!==200||payload?.key!==mediaKey(name))
    throw Error("synthetic_private_media_operation_failed:"+action);
  return payload;
};
let matchedPackets=[],initialOutageInjected=false;
const until=async(check,label,ms=45000)=>{
  const end=Date.now()+ms;
  while(Date.now()<end){
    const result=await check();
    if(result)return result;
    await pause(250);
  }
  throw Error("qa_signed_stripe_"+label+"_timeout");
};
const stripeRequest=async(route,body)=>{
  const key=process.env.COVE_SANDBOX_SECRET_KEY||"";
  assert.match(key,/^(?:sk|rk|rkcs)_test_[A-Za-z0-9]+$/,"Only Stripe sandbox credentials may be used");
  const response=await fetch("https://api.stripe.com/v1/"+route,{
    method:"POST",headers:{authorization:"Bearer "+key,
      "content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams(body),signal:AbortSignal.timeout(20000)
  });
  const result=await response.json();
  assert.equal(response.status,200,
    "Stripe TEST API rejected isolated purchase: "+String(result?.error?.code||response.status));
  if(route.startsWith("payment_intents"))
    assert.equal(result.livemode,false,"Never exercise live Stripe payments in QA");
  else
    assert.ok(result.livemode===undefined||result.livemode===false,
      "Provider refund must never be in live mode");
  return result;
};
// Real authenticated capability proof for all three independently scoped QA
// credentials. This is isolated to Cove QA and runs BEFORE any Stripe TEST charge.
const qaControlPlane=async(token,method,resource,body)=>{
  const response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+
    QA_ACCOUNT+resource,{
    method,
    headers:{authorization:"Bearer "+token,
      ...(body?{"content-type":"application/json"}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
    signal:AbortSignal.timeout(25000)
  });
  const json=await response.json().catch(()=>null);
  assert.equal(response.status>=200&&response.status<300,true,
    "Isolated QA Cloudflare capability proof failed: "+method+" "+resource+
    " HTTP "+response.status);
  assert.equal(json?.success,true,"Isolated QA token refused: "+method+" "+resource);
  return json.result;
};
const proveIsolatedQaCredentials=async()=>{
  // Exercise actual D1 Write, not only metadata, using a per-run scratch table.
  const scratch="qa_credential_probe_"+runId.replaceAll("-","_");
  const target="/d1/database/"+QA_PAID_D1+"/query";
  const call=sql=>qaControlPlane(qaCredentials.tokens.d1,"POST",target,{sql});
  const schema=await qaControlPlane(qaCredentials.tokens.d1,"POST",
    "/d1/database/"+QA_SCHEMA_SOURCE_D1+"/query",
    {sql:"SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'"});
  assert.equal(schema?.[0]?.success,true,"Synthetic schema read unavailable");
  try {
    const created=await call('CREATE TABLE IF NOT EXISTS "'+scratch+'" (id INTEGER PRIMARY KEY, marker TEXT NOT NULL)');
    assert.equal(created?.[0]?.success,true,"D1 mutation token could not create QA scratch table");
    const wrote=await call("INSERT INTO \""+scratch+"\" (id,marker) VALUES (1,'isolated-qa')");
    assert.equal(wrote?.[0]?.meta?.changes,1,"D1 QA scratch write did not commit");
    const checked=await call('SELECT marker FROM "'+scratch+'" WHERE id=1');
    assert.equal(checked?.[0]?.results?.[0]?.marker,"isolated-qa");
  } finally {
    const dropped=await call('DROP TABLE IF EXISTS "'+scratch+'"');
    assert.equal(dropped?.[0]?.success,true,"D1 QA scratch cleanup failed");
  }
  // Exercise actual R2 bucket creation/deletion under the separate QA token.
  const r2=qaCredentials.tokens.r2;
  const probe="cove-qa-r2-token-proof-"+runId;
  await qaControlPlane(r2,"POST","/r2/buckets",{name:probe});
  try {
    const listed=await qaControlPlane(r2,"GET","/r2/buckets");
    assert.ok(Array.isArray(listed?.buckets)&&listed.buckets.some(b=>b.name===probe),
      "QA R2 write-token scratch bucket not listed");
  } finally {
    await qaControlPlane(r2,"DELETE","/r2/buckets/"+probe);
  }
  const listed=await qaControlPlane(r2,"GET","/r2/buckets");
  if(!listed?.buckets?.some(b=>b.name===mediaBucketName))
    await qaControlPlane(r2,"POST","/r2/buckets",{name:mediaBucketName});
  console.log("PASS: isolated QA Workers principal present, D1 mutation and R2 create/delete proven; no production credentials");
};
try {
  await proveIsolatedQaCredentials();
  // Signed gateway has only the two synthetic D1 bindings. Its credential is
  // never a Cloudflare account-wide D1 Write token and never selects an ID.
  fs.writeFileSync(gatewayCfg,JSON.stringify(syntheticD1GatewayConfig(
    "paid",runId,Date.now()+35*60_000)));
  gatewayCreated=true;
  await deploy(gatewayCfg,{COVE_QA_D1_GATE:gatewayGate});
  const settings=await api("GET","/workers/scripts/"+gatewayName+"/settings");
  const bound=(settings?.bindings||[]).filter(b=>b.type==="d1")
    .map(b=>b.id||b.database_id).sort();
  assert.deepEqual(bound,[primary,schemaSource].sort(),
    "Synthetic QA gateway binding must exclude the production D1");
  const qaMediaBinding=(settings?.bindings||[]).filter(b=>b.name==="QA_MEDIA");
  assert.equal(qaMediaBinding.length,1,"Synthetic QA media binding missing");
  assert.equal(qaMediaBinding[0].type,"r2_bucket");
  assert.equal(qaMediaBinding[0].bucket_name,mediaBucketName,
    "Synthetic QA gateway may not bind customer media");
  // A health 200 plus one schema SELECT is insufficient: the first PRIMARY
  // read historically failed HTTP 404 after those probes. Require THREE
  // consecutive authenticated GET, schema POST and primary POST positives
  // before any DDL, financial write or synthetic Stripe TEST charge.
  const readiness=await awaitPaidQaGatewayReadiness({
    origin:gatewayOrigin,gate:gatewayGate,schemaSql:qaReadinessSchemaSql
  });
  if(Object.keys(readiness.transient).length)
    console.warn("Synthetic QA D1 route warmup recovered: "+
      JSON.stringify(readiness.transient));
  await prepareInitialCommerceQaSchema();
  await prepareConsolidatedBusinessFixture(qaSql);
  await seedInitialPendingOrder();
  // Schema-only bootstrap can take minutes; the *authorization* lifetime
  // begins only after staging data is ready, not during isolated DDL.
  expires=Date.now()+12*60_000;
  const original=bindPaidQaTemplateToIsolatedPrimary(JSON.parse(
    fs.readFileSync("wrangler.legal-paid-authority.example.jsonc","utf8")));
  assertNoRoute(original);
  original.name=ownerName;
  original.vars.COVE_RIGHTS_OWNER_ENABLED="1";
  original.vars.COVE_RIGHTS_OWNER_TEST_EXPIRES_AT=String(expires);
  original.vars.STRIPE_LIVEMODE="false";
  original.vars.STRIPE_TAX_ENABLED="false";
  original.vars.COVE_QA_OWNER_JOURNAL_VERSION=journalVersion;
  original.vars.COVE_QA_OWNER_REHEARSAL_REVISION="A";
  const businessConfig=consolidatedPaidConfigs(original,runId);
  fs.writeFileSync(ownerCfg,JSON.stringify(original));
  ownerCreated=true;
  const ownerSecrets={COVE_RIGHTS_OWNER_SECRET:secret,STRIPE_SECRET_KEY:stripeSecret,
    FORE_BACKEND_TOKEN_SHA256:businessHash};
  await deploy(ownerCfg,ownerSecrets);
  await verifySecrets(ownerName,Object.keys(ownerSecrets));
  fs.writeFileSync(businessCfg,JSON.stringify(businessConfig));
  businessCreated=true;
  await deploy(businessCfg,{FORE_BACKEND_TOKEN_SHA256:businessHash});
  await verifySecrets(businessName,["FORE_BACKEND_TOKEN_SHA256"]);
  const writer=bindPaidQaTemplateToIsolatedPrimary(JSON.parse(fs.readFileSync(
    "wrangler.legal-paid-writer.example.jsonc","utf8")));
  assert.equal(writer.workers_dev,false);
  assert.deepEqual(writer.routes,[]);
  assert.equal(writer.d1_databases?.[0]?.database_id,primary);
  assert.equal(writer.vars?.COVE_LEGAL_WRITER_ENABLED,"0");
  assert.equal(writer.services?.[0]?.service,"cove-paid-legal-authority-qa");
  writer.name=writerName;
  writer.services[0].service=ownerName;
  writer.vars.COVE_LEGAL_WRITER_ENABLED="1";
  writer.vars.COVE_LEGAL_WRITER_EXPIRES_AT=String(expires);
  fs.writeFileSync(writerCfg,JSON.stringify(writer));
  writerCreated=true;
  await deploy(writerCfg,{
    COVE_LEGAL_WRITER_SECRET:writerSecret,COVE_RIGHTS_OWNER_SECRET:secret
  });
  await verifySecrets(writerName,["COVE_LEGAL_WRITER_SECRET","COVE_RIGHTS_OWNER_SECRET"]);
  const caller=JSON.parse(fs.readFileSync("wrangler.legal-paid-caller.example.jsonc","utf8"));
  assert.equal(caller.workers_dev,false);
  assert.deepEqual(caller.routes,[]);
  assert.equal(caller.services?.[0]?.service,"cove-paid-legal-authority-qa");
  caller.name=callerName;
  caller.workers_dev=true;
  caller.services[0].service=ownerName;
  caller.services.push({binding:"LEGAL_WRITER",service:writerName});
  caller.vars.COVE_LEGAL_QA_CALLER_ENABLED="1";
  caller.vars.COVE_LEGAL_QA_EXPIRES_AT=String(expires);
  fs.writeFileSync(callerCfg,JSON.stringify(caller));
  callerCreated=true;
  await deploy(callerCfg,{COVE_LEGAL_QA_GATE:gate,COVE_RIGHTS_OWNER_SECRET:secret,
    COVE_LEGAL_WRITER_SECRET:writerSecret});
  const callerPublished=performance.now();
  await verifySecrets(callerName,["COVE_LEGAL_QA_GATE","COVE_RIGHTS_OWNER_SECRET",
    "COVE_LEGAL_WRITER_SECRET"]);
  await readyOwner();
  const initialFence=await readPaidOwnerFence(read,journalVersion,"A");
  assert.equal(initialFence.mutationEpoch,"0","Fresh per-run owner must start empty");
  const rollback=rehearseRollback?paidOwnerRollbackEvidence({runId,journalVersion,api,post:read}):null;
  await rollback?.captureA();
  await proveHostedBusiness({api,qaSql,ownerName,businessName,businessOrigin,businessToken,phase:"A",runId});
  // Confirm the *writer* route has propagated independently of the owner read
  // route. An empty JSON object is rejected by the writer's validation before
  // any owner call or D1 mutation; only HTTP 400 proves this path is live.
  // A later positive publication uses one immutable operation ID. Retry only\n  // HTTP 404 (route not yet installed in a different colo), never ambiguous\n  // 500/503, network errors or a rejected canonical/owner receipt.
  let writerReady=false;
  const writerReadinessStatuses=new Map();
  for(let attempt=0;attempt<24;attempt++){
    const probe=await post("/commercial/retail/publish-verified",{});
    if(probe.status===400){writerReady=true;break;}
    const key="HTTP_"+probe.status;
    writerReadinessStatuses.set(key,(writerReadinessStatuses.get(key)||0)+1);
    if(![404,503].includes(probe.status))
      throw Error("paid_writer_readiness_unexpected_status:"+probe.status);
    await pause(1500);
  }
  assert.equal(writerReady,true,"paid_writer_route_unavailable:"+
    JSON.stringify(Object.fromEntries(writerReadinessStatuses)));
  if(writerReadinessStatuses.size)
    console.log("QA writer routing preflight recovered: "+
      JSON.stringify(Object.fromEntries(writerReadinessStatuses)));
  // The private writer below intentionally reconciles the synthetic buyer
  // entitlement to 'revoked'. Recover only this exact test identity from a
  // prior interrupted run; never write the capacity or customer database.
  const restored=await qaSql(
    "UPDATE entitlements SET status='active' WHERE id=? AND user_id=? AND product_id=? AND source='commerce' AND entitlement_type='purchase' AND status='revoked'",
    [test.entitlementId,test.userId,test.productId]
  );
  assert.ok(Number.isInteger(restored.meta?.changes));
  // Real canonical D1 rights evaluation. No fabricated grant/contract IDs
  // accepted from the caller; strong owner verifies them itself before ACK.
  // Explicit private writer owns both positive rights and matching retail
  // offer publication. Direct public caller-to-owner positive grant would
  // bypass the canonical publisher integration this QA is meant to certify.
  const publication={
    productId:test.productId,territory:"US",currency:"USD",
    operationId:"qa:"+runId+":positive-retail-publication"
  };
  let publish=await post("/commercial/retail/publish-verified",publication);
  const publication404=[];
  for(let attempt=1;publish.status===404&&attempt<5;attempt++){
    publication404.push(publish.ray||"no-ray");
    await pause(1500);
    // A 404 cannot come from an accepted retail publication command: the
    // exact writer route returns 200, 400, 405 or 503. Reuse immutable ID.
    publish=await post("/commercial/retail/publish-verified",publication);
  }
  if(publication404.length)
    console.warn("QA retail writer route propagation: "+publication404.length+
      " non-mutating HTTP 404 responses before final status "+publish.status);
  assert.equal(publish.status,200,"Private positive canonical retail writer unavailable "+
    JSON.stringify({status:publish.status,ray:publish.ray,layer:publish.unavailableLayer,
      phase:publish.retailFailurePhase,upstreamStatus:publish.retailOwnerStatus,
      ownerReason:publish.retailOwnerReason}));
  assert.equal(publish.body?.published,true);
  assert.ok(Number.isSafeInteger(publish.body?.ownerEpoch)&&publish.body.ownerEpoch>0);
  const rights=await read("/commercial/authorize-batch",{
    ids:[test.productId],territory:"US",channel:"retail"
  });
  assert.equal(rights.body?.rows?.length,1,"Owner failed to store paid grant");
  assert.equal(rights.body.rows[0].grant_id,"rgrant_paid_qa_20261027");
  assert.equal(rights.body.rows[0].contract_version_id,"rcv_paid_qa_20261027");
  // Positive price publication is a distinct canonical D1 check. A rights
  // grant cannot fabricate a paid retail offer or change its currency.
  // The previously verified private writer must already have published the
  // exact price. Read through owner without a second positive publication.
  const shelf=await read("/storefront/authorize-batch",{
    ids:[test.productId],territory:"US",currency:"USD"
  });
  assert.equal(shelf.body?.schema,"cove.storefront-owner.v1");
  assert.equal(shelf.body?.rows?.length,1,"Owner rejected verified retail book");
  assert.equal(shelf.body.rows[0].product_id,test.productId);
  const displayOffer=JSON.parse(shelf.body.rows[0].offer_json);
  assert.equal(displayOffer.currency,"USD");
  assert.equal(displayOffer.amountMinor,399);
  // Synthetic hosted evidence for PR #761: the exact product has already
  // passed live provider-rights publication and live owner-price publication.
  // Exercise the same private owner with a native primary D1 session, then
  // preserve EVERY status/latency sample at increasing concurrency. This is
  // a QA database with nine products, not the 82k production catalog; neither
  // this test nor the REST baseline from #96 certifies customer TTFB.
  const nativeInput={ids:[test.productId],territory:"US",currency:"USD"};
  const nativeReady=await read("/qa/native-first-paint",nativeInput);
  if(nativeReady.status!==200)
    console.error("COVE_SYNTHETIC_NATIVE_PREFLIGHT_DENIED",JSON.stringify({
      status:nativeReady.status,
      layer:nativeReady.unavailableLayer,
      code:nativeReady.nativeFailure,
      phase:nativeReady.nativePhase
    }));
  assert.equal(nativeReady.status,200,
    "The native-first-paint route must be live inside the expiring private QA caller");
  assert.equal(nativeReady.body?.schema,"cove.qa.owner-native-first-paint.v1");
  assert.equal(nativeReady.body?.rows?.length,1);
  assert.equal(nativeReady.body.rows[0].product_id,test.productId);
  assert.equal(nativeReady.body.rows[0].offer_json,shelf.body.rows[0].offer_json,
    "Native canonical offer must byte-match the strong owner's current legal price");
  const nativeDenied=await read("/qa/native-first-paint",{
    ...nativeInput,ids:["prd_paid_no_such_qa_product"]
  });
  assert.equal(nativeDenied.status,200);
  assert.deepEqual(nativeDenied.body?.rows,[],
    "No current D1+owner proof means no native authorized book");
  // Deliberate denied scope: do not retry a real 503 as if it were DNS propagation.
  const nativeWrongMarket=await post("/qa/native-first-paint",{
    ...nativeInput,territory:"CA"
  });
  assert.equal(nativeWrongMarket.status,503,
    "An unlaunched country must fail closed, not inherit US storefront permission");

  // Cloudflare may acknowledge a new ephemeral Workers.dev script in one
  // colo while other edge colos return 404 before entering our Worker.
  // This source-bound pre-measurement gate uses only three authenticated
  // read-only routes (including a current owner-authorized first paint).
  // Require two uninterrupted clean 32-way waves across ALL routes before
  // beginning the unchanged 1/4/8/16/32 measured samples. Never retry or
  // discard a sample inside the acceptance waves, and never replay a write.
  await waitForBindingPropagation(callerPublished);
  const ingressReadiness=await stabilizePrivatePaidQaIngress({
    probe:async(route,body)=>{
      const result=await post(route,body);
      if(result.status===500)reportBindingFailure("paid",result);
      return result;
    },sleep:pause,nativeInput
  });
  console.log("COVE_PAID_QA_INGRESS_READY "+JSON.stringify(ingressReadiness));

  // Separate outer HTTP ingress, private service-binding/DO dispatch,
  // and D1/legal authorization. All three stay behind the same expiring
  // bearer-gated synthetic QA Worker and originate from this SAME runner.
  // These are full-body HTTP samples; they never stand in for retail TTFB.
  const transportControls=[];
  for(const [route,schema] of [
    ["/qa/transport-caller-ping","cove.qa.transport-caller-ping.v1"],
    ["/qa/transport-owner-ping","cove.qa.transport-owner-ping.v1"]
  ]){
    const waves=[];
    for(const parallel of [1,4,8,16,32]){
      const samples=await Promise.all(Array.from({length:parallel},async()=>{
        const start=performance.now();
        try{
          const r=await post(route,{});
          const hasOwner=route==="/qa/transport-owner-ping";
          const measured=!hasOwner||(
            typeof r.bindingHeadersMs==="number"&&
            typeof r.ownerRouteMs==="number");
          return {ms:Math.round((performance.now()-start)*100)/100,
            headersMs:r.headersMs,bodyMs:r.bodyMs,
            bindingHeadersMs:r.bindingHeadersMs,ownerRouteMs:r.ownerRouteMs,
            ingressColo:r.ingressColo,cfPlacement:r.cfPlacement,
            status:r.status,valid:r.status===200&&r.body?.schema===schema&&measured};
        }catch(e){
          return {ms:Math.round((performance.now()-start)*100)/100,
            status:0,valid:false,error:e instanceof Error?e.name:"unknown"};
        }
      }));
      const durations=samples.map(s=>s.ms).sort((a,b)=>a-b);
      const q=p=>durations[Math.ceil(durations.length*p)-1];
      const headers=samples.map(s=>s.headersMs).filter(v=>typeof v==="number").sort((a,b)=>a-b);
      const hdr95=headers.length===parallel?headers[Math.ceil(.95*parallel)-1]:null;
      const wave={parallel,total:parallel,valid:samples.filter(s=>s.valid).length,
        errors:samples.filter(s=>!s.valid).length,
        p50Ms:q(.50),p95Ms:q(.95),p99Ms:q(.99),maxMs:durations.at(-1),
        headersP95Ms:hdr95,
        samples:samples.map(x=>({ms:x.ms,headersMs:x.headersMs,bodyMs:x.bodyMs,
          bindingHeadersMs:x.bindingHeadersMs,ownerRouteMs:x.ownerRouteMs,
          ingressColo:x.ingressColo,cfPlacement:x.cfPlacement,
          status:x.status,valid:x.valid,error:x.error}))};
      waves.push(wave);
      console.log("COVE_SYNTHETIC_TRANSPORT "+JSON.stringify({
        route,parallel,valid:wave.valid,errors:wave.errors,
        p50Ms:wave.p50Ms,p95Ms:wave.p95Ms,maxMs:wave.maxMs,
        headersP95Ms:wave.headersP95Ms
      }));
    }
    transportControls.push({route,schema,waves});
  }

  const nativeEvidence=[];
  for(const parallel of [1,4,8,16,32]){
    const samples=await Promise.all(Array.from({length:parallel},async()=>{
      const start=performance.now();
      try{
        const r=await post("/qa/native-first-paint",nativeInput);
        const phase=r.body?.diagnostics;
        const phasesVerified=!!phase&&
          ["marketReadMs","canonicalSelectMs","providerSqlMs","ownerTotalMs"]
            .every(key=>typeof phase[key]==="number"&&
              Number.isFinite(phase[key])&&phase[key]>=0&&phase[key]<=12000);
        return {ms:Math.round((performance.now()-start)*100)/100,
          headersMs:r.headersMs,bodyMs:r.bodyMs,
          bindingHeadersMs:r.bindingHeadersMs,
          ingressColo:r.ingressColo,cfPlacement:r.cfPlacement,
          status:r.status,valid:r.status===200&&phasesVerified&&
            typeof r.bindingHeadersMs==="number"&&
            r.body?.schema==="cove.qa.owner-native-first-paint.v1"&&
            r.body?.rows?.length===1&&
            r.body.rows[0].product_id===test.productId&&
            r.body.rows[0].offer_json===shelf.body.rows[0].offer_json,
          marketMs:phase?.marketReadMs??null,
          canonicalMs:phase?.canonicalSelectMs??null,
          providerSqlMs:phase?.providerSqlMs??null,
          ownerMs:phase?.ownerTotalMs??null};
      }catch(error){
        return {ms:Math.round((performance.now()-start)*100)/100,
          status:0,valid:false,error:error instanceof Error?error.name:"unknown"};
      }
    }));
    const ordered=samples.map(x=>x.ms).sort((a,b)=>a-b);
    const q=probability=>ordered[Math.ceil(probability*ordered.length)-1];
    const summary={parallel,total:parallel,valid:samples.filter(x=>x.valid).length,
      errors:samples.filter(x=>!x.valid).length,
      p50Ms:q(0.50),p95Ms:q(0.95),p99Ms:q(0.99),maxMs:ordered.at(-1),
      headersP95Ms:(()=>{const d=samples.map(x=>x.headersMs)
        .filter(x=>typeof x==="number").sort((a,b)=>a-b);
        return d.length===parallel?d[Math.ceil(0.95*d.length)-1]:null;})(),
      selectP95Ms:(()=>{const d=samples.map(x=>x.canonicalMs)
        .filter(x=>typeof x==="number").sort((a,b)=>a-b);
        return d.length===parallel?d[Math.ceil(0.95*d.length)-1]:null;})(),
      sqlMaxMs:Math.max(...samples.map(x=>x.providerSqlMs??0)),
      samples:samples.map(x=>({ms:x.ms,headersMs:x.headersMs,bodyMs:x.bodyMs,
        bindingHeadersMs:x.bindingHeadersMs,
        ingressColo:x.ingressColo,cfPlacement:x.cfPlacement,
        serviceResidualMs:typeof x.bindingHeadersMs==="number"&&
          typeof x.ownerMs==="number"?
          Math.round((x.bindingHeadersMs-x.ownerMs)*100)/100:null,
        status:x.status,valid:x.valid,error:x.error,
        marketMs:x.marketMs,canonicalMs:x.canonicalMs,
        providerSqlMs:x.providerSqlMs,ownerMs:x.ownerMs}))};
    nativeEvidence.push(summary);
    console.log("COVE_SYNTHETIC_NATIVE_D1 "+JSON.stringify({
      parallel,valid:summary.valid,errors:summary.errors,
      p50Ms:summary.p50Ms,p95Ms:summary.p95Ms,p99Ms:summary.p99Ms,
      maxMs:summary.maxMs,headersP95Ms:summary.headersP95Ms,
      selectP95Ms:summary.selectP95Ms,sqlMaxMs:summary.sqlMaxMs
    }));
  }
  // A paired read-only REST control is issued by the SAME protected
  // runner against the SAME synthetic primary and exact repo SQL.
  // It still follows a different network path, so do not label this
  // native-vs-REST pair as a storefront TTFB certification.
  const catalogSource=fs.readFileSync("src/features/fore/catalog-model.server.ts","utf8");
  const functionStart=catalogSource.indexOf("export async function authorizeStorefrontPresentationIds");
  const sqlStart=catalogSource.indexOf("`WITH market(currency) AS MATERIALIZED (",functionStart);
  const sqlEnd=catalogSource.indexOf("`,\n    )\n    .bind(territory",sqlStart);
  assert.ok(functionStart>0&&sqlStart>functionStart&&sqlEnd>sqlStart,
    "Matched REST comparison requires unchanged source-controlled catalog SQL boundaries");
  const sourceSql=catalogSource.slice(sqlStart+1,sqlEnd);
  assert.ok(!sourceSql.includes("${")&&
    sourceSql.includes("retail_product_availability_rows")&&
    sourceSql.includes("FROM authorized a ORDER BY a.position"),
    "Synthetic REST control must never substitute an ad-hoc query shape");
  // A canonical D1 retail offer is called "purchase"; the legal owner
  // publishes the same rights-reviewed paid offer as "retail". Compare
  // exact amount/currency/edition/public identifiers, not JSON type bytes.
  const exactCanonicalPaidOffer=(row)=>{
    try{
      if(!row||row.product_id!==test.productId||
         row.edition_id!==shelf.body.rows[0].edition_id||
         row.product_public_id!==shelf.body.rows[0].product_public_id||
         row.edition_public_id!==shelf.body.rows[0].edition_public_id)
        return false;
      const canonical=JSON.parse(row.offer_json);
      const approved=JSON.parse(shelf.body.rows[0].offer_json);
      return canonical?.type==="purchase"&&
        ["purchase","retail"].includes(approved?.type)&&
        Number.isSafeInteger(canonical.amountMinor)&&canonical.amountMinor>=0&&
        canonical.amountMinor===approved.amountMinor&&
        canonical.currency===approved.currency&&canonical.currency==="USD";
    }catch{return false;}
  };
  const restParams=["US",JSON.stringify([test.productId]),"USD","USD","US"];
  const restEvidence=[];
  for(const parallel of [1,4,8,16,32]){
    const samples=await Promise.all(Array.from({length:parallel},async()=>{
      const start=performance.now();
      try{
        const result=await qaSql(sourceSql,restParams);
        const row=result.results?.[0];
        return {ms:Math.round((performance.now()-start)*100)/100,
          valid:result.success===true&&result.meta?.served_by_primary===true&&
            result.meta?.rows_written===0&&result.results?.length===1&&
            exactCanonicalPaidOffer(row),
          sqlMs:result.meta?.timings?.sql_duration_ms??result.meta?.duration??null,
          primary:result.meta?.served_by_primary===true,
          rowsWritten:result.meta?.rows_written??null};
      }catch(error){
        return {ms:Math.round((performance.now()-start)*100)/100,
          valid:false,error:error instanceof Error?error.name:"unknown"};
      }
    }));
    const sorted=samples.map(x=>x.ms).sort((a,b)=>a-b);
    const q=v=>sorted[Math.ceil(v*sorted.length)-1];
    const wave={parallel,total:parallel,valid:samples.filter(x=>x.valid).length,
      errors:samples.filter(x=>!x.valid).length,
      p50Ms:q(0.50),p95Ms:q(0.95),p99Ms:q(0.99),maxMs:sorted.at(-1),
      sqlMaxMs:Math.max(...samples.map(x=>x.sqlMs??0)),
      samples:samples.map(x=>({ms:x.ms,valid:x.valid,error:x.error,
        sqlMs:x.sqlMs,primary:x.primary,rowsWritten:x.rowsWritten}))};
    restEvidence.push(wave);
    console.log("COVE_SYNTHETIC_REST_D1 "+JSON.stringify({
      parallel,valid:wave.valid,errors:wave.errors,
      p50Ms:wave.p50Ms,p95Ms:wave.p95Ms,p99Ms:wave.p99Ms,
      maxMs:wave.maxMs,sqlMaxMs:wave.sqlMaxMs
    }));
  }

  const destination="artifacts/owner-native-qa/"+runId+".json";
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  fs.writeFileSync(destination,JSON.stringify({
    schema:"cove.synthetic-owner-native-d1.v1",
    scope:"hosted-paid-qa-nine-products",primaryD1:"synthetic-paid-qa-only",
    cold:false,method:"HTTP full-body, not TTFB",releaseCertified:false,
    comparisonScope:"same GitHub runner, synthetic D1, exact SQL; different network/auth paths",
    nativeHttp:nativeEvidence,restManagementApi:restEvidence,
    transportControls
  },null,2));
  assert.ok(transportControls.every(control=>control.waves.every(w=>
    w.valid===w.total&&w.errors===0)),
    "Every authenticated QA transport-control sample must retain its expected narrow schema");
  assert.ok(restEvidence.every(w=>w.valid===w.total&&w.errors===0),
    "Every synthetic REST primary query must return the exact canonical paid offer without writes");
  assert.ok(nativeEvidence.every(w=>w.valid===w.total&&w.errors===0),
    "Every native D1 QA sample must return one current owner-rights authorized product");
  // Full-body diagnostics follow the same cohort policy; they cannot impose
  // a retired 800ms absolute ceiling on valid isolated responses.
  assert.ok(nativeEvidence.every(w=>cohortTimesPass(w.samples.map(x=>x.headersMs))),
    "Native owner QA header latency exceeds the release cohort policy");
  const wrongCurrency=await read("/storefront/authorize-batch",{
    ids:[test.productId],territory:"US",currency:"EUR"
  });
  assert.deepEqual(wrongCurrency.body?.rows,[],"Currency cannot inherit a USD proof");
  const wrongRegion=await read("/commercial/authorize-batch",{
    ids:[test.productId],territory:"CA",channel:"retail"
  });
  assert.deepEqual(wrongRegion.body?.rows,[],"Territory isolation required");
  // Certified payment publication must flow through Cove's actual stage
  // settlement function, not only a direct test POST to the DO. This Worker
  // can operate on ONLY the fixed synthetic buyer and order in the separate
  // canonical paid QA D1. It has an expiring gate and no customer routing.
  // The test charge originates in a genuine Stripe TEST account. The
  // official CLI signs its webhook, which this local relay forwards with the
  // original bytes to the *deployed* staged Cove stripeWebhook implementation.
  // This QA fixture is already canonically paid: the signed event proves the
  // paid-webhook-to-owner recovery branch, not initial ledger settlement.
  assert.match(stripeSecret,/^(?:sk|rk|rkcs)_test_[A-Za-z0-9]+$/,
    "Full-schema paid owner requires real TEST Stripe credential for signed event");
  webhookServer=createServer(async(req,res)=>{
    try{
      let raw="";
      for await(const chunk of req){
        raw+=chunk.toString();
        if(raw.length>20000)throw Error("oversized_qa_stripe_event");
      }
      const event=JSON.parse(raw);
      if(event?.type!=="payment_intent.succeeded" ||
         ![test.orderId,initialOrder].includes(
           event?.data?.object?.metadata?.fore_order_id)){
        res.writeHead(200);res.end("ignored");return;
      }
      const isInitial=event.data.object.metadata.fore_order_id===initialOrder;
      const fault=isInitial&&!initialOutageInjected;
      if(fault)initialOutageInjected=true;
      const response=await fetch(settlementOrigin+"/signed-stripe-settlement",{
        method:"POST",headers:{"content-type":"application/json",
          "stripe-signature":String(req.headers["stripe-signature"]||""),
          authorization:"Bearer "+gate,
          ...(fault?{"x-cove-qa-interrupt-postpaid":"1"}:{})},
        body:raw,signal:AbortSignal.timeout(15000)
      });
      const content=await response.json().catch(()=>null);
      matchedPackets.push({eventId:event.id,status:response.status,body:content,raw,
        signature:String(req.headers["stripe-signature"]||"")});
      res.writeHead(response.status,{"content-type":"application/json"});
      res.end(JSON.stringify(content||{ok:false}));
    }catch{
      res.writeHead(503);res.end("{}");
    }
  });
  await new Promise(resolve=>webhookServer.listen(0,"127.0.0.1",resolve));
  const localWebhook="http://127.0.0.1:"+webhookServer.address().port+"/stripe";
  listener=spawn("stripe",["listen","--events","payment_intent.succeeded",
    "--forward-to",localWebhook],{
    env:{...process.env,STRIPE_API_KEY:stripeSecret},
    detached:process.platform!=="win32",stdio:["ignore","pipe","pipe"]
  });
  let output="";
  for(const stream of [listener.stdout,listener.stderr])
    stream.on("data",chunk=>{
      output+=chunk.toString().slice(0,2000);
      const match=/whsec_[A-Za-z0-9]+/.exec(output);
      if(match)webhookSigningSecret=match[0];
      if(output.length>6000)output=output.slice(-3000);
    });
  listener.on("error",()=>{});
  await until(()=>webhookSigningSecret,"listener_ready");
  // Only isolated QA canonical D1 receives this durable dedupe table.
  // Real production event storage and canonical settlement are not touched.
  await qaSql(`CREATE TABLE IF NOT EXISTS commerce_webhook_events (
    provider_event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,livemode INTEGER NOT NULL,
    payload_sha256 TEXT NOT NULL,status TEXT NOT NULL,
    received_at TEXT NOT NULL,processing_token TEXT,
    processing_lease_until TEXT,processed_at TEXT,error TEXT
  )`);
  // A separate, ephemeral R2 bucket proves actual stored binary bytes.
  // Its two ORIGINAL, generated fixture files are not customer content,
  // never uploaded to production storage or CDN.
  const zip=new JSZip();
  zip.file("mimetype","application/epub+zip",{compression:"STORE"});
  zip.file("META-INF/container.xml",
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file("OEBPS/content.opf",
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">cove-qa-original</dc:identifier><dc:title>Private Rights Fixture</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-10-27T00:00:00Z</meta></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>');
  zip.file("OEBPS/chapter.xhtml",
    '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>QA</title></head><body><p>Owner-controlled original QA chapter.</p></body></html>');
  const epubBytes=await zip.generateAsync({
    type:"nodebuffer",compression:"DEFLATE",mimeType:"application/epub+zip"
  });
  const audioBytes=Buffer.alloc(44+8000*2);
  audioBytes.write("RIFF",0);audioBytes.writeUInt32LE(audioBytes.length-8,4);
  audioBytes.write("WAVEfmt ",8);audioBytes.writeUInt32LE(16,16);
  audioBytes.writeUInt16LE(1,20);audioBytes.writeUInt16LE(1,22);
  audioBytes.writeUInt32LE(8000,24);audioBytes.writeUInt32LE(16000,28);
  audioBytes.writeUInt16LE(2,32);audioBytes.writeUInt16LE(16,34);
  audioBytes.write("data",36);audioBytes.writeUInt32LE(audioBytes.length-44,40);
  // The preprovisioned private synthetic bucket is written only through a
  // signed, per-run key prefix on the ephemeral QA Worker binding. Neither
  // R2 account administration nor customer-media bucket access is needed.
  assert.equal((await qaMedia("put","book.epub",epubBytes)).saved,true);
  assert.equal((await qaMedia("put","chapter.wav",audioBytes)).saved,true);
  const rightsBytes=Buffer.from(
    "This recording is generated synthetic silence for the isolated Cove QA campaign "+runId+
    ". No outside recording, narrator or publication rights are claimed.\n","utf8"
  );
  assert.equal((await qaMedia("put","rights.txt",rightsBytes)).saved,true);
  const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
  const epubSha=digest(epubBytes),audioSha=digest(audioBytes);
  // The ORIGINAL delivery service resolves the buyer's real canonical
  // product/edition/asset, rights snapshot, device and per-entitlement
  // download policy. These rows are synthetic, fixed to this run and do not
  // modify real catalog products or other customers.
  const product=(await qaSql(
    "SELECT id,edition_id FROM products WHERE id=?",
    [test.productId]
  )).results?.[0];
  assert.equal(product?.id,test.productId);
  const existingEpub=(await qaSql(
    "SELECT id FROM digital_assets WHERE edition_id=? AND kind='epub' LIMIT 1",
    [product.edition_id]
  )).results;
  // An earlier successful synthetic campaign may have left its QA-only asset
  // referenced by a historic test grant. Preserve that foreign-key chain
  // and append a new immutable asset version, never replace real catalog.
  const priorAsset=existingEpub?.[0]?.id;
  if(priorAsset)assert.match(priorAsset,/^qa_epub_asset_[0-9]{8,15}(?:-[0-9]{1,5})?$/,
    "Original route cannot mutate a non-synthetic edition asset");
  const runAsset=priorAsset||"qa_epub_asset_"+runId;
  const runVersion="qa_epub_version_"+runId;
  const nowSql=new Date().toISOString();
  if(!priorAsset){
    await qaSql(
      "INSERT INTO digital_assets(id,edition_id,kind,current_version_id,drm_status,downloadable,created_at,updated_at) VALUES(?,?,'epub',?,'none',1,?,?)",
      [runAsset,product.edition_id,runVersion,nowSql,nowSql]
    );
  }
  const latest=priorAsset?(await qaSql(
    "SELECT COALESCE(MAX(version_number),0) n FROM asset_versions WHERE asset_id=?",
    [runAsset]
  )).results[0]?.n:0;
  await qaSql(
    "INSERT INTO asset_versions(id,asset_id,version_number,object_key,mime_type,size_bytes,sha256,created_at) VALUES(?,?,?,?,'application/epub+zip',?,?,?)",
    [runVersion,runAsset,Number(latest)+1,mediaKey("book.epub"),epubBytes.length,epubSha,nowSql]
  );
  if(priorAsset)await qaSql(
    "UPDATE digital_assets SET current_version_id=?,updated_at=? WHERE id=?",
    [runVersion,nowSql,runAsset]
  );
  const qaDeviceId="device_paid_qa_"+runId;
  const qaDeviceKey="device-qa-"+runId+"-registered";
  await qaSql(
    "INSERT INTO devices(id,user_id,device_key,name,platform,last_seen_at,created_at) VALUES(?,?,?,'Isolated QA EPUB reader','qa',?,?)",
    [qaDeviceId,initialBuyer,qaDeviceKey,nowSql,nowSql]
  );
  const oldPolicy=(await qaSql(
    "SELECT require_device_registration,allow_file_download FROM commercial_delivery_policies WHERE product_id=?",
    [test.productId]
  )).results;
  if(oldPolicy?.length){
    assert.equal(oldPolicy[0].require_device_registration,1);
    assert.equal(oldPolicy[0].allow_file_download,1);
  }else await qaSql(
    "INSERT INTO commercial_delivery_policies(product_id,require_device_registration,allow_file_download,allow_browser_read,created_at,updated_at) VALUES(?,1,1,1,?,?)",
    [test.productId,nowSql,nowSql]
  );
  console.log("QA original EPUB/registered device private assets provisioned");
  await provisionPublishedQaAudio(qaSql,{
    runId,productId:test.productId,buyerId:initialBuyer,
    objectKey:mediaKey("chapter.wav"),sha:audioSha,sizeBytes:audioBytes.length,
    evidenceSha:digest(rightsBytes),evidenceSize:rightsBytes.length
  });
  const {privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  const offlineSigningJwk=JSON.stringify(privateKey.export({format:"jwk"}));
  const settlement=bindPaidQaTemplateToIsolatedPrimary(JSON.parse(fs.readFileSync(
    "wrangler.legal-paid-settlement-stage-qa.example.jsonc","utf8")));
  assert.equal(settlement.workers_dev,false);
  assert.equal(settlement.preview_urls,false);
  assert.deepEqual(settlement.routes,[]);
  assert.equal(settlement.d1_databases?.[0]?.database_id,primary);
  assert.equal(settlement.vars?.COVE_PAID_STAGE_QA_ENABLED,"0");
  assert.equal(settlement.services?.[0]?.service,"cove-paid-legal-authority-qa");
  settlement.name=settlementName;
  settlement.workers_dev=true;
  settlement.r2_buckets=[{binding:"QA_MEDIA",bucket_name:mediaBucketName}];
  settlement.vars.COVE_PAID_QA_MEDIA_PREFIX="qa/"+runId+"/";
  settlement.services[0].service=ownerName;
  settlement.vars.COVE_PAID_STAGE_QA_ENABLED="1";
  settlement.vars.STRIPE_LIVEMODE="false";
  settlement.vars.COVE_PAID_STAGE_QA_EXPIRES_AT=String(expires);
  settlement.vars.COVE_PAID_INITIAL_ORDER=initialOrder;
  settlement.vars.COVE_PAID_INITIAL_BUYER=initialBuyer;
  fs.writeFileSync(settlementCfg,JSON.stringify(settlement));
  settlementCreated=true;
  await deploy(settlementCfg,{
    COVE_PAID_STAGE_QA_GATE:gate,COVE_RIGHTS_OWNER_SECRET:secret,
    STRIPE_WEBHOOK_SECRET:webhookSigningSecret,
    FORE_OFFLINE_AUDIO_SIGNING_JWK:offlineSigningJwk
  });
  await verifySecrets(settlementName,
    ["COVE_PAID_STAGE_QA_GATE","COVE_RIGHTS_OWNER_SECRET",
      "STRIPE_WEBHOOK_SECRET","FORE_OFFLINE_AUDIO_SIGNING_JWK"]);
  const postSettlement=async(route,orderId=test.orderId,userId=test.userId)=>{
    const response=await fetch(settlementOrigin+route,{
      method:"POST",headers:{"content-type":"application/json",
        "authorization":"Bearer "+gate},
      body:JSON.stringify({orderId,userId}),
      signal:AbortSignal.timeout(12000)
    });
    return {status:response.status,body:response.status===200?await response.json():null,
      ray:response.headers.get("cf-ray")};
  };
  // An ephemeral workers.dev route can intermittently return the platform's
  // own 404 even after other paths have been served. An owner authorization
  // QUERY makes no mutation, so a bounded route-only retry is safe. Record
  // every such 404 with its Cloudflare Ray. NEVER retry positive publishing,
  // signed Stripe payment/refund, or measured hosted-capacity requests here.
  // This known private route maps application errors to 409/451/503,
  // never 404. A 404 is a pre-handler workers.dev propagation response.
  // Retry ONLY 404: never replay a successful command, timeout, or Stripe
  // webhook, and never treat a 404 as evidence of authorization denial.
  const certifyPaidRoute=async()=>{
    let result;
    for(let attempt=0;attempt<5;attempt++){
      result=await postSettlement("/certify-paid");
      if(result.status!==404)return result;
      console.error("QA paid route workers.dev 404",
        JSON.stringify({attempt:attempt+1,ray:result.ray}));
      if(attempt<4)await pause((attempt+1)*400);
    }
    return result;
  };
  const readDelivery=async()=>{
    let response;
    for(let attempt=0;attempt<3;attempt++){
      response=await postSettlement("/authorize-delivery");
      if(response.status!==404)return response;
      console.error("QA read-only workers.dev route 404",
        JSON.stringify({attempt:attempt+1,ray:response.ray}));
      if(attempt<2)await pause((attempt+1)*500);
    }
    return response;
  };
  // Do not repeat positive owner mutations on a network timeout. Wait for
  // route propagation using only an already-PAID preflight refusal: no
  // canonical writes, owner changes or payment charged at readiness.
  let stageReady=false;
  for(let n=0;n<24;n++){
    await pause(1500);
    let response;
    try{response=await postSettlement("/preflight-paid");}
    catch{continue;}
    if(response.status===409){stageReady=true;break;}
    if(![404,500,502,503,504].includes(response.status))
      throw Error("Unexpected paid settlement QA stage readiness HTTP "+response.status);
  }
  assert.equal(stageReady,true,"Canonical QA settlement stage never became available");
  const ent=await post("/commercial/entitlement/publish-verified",{
    entitlementId:test.entitlementId,userId:test.userId,productId:test.productId,
    territory:"US",channel:"retail"
  });
  assert.equal(ent.status,200,"Canonical paid order did not publish real buyer receipt");
  assert.equal(ent.body?.applied,true);
  // Confirm one real $3.99 TEST payment, then process its Stripe CLI-signed
  // payment_intent.succeeded through *Cove's original webhook handler* on the
  // deployed paid-stage Worker, into the same private owner as EPUB QA.
  const payment=await stripeRequest("payment_intents",{
    amount:"399",currency:"usd",
    "metadata[fore_order_id]":test.orderId,
    "description":"Cove isolated full-schema legal-owner QA (test only)"
  });
  paymentIntentId=payment.id;
  assert.match(paymentIntentId,/^pi_[a-zA-Z0-9]+$/);
  const linked=await qaSql(
    "UPDATE commerce_orders SET stripe_payment_intent_id=? WHERE id=? AND status='paid' AND stripe_due_minor=399 AND currency='USD'",
    [paymentIntentId,test.orderId]
  );
  assert.equal(linked.meta?.changes,1,
    "Only the exact already-paid synthetic order may be linked to Stripe TEST");
  const confirmed=await stripeRequest("payment_intents/"+
    encodeURIComponent(paymentIntentId)+"/confirm",{
      payment_method:"pm_card_visa",return_url:"https://example.invalid/cove-paid-qa"
    });
  assert.equal(confirmed.status,"succeeded");
  assert.equal(confirmed.amount_received,399);
  const received=await until(()=>matchedPackets.find(x=>x.eventId&&x.status===200),
    "deployed_signed_webhook",60000);
  assert.equal(received.body?.ok,true,
    "Actual signed Cove webhook must publish strong owner entitlement");
  assert.equal(received.body?.duplicate,false);
  const signedReplay=await fetch(settlementOrigin+"/signed-stripe-settlement",{
    method:"POST",headers:{"content-type":"application/json",
      authorization:"Bearer "+gate,"stripe-signature":received.signature},
    body:received.raw,signal:AbortSignal.timeout(12000)
  });
  assert.equal(signedReplay.status,200,"Signed Stripe delivery replay failed");
  assert.equal((await signedReplay.json()).duplicate,true,
    "Idempotent signed payment event must not duplicate owner settlement");
  const proof=await qaSql(
    "SELECT status FROM commerce_webhook_events WHERE provider_event_id=?",
    [received.eventId]
  );
  assert.equal(proof.results?.[0]?.status,"processed",
    "Real signed payment event must have a durable canonical D1 dedupe receipt");
  const stagePublished=await certifyPaidRoute();
  assert.equal(stagePublished.status,200,
    "Real deployed Cove paid-settlement function must reverify full-schema canonical buyer");
  assert.equal(stagePublished.body?.ok,true);
  const deliveryAllowed=await readDelivery();
  assert.equal(deliveryAllowed.status,200,
    "Protected paid delivery must require and accept the actual buyer-specific owner proof");
  assert.equal(deliveryAllowed.body?.ok,true);
  const input={entitlementId:test.entitlementId,userId:test.userId,
    productId:test.productId,territory:"US",channel:"retail"};
  const allowed=await read("/commercial/entitlement/authorize",input);
  assert.equal(allowed.body?.allowed,true,"Paid buyer denied after verified settlement");
  assert.equal(allowed.body?.proof?.order_id,test.orderId);
  const stolen=await read("/commercial/entitlement/authorize",{
    ...input,userId:"user_other_qa_20261027"
  });
  assert.equal(stolen.body?.allowed,false,"Cross-buyer access leaked");
  // Verify actual test-mode provider refund before the private canonical
  // writer receives its immutable operation ID. This is still a synthetic
  // already-paid order: it certifies the provider refund -> durable owner
  // denial boundary, not the full production refund-ledger webhook handler.
  const providerRefund=await stripeRequest("refunds",{
    payment_intent:paymentIntentId,reason:"requested_by_customer"
  });
  assert.match(providerRefund.id,/^re_[a-zA-Z0-9]+$/);
  assert.equal(providerRefund.payment_intent,paymentIntentId);
  assert.equal(providerRefund.amount,399);
  assert.equal(providerRefund.currency,"usd");
  assert.equal(providerRefund.status,"succeeded",
    "Stripe TEST refund must succeed before owner-first canonical revocation");
  const refund={orderId:test.orderId,operationId:"stripe-test-refund:"+providerRefund.id};
  const denied=await post("/commercial/entitlement/revoke-order",refund);
  assert.equal(denied.status,200,
    "Private canonical refund writer must durably deny owner before D1 reconciliation");
  assert.equal(denied.body?.orderDenied,true);
  const revoked=await qaSql(
    "SELECT status FROM entitlements WHERE id=? AND user_id=? AND product_id=?",
    [test.entitlementId,test.userId,test.productId]
  );
  assert.equal(revoked.results?.[0]?.status,"revoked",
    "Owner-first refund must reconcile the synthetic canonical entitlement");
  const after=await read("/commercial/entitlement/authorize",input);
  assert.equal(after.body?.allowed,false,"Refund MUST immediately revoke protected paid entitlement");
  const revokedDelivery=await readDelivery();
  assert.equal(revokedDelivery.status,451,
    "Protected paid delivery must deny the exact buyer after durable owner refund");
  const stageReplayed=await certifyPaidRoute();
  assert.notEqual(stageReplayed.status,200,
    "After refund, actual staged paid settlement must never resurrect protected access");
  const replay=await post("/commercial/entitlement/revoke-order",refund);
  assert.deepEqual(replay.body,denied.body,"Refund replay must be idempotent");
  const forbidden=await post("/commercial/entitlement/publish-verified",input);
  assert.notEqual(forbidden.status,200,"Old paid order must never resurrect entitlement");
  console.log("PASS: deployed canonical full-schema QA, actual Stripe TEST payment/refund and CLI-signed Cove webhook dedupe, owner-first publication, protected buyer check, private refund/replay; synthetic already-paid order; no production/capacity D1 writes");

  // Second scenario: a genuinely UNPAID canonical order with the same
  // immutable purchased grant but a distinct buyer and order-item identity.
  // This exercises Cove's original first-payment finalizer, not the already
  // paid recovery path tested above.
  // The hosted run on the real settlement Worker saw HTTP 404 from the
  // workers.dev edge AFTER a successful TEST payment/refund/replay campaign.
  // This is not application denial: these routes return 451, 200 or 503.
  // Only a side-effect-free PRE-SETTLEMENT denial probe may be retried, and
  // only on 404. Never treat an unready edge as authorization evidence.
  // Never replay settlement, signed webhooks, refund or positive licenses.
  const requireUnpaidDenial=async(route,message)=>{
    let response;
    for(let attempt=0;attempt<7;attempt++){
      response=await postSettlement(route,initialOrder,initialBuyer);
      if(response.status!==404)break;
      console.error("QA unpaid-denial workers.dev edge 404",
        JSON.stringify({attempt:attempt+1,ray:response.ray}));
      if(attempt<6)await pause((attempt+1)*400);
    }
    assert.equal(response?.status,451,message);
  };
  await requireUnpaidDenial("/authorize-initial",
    "No new buyer may fetch content before initial ledger settlement");
  for(const route of ["/qa/epub-bytes","/qa/audio-bytes","/qa/offline-epub-license"]){
    await requireUnpaidDenial(route,
      "No EPUB/audio bytes or offline license may issue before Stripe settlement");
  }
  // Real payee terms are required: the atomic engine will not silently
  // swallow a missing royalty contract. All records are synthetic and scoped
  // to this exact QA product, never a default contract for customer titles.
  const financeParty="qa_party_"+runId,financeContract="qa_contract_"+runId,financeVersion="qa_contract_v_"+runId;
  await qaSql("INSERT INTO finance_parties(id,party_type,display_name,created_at,updated_at) VALUES(?,'author','Synthetic settlement payee',?,?)",[financeParty,nowSql,nowSql]);
  await qaSql("INSERT INTO finance_royalty_contracts(id,name,product_id,effective_from,created_at,updated_at) VALUES(?,'Synthetic QA settlement terms',?,?,?,?)",[financeContract,test.productId,nowSql,nowSql,nowSql]);
  await qaSql("INSERT INTO finance_royalty_contract_versions(id,contract_id,version,effective_from,created_at) VALUES(?,?,1,?,?)",[financeVersion,financeContract,nowSql,nowSql]);
  await qaSql("INSERT INTO finance_royalty_splits(id,contract_version_id,party_id,share_bps,created_at) VALUES(?,?,?,10000,?)",["qa_split_"+runId,financeVersion,financeParty,nowSql]);
  // An actual canonical D1 fault AFTER the financial transaction prevents
  // owner publication. No fault-injection knob exists on the owner command.
  assert.match(initialOrder,/^order_initial_qa_\d{8,15}-\d{1,5}$/);
  await qaSql("CREATE TRIGGER "+interruptTrigger+" BEFORE UPDATE OF effects_completed_at ON commerce_settlement_receipts WHEN NEW.order_id='"+initialOrder+"' BEGIN SELECT RAISE(ABORT,'isolated_settlement_effect_interruption'); END");
  interruptTriggerCreated=true;
  const initialPI=await stripeRequest("payment_intents",{
    amount:"399",currency:"usd",
    "metadata[fore_order_id]":initialOrder,
    "description":"Cove isolated first-payment settlement QA (test only)"
  });
  initialPaymentIntentId=initialPI.id;
  const initialLink=await qaSql(
    "UPDATE commerce_orders SET stripe_payment_intent_id=? WHERE id=? AND status='pending_payment' AND stripe_due_minor=399 AND currency='USD'",
    [initialPaymentIntentId,initialOrder]);
  assert.equal(initialLink.meta?.changes,1,
    "Only the exact fresh pending order may link to a Stripe TEST payment");
  const initialConfirmation=await stripeRequest(
    "payment_intents/"+encodeURIComponent(initialPaymentIntentId)+"/confirm",{
    payment_method:"pm_card_visa",
    return_url:"https://example.invalid/cove-initial-qa"
  });
  assert.equal(initialConfirmation.status,"succeeded");
  const interrupted=await until(()=>matchedPackets.find(x=>
    x.raw?.includes(initialPaymentIntentId)&&x.status===503),
    "initial_signed_webhook_interruption",60000);
  assert.equal(initialOutageInjected,true);
  let lastOwnerFailure=interrupted.body?.ownerFailure||null;
  if(lastOwnerFailure)console.log("QA initial owner failure: "+lastOwnerFailure);
  // Stripe's asynchronous balance transaction can appear after the success
  // event. Preserve every failed attempt; replay the same signed event until
  // the independently verified fee permits the atomic batch to commit.
  await until(async()=>{
    const state=await qaSql("SELECT status FROM commerce_orders WHERE id=?",[initialOrder]);
    if(state.results?.[0]?.status==="paid")return true;
    const retry=await fetch(settlementOrigin+"/signed-stripe-settlement",{method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+gate,"stripe-signature":interrupted.signature},
      body:interrupted.raw,signal:AbortSignal.timeout(15000)});
    assert.equal(retry.status,503,"Injected effect fault must prevent any successful ACK");
    const retryBody=await retry.json();
    if(retryBody.ownerFailure&&retryBody.ownerFailure!==lastOwnerFailure){
      lastOwnerFailure=retryBody.ownerFailure;console.log("QA initial owner failure: "+lastOwnerFailure);
    }
    await pause(1000);return false;
  },"independently_verified_atomic_payment",60000);
  const initialPaid=await qaSql(
    "SELECT status,paid_at FROM commerce_orders WHERE id=?",[initialOrder]);
  assert.equal(initialPaid.results?.[0]?.status,"paid",
    "A simulated outage AFTER canonical settlement must leave the order paid");
  assert.ok(initialPaid.results?.[0]?.paid_at,
    "Real canonical pending order must have received its first paid timestamp");
  const deniedOnInterrupt=await postSettlement("/authorize-initial",
    initialOrder,initialBuyer);
  assert.equal(deniedOnInterrupt.status,451,
    "An owner publication outage after payment MUST fail closed to the buyer");
  const ledgerBefore=await qaSql(
    "SELECT entry_type,account_code,amount_minor FROM commerce_ledger_entries WHERE order_id=? ORDER BY entry_type,account_code",
    [initialOrder]);
  assert.ok(ledgerBefore.results.length>=2,
    "The actual Cove pending-order finalizer must post financial ledger entries");
  assert.equal(ledgerBefore.results.reduce((sum,r)=>sum+Number(r.amount_minor),0),0,
    "Canonical financial ledger MUST balance");
  const pendingReceipt=await qaSql("SELECT effects_completed_at,owner_published_at FROM commerce_settlement_receipts WHERE order_id=?",[initialOrder]);
  assert.deepEqual(pendingReceipt.results?.[0],{effects_completed_at:null,owner_published_at:null},"Real financial transaction must retain a durable recovery obligation");
  assert.ok(ledgerBefore.results.some(r=>r.entry_type==="processor_fee"),"Verified Stripe fee must be in the atomic journal");
  assert.ok(ledgerBefore.results.some(r=>r.entry_type==="royalty_accrual"),"All royalty allocations must precede owner ACK");
  await qaSql("DROP TRIGGER "+interruptTrigger);interruptTriggerCreated=false;
  const replayHeaders={
    "content-type":"application/json",authorization:"Bearer "+gate,
    "stripe-signature":interrupted.signature
  };
  const recover=await fetch(settlementOrigin+"/signed-stripe-settlement",{
    method:"POST",headers:replayHeaders,body:interrupted.raw,
    signal:AbortSignal.timeout(15000)
  });
  assert.equal(recover.status,200,
    "Replayed signed event must recover owner delivery after postpaid interruption");
  assert.equal((await recover.json()).duplicate,false,
    "The failed event must actually resume settlement, not be mislabeled duplicate");
  const copies=await Promise.all([0,1,2].map(()=>fetch(
    settlementOrigin+"/signed-stripe-settlement",{
      method:"POST",headers:replayHeaders,body:interrupted.raw,
      signal:AbortSignal.timeout(15000)
    })
  ));
  for(const copy of copies){
    assert.equal(copy.status,200,
      "Repeated signed webhook after committed settlement must succeed as duplicate");
    assert.equal((await copy.json()).duplicate,true);
  }
  const ledgerAfter=await qaSql(
    "SELECT entry_type,account_code,amount_minor FROM commerce_ledger_entries WHERE order_id=? ORDER BY entry_type,account_code",
    [initialOrder]);
  assert.deepEqual(ledgerAfter.results,ledgerBefore.results,
    "Signed payment replay must never duplicate the financial ledger");
  const initialEntitlement=await qaSql(
    `SELECT e.id,e.status FROM entitlements e
        JOIN commerce_order_items oi ON oi.id=e.order_item_id
       WHERE oi.order_id=? AND e.user_id=? AND e.source='commerce'
       AND e.entitlement_type='purchase'`,
    [initialOrder,initialBuyer]);
  assert.equal(initialEntitlement.results?.length,1);
  assert.equal(initialEntitlement.results[0].status,"active");
  const initialAccess=await postSettlement("/authorize-initial",
    initialOrder,initialBuyer);
  assert.equal(initialAccess.status,200,
    "Real settled purchase must be readable only after independent owner receipt");

  // End-to-end Byte/receipt checks use the actual, deployed private Cloudflare
  // R2 binding and the same private buyer owner used for settlement. The
  // handlers are QA-only adapters, not production EPUB/audio route replicas.
  const mediaCall=(route,extra={})=>fetch(settlementOrigin+route,{
    method:"POST",headers:{"content-type":"application/json",
      authorization:"Bearer "+gate,...extra},
    body:JSON.stringify({orderId:initialOrder,userId:initialBuyer}),
    signal:AbortSignal.timeout(12000)
  });
  for(const [route,hash,type] of [
    ["/qa/epub-bytes",epubSha,"application/epub+zip"],
    ["/qa/audio-bytes",audioSha,"audio/wav"]
  ]){
    const response=await mediaCall(route);
    assert.equal(response.status,200,"Owner-authorized private R2 byte delivery refused");
    assert.equal(response.headers.get("content-type"),type);
    const delivered=Buffer.from(await response.arrayBuffer());
    assert.equal(digest(delivered),hash,"Private R2 delivered wrong bytes");
    const outage=await mediaCall(route,
      {"x-cove-qa-simulate-owner-outage":"1"});
    assert.equal(outage.status,503,
      "Owner outage must block protected bytes without cached authorization");
  }
  const wrongBuyer=await fetch(settlementOrigin+"/qa/epub-bytes",{
    method:"POST",headers:{"content-type":"application/json",
      authorization:"Bearer "+gate},
    body:JSON.stringify({orderId:initialOrder,userId:"other_qa_buyer_20261027"}),
    signal:AbortSignal.timeout(12000)
  });
  assert.equal(wrongBuyer.status,400,
    "QA identity scope must forbid even attempting cross-buyer R2 delivery");
  const offlineResponse=await mediaCall("/qa/offline-epub-license");
  assert.equal(offlineResponse.status,200,
    "A settled purchase must qualify for private signed EPUB offline receipt");
  const offline=await offlineResponse.json();
  const compiled=path.join(temp,"offline-epub-verifier-qa.mjs");
  await build({
    entryPoints:["src/features/fore/offline-epub-crypto.ts"],outfile:compiled,
    platform:"node",format:"esm",bundle:true,target:"node22",logLevel:"silent"
  });
  const {verifyOfflineEpubReceipt}=await import(pathToFileURL(compiled).href);
  const claims=await verifyOfflineEpubReceipt(
    offline.receipt,offline.verificationKey,{
      userId:initialBuyer,productId:test.productId,
      assetVersionId:offline.assetVersionId,deviceKey:offline.deviceKey,
      expiresAt:offline.expiresAt
    }
  );
  assert.equal(claims.licenseId,"qa_epub_license_"+runId);
  assert.ok(Date.parse(claims.expiresAt)-Date.parse(claims.issuedAt)<=7*86400000,
    "Offline signed lease cannot exceed seven days");
  await assert.rejects(verifyOfflineEpubReceipt(
    offline.receipt,offline.verificationKey,{
      userId:"user_other_qa_20261027",productId:test.productId,
      assetVersionId:offline.assetVersionId,deviceKey:offline.deviceKey,
      expiresAt:offline.expiresAt
    }
  ),/invalid or expired/i,"Signed offline receipt must be bound to exact buyer");
  assert.equal((await mediaCall("/qa/offline-epub-license",
    {"x-cove-qa-simulate-owner-outage":"1"})).status,503,
    "Owner outage must block new offline license issuance");
  // Call ORIGINAL customer functions against complete synthetic asset,
  // registered device, grant usage and current owner proof.
  const originalCall=(route,token,extra={})=>fetch(settlementOrigin+route,{
    method:"POST",headers:{"content-type":"application/json",
      authorization:"Bearer "+gate,...extra},
    body:JSON.stringify({orderId:initialOrder,userId:initialBuyer,
      ...(token?{token}:{})}),
    signal:AbortSignal.timeout(12000)
  });
  const grantResponse=await originalCall("/original/epub-grant");
  assert.equal(grantResponse.status,200,
    "Original commercial EPUB grant must authorize paid registered buyer; status="+grantResponse.status+
    " category="+String((await grantResponse.clone().json().catch(()=>null))?.qaErrorCategory||"missing"));
  const customerGrant=await grantResponse.json();
  assert.ok(customerGrant.url.startsWith("/api/fore/delivery/epub/"));
  assert.match(customerGrant.url.split("/").at(-1),/^[A-Za-z0-9_-]{32,200}$/);
  const customerToken=customerGrant.url.split("/").at(-1);
  const customerEpub=await originalCall("/original/epub-use",customerToken);
  assert.equal(customerEpub.status,200,
    "Original commercial EPUB delivery must accept owner-authorized grant");
  assert.equal(digest(Buffer.from(await customerEpub.arrayBuffer())),epubSha,
    "Original commercial EPUB handler must return real private R2 asset bytes");
  const originalOfflineResponse=await originalCall("/original/offline-epub-license");
  assert.equal(originalOfflineResponse.status,200,
    "Original EPUB offline issuer must verify registered device and owner");
  const originalOffline=await originalOfflineResponse.json();
  await verifyOfflineEpubReceipt(
    originalOffline.receipt,offline.verificationKey,{
      userId:initialBuyer,productId:test.productId,
      assetVersionId:originalOffline.assetVersionId,
      deviceKey:qaDeviceKey,expiresAt:originalOffline.expiresAt
    }
  );
  await assert.rejects(verifyOfflineEpubReceipt(
    originalOffline.receipt,offline.verificationKey,{
      userId:initialBuyer,productId:test.productId,
      assetVersionId:originalOffline.assetVersionId,
      deviceKey:qaDeviceKey,expiresAt:originalOffline.expiresAt,
      nowMs:Date.parse(originalOffline.expiresAt)
    }
  ),/invalid or expired/i,"Original deployed EPUB receipt must expire at its exact signed boundary");
  const outageOriginal=await originalCall("/original/epub-grant",null,
    {"x-cove-qa-simulate-owner-outage":"1"});
  assert.equal(outageOriginal.status,503,
    "Original commercial EPUB grant must fail closed on owner outage");
  assert.equal((await originalCall("/original/offline-epub-license",null,
    {"x-cove-qa-simulate-owner-outage":"1"})).status,503,
    "Original EPUB offline issuer must fail closed on owner outage");
  console.log("PASS: ORIGINAL Cove EPUB grant and token -> private R2 bytes; registered-device offline EPUB issuer -> original P-256 verifier; owner outage denies both");

  const audioPreflight=await originalCall("/original/audio-preflight");
  assert.equal(audioPreflight.status,200);
  const audioProof=await audioPreflight.json();
  assert.equal(audioProof.allowed,true,
    "Original audio canonical rights denied synthetic purchase: "+audioProof.reason);
  assert.equal(audioProof.hasManifest,true,"Original audio publication manifest missing");
  assert.equal(audioProof.narrators,1);
  assert.equal(audioProof.agreements,1);
  assert.equal(audioProof.chapters,1);
  const audioRange=await originalCall("/original/audio-track");
  assert.equal(audioRange.status,206,
    "Original commercial-audio handler must send a real R2 byte range; status="+
    audioRange.status+" category="+
    String((await audioRange.clone().json().catch(()=>null))?.qaErrorCategory||"missing"));
  assert.equal(audioRange.headers.get("content-range"),
    "bytes 0-127/"+audioBytes.length);
  assert.deepEqual(Buffer.from(await audioRange.arrayBuffer()),
    audioBytes.subarray(0,128),
    "Original chapter streaming must return exact R2 PCM bytes, not merely a 206 header");
  // Verify this fixture is a genuine dual-format ebook purchase, not a
  // synthetic audiobook-only SKU that sidesteps the original EPUB path.
  // Its audio entitlement is backed by the frozen narrator/publisher
  // publication already verified by the ORIGINAL audio-track handler.
  const paidProductFormat=await qaSql(
    "SELECT format FROM products WHERE id=?",
    [test.productId]);
  assert.equal(paidProductFormat.results?.[0]?.format,"ebook",
    "Isolated paid QA must prove original EPUB+audio bundle support");
  const audioOfflineResponse=await originalCall("/original/audio-offline");
  assert.equal(audioOfflineResponse.status,200,
    "Original audiobook offline issuer must verify a paid, registered device; status="+
    audioOfflineResponse.status+" category="+
    String((await audioOfflineResponse.clone().json().catch(()=>null))?.qaErrorCategory||"missing"));
  let audioLicense=await audioOfflineResponse.json();
  assert.ok(audioLicense.receipt?.signature && audioLicense.licenseId &&
    audioLicense.token && audioLicense.expiresAt);
  const audioVerifierFile=path.join(temp,"offline-audio-verifier-qa.mjs");
  await build({
    entryPoints:["src/features/fore/offline-audio-license.ts"],
    outfile:audioVerifierFile,platform:"node",format:"esm",bundle:true,
    target:"node22",logLevel:"silent"
  });
  const {verifyOfflineAudioLicense}=await import(pathToFileURL(audioVerifierFile).href);
  const expectedAudioEdition={
    id:"ca_qa_audio_draft_"+runId,productId:test.productId,
    tracks:[{id:"qa_audio_chapter_"+runId,sha256:audioSha}]
  };
  const audioClaims=await verifyOfflineAudioLicense(
    audioLicense,audioLicense.verificationKey,{
      userId:initialBuyer,deviceKey:qaDeviceKey,edition:expectedAudioEdition
    }
  );
  assert.equal(audioClaims.userId,initialBuyer);
  assert.ok(Date.parse(audioClaims.expiresAt)-Date.parse(audioClaims.issuedAt)<=30*86400000);
  await assert.rejects(verifyOfflineAudioLicense(
    audioLicense,audioLicense.verificationKey,{
      userId:initialBuyer,deviceKey:qaDeviceKey,edition:expectedAudioEdition,
      nowMs:Date.parse(audioLicense.expiresAt)
    }
  ),/renewed access/i,"Original deployed audio receipt must expire at its exact signed boundary");
  await assert.rejects(verifyOfflineAudioLicense(
    audioLicense,audioLicense.verificationKey,{
      userId:initialBuyer,deviceKey:"wrong-device-qa",
      edition:expectedAudioEdition
    }
  ),/renewed access/i,
    "Original signed audio offline lease must reject a different registered device");
  const audioVerify=await fetch(settlementOrigin+"/original/audio-verify",{
    method:"POST",headers:{"content-type":"application/json",
      authorization:"Bearer "+gate},
    body:JSON.stringify({orderId:initialOrder,userId:initialBuyer,
      token:audioLicense.token,licenseId:audioLicense.licenseId}),
    signal:AbortSignal.timeout(12000)
  });
  assert.equal(audioVerify.status,200,
    "Original commercial audio verify handler must accept genuine saved buyer license");
  assert.equal((await audioVerify.json()).valid,true);
  // Renewal must produce a new token and retire the old online identity.
  // The already downloaded signature remains expiry-bounded while offline.
  const previousAudio=audioLicense;
  const renewedAudioResponse=await originalCall("/original/audio-offline");
  assert.equal(renewedAudioResponse.status,200,
    "A valid registered purchase must be able to renew its offline audio lease");
  audioLicense=await renewedAudioResponse.json();
  assert.notEqual(audioLicense.licenseId,previousAudio.licenseId);
  assert.notEqual(audioLicense.token,previousAudio.token);
  const verifyAudioOnline=license=>fetch(settlementOrigin+"/original/audio-verify",{
    method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+gate},
    body:JSON.stringify({orderId:initialOrder,userId:initialBuyer,
      token:license.token,licenseId:license.licenseId}),
    signal:AbortSignal.timeout(12000)
  });
  assert.equal((await verifyAudioOnline(previousAudio)).status,403,
    "Renewal must reject the retired token at the original online verifier");
  assert.equal((await verifyAudioOnline(audioLicense)).status,200,
    "Renewal must preserve the new license's online access");
  assert.equal((await verifyOfflineAudioLicense(
    audioLicense,audioLicense.verificationKey,{
      userId:initialBuyer,deviceKey:qaDeviceKey,edition:expectedAudioEdition
    }
  )).licenseId,audioLicense.licenseId);
  const persistedRenewal=await qaSql(
    "SELECT id,status,expires_at FROM audio_offline_licenses WHERE id IN (?,?) ORDER BY id",
    [previousAudio.licenseId,audioLicense.licenseId]);
  assert.equal(persistedRenewal.results.find(row=>row.id===previousAudio.licenseId)?.status,"revoked");
  const persistedCurrent=persistedRenewal.results.find(row=>row.id===audioLicense.licenseId);
  assert.equal(persistedCurrent?.status,"active");
  assert.equal(persistedCurrent?.expires_at,audioLicense.expiresAt,
    "Stored, returned and authenticated audio expiration must remain identical");
  console.log("PASS: original deployed EPUB/audio signatures enforce exact expiry; audio renewal rotates token and online identity without extending disconnected old receipts");
  assert.equal((await originalCall("/original/audio-track",null,
    {"x-cove-qa-simulate-owner-outage":"1"})).status,503,
    "Original audiobook track must fail closed when independent owner is unavailable");
  assert.equal((await originalCall("/original/audio-offline",null,
    {"x-cove-qa-simulate-owner-outage":"1"})).status,503,
    "Original audio offline issuer must fail closed when independent owner is unavailable");
  console.log("PASS: ORIGINAL commercial audiobook range stream, synthetic frozen narrator publisher proof, offline license issue/verify and owner-outage veto");

  if(rollback){
    original.vars.COVE_QA_OWNER_REHEARSAL_REVISION="B";
    fs.writeFileSync(ownerCfg,JSON.stringify(original));
    await deploy(ownerCfg,ownerSecrets);
    // Verify the actual B deployment/namespace before runtime readiness. Keep
    // propagation failures distinct from an invalid journal/challenge proof.
    await rollback.captureBDeployment();
    await rollback.activateBImmediate();
    await rollback.waitForRevision("B");
    await rollback.captureB();
  }
  const preRefundFence=await readPaidOwnerFence(read,journalVersion,rollback?"B":"A");
  assert.ok(BigInt(preRefundFence.mutationEpoch)>0n,"Actual settlement must advance owner journal");
  const initialRefund=await stripeRequest("refunds",{
    payment_intent:initialPaymentIntentId,
    reason:"requested_by_customer"
  });
  assert.equal(initialRefund.status,"succeeded");
  const initialDenial=await post("/commercial/entitlement/revoke-order",{
    orderId:initialOrder,operationId:"stripe-initial-qa-refund:"+initialRefund.id
  });
  assert.equal(initialDenial.status,200,
    "Refund denial must be durable before any lagging D1 buyer reconciliation");
  const denialFence=await readPaidOwnerFence(read,journalVersion,rollback?"B":"A");
  assert.ok(BigInt(denialFence.mutationEpoch)>BigInt(preRefundFence.mutationEpoch),
    "Acknowledged actual refund must advance current owner journal");
  if(rollback){
    // State is captured after refund. Version rollback must not restore the
    // pre-refund D1 entitlement or lose the independently durable DO denial.
    const commerceState=async()=>({
      order:(await qaSql("SELECT id,status,stripe_payment_intent_id FROM commerce_orders WHERE id=?",[initialOrder])).results,
      entitlements:(await qaSql("SELECT e.id,e.user_id,e.product_id,e.status FROM entitlements e JOIN commerce_order_items oi ON oi.id=e.order_item_id WHERE oi.order_id=? ORDER BY e.id",[initialOrder])).results,
      ledger:(await qaSql("SELECT entry_type,account_code,amount_minor FROM commerce_ledger_entries WHERE order_id=? ORDER BY entry_type,account_code",[initialOrder])).results
    });
    const before=await commerceState();
    await rollback.restoreA(denialFence.mutationEpoch);
    await rollback.waitForRevision("A");
    const evidence=await rollback.verifyRestored(denialFence.mutationEpoch);
    assert.deepEqual(await commerceState(),before,"Rollback changed post-refund commerce state");
    await proveHostedBusiness({api,qaSql,ownerName,businessName,businessOrigin,businessToken,phase:"restored-A",runId});
    assert.equal((await postSettlement("/authorize-initial",initialOrder,initialBuyer)).status,451,
      "Rolled-back actual owner must retain immediate refund denial");
    assert.notEqual((await postSettlement("/certify-initial",initialOrder,initialBuyer)).status,200,
      "Rolled-back owner must not resurrect a refunded order on signed-event replay");
    // No raw buyer, payment or credential inventory is written to this artifact.
    const dir="artifacts/owner-native-qa";
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,"paid-owner-state-rollback.json"),JSON.stringify({
      ...evidence,sourceSha:process.env.GITHUB_SHA,runId,paidStatePreserved:true,
      refundDenied:true,replayDenied:true,journalBefore:initialFence.mutationEpoch,
      journalAfterRefund:denialFence.mutationEpoch
    },null,2)+"\n");
    assert.equal(evidence.productionVersionsUnchanged,false,
      "The isolated QA credential cannot certify production version immutability");
    assert.equal(evidence.productionVersionsNotInspected,true,
      "An independent production read-only audit remains mandatory");
    console.log("PASS: protected actual paid-owner A/B/A rollback retained SQLite journal, refund denial and D1 paid state; production deployments NOT INSPECTED; synthetic QA only");
  }
  assert.equal((await postSettlement("/authorize-initial",
    initialOrder,initialBuyer)).status,451,
    "Actual first-payment purchase must be denied immediately after owner refund");
  for(const route of ["/qa/epub-bytes","/qa/audio-bytes","/qa/offline-epub-license"]){
    const response=await fetch(settlementOrigin+route,{
      method:"POST",headers:{"content-type":"application/json",
        authorization:"Bearer "+gate},
      body:JSON.stringify({orderId:initialOrder,userId:initialBuyer}),
      signal:AbortSignal.timeout(12000)
    });
    assert.equal(response.status,451,
      "Refund must deny all subsequent private stored bytes and offline issuance: "+route);
  }
  for(const route of ["/original/epub-grant","/original/offline-epub-license",
      "/original/audio-track","/original/audio-offline"]){
    const response=await originalCall(route);
    assert.ok([403,404,410,451,503].includes(response.status),
      "Refunded ORIGINAL media path must fail closed, never return 200/206: "+
      route+" status="+response.status);
  }
  const oldBearer=await originalCall("/original/epub-use",customerToken);
  assert.ok([403,404,410,451,503].includes(oldBearer.status),
    "Previously issued EPUB bearer must fail closed after refund; status="+oldBearer.status);
  const refusedAudioVerify=await fetch(settlementOrigin+"/original/audio-verify",{
    method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+gate},
    body:JSON.stringify({orderId:initialOrder,userId:initialBuyer,
      token:audioLicense.token,licenseId:audioLicense.licenseId}),
    signal:AbortSignal.timeout(12000)
  });
  assert.ok([403,404,410,451,503].includes(refusedAudioVerify.status),
    "Original online audiobook license verification must fail closed after refund; status="+
    refusedAudioVerify.status);
  // A truly disconnected device cannot receive a revocation until reconnect.
  // Both previously signed receipts remain locally verifiable until their
  // format-specific expiration (EPUB <=7d, audio <=30d); online access is denied.
  assert.equal((await verifyOfflineEpubReceipt(
    originalOffline.receipt,offline.verificationKey,{
      userId:initialBuyer,productId:test.productId,
      assetVersionId:originalOffline.assetVersionId,
      deviceKey:qaDeviceKey,expiresAt:originalOffline.expiresAt
    }
  )).userId,initialBuyer);
  assert.equal((await verifyOfflineAudioLicense(
    audioLicense,audioLicense.verificationKey,{
      userId:initialBuyer,deviceKey:qaDeviceKey,edition:expectedAudioEdition
    }
  )).userId,initialBuyer);
  console.log("PASS: owner refund definitively denies authorization, original EPUB/audio/grants/old bearers and online license verification fail closed (4xx or 503) with no bytes; disconnected format-specific signed receipts remain valid only until their existing expiry");
  assert.equal((await postSettlement("/certify-initial",
    initialOrder,initialBuyer)).status!==200,true,
    "Any previous signed successful-payment event may not resurrect refunded access");
  console.log("PASS: genuine initial pending_payment to original Stripe webhook, full canonical ledger and outbox, injected postpaid owner outage, replay and concurrency dedupe, buyer lease, provider refund and immediate owner revocation");
  console.log("PASS: private R2 EPUB/WAV exact SHA256 bytes from isolated paid order, wrong-buyer and outage denial, original EPUB/audio receipt expiry and audio renewal, prepayment and refund byte/license veto; isolated QA adapters and original handlers, not production certification");

 } catch(error){
  // Never allow a secondary teardown failure to conceal the first
  // source/owner/Stripe failure. Preserve the original exception and always
  // attempt all physical QA cleanup operations independently.
  primaryFailure=error;
  throw error;
 } finally {
  if(interruptTriggerCreated){
    try{await qaSql("DROP TRIGGER IF EXISTS "+interruptTrigger);interruptTriggerCreated=false;}
    catch(error){cleanupError=error;console.error("QA settlement interruption cleanup failed");}
  }
  if(listener?.pid){
    try{process.kill(-listener.pid,"SIGTERM");}catch{
      try{listener.kill("SIGTERM");}catch{}
    }
  }
  if(webhookServer)await new Promise(resolve=>webhookServer.close(resolve));
  if(mediaUploadAttempted){
    for(const name of ["book.epub","chapter.wav","rights.txt"]){
      try{
        assert.equal((await qaMedia("delete",name)).deleted,true);
        assert.equal((await qaMedia("head",name)).exists,false,
          "Synthetic paid QA bytes must be physically absent after cleanup");
      }catch(e){
        cleanupError=e;
        console.error("Attempt-scoped private QA media cleanup failed: "+name);
      }
    }
  }
  // Remove both public QA ingress Workers BEFORE restoring any fixture.
  // The owner and writer remain nonroutable and are removed only after D1
  // cleanup; deleting all four at once caused unrelated gateway 404 tails.
  // Every DELETE uses the strictly allowlisted, run-scoped worker token.
  let publicIngressRemoved=true;
  for(const [name,created] of [[settlementName,settlementCreated],[callerName,callerCreated],[businessName,businessCreated]]){
    if(!created)continue;
    try{await api("DELETE","/workers/scripts/"+name);}
    catch(e){
      publicIngressRemoved=false;cleanupError=e;
      console.error("QA public ingress cleanup failed: "+name);
    }
  }
  // Revert the exact synthetic order link, even if the signed event fails.
  if(paymentIntentId){
    try{
      await qaSql("UPDATE commerce_orders SET stripe_payment_intent_id=NULL WHERE id=? AND stripe_payment_intent_id=?",
        [test.orderId,paymentIntentId]);
    }catch(e){cleanupError=e;console.error("Synthetic QA Stripe intent unlink failed");}
  }
  // This database contains only our fixed synthetic QA fixture, never live
  // paid customers. Reinstate its test row after all ephemeral owner/writer
  // routes are gone, so cancellation recovery and later campaigns are safe.
  if(publicIngressRemoved){
    try {
      // Confirm this exact authorized QA gateway can still serve primary D1
      // before one bounded, idempotent fixture restoration. Never retry an
      // uncertain mutation, and never use a direct account-wide D1 writer.
      const probe=await qaSql(
        "SELECT status FROM entitlements WHERE id=? AND user_id=? AND product_id=? LIMIT 1",
        [test.entitlementId,test.userId,test.productId]
      );
      assert.equal(probe.results?.length,1,
        "Original synthetic QA entitlement must remain uniquely identifiable");
      await qaSql(
        "UPDATE entitlements SET status='active' WHERE id=? AND user_id=? AND product_id=? AND source='commerce' AND entitlement_type='purchase' AND status='revoked'",
        [test.entitlementId,test.userId,test.productId]
      );
    }catch(e){cleanupError=e;console.error("Synthetic QA entitlement restoration failed");}
  }else{
    console.error("Synthetic QA entitlement restoration held until public ingress removal");
  }
  // Private owner/writer have no public ingress. Remove them only after
  // all synthetic D1 reconciliation attempts have completed.
  for(const [name,created] of [[writerName,writerCreated],[ownerName,ownerCreated]]){
    if(!created)continue;
    try{await api("DELETE","/workers/scripts/"+name);}
    catch(e){cleanupError=e;console.error("QA private worker cleanup failed: "+name);}
  }
  if(gatewayCreated){
    try{await api("DELETE","/workers/scripts/"+gatewayName);}
    catch(e){cleanupError=e;console.error("Synthetic QA D1 gateway cleanup failed");}
  }
  fs.rmSync(gatewayCfg,{force:true});
  fs.rmSync(ownerCfg,{force:true});
  fs.rmSync(callerCfg,{force:true});
  fs.rmSync(businessCfg,{force:true});
  fs.rmSync(writerCfg,{force:true});
  fs.rmSync(settlementCfg,{force:true});
  fs.rmSync(temp,{force:true,recursive:true});
  if(cleanupError){
    if(primaryFailure)console.error("QA cleanup also failed; retaining original protected failure");
    else throw cleanupError;
  }
}
