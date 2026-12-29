import {catalog,profile} from '../passport170/model.js'
export const defaults={flat:2,min:10,gap:2,cross:8,width:25,loss:20,turn:5,exit:40}
const angle=g=>Math.atan(g/100)*180/Math.PI
const finite=Number.isFinite
export function prepare(m){
 const blocks=[],raw=[]
 let block
 for(const n of m.nodes){
  if(!finite(n.p[1])){block=null;continue}
  if(!block){block=[];blocks.push(block)}
  const last=block.at(-1)
  if(last)raw.push({a:last.s,b:n.s,g:100*(last.p[1]-n.p[1])/(n.s-last.s)})
  block.push(n)
 }
 const grades=[],turns=[]
 for(const d of [20,50,100]){
  let min,max
  for(const ns of blocks){
   const start=ns[0].s,end=ns.at(-1).s
   function measure(a,b){
    const drop=m.at(a).p[1]-m.at(b).p[1],g=100*drop/d
    const row={a,b,drop,g,deg:angle(g),d}
    if(!min||min.g>g)min=row
    if(!max||max.g<g)max=row
   }
   for(const {s} of ns){
    if(end-s>=d)measure(s,s+d)
    if(s-start>=d)measure(s-d,s)
    if(d===20&&s-start>=d&&end-s>=d){
     const y=m.at(s).p[1],before=angle(5*(m.at(s-d).p[1]-y)),after=angle(5*(y-m.at(s+d).p[1]))
     turns.push({a:s-d,b:s+d,s,before,after,delta:after-before})
    }
   }
  }
  grades.push({d,min,max,status:!min?'none':m.drop==null?'partial':'full'})
 }
 const rows=m.widths.map(({s,w,l,b})=>{
  const dy=(l[1]-b[1])*(m.reverse?1:-1),g=100*dy/w
  return {s,w,dy,g,deg:angle(g)}
 })
 return {m,raw,grades,rows,turns}
}
export function screen({m,raw,grades,rows,turns},t=defaults){
 const hits=[]
 function add(type,x,value){
  hits.push({...x,type,value,length:x.b-x.a,exit:x.b>=m.s-t.exit})
 }
 for(const {d,min,max} of grades){
  if(min){add('Уклон · минимум',min,min.g);add('Уклон · максимум',max,max.g)}
  else add('Нет данных',{a:0,b:m.s,reason:'Окно '+d+' м'},0)
 }
 // Only concatenate over measured intervals.
 function groups(data,test,emit){
  let group=[],prev
  function flush(){if(group.length)emit(group);group=[]}
  for(const x of data){
   if(prev&&prev.b<x.a)flush()
   if(test(x)){
    if(group.length&&x.a-group.at(-1).b>t.gap)flush()
    group.push(x)
   }
   prev=x
  }
  flush()
 }
 for(const [type,check] of [['Обратный',g=>g<0],['Пологий',g=>g>=0&&g<=t.flat]]){
  groups(raw,x=>check(x.g),xs=>{
   const a=xs[0].a,b=xs.at(-1).b
   if(b-a<t.min)return
   const values=raw.filter(x=>x.a>=a&&x.b<=b).map(x=>x.g)
   const low=Math.min(...values),high=Math.max(...values)
   add(type,{a,b,low,high,drop:m.at(a).p[1]-m.at(b).p[1]},low)
  })
 }
 for(const sign of [-1,1])groups(turns,x=>sign*x.delta>=t.turn&&sign*x.delta>0,xs=>{
  const peak=xs.reduce((a,b)=>Math.abs(a.delta)>Math.abs(b.delta)?a:b)
  add('Перелом',peak,peak.delta)
 })
 if(rows.length){
  const sections=rows.map((x,i)=>({...x,a:x.s,b:rows[i+1]?.s??x.s,i}))
  groups(sections,x=>Math.abs(x.g)>=t.cross,xs=>{
   const peak=xs.reduce((a,b)=>Math.abs(a.g)>Math.abs(b.g)?a:b)
   add('Поперечный',{...peak,a:xs[0].s,b:xs.at(-1).s},peak.g)
  })
  let j=0
  for(const x of sections){
   while(rows[j+1]?.s<=x.s-20)j++
   x.before=rows[j].w
   x.loss=100*(1-x.w/x.before)
  }
  groups(sections,x=>x.w<=t.width||x.loss>=t.loss,xs=>{
   const first=xs[0],last=xs.at(-1),small=xs.reduce((a,b)=>a.w<b.w?a:b)
   const after=rows.find(x=>x.s>=last.s+20)
   add('Сужение',{a:first.s,b:last.s,s:small.s,w:small.w,before:first.before,after:after?.w??null,
    loss:100*(1-small.w/first.before),peakLoss:Math.max(...xs.map(x=>x.loss))},small.w)
  })
 }else add('Нет данных',{a:0,b:m.s,reason:'Ширина и поперечный уклон'},0)
 add('Нет данных',{a:0,b:m.s,reason:'Пересечения · нет подтверждённых габаритов'},0)
 return {length:m.s,ski:m.at(m.s)?.h,difficulty:m.analysis?.routeDifficulty,reverse:m.reverse,
 coverage:{axis:m.drop==null?'partial':'full',width:rows.length,cross:rows.length,transition:turns.length,conflicts:null},
 minimum:rows.reduce((a,b)=>!a||a.w>b.w?b:a,null),grades,hits}
}
export function batch(curves,slopes){
 const map=new Map(),routes=[]
 for(const q of ['queue1','queue2'])for(const item of catalog(curves,slopes,q)){
  if(!map.has(item.curve))map.set(item.curve,prepare(profile(item)))
  routes.push({key:item.key,name:item.r.name,owner:item.owner,q,data:map.get(item.curve)})
 }
 return criteria=>{
  const cache=new Map()
  return {criteria,unique:map.size,routes:routes.map(({data,...id})=>{
   if(!cache.has(data))cache.set(data,screen(data,criteria))
   return {...id,...cache.get(data)}
  })}
 }
}
// Registered line segments only. No inference about solids.
export function crossing([a,b],[c,d],registered,connection=false){
 if(!registered)return 'unregistered'
 const det=(u,v,w,z)=>(v[0]-u[0])*(z[2]-w[2])-(v[2]-u[2])*(z[0]-w[0])
 const k=det(a,b,c,d)
 if(!k)return 'indeterminate'
 const t=det(a,c,c,d)/k,u=det(a,c,a,b)/k
 if(Math.min(t,u)<0||Math.max(t,u)>1)return 'apart'
 if(![a,b,c,d].every(p=>finite(p[1])))return 'plan only'
 const dz=a[1]+t*(b[1]-a[1])-c[1]-u*(d[1]-c[1])
 return dz?'separated':connection?'connection':'intersection'
}
