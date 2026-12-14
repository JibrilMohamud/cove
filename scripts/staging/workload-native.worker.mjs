/* eslint-disable prettier/prettier -- Fixed, ephemeral QA commands; no arbitrary SQL or customer data. */
import {drainReaderProjection,readerProjection} from "../../src/storefront-strangler/reader-projection.mjs";
import {PROTOCOL,PROTOCOL_HEADER,PATHS,commandBodyValid} from "./workload-native-protocol.mjs";
import {scheduledCommand} from "./workload-native-mailbox.mjs";
import {refreshCatalogQueryTick} from "../release/catalog-query-refresh.mjs";
import {partitionReaderState,eraseReaderState,READER_STATE_DB_ID} from "../../src/storefront-strangler/production-audio-domain.mjs";
import {restoreReadingBackup} from "../../src/features/fore/reading-restore.server.ts";
const check=(ok,code)=>{if(!ok)throw Error(code);};
const deny=async(fn,code)=>{let denied=false;try{await fn();}catch(e){denied=String(e).includes(code);}check(denied,"expected_denial_"+code);};
const count=async(db,sql)=>(await db.prepare(sql).first()).n;
const responseHeaders={"cache-control":"no-store",[PROTOCOL_HEADER]:PROTOCOL};
const result=(body,status=200)=>Response.json(body,{status,headers:responseHeaders});
const denied=()=>new Response(null,{status:404,headers:responseHeaders});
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
  check(await drainReaderProjection(p,s)===1,"reader_initial_delivery");
  check(await drainReaderProjection(p,s)===0,"reader_duplicate_delivery");
  const query="SELECT * FROM reading_states WHERE user_id=?";
  const expected=await p.prepare(query).bind("qa-user").first();
  const actual=await s.prepare("SELECT * FROM reader_reading_states WHERE user_id=?").bind("qa-user").first();
  check(actual && Object.keys(expected).every(k=>actual[k]===expected[k]),"projection_parity");
  await s.prepare("UPDATE cove_reader_projection SET state='active' WHERE singleton=1").run();
  const projected=readerProjection(p,s);
  await p.prepare("UPDATE reading_states SET progress=0.75,version=version+1 WHERE user_id='qa-user'").run();
  check((await projected.prepare(query).bind("qa-user").first()).progress===0.75,"stale_projection_served");
  check(await drainReaderProjection(p,s)===1,"projection_catchup");
  check((await s.prepare("SELECT progress FROM reader_reading_states WHERE user_id='qa-user'").first()).progress===0.75,"projection_update");
  await p.prepare("UPDATE reading_states SET progress=1,version=version+1 WHERE user_id='qa-user'").run();
  const erasure={READER_STATE_DB:s,COVE_READER_STATE_DB_ID:READER_STATE_DB_ID,COVE_READER_ACTIVITY_ENABLED:"1"};
  await eraseReaderState(erasure,"qa-user");await eraseReaderState(erasure,"qa-user");
  check(await count(s,"SELECT COUNT(*) n FROM reading_goals")===0,"erase_goals");
  check(await count(s,"SELECT COUNT(*) n FROM reading_sessions")===0,"erase_sessions");
  await deny(()=>db.prepare("INSERT INTO reading_goals VALUES('qa-user',2026,10)").run(),"erased");
  // An older owner must still erase isolated activity via its tombstone.
  await db.prepare("INSERT INTO reading_goals VALUES('qa-old',2026,1)").run();
  await eraseReaderState({...erasure,COVE_READER_ACTIVITY_ENABLED:"0"},"qa-old");
  check(await count(s,"SELECT COUNT(*) n FROM reading_goals")===0,"old_owner_erasure");
  check(await count(s,"SELECT count(*) n FROM reader_reading_states")===0,"projection_erase");
  check(await drainReaderProjection(p,s)===1,"projection_pending_after_erase");
  check(await count(s,"SELECT count(*) n FROM reader_reading_states")===0,"projection_resurrection");
  return {projectionReplay:true,staleFallback:true,projectionErasure:true,sourceFence:true,targetReceipt:true,restoreReplay:true,mixedBatchDenied:true,erasureReplay:true,oldOwnerErasure:true};
}
async function tick(env){
  const start=Date.now();
  const refresh=await refreshCatalogQueryTick(env.SOURCE,env.CATALOG,{maxPages:16,maxWallMs:15000});
  return {refresh,elapsedMs:Date.now()-start};
}
export default {async scheduled(controller,env){
  await scheduledCommand(controller,env,{tick:()=>tick(env),activity:async()=>({activity:await activity(env)})});
},async fetch(req,env){
  // Hosted private-mailbox deployments never accept public HTTP commands.
  if(env.QA_RUN_KEY!==undefined)return denied();
  const url=new URL(req.url),expires=Number(env.EXPIRES);
  if(!Number.isFinite(expires)||Date.now()>=expires||env.QA_ONLY!=="1"||typeof env.GATE!=="string"||!env.GATE||req.headers.get("authorization")!=="Bearer "+env.GATE)return denied();
  if(url.search||req.method!=="POST"||!PATHS.includes(url.pathname))return result({error:"native_command_route_or_method"},400);
  if(!(await commandBodyValid(req)))return result({error:"native_command_protocol_body"},400);
  try{
    // Readiness uses exactly the same HTTP method, auth, content type and
    // body parser as the mutating commands, but does not mutate a database.
    if(url.pathname==="/ready")return result({ready:true,protocol:PROTOCOL});
    if(url.pathname==="/activity")return result({activity:await activity(env)});
    return result(await tick(env));
  }catch(e){return result({error:String(e?.message||"native_acceptance_error").slice(0,200)},500);}
}};
