import {normalizeStageOneHeightForEarthwork} from '../../optimizer-existing-fill-mask.v1.js'
import {getSkierRouteCurveQueue as owner,isSkierRouteCurveAllowedForQueue as allowed} from '../../skier-route-queue.v3.js'
import {findSlopeOptimizationCenterlineForQueue as match} from '../../optimizer-queue2.v2.js'
import {analyzeSlopeCenterline} from './analysis.js'

export const colors={green:'#009B3A',blue:'#007BFF',red:'#FF242F',black:'#171717'}
export const names={green:'Зелёная',blue:'Синяя',red:'Красная',black:'Чёрная'}
export const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d).replace('.',','):'—'
export const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
const finite=Number.isFinite
const plan=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
const valid=p=>Array.isArray(p)&&p.length>=3&&p.slice(0,3).every(finite)
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)

// Only used for opt-in inspection of the pinned boundary publication without axes.
const shared=new Set('a3 a4 a5 a6 b3 g1 g2 g3 g4 h1 h2 h3 h4 h5 t1 u1 u2'.split(' '))
export function physical(r){
  if(!r.boundaryGeneration?.stageOneSource||r.queue==='queue2')return r
  const side=a=>a?.points?{...a,points:a.points.map(([x,y,z])=>[x,normalizeStageOneHeightForEarthwork(y),z])}:null
  return {...r,left:side(r.left),right:side(r.right)}
}
export function catalog(curves,records,q,edge=false){
  if(edge)return records.map(physical).filter(r=>r.left?.points&&
    ((r.queue||'queue1')===q||shared.has(r.id))).map(r=>({
    key:q+'/edge/'+r.id,owner:shared.has(r.id)?'shared':r.queue||'queue1',
    curve:{id:r.id,name:r.name,points:r.left.points},r,edge:true}))
  return curves.filter(c=>c.id&&allowed(c,q)).map(curve=>{
    const candidates=records.filter(r=>match(r,curves,q)===curve)
    return {curve,key:JSON.stringify([q,owner(curve),curve.id,curve.sourcePath]),owner:owner(curve),
      r:candidates.length===1?physical(candidates[0]):null}
  })
}

export function profile({curve,r,edge}){
  let pts=curve.points
  if(!Array.isArray(pts)||pts.length<2||pts.some(p=>!Array.isArray(p)||!finite(p[0])||!finite(p[2])))
    throw Error('Нет непрерывной оси в плане')
  const known=pts.filter(valid)
  if(known.length<2)throw Error('Недостаточно отметок')
  const reverse=known[0][1]<known.at(-1)[1]
  let s=0,h=0,covered=0
  const nodes=[]
  for(const [j,p] of (reverse?[...pts].reverse():pts).entries()){
    const a=nodes.at(-1)?.p
    if(a){
      const ds=plan(a,p)
      if(!ds){
        if(a[1]===p[1])continue
        throw Error('Неоднозначная вертикальная станция')
      }
      s+=ds
      if(valid(p)&&valid(a)){
        h+=Math.hypot(ds,p[1]-a[1])
        covered+=ds
      }
    }
    nodes.push({s,h,p,i:reverse?pts.length-1-j:j})
  }
  if(!s||!covered)throw Error('Нет измеренных участков')
  const full=pts.every(valid)
  // Never reverse the classifier windows or allow its legacy filtering to bridge holes.
  const analysis=full?analyzeSlopeCenterline(curve):null
  function at(x){
    x=clamp(x,0,s)
    let lo=0,hi=nodes.length-1
    while(hi-lo>1){
      const m=(lo+hi)>>1
      if(nodes[m].s<=x)lo=m
      else hi=m
    }
    const a=nodes[lo],b=nodes[hi],t=(x-a.s)/(b.s-a.s)
    if(!valid(a.p)||!valid(b.p)){
      const n=x===a.s?a:x===b.s?b:null
      return n&&valid(n.p)?{...n,h:null}:null
    }
    const ski=a.h+t*(b.h-a.h)
    const section=analysis?.sections[Math.min(analysis.sections.length-1,
      Math.floor((reverse?h-ski:ski)/analysis.intervalMeters))]
    return {s:x,h:full?ski:null,p:mix(a.p,b.p,t),i:a.i,end:b.i,t,section}
  }
  function sustained(x,length){
    const a=at(x),b=at(x+length)
    if(!a||!b||x+length>s||(!full&&nodes.some(n=>n.s>x&&n.s<x+length&&!valid(n.p))))return null
    return Math.atan2(a.p[1]-b.p[1],length)*180/Math.PI
  }
  const widths=sections(r,at,s,reverse,edge,nodes)
  return {nodes,at,sustained,analysis,reverse,s,covered,widths,
    drop:full?Math.abs(pts[0][1]-pts.at(-1)[1]):null}
}

