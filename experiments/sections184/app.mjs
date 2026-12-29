import {len,point,at,measure,method,reopen} from './core.mjs'
import {terrain} from './view.mjs'
import {fit,chart,summary,warning,read,sheet,csv,fmt} from './chart.mjs'
const $=id=>document.getElementById(id),button=(id,f)=>$(id).onclick=f
const map=$('overlay'),profile=$('profile'),model=terrain(document.querySelector('canvas'))
const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
const status=s=>$('status').textContent=s,dialog=document.querySelector('dialog')
const key=location.search==='?review'?'svetloe.sections184.review':'svetloe.sections184.v1'
let id,scene,pose,prior,entry,line=[],data,graph,view,station,marks=[],drawing=false,measuring=false
let seq=0,pending=false,queued=false,restore,record,drag,frame
const sources=()=>id?[scene.natural,scene.meta]:[scene.natural]
const visible=()=>[$('ground').checked,$('design').checked]
function camera(){
  const [x,z,X,Z]=scene.bounds
  return {x:(x+X)/2,z:(z+Z)/2,y:100,span:Math.max(X-x,(Z-z)*map.clientWidth/map.clientHeight*.78)*1.2,tilt:.74}
}
function paint(){
  if(!scene)return
  $('plan').textContent=pose.tilt?'Вид сверху':'Вид под углом'
  model.render(pose,[visible()[0]?scene.base:null,id&&visible()[1]?scene.v:null])
  overlay()
}
function show(){
  if(line.length!==2)return
  prior={...pose}
  const [x,z]=point(line,len(line)/2)
  pose={...pose,x,z,y:at(data?.b||data?.a||{parts:[],walls:[]},len(line)/2)??100,
    span:Math.max(30,len(line)*1.27,Math.abs(line[1][1]-line[0][1])*map.clientWidth/map.clientHeight*1.4)}
  paint()
}
function reset(){
  handles=[];edges=[];restore=null;pan=drag=null
  if(scene){seq++;pending=queued=false}
  $('ranges').hidden=true;$('ranges').open=false
  line=[];data=graph=view=record=station=null;marks=[];drawing=measuring=false
  $('measure').classList.remove('on')
  for(const n of ['profile','numbers','warning','readout','overlay'])$(n).textContent=''
  status('Выберите «Новый разрез» или откройте сохранённый')
}
function load(i,saved){
  reset();scene=null;id=i;restore=saved;pending=queued=false
  $('source').selectedIndex=i
  status('Проверка редакции и построение индекса…')
  worker.postMessage({id,init:true,seq:++seq})
}
function example(){
  if(!scene)return
  const [x,z,X,Z]=scene.bounds
  const mid=scene.centres?.[scene.meta.design+'_Horizontal_Terraces'][1]??(z+Z)/2
  reset();line=[[x,mid],[X,mid]]
  $('name').value=['Рельеф','Склоны · 1','Склоны · 2','H · террасы 1','H · террасы 2'][id]
  request();show()
}
function request(){
  if(!scene||line.length!==2)return
  if(len(line)<.01){seq++;pending=queued=false}
  marks=[];view=data=graph=null
  $('ranges').hidden=true
  profile.textContent=''
  for(const n of ['numbers','warning','readout'])$(n).textContent=''
  if(len(line)<.01){status('Увеличьте длину разреза');return}
  if(pending){queued=true;return}
  pending=true
  worker.postMessage({seq:++seq,id,line})
}
worker.onmessage=({data:m})=>{
  if(m.seq!==seq)return
  pending=false
  if(m.error){status(m.error);return}
  if(m.meta){
    scene=m;pose=camera();entry={...pose};prior=null
    $('layer').textContent=id?scene.meta.label:'Второй слой отсутствует'
    $('design').disabled=!id
    $('ground').checked=$('design').checked=true
    if(restore){
      const state=reopen(restore,sources())
      if(state==='blocked'||(state==='stale'&&!confirm('Редакция изменилась. Пересчитать как новую копию?'))){
        restore=null;paint();status('Запись не открыта');return
      }
      if(state==='current')record=restore
      $('name').value=restore.name;line=restore.line;pose=restore.pose
      ;[$('ground').checked,$('design').checked]=restore.layers
      request();paint()
    }else example()
    return
  }
  if(queued){queued=false;request();return}
  if(line.length!==2||len(line)<.01)return
  data={...m,line:line.map(p=>p.slice()),method}
  view=restore?.view;restore=null
  station=m.a.L/2
  status('Перетащите А или Б · щелчок по профилю приближает точку')
  redraw();overlay()
}
worker.onerror=()=>status('Не удалось загрузить модуль расчёта')
function redraw(){
  if(!data||$('panel').hidden)return
  const W=profile.clientWidth,H=profile.clientHeight
  view=view??fit(data,W,H)
  graph=chart(data,W,H,view,visible(),marks)
  profile.innerHTML=graph.svg
  $('numbers').textContent=summary(data)
  $('ranges').hidden=!data.b
  $('intervals').textContent=data.r.intervals.map(q=>fmt(q.start)+'–'+fmt(q.end)+' м · +'+fmt(q.positive)+' / '+fmt(q.negative)+' м²').join('　|　')||'Нет данных'
  if(data.r.gaps.length)$('intervals').textContent+='　Нет данных · '+data.r.gaps.map(([a,b])=>fmt(a)+'–'+fmt(b)+' м').join(', ')
  $('warning').textContent=measuring?'По сечению · косой разрез завышает ширину и не даёт истинный уклон. Проверка устойчивости не выполняется.':warning(data)
  cursor(station)
}
function cursor(s){
  if(!data||!graph)return
  station=Math.min(data.a.L,Math.max(0,s))
  $('cursor').setAttribute('d','M'+graph.X(station)+' 15V'+(profile.clientHeight-24))
  let message=read(data,station)
  if(marks.length===2){
    const q=measure(...marks)
    message='Ширина '+fmt(q.x)+' м　 ΔY '+fmt(q.h)+' м　 Диагональ '+fmt(q.length)+' м　 Угол в сечении '+fmt(q.angle)+'°　 '+message
  }
  $('readout').textContent=message;overlay()
}
function pos(s){
  const [x,z]=point(line,s)
  const h=(visible()[1]&&data.b?at(data.b,s):null)??(visible()[0]?at(data.a,s):null)
  return h===null?null:model.project(x,h,z)
}
let handles=[],edges=[]
function overlay(preview){
  if(!scene)return
  handles=[];edges=[]
  let html=''
  if(data){
    for(const [i,p] of [data.a,data.b].entries()){
      if(!p||!visible()[i])continue
      let d=''
      for(const [s,S,y,Y] of p.parts){
        const [x,z]=point(line,s),[X,Z]=point(line,S)
        const a=model.project(x,y,z),b=model.project(X,Y,Z)
        edges.push([a,b,s,S])
        d+='M'+a.slice(0,2)+'L'+b.slice(0,2)
      }
      html+='<path d="'+d+'" fill="none" stroke="'+(i?'#f9d477':'white')+'" stroke-width="3"/>'
    }
    const p=pos(station)
    if(p)html+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="6" stroke="white" stroke-width="2" fill="#c8492a"/>'
  }
  for(let i=0;i<line.length;i++){
    const [x,z]=line[i]
    handles.push((data&&pos(i*data.a.L))||model.project(x,pose.y,z))
  }
  const ends=preview?[...handles,preview]:handles
  if(ends.length===2)html='<path d="M'+ends[0].slice(0,2)+'L'+ends[1].slice(0,2)+'" stroke="#163446" stroke-width="2" stroke-dasharray="5 4"/>'+html
  handles.forEach(([x,y],i)=>html+='<g transform="translate('+x+','+y+')"><circle r="13" fill="#173646" stroke="white" stroke-width="2"/><text y="5" text-anchor="middle" fill="white">'+(i?'Б':'А')+'</text></g>')
  map.innerHTML=html
}
function nearest(x,y){
  let best=13,s
  for(const [[a,b],[c,d],l,r] of edges){
    const u=c-a,v=d-b,t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v||1)))
    const dist=Math.hypot(x-a-u*t,y-b-v*t)
    if(dist<best){best=dist;s=l+t*(r-l)}
  }
  if(s!==undefined)cursor(s)
}
const coords=(e,el)=>[e.clientX-el.getBoundingClientRect().left,e.clientY-el.getBoundingClientRect().top]
map.onpointerdown=e=>{
  if(!scene||!e.isPrimary||e.button!==0){drag=null;return}
  const [x,y]=coords(e,map)
  map.setPointerCapture(e.pointerId)
  drag={x,y,pose:{...pose},handle:line.length===2?handles.findIndex(([u,v])=>Math.hypot(x-u,y-v)<19):-1}
}
map.onpointermove=e=>{
  if(!scene)return
  const [x,y]=coords(e,map)
  if(!drag){
    if(drawing&&line.length)overlay([x,y])
    else nearest(x,y)
    return
  }
  const dx=x-drag.x,dy=y-drag.y
  if(Math.hypot(dx,dy)>5)drag.moved=true
  if(!drag.moved)return
  if(drag.handle>=0){
    const p=model.pick(x,y)
    if(p){line[drag.handle]=p;request();overlay()}
  }else{
    pose.x=drag.pose.x-dx*model.metres()
    pose.z=drag.pose.z-dy*model.metres()/Math.cos(pose.tilt)
    cancelAnimationFrame(frame);frame=requestAnimationFrame(paint)
  }
}
map.onpointercancel=()=>drag=null
map.onpointerup=e=>{
  const d=drag;drag=null
  if(!d||d.moved||e.button!==0)return
  const [x,y]=coords(e,map)
  if(!drawing)return nearest(x,y)
  const p=model.pick(x,y)
  if(!p)return status('Выберите точку на поверхности')
  if(line.length&&len([line[0],p])<.01)return status('Выберите другую конечную точку')
  line.push(p);overlay()
  if(line.length===1)return status('Конечная точка · Б')
  drawing=false;request()
}
map.onwheel=e=>{
  e.preventDefault()
  if(!scene)return
  pose.span=Math.max(8,Math.min(18000,pose.span*Math.exp(Math.sign(e.deltaY)*.14)));paint()
}
let pan
profile.onpointerdown=e=>{
  if(!graph)return
  profile.setPointerCapture(e.pointerId);pan={p:coords(e,profile),view:{...view}}
}
profile.onpointermove=e=>{
  if(!graph)return
  const [x,y]=coords(e,profile)
  if(pan){
    const dx=x-pan.p[0],dy=y-pan.p[1]
    if(Math.hypot(dx,dy)>4)pan.moved=true
    if(pan.moved){view.x=pan.view.x-dx/view.k;view.y=pan.view.y+dy/view.v;redraw()}
  }
  cursor(graph.station(x))
}
profile.onpointercancel=()=>pan=null
profile.onpointerup=e=>{
  const p=pan;pan=null
  if(!graph||!p||p.moved)return
  const [px,py]=coords(e,profile)
  cursor(graph.station(px))
  const heights=[data.a,data.b].map((a,i)=>a&&visible()[i]?at(a,station):null).filter(Number.isFinite)
  const h=heights.sort((a,b)=>Math.abs(graph.Y(a)-py)-Math.abs(graph.Y(b)-py))[0]
  if(h===undefined)return status('Нет данных в этой точке')
  if(measuring){
    if(marks.length===2)marks=[]
    marks.push([station,h]);redraw();return
  }
  const [x,z]=point(line,station)
  prior={...pose};pose={...pose,x,z,y:h,span:Math.min(180,pose.span*.65)}
  paint();status('Точка в фокусе · «Назад» вернёт камеру')
}
for(const [key,axis,f] of [['wider','k',1.4],['narrow','k',1/1.4],['higher','v',1.4],['lower','v',1/1.4]])
  button(key,()=>{if(view){view[axis]=Math.min(5000,Math.max(.005,view[axis]*f));redraw()}})
