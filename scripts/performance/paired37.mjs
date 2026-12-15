import { Agent, request } from 'node:https'
import { writeFileSync } from 'node:fs'
const target='cove-boundary-test.cove-jibrilmohamud.workers.dev'
const arms=['direct','edge','smart','west','east']
const rows=[]
function save(data){rows.push(data);writeFileSync('paths.json',JSON.stringify(rows));console.log(JSON.stringify(data))}
{
 const url='https://api.globalping.io/v1/measurements'
 for(let round=0;round<2;round++){
 const a=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'http',target,locations:process.env.GEO==='yes'?[{country:'US',city:'Chicago',limit:10},{country:'US',city:'Ashburn',limit:5}]:[...[36352,63949,63473].map(asn=>({country:'US',city:'Chicago',asn,limit:1})),...['Milwaukee','Chicago','Detroit','Madison'].map(city=>({country:'US',city,limit:3}))],measurementOptions:{protocol:'HTTPS',ipVersion:process.env.GEO==='yes'?6:4,request:{method:'GET',path:'/direct'}}})})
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