// Plan topology checks follow scripts/queue2-geometry.mjs.
const cross=(a,b,c)=>(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0])
function folded(L,R){
  const segments=[]
  for(let i=0;i<L.length;i++){
    const l=L[i],r=R[i]
    segments.push([l,r])
    if(!i)continue
    const a=L[i-1],b=R[i-1]
    if(Math.min(cross(a,b,l),cross(a,b,r),cross(l,a,r),cross(r,l,b))<=1e-6)return true
    segments.push([a,l],[b,r])
  }
  for(let i=0;i<segments.length;i++){
    const [a,b]=segments[i]
    for(let j=0;j<i;j++){
      const [c,d]=segments[j]
      if(a===c||a===d||b===c||b===d)continue
      if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.min(a[0],b[0])>Math.max(c[0],d[0])||
         Math.max(a[2],b[2])<Math.min(c[2],d[2])||Math.min(a[2],b[2])>Math.max(c[2],d[2]))continue
      if(cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0)return true
    }
  }
  return false
}

function sections(r,at,s,reverse,edge,nodes){
  const g=r?.boundaryGeneration,d=g?.diagnostics,L=r?.left?.points,R=r?.right?.points,n=L?.length
  if(!g?.method?.includes('centreline-ownership')||g.materialKind!=='slopes'||
    !(n>1)||n!==R?.length||n!==d?.validStations||n!==d.sampledStations||
    d.internalMissingStations||d.widthJumps||!L.every(valid)||!R.every(valid)||
    r.centerlineRange?.startFraction!==0||r.centerlineRange?.endFraction!==1)return []
  const rows=L.map((l,i)=>{
    // Stage 1 generator uses a fixed stride and adjusts the tail.
    // Stage 2 generator uses uniform fractions, including the tail.
    const distance=i===n-1?s:r.queue==='queue2'?s*i/(n-1):3*i
    const b=R[i],w=plan(l,b),x=edge?nodes[reverse?n-1-i:i]?.s:reverse?s-distance:distance
    if(!edge&&(distance>s||Math.abs(r.centerlineRange.endDistanceMeters-s)>.05))return null
    const c=finite(x)&&at(x)?.p
    if(!c||!w||(!edge&&(Math.abs(cross(l,b,c))/w>.05||Math.max(plan(l,c),plan(c,b))>=w)))return null
    return {l,b,w,s:x,i}
  })
  if(rows.some((a,i)=>!a||(i&&(a.s-rows[i-1].s)*(reverse?-1:1)<=0))||folded(L,R))return []
  const ws=rows.map(a=>a.w)
  // Reject reversed or unrelated pairs, even if array lengths agree.
  if(!finite(d.maximumMeasuredWidthMeters)||!finite(d.minimumMeasuredWidthMeters)||Math.abs(Math.max(...ws)-d.maximumMeasuredWidthMeters)>0.2||
     Math.abs(Math.min(...ws)-d.minimumMeasuredWidthMeters)>0.2||
     rows.some(({l,b},i)=>i&&((l[0]-b[0])*(L[i-1][0]-R[i-1][0])+
      (l[2]-b[2])*(L[i-1][2]-R[i-1][2])<=0)))return []
  return reverse?rows.reverse():rows
}

// Same projected segments for picking and drawing. Orthographic interpolation is affine.
export function pick(nodes,project,x,y){
  let best=14,result=null
  for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1],b=nodes[i]
    if(!valid(a.p)||!valid(b.p))continue
    const [u,v]=project(a.p),[j,k]=project(b.p),dx=j-u,dy=k-v
    const t=clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy),0,1)
    const dist=Math.hypot(x-u-t*dx,y-v-t*dy)
    if(dist<best){best=dist;result=a.s+t*(b.s-a.s)}
  }
  return result
}
