/* eslint-disable prettier/prettier -- isolated SQL regression fixtures */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { build } from "esbuild";
import { partitionLegacyAudioDb } from "../src/storefront-strangler/production-audio-domain.mjs";
const load=async(path)=>{
  const result=await build({entryPoints:[path],bundle:true,platform:"node",format:"esm",write:false});
  return import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].text).toString("base64"));
};
const {savedAlignedAudioProgress,savedGroupAlignedAudioProgress}=await load("src/features/fore/spoiler-progress.server.ts");
const {readingJourneySessions}=await load("src/features/fore/reading-journey-sessions.server.ts");
function adapter(db,after=()=>{}){
  const prepare=(sql,params=[])=>({bind:(...a)=>prepare(sql,a),async first(){const row=db.prepare(sql).get(...params)||null;after(sql);return row;},async all(){const results=db.prepare(sql).all(...params);after(sql);return {success:true,results};}});
  return {prepare};
}
test("physical audio separation preserves journey and verified group progress",async()=>{
  const primary=new DatabaseSync(":memory:"),audio=new DatabaseSync(":memory:");
  const sha="a".repeat(64),trackSha="b".repeat(64);
  primary.exec(`
    CREATE TABLE products(id TEXT,source_external_id TEXT,edition_id TEXT,source_name TEXT);
    CREATE TABLE digital_assets(edition_id TEXT,kind TEXT,current_version_id TEXT);
    CREATE TABLE asset_versions(id TEXT,sha256 TEXT);
    CREATE TABLE reading_group_members(group_id TEXT,user_id TEXT,status TEXT);
    CREATE TABLE biosync_positions(user_id TEXT,edition_id TEXT,track_id TEXT,seconds REAL,epub_sha256 TEXT,audio_sha256 TEXT);
    CREATE TABLE reading_sessions(user_id TEXT,book_id TEXT,mode TEXT,started_at TEXT,active_seconds INTEGER);
    INSERT INTO products VALUES('p','1','ed','gutenberg');
    INSERT INTO digital_assets VALUES('ed','epub','v');
    INSERT INTO asset_versions VALUES('v','${sha}');
    INSERT INTO reading_group_members VALUES('g','u','active'),('g','b','active'),('g','x','revoked'),('g','bad','active');
    INSERT INTO biosync_positions VALUES('b','a','t',10,'${sha}','${trackSha}'),('bad','a','t',10,'wrong','${trackSha}');
    INSERT INTO reading_sessions VALUES('u','p','read','2026-01-01',5),('u','a','listen','2026-01-02',10),('other','a','listen','2026-01-02',999),('u','other','read','2026-01-02',999);
  `);
  audio.exec("CREATE TABLE audio_editions(id TEXT,book_id TEXT,gutenberg_id INTEGER,epub_sha256 TEXT,alignment_json TEXT,tracks_json TEXT); CREATE TABLE playback(user_id TEXT,edition_id TEXT,track_id TEXT,seconds REAL); INSERT INTO playback VALUES('u','a','t',10),('x','a','t',10)");
  audio.prepare("INSERT INTO audio_editions VALUES(?,?,?,?,?,?)").run("a","p",1,sha,JSON.stringify({version:1,verified:true,cues:[{trackId:"t",start:0,end:10,progress:0,endProgress:0.5}]}),JSON.stringify([{id:"t",duration:10,sha256:trackSha}]));
  const db=partitionLegacyAudioDb(adapter(primary),adapter(audio));
  assert.equal(await savedAlignedAudioProgress(db,"u","p"),0.5);
  assert.equal(await savedAlignedAudioProgress(db,"b","p"),0.5);
  assert.equal(await savedAlignedAudioProgress(db,"bad","p"),0);
  assert.deepEqual([...await savedGroupAlignedAudioProgress(db,"g","p")].sort(),[["b",0.5],["u",0.5]]);
  const sessions=await readingJourneySessions(db,"u","2026-01-01","2026-01-03",["p","1","p"]);
  assert.deepEqual(sessions.map(x=>x.active_seconds),[5,10]);
  const racing=partitionLegacyAudioDb(adapter(primary),adapter(audio,sql=>{if(sql.includes("FROM playback"))primary.exec("UPDATE asset_versions SET sha256='replacement'");}));
  assert.equal(await savedAlignedAudioProgress(racing,"u","p"),0);
  primary.close();audio.close();
});
