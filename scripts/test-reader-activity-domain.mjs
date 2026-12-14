/* eslint-disable prettier/prettier -- native SQLite regression fixture */
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {build} from "esbuild";
import {partitionReaderState,eraseReaderState,READER_STATE_DB_ID} from "../src/storefront-strangler/production-audio-domain.mjs";
const file=n=>readFileSync("infra/reader-state/"+n,"utf8");
const activitySchema=`
CREATE TABLE reading_goals(user_id TEXT NOT NULL,year INTEGER NOT NULL,books INTEGER NOT NULL,PRIMARY KEY(user_id,year));
CREATE TABLE reading_sessions(id TEXT NOT NULL,user_id TEXT NOT NULL,book_id TEXT NOT NULL,mode TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT NOT NULL,active_seconds INTEGER NOT NULL,words_read INTEGER DEFAULT 0 NOT NULL,PRIMARY KEY(user_id,id));
`;
function adapter(db){
  function prepare(sql,args=[]){
    const s=db.prepare(sql);
    return {bind:(...a)=>prepare(sql,a),async first(){return s.get(...args)||null;},async all(){return {success:true,results:s.all(...args)};},async run(){return this.execute();},execute(){return {success:true,meta:{changes:Number(s.run(...args).changes)}}}};
  }
  return {prepare,async batch(items){db.exec("BEGIN");try{const out=items.map(x=>x.execute());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
}
function fixture(){
  const p=new DatabaseSync(":memory:"),s=new DatabaseSync(":memory:");
  p.exec(activitySchema+ "CREATE TABLE products(id TEXT PRIMARY KEY,public_id TEXT,source_external_id TEXT,source_name TEXT); INSERT INTO products VALUES('p','public-p','1','gutenberg');");
  p.exec(file("0004_activity_source.sql"));
  s.exec(file("0001_target.sql"));
  s.exec("UPDATE cove_reader_cutover SET state='active',verified_at=1");
  s.exec(file("0003_activity_target.sql"));
  return {p,s,a:adapter(p),b:adapter(s)};
}
const activate=({p,s})=>{
  p.exec("UPDATE cove_reader_activity_source SET state='held'");
  s.exec("UPDATE cove_reader_activity_cutover SET state='active',verified_at=1");
  p.exec("UPDATE cove_reader_activity_source SET state='sealed'");
};
test("activity enrollment is explicit, source cutover refuses data, and mixed writes fail before execution",async()=>{
  const f=fixture(),{p,s,a,b}=f;
  const old=partitionReaderState(a,b);
  await old.prepare("INSERT INTO reading_goals VALUES('u',2026,5)").run();
  assert.throws(()=>p.exec("UPDATE cove_reader_activity_source SET state='held'"),/empty source/);
  p.exec("DELETE FROM reading_goals");
  const inactive=partitionReaderState(a,b,true);
  await assert.rejects(inactive.prepare("SELECT * FROM reading_goals").all(),/cutover_not_active/);
  activate(f);
  assert.throws(()=>p.exec("INSERT INTO reading_goals VALUES('u',2026,5)"),/source transferred/);
  assert.throws(()=>p.exec("UPDATE cove_reader_activity_source SET state='open'"),/empty source/);
  const live=partitionReaderState(a,b,true);
  await live.prepare("INSERT INTO reading_goals VALUES('u',2026,9)").run();
  assert.equal((await live.prepare("SELECT books FROM reading_goals WHERE user_id='u'").first()).books,9);
  assert.equal(p.prepare("SELECT COUNT(*) n FROM reading_goals").get().n,0);
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_goals").get().n,1);
  assert.throws(()=>live.batch([live.prepare("INSERT INTO reading_goals VALUES('x',2026,1)"),live.prepare("DELETE FROM products")]),/cross_domain_batch/);
  assert.equal(p.prepare("SELECT COUNT(*) n FROM products").get().n,1);
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_goals").get().n,1);
  p.close();s.close();
});
test("reader erasure removes both activity tables and rejects reinsertion, including old owner tombstone",async()=>{
  const f=fixture(),{p,s,a,b}=f;activate(f);
  const live=partitionReaderState(a,b,true);
  for(const user of ["u","v"]){
    await live.prepare("INSERT INTO reading_goals VALUES(?,2026,9)").bind(user).run();
    await live.prepare("INSERT INTO reading_sessions VALUES('session',?,'1','read','2026-01-01','2026-01-02',50,10)").bind(user).run();
  }
  const env={READER_STATE_DB:b,COVE_READER_STATE_DB_ID:READER_STATE_DB_ID,COVE_READER_ACTIVITY_ENABLED:"1"};
  await eraseReaderState(env,"u");
  await eraseReaderState(env,"u");
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_goals WHERE user_id='u'").get().n,0);
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_sessions WHERE user_id='u'").get().n,0);
  await assert.rejects(live.prepare("INSERT INTO reading_goals VALUES('u',2026,10)").run(),/erased/);
  await eraseReaderState({...env,COVE_READER_ACTIVITY_ENABLED:"0"},"v");
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_goals").get().n,0);
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_sessions").get().n,0);
  p.close();s.close();
});
test("real backup restore keeps idempotent primary and isolated activity phases separate",async()=>{
  const f=fixture(),{p,s,a,b}=f;activate(f);
  p.exec("CREATE TABLE reading_states(user_id TEXT,product_id TEXT,external_book_id TEXT,in_library INTEGER,status TEXT,progress REAL,cfi TEXT,legacy_shelves_json TEXT,review_migrated INTEGER,updated_at TEXT,version INTEGER,PRIMARY KEY(user_id,product_id))");
  const result=await build({entryPoints:["src/features/fore/reading-restore.server.ts"],bundle:true,platform:"node",format:"esm",write:false});
  const {restoreReadingBackup}=await import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].text).toString("base64"));
  const db=partitionReaderState(a,b,true);
  const input={dryRun:false,confirm:true,backup:{schema:"fore-account-export",version:4,reading:{
    states:[{external_book_id:"1",status:"reading",progress:0.5,cfi:"",updated_at:"2026-01-01T00:00:00Z"}],
    sessions:[{id:"00000000-0000-4000-8000-000000000001",book_id:"1",mode:"read",started_at:"2026-01-01T00:00:00Z",ended_at:"2026-01-01T00:01:00Z",active_seconds:60,words_read:20}],
    goals:[{year:2026,books:10}],
  }}};
  await restoreReadingBackup(db,"u",input);
  await restoreReadingBackup(db,"u",input);
  assert.equal(p.prepare("SELECT COUNT(*) n FROM reading_states").get().n,1);
  assert.equal(p.prepare("SELECT COUNT(*) n FROM reading_sessions").get().n,0);
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_sessions").get().n,1);
  assert.equal(s.prepare("SELECT COUNT(*) n FROM reading_goals").get().n,1);
  p.close();s.close();
});
