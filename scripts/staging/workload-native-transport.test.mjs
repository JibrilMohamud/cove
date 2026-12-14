/* eslint-disable prettier/prettier -- Exercise actual bundled QA Worker with streamed POST requests. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const bundle=await build({entryPoints:["scripts/staging/workload-native.worker.mjs"],bundle:true,format:"esm",platform:"browser",target:"es2022",write:false});
const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const env={EXPIRES:String(Date.now()+60000),QA_ONLY:"1",GATE:"test-only-secret"};
const headers={authorization:"Bearer "+env.GATE};
const request=(path,options={})=>new Request("https://qa.invalid"+path,options);
test("authenticated empty POST streams reach the fixed refresh command, not the 404 gate",async()=>{
  let attempted=0;
  const source={withSession(){throw Error("unexpected source call");}};
  const target={prepare(){attempted++;throw Error("native_tick_reached");}};
  const e={...env,SOURCE:source,CATALOG:target};
  for(const body of [undefined,"",new ReadableStream({start(c){c.close();}}),new ReadableStream({start(c){c.enqueue(new Uint8Array(0));c.close();}})]){
    const req=request("/tick",{method:"POST",headers,body,duplex:"half"});
    const r=await worker.fetch(req,e);
    assert.equal(r.status,500);
    assert.equal((await r.json()).error,"native_tick_reached");
  }
  assert.equal(attempted,4);
});
test("expired, missing-secret, unauthorized, wrong-method, wrong-route and nonempty commands remain denied",async()=>{
  let attempted=0;
  const e={...env,SOURCE:{withSession(){}},CATALOG:{prepare(){attempted++;throw Error("unexpected access");}}};
  const cases=[
    [request("/tick",{method:"POST",headers,body:"{}"}),e],
    [request("/tick",{method:"POST",headers:{...headers,"content-length":"0"},body:"x"}),e],
    [request("/tick",{method:"POST",headers:{...headers,"content-length":"1"},body:""}),e],
    [request("/tick",{method:"POST",headers,body:new ReadableStream({start(c){c.enqueue(new Uint8Array([1]));c.close();}}),duplex:"half"}),e],
    [request("/tick",{method:"POST"}),e],
    [request("/tick?x=1",{method:"POST",headers}),e],
    [request("/tick",{headers}),e],
    [request("/other",{method:"POST",headers}),e],
    [request("/tick",{method:"POST",headers}),{...e,EXPIRES:"0"}],
    [request("/tick",{method:"POST",headers}),{...e,EXPIRES:"invalid"}],
    [request("/tick",{method:"POST",headers:{authorization:"Bearer undefined"}}),{...e,GATE:undefined}],
    [request("/activity",{method:"POST",headers,body:"{}"}),e],
  ];
  for(const [req,bindings] of cases)assert.equal((await worker.fetch(req,bindings)).status,404);
  assert.equal(attempted,0);
  assert.equal((await worker.fetch(request("/ready",{headers}),e)).status,200);
  assert.equal((await worker.fetch(request("/ready"),e)).status,404);
});
