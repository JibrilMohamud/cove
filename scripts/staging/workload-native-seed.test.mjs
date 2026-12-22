/* eslint-disable prettier/prettier -- Sealed native acceptance seed. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {COMMAND_INSERT} from "./workload-native-mailbox.mjs";
import {SEED_FILES,SEED_MAX_AGE_MS,SEED_ROLES,seedDatabaseName,seedDigest,sealIsCurrent,seedFullFixture,verifySeededState,MARKER_SCHEMA,MARKER_READ} from "./workload-native-seed.mjs";

// The D1 HTTP /query surface over in-memory SQLite.
function local(){
  const dbs=Object.fromEntries(SEED_ROLES.map(r=>[r,new DatabaseSync(":memory:")]));
  const sql=async(role,q,params=[])=>{
    const db=dbs[role];
    if(/^\s*SELECT/i.test(q))return db.prepare(q).all(...params);
    if(params.length){db.prepare(q).run(...params);return [];}
    db.exec(q);return [];
  };
  return {dbs,sql,one:async(role,q)=>(await sql(role,q))[0]};
}

test("the sealed seed builds the exact full-size starting state and detects an unrestored database",{timeout:180000},async()=>{
  const d=local();
  await seedFullFixture({sql:d.sql,one:d.one,pause:async()=>{}});
  await verifySeededState({one:d.one});
  // A previous run's leftovers must fail verification, proving a restore.
  await d.sql("source",COMMAND_INSERT,[1,"k".repeat(64),"ready"]);
  await assert.rejects(verifySeededState({one:d.one}),/sealed mailbox must be empty/);
  // The seal round-trips through every database.
  for(const role of SEED_ROLES){await d.sql(role,MARKER_SCHEMA);await d.sql(role,"INSERT INTO cove_workload_seed_marker VALUES(1,?,?)",["a".repeat(64),1000]);}
  const markers=await Promise.all(SEED_ROLES.map(async r=>(await d.sql(r,MARKER_READ))[0]));
  assert.equal(sealIsCurrent(markers,"a".repeat(64),2000),true);
});

test("a seal is reused only when every database matches the current setup and Time Travel still holds it",()=>{
  const digest="d".repeat(64),at=Date.UTC(2026,11,22),m={digest,restore_at:at};
  assert.equal(sealIsCurrent([m,m,m],digest,at+1000),true);
  assert.equal(sealIsCurrent([m,m],digest,at+1000),false,"missing database");
  assert.equal(sealIsCurrent([m,m,null],digest,at+1000),false,"unsealed database");
  assert.equal(sealIsCurrent([m,m,{...m,restore_at:at+1}],digest,at+1000),false,"mixed seals");
  assert.equal(sealIsCurrent([m,m,m],"e".repeat(64),at+1000),false,"setup changed");
  assert.equal(sealIsCurrent([m,m,m],digest,at+SEED_MAX_AGE_MS),false,"too old to restore");
  assert.equal(sealIsCurrent([m,m,m],digest,at-1),false,"restore point in the future");
});

test("the seal digest covers the setup code, fixture, mailbox and every migration it applies",()=>{
  const seedSource=readFileSync("scripts/staging/workload-native-seed.mjs","utf8");
  for(const m of seedSource.matchAll(/(?:catalog|reader)\("([0-9]{4}_[a-z_]+\.sql)"\)/g))
    assert.ok(SEED_FILES.some(f=>f.endsWith("/"+m[1])),m[1]+" not in the seal digest");
  const base=seedDigest();
  for(const f of SEED_FILES)
    assert.notEqual(seedDigest(x=>readFileSync(x,"utf8")+(x===f?"\n-- changed":"")),base,f);
  assert.equal(seedDatabaseName("catalog"),"cove-workload-native-seed-catalog");
});

test("acceptance never deletes or creates databases outside the exact persistent seed names",()=>{
  const src=readFileSync("scripts/staging/workload-native-acceptance.mjs","utf8");
  assert.doesNotMatch(src,/cleanup_database_delete/);
  assert.match(src,/assert\.equal\(d\.name,seedDatabaseName\(role\)\);await api\("DELETE"/);
  assert.match(src,/checkAccount\(\{name:"qa"/);
  assert.match(src,/time_travel\/restore\?timestamp=/);
});
