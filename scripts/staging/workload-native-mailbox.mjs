/* eslint-disable prettier/prettier -- Private, fixed synthetic command mailbox; no arbitrary SQL. */
export const MAILBOX_PROTOCOL="cove-workload-native.scheduled.v1";
export const CRON="* * * * *";
export const REBUILD_BATCH=6;
export const MAILBOX_SCHEMA=`CREATE TABLE cove_workload_qa_commands(
  id INTEGER PRIMARY KEY CHECK(id>0),run_key TEXT NOT NULL,
  command TEXT NOT NULL CHECK(command IN ('ready','tick','rebuild','activity')),
  state TEXT NOT NULL CHECK(state IN ('pending','running','done','failed')),
  result TEXT, CHECK((state IN ('pending','running') AND result IS NULL) OR (state IN ('done','failed') AND result IS NOT NULL))
);`;
export const COMMAND_INSERT="INSERT INTO cove_workload_qa_commands(id,run_key,command,state) VALUES(?,?,?,'pending')";
export const COMMAND_READ="SELECT id,command,state,result FROM cove_workload_qa_commands WHERE id=? AND run_key=?";
export async function scheduledCommand(controller,env,handlers){
  const key=env.QA_RUN_KEY,expires=Number(env.EXPIRES);
  if(controller.cron!==CRON||env.QA_ONLY!=="1"||typeof key!=="string"||!/^[a-f0-9]{64}$/.test(key)||!Number.isFinite(expires)||Date.now()>=expires)return;
  // Claim atomically. A crashed invocation is intentionally not replayed:
  // activity is mutating; the runner fails closed on an unresolved claim.
  const row=await env.SOURCE.prepare("UPDATE cove_workload_qa_commands SET state='running' WHERE run_key=? AND state='pending' AND id=(SELECT min(id) FROM cove_workload_qa_commands WHERE run_key=? AND state='pending') AND NOT EXISTS(SELECT 1 FROM cove_workload_qa_commands WHERE state='running') RETURNING id,command").bind(key,key).first();
  if(!row)return;
  let state="done",body;
  try{
    if(row.command==="ready"){
      for(const db of [env.SOURCE,env.CATALOG,env.READER]){
        const witness=await db.prepare("SELECT 1 AS n").first();
        if(witness?.n!==1)throw Error("native_binding_readiness");
      }
      body={ready:true,protocol:MAILBOX_PROTOCOL};
    }else if(row.command==="tick")body=await handlers.tick();
    else if(row.command==="activity")body=await handlers.activity();
    else if(row.command==="rebuild"){
      const ticks=[];
      for(let i=0;i<REBUILD_BATCH;i++){
        if(Date.now()>=expires)throw Error("native_mailbox_expired");
        const x=await handlers.tick();
        if(!Number.isInteger(x?.refresh?.pages)||x.refresh.pages<0||x.refresh.pages>16)throw Error("native_mailbox_unbounded_tick");
        ticks.push(x);
        if(x.refresh.state==="published")break;
      }
      body={ticks};
    }else throw Error("native_mailbox_unknown_command");
  }catch(e){state="failed";body={error:String(e?.message||"native_mailbox_failed").slice(0,200)};}
  const receipt=await env.SOURCE.prepare("UPDATE cove_workload_qa_commands SET state=?,result=? WHERE id=? AND run_key=? AND state='running'").bind(state,JSON.stringify({protocol:MAILBOX_PROTOCOL,body}),row.id,key).run();
  if(receipt?.success!==true||receipt.meta?.changes!==1)throw Error("native_mailbox_receipt_failed");
}
export function decodeCommandReceipt(row,id,command){
  if(row?.id!==id||row.command!==command)throw Error("native_mailbox_identity");
  if(row.state==="pending"||row.state==="running")return null;
  const envelope=JSON.parse(row.result);
  if(envelope.protocol!==MAILBOX_PROTOCOL||!envelope.body)throw Error("native_mailbox_protocol");
  if(row.state==="failed")throw Error("native_mailbox_"+command+"_"+String(envelope.body.error||"failed").slice(0,200));
  if(row.state!=="done")throw Error("native_mailbox_state");
  return envelope.body;
}
