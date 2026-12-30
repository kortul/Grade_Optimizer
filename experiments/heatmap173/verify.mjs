import {load} from '../sections184/sources.mjs'
import {grid,stats,refine,section,probe} from './engine.mjs'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const read=async p=>(await readFile('../../'+p)).buffer
const all=[],results=[]
function time(fn){const t=performance.now();return [fn(),performance.now()-t]}
for(let id=0;id<=4;id++){
 const S=await load(id,read)
 all.push(S)
 const {meta,bounds,indexMs,loadMs,skipped}=S
 console.error(meta.id,bounds)
 results.push({meta,bounds,indexMs,loadMs,skipped,faces:S.v.length/9})
}
for(const [i,j] of [[0,1],[0,2],[0,3],[0,4],[3,4]]){
 const A=all[i],B=all[j]
 for(const h of j<3?[8,4,2]:[2,1,.5]){
  const [g,gridMs]=time(()=>grid(A,B,h))
  const [s,statsMs]=time(()=>stats(g))
  const [[high,low],refineMs]=time(()=>[refine(A,B,s.max,h,1),refine(A,B,s.min,h,-1)])
  let count=0,error=0,sectionMs=0,probeMs=0
  for(const p of [high,low,s.min,s.max,...Array.from({length:30},(_,k)=>{const q=Math.floor(k*g.n*g.m/30);return {x:g.x+q%g.n*h,z:g.z+Math.floor(q/g.n)*h}})]){
   const [v,t]=time(()=>probe(A,B,[p.x,p.z]))
   probeMs+=t
   if(v.d===null)continue
   const [r,u]=time(()=>section(A,B,p,31,300))
   sectionMs+=u
   assert.notEqual(r.centre.d,null)
   error=Math.max(error,Math.abs(v.d-r.centre.d));count++
  }
  assert(error<1e-6)
  console.error(i,j,h,s.percent,high.d,low.d,gridMs,error)
  results.push({i,j,h,...s,high,low,gridMs,statsMs,refineMs,sectionMs,probeMs,count,error,bytes:g.a.byteLength*2,rss:process.memoryUsage().rss})
 }
}
console.log(JSON.stringify(results,null,2))
