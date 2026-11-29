/* eslint-disable prettier/prettier -- Exact per-run staging Worker/D1 principal isolation. */
import assert from "node:assert/strict";
export const ACCOUNT="f51e8ccbc394e2d6016ff8c2c303d54b";
export const STAGING_D1="ee57db5e-4e89-4c41-8b56-37d973473098";
export const PRODUCTION_D1="4bd657ac-8789-403e-a28c-93aba8d0a989";

export function checkedStranglerAcceptanceCredentials(env){
  assert.equal(env?.CLOUDFLARE_ACCOUNT_ID,ACCOUNT);
  assert.match(String(env?.GITHUB_RUN_ID||""),/^\d{8,15}$/);
  const workers=env?.COVE_CF_QA_WORKERS_DEPLOY_TOKEN;
  const d1=env?.COVE_CF_QA_DATA_PLANE_READ_TOKEN;
  assert.ok(typeof workers==="string"&&workers.length>=20);
  assert.ok(typeof d1==="string"&&d1.length>=20);
  assert.notEqual(workers,d1,"Cloudflare detached QA deployment and D1 Read principals must differ");
  assert.equal(env?.CLOUDFLARE_API_TOKEN,workers,
    "Wrangler must receive the same existing scoped Workers principal, never a broad token");
  return {run:String(env.GITHUB_RUN_ID),workers,d1};
}
export function stranglerAcceptanceTokenFor(method,path,credentials){
  assert.ok(credentials?.run&&credentials?.workers&&credentials?.d1);
  if(path==="/accounts/"+ACCOUNT+"/d1/database/"+STAGING_D1+"/query"&&method==="POST")
    return credentials.d1;
  const worker=/^\/accounts\/f51e8ccbc394e2d6016ff8c2c303d54b\/workers\/scripts\/cove-strangler-perf-(\d{8,15})-([1-3])(?:\/deployments|(\?force=true))?$/;
  const match=typeof path==="string"?worker.exec(path):null;
  if(!match||match[1]!==credentials.run)
    throw Error("strangler_acceptance_unreviewed_worker_or_database");
  if(method==="GET"&&path.endsWith("/deployments"))return credentials.workers;
  if(method==="DELETE"&&match[3]==="?force=true")return credentials.workers;
  throw Error("strangler_acceptance_mutation_forbidden");
}
