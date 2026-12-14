/* eslint-disable prettier/prettier -- Real local workerd HTTP transport; no external or production bindings. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {PROTOCOL,PROTOCOL_HEADER,commandOptions} from "./workload-native-protocol.mjs";
test("real workerd HTTP authenticates fixed POSTs and reaches the bundled refresh and activity handlers",{timeout:45000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),"cove-workload-http-"));
  let child,exit,logs="";
  try{
    const listener=createServer();listener.listen(0,"127.0.0.1");await once(listener,"listening");
    const port=listener.address().port;await new Promise((r,j)=>listener.close(e=>e?j(e):r()));
    const gate="local-contract-test-only";
    await build({entryPoints:["scripts/staging/workload-native.worker.mjs"],bundle:true,format:"esm",platform:"browser",target:"es2022",outfile:join(dir,"worker.mjs")});
    writeFileSync(join(dir,"config.capnp"),`
using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [(name = "main", worker = (
    compatibilityDate = "2026-11-15",
    modules = [(name = "worker.mjs", esModule = embed "worker.mjs")],
    bindings = [(name = "QA_ONLY", text = "1"),(name = "EXPIRES", text = "${Date.now()+60000}"),(name = "GATE", text = "${gate}")]
  ))],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")]
);
`);
    child=spawn(resolve("node_modules/.bin/workerd"),["serve",join(dir,"config.capnp")],{stdio:["ignore","pipe","pipe"]});
    child.stdout.on("data",d=>{logs=(logs+d).slice(-4000);});
    child.stderr.on("data",d=>{logs=(logs+d).slice(-4000);});
    exit=new Promise(r=>{child.once("error",e=>{logs+=String(e);r();});child.once("exit",r);});
    const origin="http://127.0.0.1:"+port;
    const call=(path,options=commandOptions(path,gate))=>fetch(origin+path,{...options,signal:AbortSignal.timeout(3000)});
    let ready;
    for(let i=0;i<60;i++){try{ready=await call("/ready");break;}catch{if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,100));}}
    assert.ok(ready,"local workerd unavailable: "+logs);
    assert.equal(ready.status,200);assert.equal(ready.headers.get(PROTOCOL_HEADER),PROTOCOL);
    assert.deepEqual(await ready.json(),{ready:true,protocol:PROTOCOL});
    const denied=await call("/ready",commandOptions("/ready","wrong"));
    assert.equal(denied.status,404);assert.equal(denied.headers.get(PROTOCOL_HEADER),PROTOCOL);
    const malformed=await call("/ready",{...commandOptions("/ready",gate),body:"{}"});
    assert.equal(malformed.status,400);assert.equal((await malformed.json()).error,"native_command_protocol_body");
    // No D1 bindings by design: the application handler must run and fail
    // with a real missing-binding error rather than a transport denial.
    const tick=await call("/tick");assert.equal(tick.status,500);
    assert.equal(tick.headers.get(PROTOCOL_HEADER),PROTOCOL);
    assert.equal((await tick.json()).error,"catalog_refresh_invalid");
    const activity=await call("/activity");assert.equal(activity.status,500);
    assert.equal(activity.headers.get(PROTOCOL_HEADER),PROTOCOL);
    assert.notEqual((await activity.json()).error,"native_command_protocol_body");
  }finally{
    if(child){child.kill();await exit;}
    rmSync(dir,{recursive:true,force:true});
  }
});