button('equal',()=>{if(view){view.v=view.k;redraw()}})
button('fit',()=>{view=null;redraw()})
button('plan',()=>{if(scene){pose.tilt=pose.tilt?0:.74;$('plan').textContent=pose.tilt?'Вид сверху':'Вид под углом';paint()}})
button('back',()=>{if(scene){pose=prior||camera();prior=null;paint()}})
button('show',show)
button('reverse',()=>{if(line.length===2){line.reverse();request();overlay()}})
button('clear',reset)
button('exit',()=>{reset();pose={...entry};paint();$('panel').hidden=true;$('fold').textContent='Развернуть';window.dispatchEvent(new Event('section184exit'))})
button('fold',()=>{$('panel').hidden=!$('panel').hidden;$('fold').textContent=$('panel').hidden?'Развернуть':'Свернуть';redraw()})
button('draw',()=>{
  if(!scene)return
  entry={...pose};reset();drawing=true
  if($('panel').hidden)$('fold').click()
  $('name').value='Новый разрез';status('Начальная точка · А')
})
button('example',example)
button('measure',()=>{measuring=!measuring;marks=[];$('measure').classList.toggle('on',measuring);status(measuring?'Выберите две точки профиля':'Осмотр профиля');redraw()})
$('source').onchange=()=>load($('source').selectedIndex)
for(const k of ['ground','design'])$(k).onchange=()=>{
  if(!visible()[0]&&(!id||!visible()[1]))$('ground').checked=true
  paint();redraw()
}
const title=()=>$('name').value.trim()||'Разрез'
function records(){return JSON.parse(localStorage.getItem(key)||'[]')}
button('save',()=>{
  if(!data)return status('Сначала выберите две точки')
  const date=new Date().toISOString()
  try{
    const rows=records()
    record={id:record?.id||crypto.getRandomValues(new Uint32Array(4)).join('-'),created:record?.created||date,modified:date,name:title(),source:id,sources:sources(),method,line:line.map(p=>p.slice()),view,pose,layers:visible(),result:data.r}
    localStorage.setItem(key,JSON.stringify([record,...rows.filter(r=>r.id!==record.id)]))
    status('Сохранено на этом устройстве · '+title())
  }catch{status('Хранилище недоступно или заполнено')}
})
button('saved',()=>{
  try{
    const list=$('list'),rows=records()
    list.textContent=rows.length?'':'Здесь появятся сохранённые разрезы'
    for(const row of rows){
      const el=document.createElement('div')
      const stale=scene&&id===row.source&&reopen(row,sources())!=='current'
      el.textContent=row.name+' · '+row.sources[row.sources.length-1].label+(stale?' · Устаревшая редакция ':' ')
      for(const [label,fn] of [[stale?'Пересчитать':'Открыть',()=>{dialog.close();load(row.source,row)}],['Удалить',()=>{
        localStorage.setItem(key,JSON.stringify(records().filter(r=>r.id!==row.id)))
        if(record?.id===row.id)record=null
        el.remove()
      }]]){
        const b=document.createElement('button');b.textContent=label;b.onclick=fn;el.append(b)
      }
      list.append(el)
    }
    dialog.showModal()
  }catch{status('Не удалось прочитать хранилище')}
})
function download(blob,ext){
  const link=document.createElement('a')
  link.download='section.'+ext;link.href=URL.createObjectURL(blob);link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
for(const type of ['csv','svg','png','print'])button(type,async()=>{
  if(!data)return
  if(type==='csv')return download(new Blob([csv(data,title())],{type:'text/csv'}),type)
  const svg=sheet(data,title()),blob=new Blob([svg],{type:'image/svg+xml'})
  if(type==='svg')return download(blob,type)
  if(type==='print'){
    const page=window.open()
    if(!page)return status('Разрешите открытие окна для печати')
    page.document.write('<!doctype html><meta charset="utf-8"><title>Светлое · Разрез</title><style>@page{size:A4 landscape;margin:8mm}body{margin:0}body>svg{width:100%;height:auto}</style>'+svg)
    page.document.close();page.print();return
  }
  const image=new Image(),c=document.createElement('canvas')
  image.src=URL.createObjectURL(blob);await image.decode()
  c.width=2800;c.height=1980;c.getContext('2d').drawImage(image,0,0,c.width,c.height)
  URL.revokeObjectURL(image.src);c.toBlob(b=>download(b,type))
})
let resizeFrame
function resize(){
  cancelAnimationFrame(resizeFrame)
  resizeFrame=requestAnimationFrame(()=>{paint();view=null;redraw()})
}
window.addEventListener("resize",resize)
let lastWidth=0
new ResizeObserver(()=>{
  if(lastWidth!==profile.clientWidth){lastWidth=profile.clientWidth;resize()}
  else requestAnimationFrame(paint)
}).observe(map)
window.addEventListener('pagehide',e=>{if(!e.persisted)worker.terminate()})
load(3)
