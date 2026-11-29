/* eslint-disable prettier/prettier -- Fixed cross-account advisory transfer; explicit SQL and credential boundaries. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {freshCaptureCoverage} from "./verify-pinned-publication-capture.mjs";
export const PRODUCTION_CAPTURE_ACCOUNT="d26430caa63ec55f6612e32f36aca5e9";
export const PRODUCTION_CAPTURE_D1="1825b4a1-0329-408d-9cc2-a40e6a17c822";
export const DETACHED_ACCOUNT="f51e8ccbc394e2d6016ff8c2c303d54b";
export const DETACHED_CAPTURE_D1="77972018-7574-4995-9160-8a5c16544823";
const endpoint=(account,db)=>"https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+db+"/query";
const fields="country,generation,body,sha256,created_at,expires_at";
const metadata="country,generation,sha256,created_at,expires_at";
const rowIdentity=r=>[r.country,r.generation,r.sha256,r.created_at,r.expires_at];
const same=(a,b)=>JSON.stringify(rowIdentity(a))===JSON.stringify(rowIdentity(b));
export function verifyAdvisorySnapshot(row,now=Date.now()){
  assert.match(row.country,/^[A-Z]{2}$/);
  assert.ok(Number.isSafeInteger(row.generation)&&row.generation>0);
  assert.ok(Number.isSafeInteger(row.created_at)&&row.created_at<=now&&Number.isSafeInteger(row.expires_at)&&row.expires_at>now);
  assert.ok(typeof row.body==="string"&&Buffer.byteLength(row.body)<=512*1024);
  assert.equal(createHash("sha256").update(row.body).digest("hex"),row.sha256);
  const p=JSON.parse(row.body);
  assert.deepEqual(Object.keys(p).sort(),["candidates","contexts","displayBooks","schema"]);
  assert.equal(p.schema,"cove.home.presentation.v2");
  assert.equal(p.candidates.country,row.country);
  assert.equal(p.candidates.expiresAt,row.expires_at);
  assert.ok(Array.isArray(p.candidates.productIds)&&p.candidates.productIds.length<=128);
  assert.ok(Array.isArray(p.displayBooks)&&p.displayBooks.length<=128);
  const allowed=new Set(["id","productId","editionId","publicProductId","publicEditionId","sourceExternalId","title","authors","subjects","bookshelves","languages","download_count","formats","description","subtitle","series","publisher","coverUrl"]);
  for(const book of p.displayBooks)assert.ok(Object.keys(book).every(k=>allowed.has(k)),"Non-advisory book field");
  assert.ok(Array.isArray(p.contexts)&&p.contexts.every(c=>c.rightsCountry===row.country));
  return row;
}
export function createDetachedCaptureMirror(env=process.env,send=fetch){
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID,DETACHED_ACCOUNT);
  assert.equal(env.GITHUB_REPOSITORY,"JibrilMohamud/cove");
  assert.equal(env.GITHUB_REF,"refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.match(env.GITHUB_RUN_ID||"",/^[1-9][0-9]{7,14}$/);
  const source=env.COVE_CF_STAGE_DATA_PLANE_READ_TOKEN,read=env.COVE_CF_QA_DATA_PLANE_READ_TOKEN,write=env.COVE_CF_QA_D1_MUTATION_TOKEN,deploy=env.CLOUDFLARE_API_TOKEN;
  assert.ok([source,read,write,deploy].every(v=>typeof v==="string"&&v.length>=20));
  assert.equal(new Set([source,read,write,deploy]).size,4);
  const run=env.GITHUB_RUN_ID+"-"+(env.GITHUB_RUN_ATTEMPT||"1");
  const sourceUrl=endpoint(PRODUCTION_CAPTURE_ACCOUNT,PRODUCTION_CAPTURE_D1);
  const targetUrl=endpoint(DETACHED_ACCOUNT,DETACHED_CAPTURE_D1);
  async function query(url,token,body){
    const response=await send(url,{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(30000)});
    assert.ok(response.ok,"Capture transfer query rejected: "+response.status);
    const json=await response.json();
    assert.ok(json.success===true&&Array.isArray(json.result)&&json.result.every(r=>r.success===true));
    return json.result;
  }
  const sourceRead=async(sql,params=[])=>{assert.match(sql,/^SELECT /);return (await query(sourceUrl,source,{sql,params}))[0].results;};
  const targetRead=async(sql,params=[])=>{assert.match(sql,/^SELECT /);return (await query(targetUrl,read,{sql,params}))[0].results;};
  const targetWrite=async(sql,params=[])=>query(targetUrl,write,{sql,params});
  const readRows=()=>sourceRead("SELECT "+metadata+" FROM cove_publication_source_snapshots ORDER BY country");
  const readState=async()=>(await sourceRead("SELECT (SELECT COUNT(*) FROM cove_publication_source_snapshots) available,(SELECT expected_markets FROM cove_publication_source_progress WHERE id=1) expected,(SELECT last_synced_at FROM cove_publication_source_identity WHERE id=1 AND domain='cove-independent-publication-source') last_synced"))[0];
  const table="cove_detached_capture_transfer";
  async function transfer(initial){
    const [rows,state]=await Promise.all([readRows(),readState()]);
    const now=Date.now();
    assert.ok(freshCaptureCoverage(initial,rows,state,now),"Live capture incomplete or stale");
    assert.ok(state.last_synced<=now&&now-state.last_synced<=60000);
    const targetTables=await targetRead("SELECT name FROM sqlite_master WHERE type='table'");
    assert.ok(["cove_publication_source_identity","cove_publication_source_snapshots","cove_publication_source_progress"].every(t=>targetTables.some(r=>r.name===t)));
    assert.ok(!targetTables.some(r=>["products","rights_grants","users","commerce_orders"].includes(r.name)));
    assert.deepEqual(await targetRead("SELECT id FROM cove_publication_source_progress WHERE id=1 AND lease_until<=?",[now]),[{id:1}]);
    await targetWrite("CREATE TABLE IF NOT EXISTS "+table+" (run_id TEXT NOT NULL,country TEXT NOT NULL,generation INTEGER NOT NULL,body TEXT NOT NULL,sha256 TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(run_id,country))");
    const staged=await targetRead("SELECT "+metadata+" FROM "+table+" WHERE run_id=? ORDER BY country",[run]);
    const existing=new Map(staged.map(r=>[r.country,r]));
    for(let i=0;i<rows.length;i+=5){
      await Promise.all(rows.slice(i,i+5).map(async r=>{
        if(existing.has(r.country)&&same(existing.get(r.country),r)){
          const cached=await targetRead("SELECT "+fields+" FROM "+table+" WHERE run_id=? AND country=?",[run,r.country]);
          assert.equal(cached.length,1);assert.ok(same(verifyAdvisorySnapshot(cached[0]),r));return;
        }
        const result=await sourceRead("SELECT "+fields+" FROM cove_publication_source_snapshots WHERE country=?",[r.country]);
        assert.equal(result.length,1);
        const row=verifyAdvisorySnapshot(result[0]);
        // A source may advance during transfer; never regress, extend expiry, or invent a generation.
        assert.ok(row.generation>=r.generation);
        await targetWrite("INSERT INTO "+table+" (run_id,"+fields+") VALUES(?,?,?,?,?,?,?) ON CONFLICT(run_id,country) DO UPDATE SET generation=excluded.generation,body=excluded.body,sha256=excluded.sha256,created_at=excluded.created_at,expires_at=excluded.expires_at",[run,row.country,row.generation,row.body,row.sha256,row.created_at,row.expires_at]);
        const verified=await targetRead("SELECT "+fields+" FROM "+table+" WHERE run_id=? AND country=?",[run,row.country]);
        assert.equal(verified.length,1);assert.ok(same(verifyAdvisorySnapshot(verified[0]),row));assert.equal(verified[0].body,row.body);
      }));
    }
    const copied=await targetRead("SELECT "+metadata+" FROM "+table+" WHERE run_id=? ORDER BY country",[run]);
    assert.equal(copied.length,rows.length);
    assert.ok(copied.every((r,i)=>r.country===rows[i].country&&r.generation>=rows[i].generation&&r.expires_at>Date.now()+10000));
    assert.ok(Date.now()-state.last_synced<90000,"Live capture expired during copy");
    const prior=await targetRead("SELECT "+metadata+" FROM cove_publication_source_snapshots ORDER BY country");
    assert.ok(prior.every(p=>!copied.some(r=>r.country===p.country&&r.generation<p.generation)),"Capture generation rollback");
    // Publish rows and the original source marker in one provider batch transaction.
    const batch=[
      {sql:"DELETE FROM cove_publication_source_snapshots WHERE country NOT IN (SELECT country FROM "+table+" WHERE run_id=?)",params:[run]},
      {sql:"INSERT INTO cove_publication_source_snapshots("+fields+") SELECT "+fields+" FROM "+table+" WHERE run_id=? ON CONFLICT(country) DO UPDATE SET generation=excluded.generation,body=excluded.body,sha256=excluded.sha256,created_at=excluded.created_at,expires_at=excluded.expires_at",params:[run]},
      {sql:"UPDATE cove_publication_source_progress SET expected_markets=?,last_full_cycle_at=? WHERE id=1 AND lease_until<=?",params:[state.expected,state.last_synced,Date.now()]},
      {sql:"INSERT INTO cove_publication_source_identity(id,domain,last_synced_at) VALUES(1,'cove-independent-publication-source',?) ON CONFLICT(id) DO UPDATE SET last_synced_at=excluded.last_synced_at",params:[state.last_synced]}
    ];
    const receipt=await query(targetUrl,write,{batch});
    assert.equal(receipt.length,4);
    assert.deepEqual(await targetRead("SELECT "+metadata+" FROM cove_publication_source_snapshots ORDER BY country"),copied);
    assert.deepEqual(await targetRead("SELECT domain,last_synced_at FROM cove_publication_source_identity WHERE id=1"),[{domain:"cove-independent-publication-source",last_synced_at:state.last_synced}]);
    return {markets:copied.length,originalSourceMarker:state.last_synced,authorizing:false};
  }
  async function cleanup(){const tables=await targetRead("SELECT name FROM sqlite_master WHERE type='table'");if(tables.some(r=>r.name===table))await targetWrite("DELETE FROM "+table+" WHERE run_id=?",[run]);}
  return {readRows,readState,transfer,cleanup};
}
