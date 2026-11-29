/* eslint-disable prettier/prettier -- Fixed existing production verifier; no Worker creation or deletion. */
export const COVE_ACCOUNT="d26430caa63ec55f6612e32f36aca5e9";
export const VERIFIER="cove-production-owner-verifier";
export const VERIFIER_TAG="422892c2209c4542bda33ef488167d26";
export const PARKED_VERSION="3db16b7a-2327-4c22-8744-b48b1152f782";
const root="/accounts/"+COVE_ACCOUNT;
const base=root+"/workers/scripts/";
const fixed=base+VERIFIER;
export function checkedOwnerHandshakeTokens(env){
  const read=env?.COVE_CF_WORKERS_METADATA_READ_TOKEN,write=env?.COVE_CF_PROD_MAINTENANCE_TOKEN;
  if(typeof read!=="string"||read.length<20||typeof write!=="string"||write.length<20||read===write)
    throw Error("owner_handshake_scoped_cloudflare_credentials_required");
  return {read,write};
}
export function ownerHandshakeTokenFor(method,path,worker,credentials){
  if(worker!==VERIFIER)throw Error("owner_handshake_fixed_worker_required");
  if(method==="GET"&&[base.slice(0,-1),base+"cove-legal-authority-production/settings",base+"cove-persistence-backend/settings",fixed+"/settings",fixed+"/deployments",fixed+"/subdomain",fixed+"/schedules",root+"/workers/subdomain"].includes(path))return credentials.read;
  if(method==="POST"&&[root+"/workers/workers/"+VERIFIER+"/versions",fixed+"/deployments",fixed+"/subdomain"].includes(path))return credentials.write;
  throw Error("owner_handshake_cloudflare_operation_not_reviewed");
}
