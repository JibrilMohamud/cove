/* eslint-disable prettier/prettier -- Full synthetic acceptance using exact fixture, Worker and SQLite. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
import {DOCUMENTS,DIMENSIONS,ACTIVITY_SOURCE_SCHEMA,seedBatch} from "./workload-native-fixture.mjs";
import {PROTOCOL,PROTOCOL_HEADER,commandOptions} from "./workload-native-protocol.mjs";
import {MAILBOX_PROTOCOL,CRON,MAILBOX_SCHEMA,COMMAND_INSERT,COMMAND_READ,decodeCommandReceipt,REBUILD_BATCH} from "./workload-native-mailbox.mjs";

function adapter(db){
  function prepare(sql,args=[]){
    const stmt=db.prepare(sql);
    return {
      bind:(...values)=>prepare(sql,values),
      async first(){return stmt.get(...args)||null;},
      async all(){return {success:true,results:stmt.all(...args),meta:{changes:0,rows_written:0,served_by_primary:true}};},
      async run(){return this.execute();},
      execute(){if(/^SELECT/i.test(sql)||/RETURNING rev/i.test(sql))return {success:true,results:stmt.all(...args)};return {success:true,meta:{changes:Number(stmt.run(...args).changes)}};}
    };
  }
  const a={
    prepare,
    withSession(mode){assert.equal(mode,"first-primary");return a;},
    async batch(items){db.exec("BEGIN");try{const out=items.map(x=>x.execute());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}
  };
  return a;
}
const catalog=n=>readFileSync("infra/catalog-query/"+n,"utf8");
const reader=n=>readFileSync("infra/reader-state/"+n,"utf8");
const one=(db,sql)=>db.prepare(sql).get();
test("exact hosted fixture and actual bundled Worker complete all acceptance phases at full catalog scale",{timeout:180000},async()=>{
  const source=new DatabaseSync(":memory:"),target=new DatabaseSync(":memory:"),state=new DatabaseSync(":memory:");
  try{
    for(const db of [source,target]){
      db.exec(catalog("0001_candidate.sql"));db.exec(DIMENSIONS);
      db.exec("BEGIN");
      for(let lo=1;lo<=DOCUMENTS;lo+=2000)db.exec(seedBatch(lo,Math.min(lo+1999,DOCUMENTS)));
      db.exec("COMMIT");
      assert.equal(one(db,"SELECT COUNT(*) n FROM catalog_search_documents").n,DOCUMENTS);
    }
    source.exec("ALTER TABLE asset_versions ADD COLUMN asset_id TEXT");
    source.exec(ACTIVITY_SOURCE_SCHEMA);
    source.exec(catalog("0002_source_revision.sql"));
    source.exec(catalog("0006_source_document_delta.sql"));
    source.exec(reader("0004_activity_source.sql"));
    const stamp=one(source,"SELECT epoch,revision FROM cove_query_revision");
    target.exec(catalog("0004_candidate_summary.sql"));
    target.prepare("UPDATE cove_query_build SET state='verified',source_epoch=?,source_revision=0,verified_at=1 WHERE singleton=1").run(stamp.epoch);
    for(const n of ["0003_candidate_seal.sql","0005_revision_refresh.sql","0007_target_document_delta.sql","0008_target_filter_indexes.sql","0009_language_category_summary.sql"])target.exec(catalog(n));
    const language=()=>one(target,"SELECT categories,source_epoch,source_revision FROM cove_query_language_categories WHERE language='en'");
    assert.deepEqual(JSON.parse(language().categories),[{value:"Fiction",count:DOCUMENTS}]);
    assert.equal(language().source_epoch,stamp.epoch);assert.equal(language().source_revision,0);
    assert.throws(()=>target.exec("DELETE FROM cove_query_language_categories"),/immutable language category summary/);
    state.exec(reader("0001_target.sql"));
    state.exec("UPDATE cove_reader_cutover SET state='active',verified_at=1");
    state.exec(reader("0003_activity_target.sql"));
    source.exec(reader("0005_projection_source.sql"));
    state.exec(reader("0006_projection_target.sql"));
    state.prepare("INSERT INTO cove_reader_projection VALUES(1,?,0,'candidate')").run(one(source,"SELECT epoch FROM cove_reader_revision").epoch);

    const bundle=await build({entryPoints:["scripts/staging/workload-native.worker.mjs"],bundle:true,format:"esm",platform:"browser",target:"es2022",write:false});
    const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
    const gate="full-fixture-test-only",env={QA_ONLY:"1",EXPIRES:String(Date.now()+300000),GATE:gate,SOURCE:adapter(source),CATALOG:adapter(target),READER:adapter(state)};
    // Keep actual HTTP transport covered, then execute the complete hosted
    // database contract through the exact private scheduled handler.
    const httpReady=await worker.fetch(new Request("https://qa.invalid/ready",commandOptions("/ready",gate)),env);
    assert.equal(httpReady.headers.get(PROTOCOL_HEADER),PROTOCOL);
    assert.deepEqual(await httpReady.json(),{ready:true,protocol:PROTOCOL});
    const key="a".repeat(64),privateEnv={...env,QA_RUN_KEY:key};
    source.exec(MAILBOX_SCHEMA);
    const denied=await worker.fetch(new Request("https://qa.invalid/ready",commandOptions("/ready",gate)),privateEnv);
    assert.equal(denied.status,404);
    let seq=0;
    const call=async path=>{
      const command=path.slice(1),id=++seq;
      source.prepare(COMMAND_INSERT).run(id,key,command);
      const read=()=>source.prepare(COMMAND_READ).get(id,key);
      assert.equal(decodeCommandReceipt(read(),id,command),null);
      await worker.scheduled({cron:"invalid"},privateEnv);
      await worker.scheduled({cron:CRON},{...privateEnv,QA_RUN_KEY:"b".repeat(64)});
      await worker.scheduled({cron:CRON},{...privateEnv,EXPIRES:"0"});
      assert.equal(read().state,"pending");
      await worker.scheduled({cron:CRON},privateEnv);
      const receipt=read(),body=decodeCommandReceipt(receipt,id,command);
      assert.ok(body,"scheduled command must produce a receipt");
      await worker.scheduled({cron:CRON},privateEnv);
      assert.deepEqual(read(),receipt,"completed commands must not be replayed");
      return body;
    };
    assert.deepEqual(await call("/ready"),{ready:true,protocol:MAILBOX_PROTOCOL});
    assert.equal((await call("/tick")).refresh.state,"current");
    source.exec("UPDATE catalog_search_documents SET title='Updated visible' WHERE product_id='prd_gutenberg_82246'; UPDATE catalog_search_documents SET title='Updated hidden',suppressed=1 WHERE product_id='prd_gutenberg_82247'");
    const delta=await call("/tick");
    assert.equal(delta.refresh.state,"delta-published");
    assert.equal(delta.refresh.documents,2);
    assert.deepEqual(JSON.parse(language().categories),[{value:"Fiction",count:DOCUMENTS-1}]);
    assert.equal(language().source_revision,delta.refresh.revision);
    assert.equal(one(target,"SELECT COUNT(*) n FROM catalog_search_fts").n,DOCUMENTS-1);
    assert.equal(one(target,"SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'updated'").n,1);
    source.exec("UPDATE editions SET title='Intermediate' WHERE id='ed_gutenberg_1'");
    assert.notEqual((await call("/tick")).refresh.state,"published");
    assert.equal(one(target,"SELECT state FROM cove_query_build").state,"building");
    source.exec("UPDATE editions SET title='Final' WHERE id='ed_gutenberg_1'");
    let ticks=0,published=false;
    while(ticks<180&&!published){
      const batch=await call("/rebuild");
      assert.ok(batch.ticks.length>=1&&batch.ticks.length<=REBUILD_BATCH);
      for(const [i,x] of batch.ticks.entries()){
        ticks++;assert.ok(ticks<=180);assert.ok(x.refresh.pages<=16);
        if(x.refresh.state==="published"){assert.equal(i,batch.ticks.length-1);published=true;}
      }
    }
    assert.ok(published,"full rebuild did not finish within the hosted campaign's tick budget");
    const live=one(source,"SELECT epoch,revision FROM cove_query_revision");
    assert.deepEqual({...one(target,"SELECT state,source_epoch,source_revision FROM cove_query_build")},{state:"verified",source_epoch:live.epoch,source_revision:live.revision});
    assert.equal(one(target,"SELECT title FROM editions WHERE id='ed_gutenberg_1'").title,"Final");
    assert.equal(one(target,"SELECT COUNT(*) n FROM catalog_search_documents").n,DOCUMENTS);
    assert.equal(one(target,"SELECT COUNT(*) n FROM catalog_search_fts").n,DOCUMENTS-1);
    assert.equal(one(target,"SELECT total FROM cove_query_summary").total,DOCUMENTS-1);
    assert.deepEqual(JSON.parse(language().categories),[{value:"Fiction",count:DOCUMENTS-1}]);
    assert.equal(language().source_epoch,live.epoch);assert.equal(language().source_revision,live.revision);
    const activity=await call("/activity");
    assert.deepEqual(activity.activity,{sourceFence:true,targetReceipt:true,restoreReplay:true,mixedBatchDenied:true,erasureReplay:true,oldOwnerErasure:true,projectionReplay:true,staleFallback:true,projectionErasure:true});
    console.log("COVE_FULL_FIXTURE_CONTRACT "+JSON.stringify({documents:DOCUMENTS,delta:true,rebuildTicks:ticks,activity:true,providerNativeD1:false}));
  }finally{source.close();target.close();state.close();}
});
