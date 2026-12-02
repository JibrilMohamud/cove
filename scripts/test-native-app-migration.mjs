/* eslint-disable prettier/prettier -- native fixture and topology assertions */
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {build} from "esbuild";
const dir=mkdtempSync(join(tmpdir(),"cove-native-app-"));
try {
  await build({entryPoints:["src/lib/native-app-ingress.ts","src/lib/native-app-api.ts"],outdir:dir,outExtension:{".js":".mjs"},bundle:true,format:"esm",platform:"node"});
  const {nativeAppIngress}=await import(pathToFileURL(join(dir,"native-app-ingress.mjs")).href);
  const {nativeCustomerPath,nativeCustomerRequest}=await import(pathToFileURL(join(dir,"native-app-api.mjs")).href);
  const config=readFileSync("wrangler.frontend.production.toml","utf8");
  assert.doesNotMatch(config,/\[\[(?:d1_databases|r2_buckets|durable_objects)\]\]|FORE_BACKEND_TOKEN|FORE_BACKEND_URL/);
  assert.match(config,/workers_dev = false/);
  assert.match(config,/entrypoint = "CoveFrontendEntrypoint"/);
  const requests=[];
  const env={COVE_NATIVE_FRONTEND:"1",FORE_ENVIRONMENT:"production",FORE_PUBLIC_URL:"https://www.covereads.com",COVE_FRONTEND_OWNER:{async fetch(req){requests.push(req);return new Response("ok",{status:206,headers:{"content-type":"audio/mpeg","content-range":"bytes 0-1/100","set-cookie":"fore-auth=fixture; Secure; HttpOnly"}});}},ASSETS:{async fetch(){return new Response("asset")}}};
  const request=(path,init={})=>{const r=new Request("https://www.covereads.com"+path,{...init,headers:{"cf-connecting-ip":"192.0.2.10","x-cove-client-country":"AU","x-vercel-ip-country":"GB","x-cove-backend-token":"forged","oai-authenticated-user-id":"forged",...init.headers}});Object.defineProperty(r,"cf",{value:{country:"US"}});return r;};
  const r=await nativeAppIngress(request("/api/fore/books/prd_gutenberg_84/detail",{headers:{authorization:"Bearer customer",range:"bytes=0-1"}}),env,()=>{throw Error("framework loaded on API")});
  assert.equal(r.status,206);
  assert.equal(r.headers.get("content-range"),"bytes 0-1/100");
  assert.match(r.headers.get("set-cookie"),/fore-auth/);
  assert.equal(requests[0].headers.get("x-cove-client-country"),"US");
  assert.equal(requests[0].headers.get("x-cove-client-ip"),"192.0.2.10");
  assert.equal(requests[0].headers.get("authorization"),"Bearer customer");
  for(const h of ["x-vercel-ip-country","x-cove-backend-token","oai-authenticated-user-id"])assert.equal(requests[0].headers.get(h),null);
  assert.equal(nativeCustomerRequest(requests[0]),true);
  assert.equal(nativeCustomerPath("/api/fore/internal/ingestion/catalog"),false);
  assert.equal(nativeCustomerPath("/api/fore/pipeline/hosted-transcript/pg-1/x"),false);
  assert.equal(nativeCustomerPath("/__cove/ingestion/catalog"),false);
  assert.equal(nativeCustomerPath("/api/fore/%2fprivate"),false);
  assert.equal((await nativeAppIngress(request("/api/fore/catalog"),{...env,DB:{}},()=>{throw Error("DB binding accepted")})).status,503);
  assert.equal(await (await nativeAppIngress(request("/assets/index.js"),env,()=>{throw Error("framework loaded for asset")})).text(),"asset");
  assert.equal(await (await nativeAppIngress(request("/read/prd_gutenberg_84"),env,async()=>new Response("reader"))).text(),"reader");
  assert.equal(requests.length,1);
  console.log("PASS: native frontend isolation, visitor geography, session/range preservation and no Vercel fallback.");
} finally {rmSync(dir,{recursive:true,force:true});}
