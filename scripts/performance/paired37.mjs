import { Agent, request } from 'node:https'
import { writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
const arms=['local','california','auto','virginia']
const rows=[]
async function sample(arm,phase,agent,k){
let start=performance.now()
return new Promise((done,fail)=>{
let q=request('https://cove-boundary-'+arm+'.cove-jibrilmohamud.workers.dev/direct',{agent,signal:AbortSignal.timeout(10000)},r=>{
let ttfb=performance.now()-start,body=''
r.on('data',c=>body+=c)
r.on('end',()=>done({arm,phase,k,ttfb,reused:q.reusedSocket,ray:r.headers['cf-ray'],placement:r.headers['cf-placement'],status:r.statusCode,data:body.startsWith('{')?JSON.parse(body):null}))
});q.on('error',fail);q.end()
}).catch(e=>({arm,phase,k,error:e.name}))
}
if(process.env.GEO==="yes")arms.reverse()
for(let arm of arms){
const pool=new Agent({keepAlive:true,maxSockets:16,maxCachedSessions:0})
for(let phase of ["fresh","repeat"]){
const batch=await Promise.all(Array.from({length:16},(_,k)=>sample(arm,phase,pool,k)))
rows.push(...batch)
writeFileSync('paths.json',JSON.stringify(rows))
console.log(arm,phase,batch.map(x=>Math.round(x.ttfb)))
if(batch.some(x=>x.status!==200||!x.data?.trace||x.data.cards!==24))throw Error('missing full path receipt')
}
pool.destroy()
await pause(2000)
}