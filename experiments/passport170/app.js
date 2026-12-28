import {terrain} from "./terrain.js"
import {pick,catalog,profile,names,colors,clamp,fmt} from './model.js'

import {overview,scene,graph} from './view.js'
import {classifySlopeRouteDifficulty} from '../../slope-difficulty.v1.js'

const ui=Object.fromEntries([...document.querySelectorAll('[id]')].map(e=>[e.id,e]))
const flags=new URLSearchParams(location.search)
const archive=flags.has('archive')
const edge=!archive&&flags.has('edge')
const load=async path=>{
  const res=await fetch('../../clients/alpine-resort/'+path)
  if(!res.ok)throw Error('Источник недоступен')
  return res.json()
}
const row=(k,v)=>'<div class="row"><span>'+k+'</span><b>'+v+'</b></div>'
const memory=new Map()
let curves,records,list,item,m,project,fromPixel,frame
let state,hover=null,previous=null
function metrics(){
  const a=m.analysis,w=m.widths.map(n=>n.w)
  ui.warning.textContent=[
    archive?'Архивная ось A1 · Вне текущей публикации.'+(flags.has('gap')?' Тест пропуска отметок.':''):'',
    edge?'Контроль левой границы · Все расстояния и класс относятся к кромке, не к оси трассы.':'',
    !a?'Разрыв высот · Покрытие '+fmt(100*m.covered/m.s)+' %. Итоговый класс недоступен.':'',
    !w.length?'Нет подтверждённой пары границ по всей длине. Ширина скрыта.':''
  ].filter(Boolean).join(' ')
  ui.panel.querySelector('h3').textContent=(edge?'КОНТРОЛЬ КРОМКИ':'ПАСПОРТ ТРАССЫ')+(item.owner==='shared'?' · ОБЩАЯ':'')
  ui.metrics.innerHTML='<h1><span></span> '+(a?'<em style="background:'+colors[a.routeDifficulty]+'">'+names[a.routeDifficulty]+'</em>':'')+'</h1>'+
    row('В плане',fmt(m.s)+' м')+row('По линии 3D',fmt(a?.totalLengthMeters)+' м')+
    row('Перепад',fmt(m.drop)+' м')+row('Старт',fmt(m.nodes[0].p[1])+' м')+
    row('Финиш',fmt(m.nodes.at(-1).p[1])+' м')+row('Средний уклон',fmt(a?.averageSlopeAngleDegrees)+'°')+
    row('Макс. уклон',a?fmt(Math.max(...a.sections.map(s=>s.angleDegrees)))+'°':'—')+
    (w.length?row('Ширина мин.',fmt(Math.min(...w))+' м')+
      row('Ширина ср.',fmt(w.reduce((a,b)=>a+b)/w.length)+' м')+row('Ширина макс.',fmt(Math.max(...w))+' м'):'')
  ui.metrics.querySelector('span').textContent=item.curve.name
  ui.source.textContent='Расчёт в браузере · '+(edge?'левая граница':'ось')+
    ' · '+item.curve.id+' · '+(item.owner==='shared'?'общая':ui.queue.selectedOptions[0].text)+
    '. '+(archive?'assets/bak/slope1.curves.json. ':edge?'':'slope-curves.json. ')+'Высоты Y местные, без привязки к уровню моря. Покрытие по плану '+fmt(m.covered/m.s*100)+
    ' %. Уклоны по 20 м в 3D от начала исходной линии, включая остаток. Среднее по процентам с весом по длине. Окна вперёд по плану показывают перепад со знаком и не меняют класс. '+
    (w.length?'Ширина в плане между парными точками slope-optimization.json, '+w.length+' сечений, среднее по станциям. ':'')+
    'Площадь катания не подтверждена.'
  ui.difficulty.hidden=!a
  if(a){
    const bars=Object.entries(a.difficultyShares)
    ui.shares.innerHTML='<div class="bar">'+bars.map(([k,v])=>'<i style="width:'+v+'%;background:'+colors[k]+'"></i>').join('')+'</div>'+
      bars.map(([k,v])=>row(names[k],fmt(v)+' %')).join('')+
      '<p>По длине 3D · '+names[classifySlopeRouteDifficulty(a.difficultyShares)]+
      '. Переход при сумме более сложных участков свыше 20 %. По среднему уклону минимум — '+names[a.averageDifficulty]+
      '. Итог — '+names[a.routeDifficulty]+'.</p>'
  }
  ui.width.disabled=!w.length
}
function draw(){
  frame=null
  if(!m)return
  const x=hover??state.x
  const nearest=m.widths.reduce((a,b)=>!a||Math.abs(b.s-x)<Math.abs(a.s-x)?b:a,null)
  const s=state.width?nearest.s:x,n=m.at(s)
  ui.back.disabled=!previous
  ui.heading.textContent=state.width?'Ширина, м':edge?'Профиль кромки':'Профиль трассы'
  ui.width.classList.toggle('active',state.width)
  ui.scale.textContent='По горизонтали, м · '+(state.width?'Ширина в плане, м':'Местные отметки, м')
  const fields=['В плане '+fmt(s)+' м']
  if(n){
    fields.push('Высота '+fmt(n.p[1])+' м')
    if(n.section)fields.push('По 3D '+fmt(n.h)+' м','Уклон '+fmt(n.section.angleDegrees)+'°')
    if(state.width)fields.push('Сечение № '+(nearest.i+1)+' · '+fmt(nearest.w)+' м')
    else fields.push(...[20,50,100].map(d=>d+' м → '+fmt(m.sustained(s,d))+'°'))
  }else fields.push('Нет отметки')
  ui.reading.replaceChildren(...fields.map(f=>{const el=document.createElement('span');el.textContent=f;return el}))
  project=scene(ui.scene,m,list,item,state.camera,n,state.width?nearest:null)
  fromPixel=graph(ui.chart,m,state.left,state.span,s,state.width)
}
function request(){frame??=requestAnimationFrame(draw)}
const assets=new Map()
async function context(model){
  ui.status.textContent='Загрузка рельефа…'
  const ids=ui.queue.value==='queue1'?['slopes_stage1']:['slopes_stage1','stage_2']
  try{
    model.models=await Promise.all(ids.map(id=>{
      if(!assets.has(id))assets.set(id,terrain(id))
      return assets.get(id)
    }))
    if(m===model){ui.status.textContent='';request()}
  }catch{
    if(m===model)ui.status.textContent='Рельеф недоступен ·'
  }
}
function select(){
  item=list.find(i=>i.key===ui.route.value)
  hover=previous=null
  ui.panel.scrollTop=0
  try{
    if(!item)throw Error('Нет трасс')
    m=profile(item)
    state=memory.get(item.key)||{x:m.s*.44,span:m.s,left:0,width:false,camera:overview(m)}
    memory.set(item.key,state)
    metrics();draw();if(!archive)context(m)
  }catch(e){
    m=null
    ui.warning.textContent=e.message
    ui.metrics.textContent=ui.reading.textContent=''
    ui.difficulty.hidden=ui.method.hidden=true
    for(const canvas of [ui.scene,ui.chart])canvas.width=1
  }
  ui.method.hidden=!m
  for(const el of document.querySelectorAll("nav button,.tools button:not(#back)"))if(el!==ui.width)el.disabled=!m
}
function populate(){
  list=catalog(curves,records,ui.queue.value,edge)
  ui.route.replaceChildren(...list.map(i=>new Option(i.curve.name,i.key)))
  ui.route.value=list.find(i=>i.curve.id==='h1')?.key||list[0]?.key
  select()
}
function place(x,focus=false){
  if(!m||x==null)return
  hover=null
  state.x=clamp(x,0,m.s)
  if(state.x<state.left||state.x>state.left+state.span)
    state.left=clamp(state.x-state.span/2,0,m.s-state.span)
  if(focus){
    const n=m.at(state.width?m.widths.reduce((a,b)=>Math.abs(a.s-state.x)<Math.abs(b.s-state.x)?a:b).s:state.x)
    if(n){
      previous??={...state.camera}
      state.camera={...state.camera,zoom:3,center:n.p}
    }
  }
  request()
}
function zoom(factor,x=state.x){
  const span=clamp(state.span*factor,m.s/64,m.s)
  state.left=clamp(x-(x-state.left)*span/state.span,0,m.s-span)
  state.span=span
  request()
}
ui.queue.onchange=populate
ui.route.onchange=select
ui.toggle.onclick=()=>{ui.panel.hidden=!ui.panel.hidden}
ui.reset.onclick=()=>{state.camera=overview(m);previous=null;request()}
ui.back.onclick=()=>{state.camera=previous;previous=null;request()}
ui.width.onclick=()=>{state.width=!state.width;request()}
ui.plus.onclick=()=>zoom(.5)
ui.minus.onclick=()=>zoom(2)
ui.all.onclick=()=>zoom(64)
ui.chart.onwheel=e=>{if(!m)return;e.preventDefault();zoom(e.deltaY>0?1.3:.75,fromPixel(e.offsetX))}
ui.chart.onkeydown=e=>{
  if(!m)return
  if(e.key==='Enter')place(state.x,true)
  if(['ArrowLeft','ArrowRight'].includes(e.key))place(state.x+(e.key==='ArrowLeft'?-1:1)*state.span/100)
}
for(const el of [ui.chart,ui.scene]){
  const plot=el===ui.chart
  let drag
  el.onpointerdown=e=>{
    if(!m)return
    if(e.isTrusted)el.setPointerCapture(e.pointerId)
    drag={x:e.offsetX,y:e.offsetY,left:state.left,...state.camera}
  }
  el.onpointermove=e=>{
    if(!m)return
    if(!drag){
      if(plot){hover=clamp(fromPixel(e.offsetX),0,m.s);request()}
      return
    }
    const dx=e.offsetX-drag.x,dy=e.offsetY-drag.y
    if(Math.hypot(dx,dy)>4)drag.moved=true
    if(!drag.moved)return
    hover=null
    if(plot)state.left=clamp(drag.left-dx*state.span/(el.clientWidth-72),0,m.s-state.span)
    else Object.assign(state.camera,{yaw:drag.yaw+dx*.008,pitch:clamp(drag.pitch+dy*.007,.1,1.56)})
    request()
  }
  el.onpointerup=e=>{
    if(drag&&!drag.moved)place(plot?fromPixel(e.offsetX):pick(m.nodes,project,e.offsetX,e.offsetY),plot)
    drag=null
  }
  el.onpointercancel=()=>{drag=null;hover=null;request()}
  el.onpointerleave=()=>{hover=null;request()}
  new ResizeObserver(request).observe(el)
}
document.querySelectorAll("nav button,.tools button").forEach(el=>el.disabled=true)
try{
  if(archive){
    const data=await (await fetch('../../assets/bak/slope1.curves.json')).json()
    const points=data.centre.map((p,i)=>flags.has('gap')&&i>95&&i<111?[p[0],null,p[2]]:p)
    curves=[{id:'archive/slope1',name:'A1',points,queue:'queue1'}]
    records=[]
    ui.queue.hidden=true
  }else{
    const [lines,bounds]=await Promise.all([edge?null:load('data/slope-curves.json'),load('slope-optimization.json').catch(()=>null)])
    if(!edge&&(lines?.units!=='meters'||lines.coordinateSystem!=='project-world'))throw Error('Неверные единицы или система координат')
    records=bounds?.units==='meters'&&bounds.coordinateFrame==='project-world'?bounds.slopes:[]
    curves=lines?.curves||[]
  }
  populate()
}catch(error){
  ui.warning.textContent='Данные недоступны. Проверьте единицы, публикацию и запуск через HTTP.'
  if(!edge){
    const link=document.createElement('a')
    link.href='?edge'
    link.textContent='Проверить кромки отдельно'
    ui.warning.append(' ',link)
  }
}
