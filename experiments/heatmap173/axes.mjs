import {load} from '../sections184/sources.mjs'
import {probe,section} from './engine.mjs'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const read=async p=>(await readFile('../../'+p)).buffer
const A=await load(0,read),rows=[]
for(const id of [3,4]){
 const B=await load(id,read)
 for(let i=1;i<=5;i++){
  const key=B.meta.design+'_H'+i+'_Axis',centre=B.centres[key]
  if(!centre){rows.push({key,status:'no axis'});continue}
  const [x,z]=centre
  const r=section(A,B,{x,z},0,360)
  const checks=[]
  for(const {start,end} of r.r.intervals){
   const u=(start+end)/2-180
   if(Math.abs(u)>120)continue
   const p=probe(A,B,[x+u,z])
   const piece=r.r.pieces.find(([a,b])=>a<=u+180&&b>=u+180)
   if(!piece)continue
   const [l,h,,,d,D]=piece
   const error=Math.abs(p.d-(d+(D-d)*(u+180-l)/(h-l)))
   assert(p.d!==null&&error<1e-6)
   checks.push({p,error})
  }
  rows.push({key,centre,checks})
 }
}
console.log(JSON.stringify(rows,null,2))
