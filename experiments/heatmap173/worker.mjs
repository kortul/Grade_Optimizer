import {load} from '../sections184/sources.mjs'
import {grid,stats,refine,section,probe} from './engine.mjs'
import {checked} from './contours.mjs'
let A,B,g
onmessage=async({data:{type,id,h,p,angle,L,step,seq}})=>{
 try{
  if(type==='load'){
   postMessage({progress:'Проверка геометрии…'})
   ;[A,B]=await Promise.all([load(id===5?3:0),load(Math.min(id,4))])
   postMessage({progress:'Сопоставление отметок…'})
   g=grid(A,B,h)
   const s=stats(g),high=refine(A,B,s.max,h,1),low=refine(A,B,s.min,h,-1)
   const a=g.a.slice(),b=g.b.slice()
   postMessage({type,g:{...g,a,b},high,low},[a.buffer,b.buffer])
  }else if(type==='lines'){
   const lines=checked(g,A,B,step)
   postMessage({type,lines,seq},[lines.buffer])
  }else if(type==='section')postMessage({type,data:section(A,B,p,angle,L),seq})
  else postMessage({type,p:probe(A,B,p),seq})
 }catch(e){postMessage({error:e.message})}
}
