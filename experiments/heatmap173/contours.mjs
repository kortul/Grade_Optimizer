import {xy} from './engine.mjs'
import {compare,cut} from '../sections184/core.mjs'
// Fixed NW-SE diagonal. A level vertex belongs to the upper half-space.
export function contours(g,step,accept=()=>true){
 const {n,m,a,b}=g,out=[]
 const d=i=>b[i]-a[i]
 function face(i,j,k){
  const lo=Math.min(d(i),d(j),d(k)),hi=Math.max(d(i),d(j),d(k))
  if(!isFinite(lo)||!isFinite(hi)||lo===hi)return
  for(let v=step?step*Math.floor(lo/step)+step:0;v<=hi&&v>lo;v+=step||Infinity){
   const hits=[]
   for(const [l,r] of [[i,j],[j,k],[k,i]]){
    if((d(l)<v)===(d(r)<v))continue
    const t=(v-d(l))/(d(r)-d(l)),p=xy(g,l),q=xy(g,r)
    hits.push([...p.map((x,c)=>x+t*(q[c]-x)),b[l]+t*(b[r]-b[l])])
   }
   if(hits.length===2&&Math.hypot(hits[0][0]-hits[1][0],hits[0][1]-hits[1][1])>1e-7&&accept(hits))out.push(v,...hits.flat())
  }
 }
 for(let j=0;j<m-1;j++)for(let i=j*n;i<j*n+n-1;i++){
  face(i,i+1,i+n+1);face(i,i+n,i+n+1)
 }
 return Float64Array.from(out)
}
// Cache nearby face lists per small tile. Reject even subpixel gaps.
function local(S,h){
 const cache=new Map(),size=Math.max(4,h*2),{v}=S
 return {...S,candidates([[x,z]]) {
  const l=Math.floor(x/size)*size,b=Math.floor(z/size)*size,key=l+','+b
  if(!cache.has(key)){
   const r=l+size+h,t=b+size+h
   cache.set(key,[...S.candidates([[l-h,b-h],[r,t]])].filter(i=>
    Math.min(v[i],v[i+3],v[i+6])<=r&&Math.max(v[i],v[i+3],v[i+6])>=l-h&&
    Math.min(v[i+2],v[i+5],v[i+8])<=t&&Math.max(v[i+2],v[i+5],v[i+8])>=b-h))
  }
  return cache.get(key)
 }}
}
export function checked(g,A,B,step){
 const a=local(A,g.h),b=local(B,g.h)
 return contours(g,step,pts=>{
  const line=pts.map(p=>p.slice(0,2)),r=compare(cut(a,line),cut(b,line))
  return !r.gaps.length&&r.intervals.length===1
 })
}
