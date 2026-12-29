export const method='TIN-184/1', frame='svetloe-working-XZ-Y'
const eps=1e-8, tile=64
export const len=([a,b])=>Math.hypot(b[0]-a[0],b[1]-a[1])
export const lerp=(a,b,u)=>a+(b-a)*u
export function point([a,b],s){
  const t=s/len([a,b])
  return a.map((x,i)=>lerp(x,b[i],t))
}
export function compatible(a,b){
  return [a,b].every(m=>m.frame===frame && m.unit==='m' && m.revision && m.id && m.publication)
}
export function reopen(saved,current){
  if(!saved.sources.every((s,i)=>compatible(s,current[i]||{}) && s.id===current[i].id && s.design===current[i].design)) return 'blocked'
  return saved.method===method && saved.sources.every((s,i)=>s.revision===current[i].revision && s.publication===current[i].publication)?'current':'stale'
}

// Flat xyz triples, three per face. Store offsets, never edit the input.
export function index(meta,v){
  if(!compatible(meta,meta)||!v.length||v.length%9||!v.every(Number.isFinite)) throw Error('Нет проверенной поверхности')
  const cells=new Map(),bounds=[Infinity,Infinity,-Infinity,-Infinity]
  const key=(x,z)=>x+','+z
  function visit(x,z,X,Z,fn){
    for(let i=Math.floor((x-eps)/tile);i<=Math.floor((X+eps)/tile);i++)
      for(let j=Math.floor((z-eps)/tile);j<=Math.floor((Z+eps)/tile);j++) fn(key(i,j))
  }
  for(let i=0;i<v.length;i+=9){
    const x=Math.min(v[i],v[i+3],v[i+6]),X=Math.max(v[i],v[i+3],v[i+6])
    const z=Math.min(v[i+2],v[i+5],v[i+8]),Z=Math.max(v[i+2],v[i+5],v[i+8])
    bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],z)
    bounds[2]=Math.max(bounds[2],X);bounds[3]=Math.max(bounds[3],Z)
    visit(x,z,X,Z,k=>{
      if(!cells.has(k)) cells.set(k,[])
      cells.get(k).push(i)
    })
  }
  function candidates(line){
    const ids=new Set(),n=Math.ceil(len(line)/tile)||1
    for(let j=0;j<n;j++){
      const [x,z]=point(line,len(line)*j/n),[X,Z]=point(line,len(line)*(j+1)/n)
      visit(Math.min(x,X),Math.min(z,Z),Math.max(x,X),Math.max(z,Z),k=>{
        for(const i of cells.get(k)||[]) ids.add(i)
      })
    }
    return ids
  }
  return {meta,v,bounds,candidates}
}
export const height=([a,b,y,Y],s)=>lerp(y,Y,(s-a)/(b-a))
export function at(profile,s){
  if(profile.walls.some(([a,b])=>a-eps<=s&&s<=b+eps))return null
  const hits=profile.parts.filter(([a,b])=>a-eps<=s&&s<=b+eps).map(p=>height(p,s))
  return hits.length && Math.max(...hits)-Math.min(...hits)<1e-6?hits[0]:null
}
export function cut(surface,line){
  const L=len(line)
  if(!Number.isFinite(L)||L<=eps)throw Error('Нулевая длина')
  const [[x,z],[X,Z]]=line,u=(X-x)/L,w=(Z-z)/L
  const {v,meta}=surface,parts=[],walls=[]
  for(const i of surface.candidates(line)){
    const p=[i,i+3,i+6].map(j=>{
      const dx=v[j]-x,dz=v[j+2]-z,d=u*dz-w*dx
      return [u*dx+w*dz,v[j+1],Math.abs(d)<eps?0:d]
    })
    const hits=[]
    for(let k=0;k<3;k++){
      const [s,y,d]=p[k],[S,Y,D]=p[(k+1)%3]
      if(!d) hits.push([s,y])
      if(d*D<0) hits.push([lerp(s,S,d/(d-D)),lerp(y,Y,d/(d-D))])
    }
    if(hits.length<2)continue
    hits.sort((a,b)=>a[0]-b[0])
    const [a,h]=hits[0],[b,H]=hits[hits.length-1],l=Math.max(0,a),r=Math.min(L,b)
    if(l>r)continue
    if(hits.length===3||b-a<eps){
      if(Math.max(...hits.map(q=>q[1]))-Math.min(...hits.map(q=>q[1]))>eps)
        walls.push([l,r,Math.min(...hits.map(q=>q[1])),Math.max(...hits.map(q=>q[1]))])
    }else if(r-l>eps)parts.push([l,r,height([a,b,h,H],l),height([a,b,h,H],r)])
  }
  parts.sort((a,b)=>a[0]-b[0])
  return {meta,L,parts,walls,line:line.map(p=>p.slice())}
}
// Sweep all breakpoints. A multi-valued sheet cannot supply a unique area.
export function compare(A,B){
  if(!compatible(A.meta,B.meta)||A.L!==B.L||A.line.some((p,i)=>p.some((x,j)=>x!==B.line[i][j])))throw Error('Несовместимые поверхности')
  const events=new Map([[0,[]],[A.L,[]]]),active=[new Set(),new Set(),new Set()]
  function event(x,i,p,add){
    if(!events.has(x))events.set(x,[])
    events.get(x).push(()=>active[i][add?'add':'delete'](p))
  }
  for(const [i,rows] of [A.parts,B.parts,[...A.walls,...B.walls]].entries())
    for(const p of rows){event(p[0],i,p,true);event(p[1],i,p,false)}
  const xs=[...events.keys()].sort((a,b)=>a-b)
  const out={positive:0,negative:0,known:0,intervals:[],gaps:[],pieces:[],zeros:[],max:null,min:null}
  function segment(a,b,y,Y,d,D,range){
    const area=(d+D)*(b-a)/2,key=area>=0?'positive':'negative'
    range[key]+=area;out[key]+=area;out.known+=b-a
    out.pieces.push([a,b,y,Y,d,D])
    for(const [s,h] of [[a,d],[b,D]]){
      if(h>0&&h>(out.max?.[1]??0))out.max=[s,h]
      if(h<0&&h<(out.min?.[1]??0))out.min=[s,h]
      if(Math.abs(h)<eps&&Math.abs(d-D)>eps&&Math.abs(s-(out.zeros[out.zeros.length-1]??-1))>eps)out.zeros.push(s)
    }
  }
  let range, gap
  for(let k=0;k<xs.length-1;k++){
    const a=xs[k],b=xs[k+1]
    events.get(a).forEach(f=>f())
    if(b-a<eps)continue
    const pairs=active.slice(0,2).map(set=>{
      const p=[...set]
      if(!p.length)return
      const y=height(p[0],a),Y=height(p[0],b)
      if(p.every(t=>Math.abs(height(t,a)-y)<1e-6&&Math.abs(height(t,b)-Y)<1e-6))return [y,Y]
    })
    if(!pairs.every(Boolean)||active[2].size){
      range=null
      if(!gap)out.gaps.push(gap=[a,b])
      gap[1]=b;continue
    }
    gap=null
    const [[y,Y],[h,H]]=pairs,d=h-y,D=H-Y
    if(!range||Math.abs(range.last-y)>1e-6||Math.abs(range.top-h)>1e-6||A.walls.concat(B.walls).some(p=>p[0]===a))
      out.intervals.push(range={start:a,positive:0,negative:0})
    Object.assign(range,{end:b,last:Y,top:H})
    if(d*D<0){
      const t=d/(d-D),m=lerp(a,b,t),v=lerp(y,Y,t)
      segment(a,m,y,v,d,0,range);segment(m,b,v,Y,0,D,range)
    }else segment(a,b,y,Y,d,D,range)
  }
  out.net=out.positive+out.negative
  return out
}
export function measure([s,y],[S,Y]){
  const x=Math.abs(S-s),h=Y-y
  return {x,h,length:Math.hypot(x,h),angle:Math.atan2(h,x)*180/Math.PI}
}
