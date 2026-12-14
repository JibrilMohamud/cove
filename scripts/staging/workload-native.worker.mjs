/* eslint-disable prettier/prettier -- Fixed, ephemeral QA commands; no arbitrary SQL or customer data. */
import {refreshCatalogQueryTick} from "../release/catalog-query-refresh.mjs";
import {partitionReaderState,eraseReaderState,READER_STATE_DB_ID} from "../../src/storefront-strangler/production-audio-domain.mjs";
import {restoreReadingBackup} from "../../src/features/fore/reading-restore.server.ts";
const check=(ok,code)=>{if(!ok)throw Error(code);};
const deny=async(fn,code)=>{let denied=false;try{await fn();}catch(e){denied=String(e).includes(code);}check(denied,"expected_denial_"+code);};
const count=async(db,sql)=>(await db.prepare(sql).first()).n;
const result=body=>Response.json(body,{headers:{"cache-control":"no-store"}});
async function activity(env){
  const p=env.SOURCE,s=env.READER;
  const old=partitionReaderState(p,s,false);
  await old.prepare("INSERT INTO reading_goals VALUES('qa-user',2026,5)").run();
  await deny(()=>p.prepare("UPDATE cove_reader_activity_source SET state='held'").run(),"empty source");
  await p.prepare("DELETE FROM reading_goals WHERE user_id='qa-user'").run();
  await deny(()=>partitionReaderState(p,s,true).prepare("SELECT * FROM reading_goals").all(),"cutover_not_active");
  await p.prepare("UPDATE cove_reader_activity_source SET state='held'").run();
  await s.prepare("UPDATE cove_reader_activity_cutover SET state='active',verified_at=1").run();
  await p.prepare("UPDATE cove_reader_activity_source SET state='sealed'").run();
  await deny(()=>p.prepare("INSERT INTO reading_goals VALUES('qa-user',2026,5)").run(),"source transferred");
  const db=partitionReaderState(p,s,true);
  const input={dryRun:false,confirm:true,backup:{schema:"fore-account-export",version:4,reading:{
    states:[{external_book_id:"1",status:"reading",progress:0.5,cfi:"",updated_at:"2026-01-01T00:00:00Z"}],
    sessions:[{id:"00000000-0000-4000-8000-000000000001",book_id:"1",mode:"read",started_at:"2026-01-01T00:00:00Z",ended_at:"2026-01-01T00:01:00Z",active_seconds:60,words_read:20}],
    goals:[{year:2026,books:10}],
  }}};
  await restoreReadingBackup(db,"qa-user",input);
  await restoreReadingBackup(db,"qa-user",input);
  check(await count(p,"SELECT COUNT(*) n FROM reading_states")===1,"restore_primary_state");
  check(await count(p,"SELECT COUNT(*) n FROM reading_sessions")===0,"source_sessions");
  check(await count(p,"SELECT COUNT(*) n FROM reading_goals")===0,"source_goals");
  check(await count(s,"SELECT COUNT(*) n FROM reading_sessions")===1,"target_sessions");
  check(await count(s,"SELECT COUNT(*) n FROM reading_goals")===1,"target_goals");
  await deny(()=>db.batch([db.prepare("INSERT INTO reading_goals VALUES('qa-other',2026,1)"),db.prepare("DELETE FROM products")]),"cross_domain_batch");
  const erasure={READER_STATE_DB:s,COVE_READER_STATE_DB_ID:READER_STATE_DB_ID,COVE_READER_ACTIVITY_ENABLED:"1"};
  await eraseReaderState(erasure,"qa-user");await eraseReaderState(erasure,"qa-user");
  check(await count(s,"SELECT COUNT(*) n FROM reading_goals")===0,"erase_goals");
  check(await count(s,"SELECT COUNT(*) n FROM reading_sessions")===0,"erase_sessions");
  await deny(()=>db.prepare("INSERT INTO reading_goals VALUES('qa-user',2026,10)").run(),"erased");
  // An older owner must still erase isolated activity via its tombstone.
  await db.prepare("INSERT INTO reading_goals VALUES('qa-old',2026,1)").run();
  await eraseReaderState({...erasure,COVE_READER_ACTIVITY_ENABLED:"0"},"qa-old");
  check(await count(s,"SELECT COUNT(*) n FROM reading_goals")===0,"old_owner_erasure");
  return {sourceFence:true,targetReceipt:true,restoreReplay:true,mixedBatchDenied:true,erasureReplay:true,oldOwnerErasure:true};
}
// Workers may expose a zero-length POST as a stream, not null. Reject
// any payload without buffering it. Only authenticated fixed commands reach
// this check; no request bytes become SQL or other command parameters.
async function emptyCommandBody(req){
  const length=req.headers.get("content-length");
  if(length!==null&&length!=="0")return false;
  if(req.body===null)return true;
  const reader=req.body.getReader();
  try{
    for(let i=0;i<8;i++){
      const {done,value}=await reader.read();
      if(done)return true;
      if(value?.byteLength!==0)return false;
    }
    return false;
  }catch{return false;}
  finally{
    // Do not wait for a hostile stream producer to acknowledge cancellation.
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
export default {async fetch(req,env){
  const url=new URL(req.url);
  const expires=Number(env.EXPIRES);
  if(!Number.isFinite(expires)||Date.now()>=expires||env.QA_ONLY!=="1"||typeof env.GATE!=="string"||!env.GATE||url.search||req.headers.get("authorization")!=="Bearer "+env.GATE)return new Response(null,{status:404});
  if(req.method==="GET"&&url.pathname==="/ready")return result({ready:true});
  if(req.method!=="POST"||!["/tick","/activity"].includes(url.pathname)||!(await emptyCommandBody(req)))return new Response(null,{status:404});
  try{
    if(url.pathname==="/activity")return result({activity:await activity(env)});
    const start=Date.now();
    const refresh=await refreshCatalogQueryTick(env.SOURCE,env.CATALOG,{maxPages:16,maxWallMs:15000});
    return result({refresh,elapsedMs:Date.now()-start});
  }catch(e){return Response.json({error:String(e?.message||"native_acceptance_error").slice(0,200)},{status:500,headers:{"cache-control":"no-store"}});}
}};
