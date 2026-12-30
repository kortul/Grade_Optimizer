import {compatible,cut,compare,at,method,reopen} from '../sections184/core.mjs'
export const bands=[0,1,3,6,10,15,20,30,40,50]
export const version='XZ-centres/1'
export function status(A,B,saved){
 if(!A?.v||!B?.v)return 'unsupported'
 if(!compatible(A.meta,B.meta))return 'incompatible'
 return saved?reopen(saved,[A.meta,B.meta]):'current'
}
// Iterate face bounding boxes once. Use identical local barycentrics for free picks.
function evaluate(v,i,x,z){
 const a=v[i],b=v[i+2],u=v[i+3]-a,w=v[i+5]-b,U=v[i+6]-a,W=v[i+8]-b
 const det=u*W-w*U,dx=x-a,dz=z-b
 if(Math.abs(det)<1e-10){
  if(Math.abs(dx*W-dz*U)<1e-8&&Math.abs(dx*w-dz*u)<1e-8)return Infinity
  return NaN
 }
 const s=(dx*W-dz*U)/det,t=(dz*u-dx*w)/det
 return Math.min(s,t,1-s-t)<-1e-10?NaN:v[i+1]+s*(v[i+4]-v[i+1])+t*(v[i+7]-v[i+1])
}
function merge(y,h){
 if(Number.isNaN(h))return y
 return Number.isNaN(y)||Math.abs(h-y)<1e-6?h:Infinity
}
function box(v,i){
 return [Math.min(v[i],v[i+3],v[i+6]),Math.min(v[i+2],v[i+5],v[i+8]),
 Math.max(v[i],v[i+3],v[i+6]),Math.max(v[i+2],v[i+5],v[i+8])]
}
function ray(S,p){
 const [x,z]=p
 let y=NaN
 for(const i of S.candidates([p,[x+0.001,z]])){
  const [l,b,r,t]=box(S.v,i)
  if(x>=l&&x<=r&&z>=b&&z<=t)y=merge(y,evaluate(S.v,i,x,z))
 }
 return y
}
export function sample(x,z,a,b){
 const d=b-a
 const state=a===Infinity||b===Infinity?'ambiguous':isNaN(a)?isNaN(b)?'missingBoth':'missingA':isNaN(b)?'missingB':d>0?'positive':d<0?'negative':'zero'
 return {x,z,a:Number.isFinite(a)?a:null,b:Number.isFinite(b)?b:null,d:Number.isFinite(d)?d:null,state}
}
export function probe(A,B,p){
 const state=status(A,B)
 return state==='current'?sample(...p,ray(A,p),ray(B,p)):{state}
}
function raster({v},{x,z,n,m,h}){
 const out=new Float64Array(n*m).fill(NaN)
 for(let i=0;i<v.length;i+=9){
  const [l,b,r,t]=box(v,i)
  const end=Math.min(n-1,Math.floor((r-x)/h)),top=Math.min(m-1,Math.floor((t-z)/h))
  const start=Math.max(0,Math.ceil((l-x)/h))
  for(let j=Math.max(0,Math.ceil((b-z)/h));j<=top;j++)
   for(let k=start;k<=end;k++){
    const q=j*n+k
    out[q]=merge(out[q],evaluate(v,i,x+k*h,z+j*h))
   }
 }
 return out
}
export function xy(g,i){return [g.x+i%g.n*g.h,g.z+Math.floor(i/g.n)*g.h]}
export function grid(A,B,h){
 if(status(A,B)!=='current'||!(h>0&&isFinite(h)))throw Error('Несовместимые данные')
 const [l,b,r,t]=B.bounds,n=Math.ceil((r-l)/h),m=Math.ceil((t-b)/h)
 if(n*m>4000000||!n||!m)throw Error('Недопустимый размер сетки')
 const g={x:l+h/2,z:b+h/2,h,n,m,method,sources:[A.meta,B.meta],version}
 g.a=raster(A,g);g.b=raster(B,g)
 return g
}
export function stats(g,neutral=.1){
 const area={positive:0,negative:0,zero:0,ambiguous:0,missingA:0,missingB:0,missingBoth:0}
 const bins=bands.map((from,i)=>({from,to:bands[i+1]??null,positive:0,negative:0}))
 let valid=0,sum=0,near=0,min=null,max=null
 const w=g.h**2
 for(let i=0;i<g.a.length;i++){
  const p=sample(...xy(g,i),g.a[i],g.b[i])
  area[p.state]+=w
  if(p.d===null)continue
  valid+=w;sum+=w*p.d
  if(Math.abs(p.d)<=neutral)near+=w
  if(p.d)bins[bands.findLastIndex(v=>v<=Math.abs(p.d))][p.state]+=w
  if(!min||p.d<min.d)min=p
  if(!max||p.d>max.d)max=p
 }
 const total=w*g.a.length
 return {total,valid,unknown:total-valid,percent:100*valid/total,area,bins,neutral,near,mean:valid?sum/valid:null,min,max,absolute:Math.abs(min?.d)>Math.abs(max?.d)?min:max}
}
export function refine(A,B,p,h,sign){
 if(!p)return null
 let best=p
 for(let step=h/2;step>h/32;step/=2){
  const {x,z}=best
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
   const q=probe(A,B,[x+i*step,z+j*step])
   if(q.d!==null&&sign*(q.d-best.d)>0)best=q
  }
 }
 return best
}
export function section(A,B,{x,z},degrees,L){
 const u=degrees*Math.PI/180,line=[-1,1].map(s=>[x+s*Math.cos(u)*L/2,z+s*Math.sin(u)*L/2])
 const a=cut(A,line),b=cut(B,line)
 return {a,b,line,r:compare(a,b),method,centre:sample(x,z,at(a,L/2)??NaN,at(b,L/2)??NaN)}
}
