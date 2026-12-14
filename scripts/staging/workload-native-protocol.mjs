/* eslint-disable prettier/prettier -- Fixed protocol shared by runner and real Worker. */
export const PROTOCOL="cove-workload-native.v2";
export const PROTOCOL_HEADER="x-cove-workload-protocol";
export const COMMAND_BODY=JSON.stringify({protocol:PROTOCOL});
export const PATHS=Object.freeze(["/ready","/tick","/activity"]);
export function commandOptions(path,gate){
  if(!PATHS.includes(path)||typeof gate!=="string"||!gate)throw Error("invalid_native_command");
  return {method:"POST",headers:{authorization:"Bearer "+gate,"content-type":"application/json","cache-control":"no-store"},body:COMMAND_BODY,redirect:"error"};
}
export async function commandBodyValid(req){
  const type=req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if(type!=="application/json"||!req.body)return false;
  const expected=new TextEncoder().encode(COMMAND_BODY);
  const length=req.headers.get("content-length");
  if(length!==null&&length!==String(expected.length))return false;
  const reader=req.body.getReader();
  let offset=0;
  try{
    // Compare incrementally with an exact fixed message. Never buffer or
    // parse arbitrary JSON, and never permit request-controlled SQL.
    for(let i=0;i<128;i++){
      const {done,value}=await reader.read();
      if(done)return offset===expected.length;
      for(const byte of value){
        if(offset>=expected.length||byte!==expected[offset++])return false;
      }
    }
    return false;
  }catch{return false;}
  finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
