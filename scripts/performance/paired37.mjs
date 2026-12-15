import { Agent, request } from 'node:https'
import { writeFileSync } from 'node:fs'
const target='cove-boundary-test.cove-jibrilmohamud.workers.dev'
const arms=['direct','edge','smart','west','east']
const rows=[]
function save(data){rows.push(data);writeFileSync('paths.json',JSON.stringify(rows));console.log(JSON.stringify(data))}
for(let i=0;i<3;i++){
 const agent=new Agent({keepAlive:true,maxSockets:1,maxCachedSessions:0})
 for(let arm of arms.slice(i).concat(arms.slice(0,i))){
 for(let phase of ['fresh','pool','repeat']){
 const start=performance.now()
 await new Promise((done,fail)=>{
 let q=request('https://'+target+'/'+arm,{agent:phase==='fresh'?false:agent,signal:AbortSignal.timeout(10000)},r=>{
 let ttfb=performance.now()-start,body=''
 r.on('data',c=>body+=c)
 r.on('end',()=>{save({i,arm,phase,ttfb,reused:q.reusedSocket,ray:r.headers['cf-ray'],status:r.statusCode,...(body.startsWith('{')?{data:JSON.parse(body)}:{})});done()})
 });q.on('error',fail);q.end()
 }).catch(e=>save({error:e.name,arm,phase}))
 if(rows.length===2&&rows.every(x=>x.status!==200))throw Error('unavailable')
 }
 }
 agent.destroy()
}
if(process.env.GEO==='yes'){
 const url='https://api.globalping.io/v1/measurements'
 for(let round=0;round<3;round++){
 const a=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'http',target,locations:['Chicago','Los Angeles','Ashburn','Dallas'].map(city=>({country:'US',city,limit:3})),measurementOptions:{protocol:'HTTPS',ipVersion:4,request:{method:'GET',path:'/direct'}}})})
 if(!a.ok)throw Error(a.status+' '+await a.text())
 const {id}=await a.json()
 for(let i=0;i<30;i++){
 await new Promise(r=>setTimeout(r,1500))
 const b=await (await fetch(url+'/'+id)).json()
 if(b.status!=='finished')continue
 for(let {probe,result:r} of b.results)save({id,round,asn:probe.asn,city:probe.city,status:r.statusCode,timings:r.timings,data:r.rawBody?.startsWith('{')?JSON.parse(r.rawBody):null})
 break
 }
 }
}
if(rows.some(x=>x.status!==200||!x.data?.trace||x.data.cards!==24))throw Error('missing full path receipt')
