/* eslint-disable prettier/prettier -- Protected QA seed shared by native acceptance runs. */
// The full-size synthetic setup that native acceptance needs before its
// measured phase. It writes about 5.2M D1 rows, so it runs once and is sealed:
// later runs restore the sealed state with D1 Time Travel instead of
// rewriting it. Any change to this file, the fixture, the mailbox schema or a
// migration listed below changes SEED_DIGEST and forces one reseed.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {MAILBOX_SCHEMA} from "./workload-native-mailbox.mjs";
import {DOCUMENTS,DIMENSIONS,ACTIVITY_SOURCE_SCHEMA,SEED_BATCH,seedBatch,verifySeed} from "./workload-native-fixture.mjs";

const CATALOG=["0001_candidate.sql","0002_source_revision.sql","0003_candidate_seal.sql","0004_candidate_summary.sql","0005_revision_refresh.sql","0006_source_document_delta.sql","0007_target_document_delta.sql","0008_target_filter_indexes.sql","0009_language_category_summary.sql"];
const READER=["0001_target.sql","0003_activity_target.sql","0004_activity_source.sql","0005_projection_source.sql","0006_projection_target.sql"];
export const SEED_FILES=Object.freeze([
  "scripts/staging/workload-native-seed.mjs",
  "scripts/staging/workload-native-fixture.mjs",
  "scripts/staging/workload-native-mailbox.mjs",
  ...CATALOG.map(n=>"infra/catalog-query/"+n),
  ...READER.map(n=>"infra/reader-state/"+n),
]);
export function seedDigest(read=f=>readFileSync(f,"utf8")){
  const h=createHash("sha256");
  for(const f of SEED_FILES)h.update(f+"\0"+read(f)+"\0");
  return h.digest("hex");
}
export const SEED_ROLES=Object.freeze(["source","catalog","reader"]);
export const seedDatabaseName=role=>{assert.ok(SEED_ROLES.includes(role));return "cove-workload-native-seed-"+role;};
// D1 Time Travel keeps 30 days; reseed before the sealed point ages out.
export const SEED_MAX_AGE_MS=25*86400e3;
// Measured Dec 2026: load ~5.2M rows; one acceptance run ~3.7M rows.
export const SEED_ROWS_WRITTEN=5_500_000,RUN_ROWS_WRITTEN=4_500_000;
export const MARKER_SCHEMA="CREATE TABLE IF NOT EXISTS cove_workload_seed_marker(singleton INTEGER PRIMARY KEY CHECK(singleton=1),digest TEXT NOT NULL,restore_at INTEGER NOT NULL)";
export const MARKER_READ="SELECT digest,restore_at FROM cove_workload_seed_marker WHERE singleton=1";

/** A sealed seed is reusable only if every database carries the same current seal. */
export function sealIsCurrent(markers,digest,now){
  if(!Array.isArray(markers)||markers.length!==SEED_ROLES.length)return false;
  const at=markers[0]?.restore_at;
  return Number.isSafeInteger(at)&&at<=now&&now-at<SEED_MAX_AGE_MS&&
    markers.every(m=>m&&m.digest===digest&&m.restore_at===at);
}

/** Create the full-size synthetic catalog, reader state and mailbox. */
export async function seedFullFixture({sql,one,progress=()=>{},pause=ms=>new Promise(r=>setTimeout(r,ms))}){
  const catalog=n=>{assert.ok(CATALOG.includes(n));return readFileSync("infra/catalog-query/"+n,"utf8");};
  const reader=n=>{assert.ok(READER.includes(n));return readFileSync("infra/reader-state/"+n,"utf8");};
  await sql("source",MAILBOX_SCHEMA);
  for(const role of ["source","catalog"]){
    await sql(role,catalog("0001_candidate.sql"));await sql(role,DIMENSIONS);
    for(let lo=1;lo<=DOCUMENTS;lo+=SEED_BATCH){
      const hi=Math.min(lo+SEED_BATCH-1,DOCUMENTS);
      await sql(role,seedBatch(lo,hi),[],{replaySafe:true,operation:"seed_"+role+"_"+lo+"_"+hi});
      // Spread D1 CPU/memory use across time windows.
      await pause(750);
      if(hi===DOCUMENTS||hi%10000===0)progress({role,through:hi,total:DOCUMENTS});
    }
    await verifySeed(query=>one(role,query));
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
  await sql("catalog",catalog("0009_language_category_summary.sql"));
  await sql("reader",reader("0001_target.sql"));
  await sql("reader","UPDATE cove_reader_cutover SET state='active',verified_at=1");
  await sql("reader",reader("0003_activity_target.sql"));
  await sql("source",reader("0005_projection_source.sql"));
  await sql("reader",reader("0006_projection_target.sql"));
  const readerStamp=await one("source","SELECT epoch FROM cove_reader_revision");
  await sql("reader","INSERT INTO cove_reader_projection VALUES(1,?,0,'candidate')",[readerStamp.epoch]);
}

/** The state every run starts from: full corpus, untouched, empty mailbox. */
export async function verifySeededState({one}){
  for(const role of ["source","catalog"])await verifySeed(query=>one(role,query));
  assert.equal((await one("source","SELECT COUNT(*) n FROM cove_workload_qa_commands")).n,0,"sealed mailbox must be empty");
  const language=await one("catalog","SELECT categories,source_revision FROM cove_query_language_categories WHERE language='en'");
  assert.equal(language.source_revision,0);
  assert.deepEqual(JSON.parse(language.categories),[{value:"Fiction",count:DOCUMENTS}]);
}
