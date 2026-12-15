/* eslint-disable prettier/prettier -- Deterministic clock and transport faults. */
import {test} from "node:test";
import assert from "node:assert/strict";
import {createQaApi} from "./workload-native-api.mjs";
const ok=()=>Response.json({success:true,result:"ok"});
const throttle=(headers={})=>Response.json({errors:[{code:7429,message:"private body"}]},{status:429,headers});
function harness(responses){
  let clock=0;const sleeps=[],events=[],requests=[];
  const api=createQaApi({base:"https://qa.invalid",now:()=>clock,sleep:async ms=>{sleeps.push(ms);clock+=ms;},random:()=>0,fetcher:async(url,init)=>{requests.push({url,method:init.method,body:init.body,clock});const response=responses.shift();if(response instanceof Error)throw response;assert.ok(response);return response;},onThrottle:e=>events.push(e)});
  return {api,sleeps,events,requests};
}
test("seed retry honors Retry-After and replays identical bytes only when explicitly safe",async()=>{
  const h=harness([throttle({"retry-after":"25","cf-ray":"abcdef0123456789-IAD"}),ok()]);
  assert.equal(await h.api("POST","/query","test",{sql:"fixture"},false,{replaySafe:true,operation:"seed_source_1_500"}),"ok");
  assert.deepEqual(h.sleeps,[26000]);assert.equal(h.requests[0].body,h.requests[1].body);
  assert.deepEqual(h.events[0].codes,[7429]);assert.equal(h.events[0].ray,"abcdef0123456789-IAD");
  assert.ok(!JSON.stringify(h.events).includes("private body"));
});
test("successful response with exhausted quota delays the next call",async()=>{
  const h=harness([Response.json({success:true,result:"ok"},{headers:{ratelimit:'"default";r=0;t=9'}}),ok()]);
  await h.api("GET","/first","test");await h.api("GET","/second","test");
  assert.deepEqual(h.sleeps,[10000]);
});
test("unsafe mutations, ambiguous failures and authentication errors never replay",async()=>{
  for(const response of [throttle(),new Response("",{status:503}),new Response("",{status:403}),new Error("connection lost")]){
    const h=harness([response,ok()]);
    await assert.rejects(h.api("POST","/create","test",{name:"fixture"}));
    assert.equal(h.requests.length,1);
  }
});
test("deadline and attempt budget fail closed without early retries",async()=>{
  const long=harness([throttle({"retry-after":"600"}),ok()]);
  await assert.rejects(long.api("GET","/read","test"),/429/);assert.equal(long.requests.length,1);
  const bounded=harness(Array.from({length:6},()=>throttle()));
  await assert.rejects(bounded.api("POST","/seed","test",{},false,{replaySafe:true}),/429/);
  assert.equal(bounded.requests.length,6);
  const command=harness([throttle(),ok()]);
  await assert.rejects(command.api("GET","/read","test",undefined,false,{deadline:5000}),/429/);
  assert.equal(command.requests.length,1);
});
test("cleanup can verify absence after retrying an exact idempotent delete",async()=>{
  const h=harness([throttle(),new Response(null,{status:404})]);
  assert.equal(await h.api("DELETE","/exact","test",undefined,true,{replaySafe:true}),null);
  assert.equal(h.requests.length,2);
});
