import {readFile} from 'node:fs/promises'
import {load} from './sources.mjs'
import {cut,compare,at,point,len} from './core.mjs'
async function read(p){return (await readFile(new URL('../../'+p,import.meta.url))).buffer}
const surfaces=[]
for(let i=0;i<5;i++){
  const {v,meta,bounds,loadMs,indexMs,polygons,skipped,centres,...rest}=await load(i,read)
  surfaces.push({v,meta,bounds,centres,...rest})
  console.log(meta.id,v.length/9,bounds,loadMs,indexMs,polygons,skipped,centres)
}
// Independent vertical barycentric ray, full scan without the index
function ray(v,[x,z]){
  const hits=[]
  for(let i=0;i<v.length;i+=9){
    const a=v[i+3]-v[i],b=v[i+6]-v[i],c=v[i+5]-v[i+2],d=v[i+8]-v[i+2]
    const D=a*d-b*c
    if(!D)continue
    const X=x-v[i],Z=z-v[i+2],u=(X*d-Z*b)/D,w=(Z*a-X*c)/D
    if(u>=0&&w>=0&&u+w<=1)hits.push(v[i+1]*(1-u-w)+u*v[i+4]+w*v[i+7])
  }
  return hits
}
const now=()=>performance.now()
for(const [id,name] of [[1,'stage1'],[2,'stage2'],...[1,2,3,4,5].map(n=>[3,'H'+n+'_Axis']),[3,'Horizontal_Terraces'],[4,'Summit_H2_H3_H4_H5_H1']]){
  const m=surfaces[id], [x,z,X,Z]=m.bounds
  const mid=m.centres?.[m.meta.design+'_'+name]?.[1]??(z+Z)/2
  const line=[[x,mid],[X,mid]],t=now(),A=cut(surfaces[0],line),B=cut(m,line),t1=now(),r=compare(A,B),t2=now()
  for(let j=0;j<40;j++)cut(m,line)
  const t3=now()
  for(let j=0;j<40;j++)cut(m,[[x,mid+j/10],line[1]])
  let error=0,hits=0,missing=0
  const drag=(now()-t3)/40
  for(const [s,p] of [[surfaces[0],A],[m,B]])for(let i=1;i<24;i++){
    const d=len(line)*i/24,ys=ray(s.v,point(line,d)),y=at(p,d)
    if(y===null){if(ys.length===1)missing++;continue}
    hits++;error=Math.max(error,Math.min(...ys.map(h=>Math.abs(h-y))))
  }
  if(error>1e-5||missing)throw Error(name+' discrepancy '+error+' '+missing)
  console.log(JSON.stringify({name,line,length:A.L,known:r.known,gaps:r.gaps.length,positive:r.positive,negative:r.negative,max:r.max,min:r.min,hits,error,first:t1-t,compare:t2-t1,repeat:(t3-t2)/40,drag}))
}
console.log(process.memoryUsage())
