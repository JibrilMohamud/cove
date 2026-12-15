/* eslint-disable prettier/prettier -- Protected QA control-plane transport. */
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function retryAfter(headers,now){
  const value=headers.get("retry-after");
  if(!value)return 0;
  if(/^\d+$/.test(value.trim()))return Number(value)*1000;
  const date=Date.parse(value);
  return Number.isFinite(date)?Math.max(0,date-now):0;
}
function exhaustedWindow(headers){
  let delay=0;
  for(const item of (headers.get("ratelimit")||"").split(",")){
    if(!/(?:^|;)\s*r=0(?:\s*;|\s*$)/.test(item))continue;
    const t=item.match(/(?:^|;)\s*t=(\d+)(?:\s*;|\s*$)/);
    if(t)delay=Math.max(delay,Number(t[1])*1000);
  }
  return delay;
}
export function createQaApi({base,fetcher=fetch,now=Date.now,sleep=wait,random=Math.random,onThrottle=()=>{}}){
  let nextAt=0,throttleUntil=0;
  return async function api(method,path,token,body,absent=false,options={}){
    const safe=method==="GET"||options.replaySafe===true;
    const deadline=Math.min(options.deadline??Infinity,now()+300000);
    for(let attempt=0;attempt<=5;attempt++){
      const delay=Math.max(0,nextAt-now(),throttleUntil-now());
      if(!Number.isFinite(delay)||now()+delay>=deadline)throw Error("qa_api_rate_limit_deadline");
      if(delay)await sleep(delay);
      if(now()>=deadline)throw Error("qa_api_rate_limit_deadline");
      nextAt=now()+500;
      const r=await fetcher(base+path,{method,headers:{authorization:"Bearer "+token,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(Math.max(1,Math.min(60000,deadline-now())))});
      const reset=exhaustedWindow(r.headers);
      if(reset)throttleUntil=Math.max(throttleUntil,now()+reset+1000);
      if(absent&&r.status===404){await r.body?.cancel();return null;}
      if(r.status===429){
        const hinted=retryAfter(r.headers,now());
        const backoff=Math.max(10000*Math.min(2**attempt,6),hinted,reset)+Math.floor(random()*1000)+1000;
        throttleUntil=Math.max(throttleUntil,now()+backoff);
        // Capture only allowlisted numeric codes, Ray ID and delay.
        let codes=[];
        try{const json=await r.json();codes=(Array.isArray(json.errors)?json.errors:[]).map(x=>x?.code).filter(Number.isSafeInteger).slice(0,8);}catch{}
        const ray=r.headers.get("cf-ray")||"";
        onThrottle({operation:options.operation||method,status:429,attempt:attempt+1,codes,ray:/^[a-f0-9]{16}(?:-[A-Z]{3})?$/.test(ray)?ray:null,retryAfterMs:hinted,resetMs:reset,backoffMs:backoff,replaySafe:safe});
        if(!safe||attempt===5||throttleUntil>=deadline)throw Error("qa_api_"+method+"_429");
        continue;
      }
      if(!r.ok){await r.body?.cancel();throw Error("qa_api_"+method+"_"+r.status);}
      const j=await r.json();if(j.success!==true)throw Error("qa_api_rejected");return j.result;
    }
    throw Error("qa_api_retry_exhausted");
  };
}
