/* eslint-disable prettier/prettier -- Test actual bundled QA Worker, not a replacement handler. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {PROTOCOL,PROTOCOL_HEADER,COMMAND_BODY,commandOptions,classifyUnauthorizedResponse} from "./workload-native-protocol.mjs";
const bundle=await build({entryPoints:["scripts/staging/workload-native.worker.mjs"],bundle:true,format:"esm",platform:"browser",target:"es2022",write:false});
const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const env={EXPIRES:String(Date.now()+60000),QA_ONLY:"1",GATE:"test-only-secret"};
const request=(path,options={})=>new Request("https://qa.invalid"+path,options);
test("fixed authenticated POST protocol reaches the real refresh command with both ordinary and fragmented streams",async()=>{
  let attempted=0;
  const e={...env,SOURCE:{withSession(){throw Error("unexpected source call");}},CATALOG:{prepare(){attempted++;throw Error("native_tick_reached");}}};
  const bytes=new TextEncoder().encode(COMMAND_BODY);
  const options=commandOptions("/tick",env.GATE);
  for(const body of [COMMAND_BODY,new ReadableStream({start(c){c.enqueue(bytes.slice(0,3));c.enqueue(bytes.slice(3));c.close();}})]){
    const r=await worker.fetch(request("/tick",{...options,body,duplex:"half"}),e);
    assert.equal(r.headers.get(PROTOCOL_HEADER),PROTOCOL);
    assert.equal(r.status,500);
    assert.equal((await r.json()).error,"native_tick_reached");
  }
  assert.equal(attempted,2);
  const ready=await worker.fetch(request("/ready",commandOptions("/ready",env.GATE)),e);
  assert.equal(ready.status,200);assert.deepEqual(await ready.json(),{ready:true,protocol:PROTOCOL});
  assert.equal(attempted,2);
});
test("protocol denials are explicit only after auth; malformed or extra payload never reaches D1",async()=>{
  let attempted=0;
  const e={...env,SOURCE:{withSession(){}},CATALOG:{prepare(){attempted++;throw Error("unexpected access");}}};
  const options=commandOptions("/tick",env.GATE),headers=options.headers;
  const bad=[
    request("/tick",{...options,body:""}),
    request("/tick",{...options,body:"{}"}),
    request("/tick",{...options,body:COMMAND_BODY+" "}),
    request("/tick",{...options,headers:{...headers,"content-length":"0"}}),
    request("/tick",{...options,headers:{...headers,"content-type":"text/plain"}}),
    request("/tick",{...options,body:new ReadableStream({start(c){c.enqueue(new Uint8Array(1000));c.close();}}),duplex:"half"}),
    request("/tick?x=1",options),request("/tick",{headers}),request("/other",options),
  ];
  for(const req of bad){const r=await worker.fetch(req,e);assert.equal(r.status,400);assert.equal(r.headers.get(PROTOCOL_HEADER),PROTOCOL);}
  for(const [req,bindings] of [
    [request("/tick",commandOptions("/tick","wrong")),e],
    [request("/tick",options),{...e,EXPIRES:"0"}],
    [request("/tick",options),{...e,EXPIRES:"invalid"}],
    [request("/tick",options),{...e,GATE:undefined}],
  ]){const r=await worker.fetch(req,bindings);assert.equal(r.status,404);assert.equal(await r.text(),"");}
  assert.equal(attempted,0);
});

test("hosted denial classification does not mistake an intermediary 404 for application execution",async()=>{
  const marked={[PROTOCOL_HEADER]:PROTOCOL};
  assert.equal(await classifyUnauthorizedResponse(new Response(null,{status:404,headers:marked})),"worker-http-404");
  assert.equal(await classifyUnauthorizedResponse(new Response("provider denial",{status:404})),"unmarked-http-404");
  assert.equal(await classifyUnauthorizedResponse(new Response(null,{status:404})),"unmarked-http-404");
  for(const status of [200,302,401,403,429,500,503]){
    await assert.rejects(()=>classifyUnauthorizedResponse(new Response(null,{status})),new RegExp("qa_unauthorized_http_"+status));
  }
  await assert.rejects(()=>classifyUnauthorizedResponse(new Response(null,{status:404,headers:{[PROTOCOL_HEADER]:"unexpected"}})),/qa_unauthorized_protocol_mismatch/);
  await assert.rejects(()=>classifyUnauthorizedResponse(new Response("unexpected body",{status:404,headers:marked})),/qa_unauthorized_nonempty_body/);
  const denied=await worker.fetch(request("/ready",commandOptions("/ready","invalid-token")),env);
  assert.equal(await classifyUnauthorizedResponse(denied),"worker-http-404");
  const ready=await worker.fetch(request("/ready",commandOptions("/ready",env.GATE)),env);
  assert.equal(ready.status,200);assert.equal(ready.headers.get(PROTOCOL_HEADER),PROTOCOL);
  assert.deepEqual(await ready.json(),{ready:true,protocol:PROTOCOL});
});
