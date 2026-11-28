/* eslint-disable prettier/prettier -- Detached catalog transfer boundary. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import * as legacy from "./real-catalog-copy-plan.mjs";
import * as detached from "./detached-real-catalog-copy-plan.mjs";
import worker from "./detached-real-catalog-copy.worker.mjs";
import {verifyReceipt} from "./detached-real-catalog-copy-receipt.mjs";
test("same reviewed public projection, distinct provider account and immutable database",()=>{
  assert.deepEqual(detached.plan.slice(1),legacy.plan);assert.equal(detached.source,legacy.source);
  assert.deepEqual(detached.initialTables,legacy.initialTables.filter(t=>t!=="categories"));
  assert.equal(detached.sourceAccount,legacy.account);assert.notEqual(detached.account,legacy.account);
  assert.notEqual(detached.target,legacy.target);assert.notEqual(detached.target,detached.source);
  const config=JSON.parse(readFileSync("wrangler.detached-real-catalog-snapshot.jsonc","utf8"));
  assert.equal(config.account_id,detached.account);
  assert.deepEqual(config.d1_databases,[{binding:"SNAPSHOT",database_id:detached.target,database_name:detached.targetName,migrations_dir:"drizzle"}]);
});
test("detached importer refuses old target and primary before SQL",async()=>{
  const gate="a".repeat(64);
  const request=()=>new Request("https://fixture.invalid/copy",{method:"POST",headers:{authorization:"Bearer "+gate},body:JSON.stringify({operation:"probe"})});
  const env={GATE:gate,TARGET:detached.target,RUN:"12345678-1",EXPIRES:String(Date.now()+60000),SNAPSHOT:{prepare(){throw Error("unexpected SQL");}}};
  assert.equal((await worker.fetch(request(),env)).status,204);
  for(const TARGET of [legacy.target,legacy.source])assert.equal((await worker.fetch(request(),{...env,TARGET})).status,403);
});
test("legacy snapshot receipt does not certify detached transfer",()=>{
  const digest="a".repeat(64),sha="b".repeat(40);
  const receipt={run_id:"12345678",run_attempt:"1",sha,manifest_digest:"c".repeat(64),transfer_digest:digest,products:82247,editions:82247};
  const run={id:12345678,run_attempt:1,path:".github/workflows/provision-detached-real-catalog-snapshot.yml",head_sha:sha,event:"workflow_dispatch",head_branch:"main",conclusion:"success"};
  const job={name:"populate-isolated-snapshot",conclusion:"success",steps:[{name:"Remove isolated importer even if interrupted",conclusion:"success"}]};
  assert.equal(verifyReceipt(receipt,run,[job],digest),true);
  assert.throws(()=>verifyReceipt(receipt,{...run,path:".github/workflows/provision-real-catalog-snapshot.yml"},[job],digest));
});

test("category bootstrap admits only the observed public bookshelf projection",()=>{
  const item=detached.plan[0];assert.equal(item.table,"categories");
  assert.deepEqual(item.columns,["id","scheme","code","name","parent_id"]);
  detached.validateRows(item,[["fixture","gutenberg-bookshelf","","Public shelf",null]]);
  for(const row of [["fixture","private","","Private",null],["fixture","gutenberg-bookshelf","","Public shelf","unknown-parent"]])
    assert.throws(()=>detached.validateRows(item,[row]));
});

test("fixed QA cleanup preserves unknown/retried/non-D1 work and clears verified generated indexing hints",async()=>{
  const {DatabaseSync}=await import("node:sqlite");
  const migration=readFileSync("drizzle/0006_commercial_search.sql","utf8");
  const queueDdl=migration.match(/CREATE TABLE `search_index_outbox` \([\s\S]*?\n\);/)[0];
  const gate="a".repeat(64);
  const request=()=>new Request("https://fixture.invalid/copy",{method:"POST",headers:{authorization:"Bearer "+gate},body:JSON.stringify({operation:"clear-generated-search-outbox"})});
  for(const mode of ["valid","delete","retry","error","foreign","unknown","external-index"]){
    const db=new DatabaseSync(":memory:");
    try{
      db.exec(queueDdl);
      db.exec("CREATE TABLE products(id TEXT PRIMARY KEY,source_name TEXT); CREATE TABLE catalog_search_documents(product_id TEXT PRIMARY KEY); CREATE TABLE search_index_state(id INTEGER PRIMARY KEY,backend TEXT); INSERT INTO products VALUES('a','gutenberg'),('b','gutenberg'),('c','publisher'); INSERT INTO catalog_search_documents VALUES('a'),('b'),('c'); INSERT INTO search_index_state VALUES(1,'d1'); INSERT INTO search_index_outbox VALUES('a','upsert','2026-11-28',0,''),('b','upsert','2026-11-28',0,'');");
      if(mode==="delete")db.exec("UPDATE search_index_outbox SET operation='delete' WHERE product_id='b'");
      if(mode==="retry")db.exec("UPDATE search_index_outbox SET attempts=1 WHERE product_id='b'");
      if(mode==="error")db.exec("UPDATE search_index_outbox SET last_error='do not discard' WHERE product_id='b'");
      if(mode==="foreign")db.exec("INSERT INTO search_index_outbox VALUES('c','upsert','2026-11-28',0,'')");
      if(mode==="unknown")db.exec("INSERT INTO search_index_outbox VALUES('unknown','upsert','2026-11-28',0,'')");
      if(mode==="external-index")db.exec("UPDATE search_index_state SET backend='meilisearch'");
      const snapshot=()=>JSON.stringify(db.prepare("SELECT * FROM search_index_outbox ORDER BY product_id").all());
      const before=snapshot();
      const env={GATE:gate,TARGET:detached.target,RUN:"12345678-1",EXPIRES:String(Date.now()+60000),SNAPSHOT:{prepare(sql){const s=db.prepare(sql);return {async first(){return s.get();},async run(){s.run();return {success:true};}};}}};
      const response=await worker.fetch(request(),env);
      assert.equal(response.status,mode==="valid"?204:409,mode);
      if(mode==="valid"){
        assert.equal(snapshot(),"[]");assert.equal((await worker.fetch(request(),env)).status,204);
        assert.equal(db.prepare("SELECT count(*) n FROM products").get().n,3);
        assert.equal(db.prepare("SELECT count(*) n FROM catalog_search_documents").get().n,3);
      }else assert.equal(snapshot(),before,"Refused cleanup must not delete any row: "+mode);
    }finally{db.close();}
  }
});
