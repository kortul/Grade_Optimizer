import {stats,xy,sample} from './engine.mjs'
import {paint,scale} from './render.mjs'
import {chart,fit,fmt,read} from '../sections184/chart.mjs'
import {point,measure,at} from '../sections184/core.mjs'
import {download} from './export.mjs'
const $=id=>document.getElementById(id),num=id=>+$(id).value
const canvas=document.querySelector('canvas'),out=document.querySelector('output'),foot=document.querySelector('footer')
let directing=false,worker,g,s,high,low,cam,previous,pick,lines,selected,pins=[],profile,cursor,seq=0,cs=0,drag
function options(){
 const pos=Math.max(.1,num('pos')),neg=Math.max(.1,num('neg')),sym=$('sym').checked
 return {pos:sym?Math.max(pos,neg):pos,neg:sym?Math.max(pos,neg):neg,mode:$('mode').selectedIndex,zero:Math.max(0,num('zero')),alpha:num('alpha')/100,smooth:$('smooth').checked,alt:$('alt').checked}
}
function draw(){
 if(!g)return
 canvas.width=canvas.clientWidth;canvas.height=canvas.clientHeight
 const o=options()
 $('legend').innerHTML='<b>'+(['Δ, м','Рельеф','Проект','Δ+, м','Δ−, м','|Δ|, м','Зоны'][o.mode])+'</b>'+scale(o).stops.map(([c,t])=>'<div><i style="background:'+c+'"></i>'+t+'</div>').join('')
 pick=paint(canvas,g,cam,o,lines,[cursor||selected,...pins].filter(Boolean),profile)
}
function overview(){
 if(!g)return
 out.textContent='';cam={x:g.x+g.n*g.h/2,z:g.z+g.m*g.h/2,y:high?.a??0,zoom:1,tilt:true}
 draw()
}
const sign=d=>d==null?'—':(d>0?'+':'')+fmt(d)
function info(p){
 const state={ambiguous:'Неоднозначная геометрия',missingA:'Нет данных A',missingB:'Нет данных B',missingBoth:'Нет данных A и B'}
 out.textContent=g.sources.map(t=>t.design).join(' → ')+'  ·  TIN, м\nA '+fmt(p.a,3)+'　 B '+fmt(p.b,3)+'\n'+(state[p.state]||'Δ '+sign(p.d)+'　 |Δ| '+fmt(Math.abs(p.d)))+'\nX '+fmt(p.x)+'　 Z '+fmt(p.z)
}
function focus(p){
 if(!p||!g)return
 previous=cam;selected=p;cursor=null
 cam={...cam,x:p.x,z:p.z,y:p.b??p.a??cam.y,zoom:2.3}
 info(p);draw()
}
function summary(){
 if(!g)return
 s=stats(g,options().zero)
 $('summary').innerHTML='Разность отметок · выборка, м<strong>'+sign(low?.d)+' … '+sign(high?.d)+'</strong>Зона покрытия　<b>'+fmt(s.percent,1)+' %</b><br>'+s.valid.toLocaleString('ru')+' из '+s.total.toLocaleString('ru')+' м² в плане'
 $('hist').innerHTML='|Δ|, м　 /　 ниже　 /　 выше, м²'+s.bins.map(r=>'<div><span>'+r.from+(r.to?'–'+r.to:'+')+'</span><span>'+r.negative+'</span><span>'+r.positive+'</span></div><div style="justify-content:start"><i style="height:5px;background:#196599;width:'+100*r.negative/s.valid+'%"></i><i style="height:5px;background:#ec7629;width:'+100*r.positive/s.valid+'%"></i></div>').join('')+'Ноль '+s.area.zero+' м² · в полосе ±'+s.neutral+' м всего '+s.near+' м²<br>Среднее '+fmt(s.mean)+' м<br>Неоднозначно '+s.area.ambiguous+' м²'
}
function auto(){
 $('pos').value=Math.max(1,Math.ceil(high.d));$('neg').value=Math.max(1,Math.ceil(-low.d))
}
function isolines(){
 if(!g)return
 lines=null;seq++
 foot.textContent='Выберите точку · перетащите для сдвига'
 if(num('iso')>=0){
  foot.textContent='Проверка изолиний…'
  worker.postMessage({type:'lines',step:num('iso'),seq})
 }
 draw()
}
function close(){
 cs++;profile=null;cursor=null;$('profile').hidden=true;draw()
}
function load(change){
 directing=false;drag=null;worker?.terminate();g=null;selected=null;pins=[];previous=null;lines=null;out.textContent='';close()
 canvas.width=canvas.width
 for(const id of ['summary','legend','pins','hist'])$(id).innerHTML=''
 const id=num('pair')
 if(change){
  $('res').innerHTML=(id<3?[8,4,2]:[2,1,.5]).map(h=>'<option>'+h+'</option>').join('')
  $('res').selectedIndex=1
 }
 $('mode').options[3].text=id===5?'Выше · Δ > 0':'Толщина насыпи · Δ > 0'
 $('mode').options[4].text=id===5?'Ниже · Δ < 0':'Глубина выемки · Δ < 0'
 $('warning').textContent=(id<3?'Частичные сетки склонов. Исключено граней '+(id===1?225:57):'Исторические варианты H · вершина и террасы')+'. Охват по прямоугольнику B. Не объёмы работ. Цели проекта для откоса 35°, перепад до 6 м, грань до 10 м, полка 3 м. Разметка граней не подтверждена. Угол сечения не равен уклону трассы.'
 const w=worker=new Worker('./worker.mjs',{type:'module'})
 w.onerror=e=>foot.textContent=e.message
 w.onmessage=({data:r})=>{
  if(w!==worker)return
  if(r.error||r.progress){foot.textContent=r.error||r.progress;return}
  if(r.type==='load'){
   ;({g,high,low}=r)
   if(!high){g=null;foot.textContent='Нет совместного покрытия';return}
   $('peak').textContent=id===5?'Показать максимум Δ':'Показать максимальную толщину'
   if(!$('lock').checked)auto()
   summary();overview();isolines()
  }else if(r.type==='lines'&&r.seq===seq){
   lines=r.lines;foot.textContent='Изолинии Δ · тёмная линия 0 м · по сетке';draw()
  }else if(r.type==='section'&&r.seq===cs){
   profile=r.data;$('profile').hidden=false;show();draw()
  }else if(r.type==='manual'){
   if(r.p.a==null&&r.p.b==null){info(r.p);return}
   close();pins.push(r.p);list();focus(r.p)
  }else if(r.type==='pick'){
   close();selected=r.p;pins.push(selected);list();info(selected);draw()
  }
 }
 w.postMessage({type:'load',id,h:num('res')})
}
function list(){
 $('pins').replaceChildren()
 pins.forEach((p,i)=>{
  const b=document.createElement('button'),x=document.createElement('button')
  b.title='Показать на модели';b.textContent=(i+1)+' · Δ '+sign(p.d)+' м';x.textContent='×'
  b.onclick=()=>{close();focus(p)}
  x.onclick=()=>{pins.splice(i,1);list();draw()}
  $('pins').append(b,x)
 })
}
function slice(delta=0){
 if(!g)return
 selected??=high
 $('angle').value=(num('angle')+delta)%360
 worker.postMessage({type:'section',seq:++cs,p:selected,angle:num('angle'),L:Math.max(1,Math.min(5000,num('length')))})
}
function show(){
 if(!profile)return
 const d=profile,el=$('chart'),W=el.clientWidth,H=180,view=fit(d,W,H),marks=[]
 $('manual').textContent='Два щелчка по профилю для измерения · серый фон — пробелы'
 function render(s){
  const c=chart(d,W,H,view,[true,true],marks)
  el.innerHTML=c.svg.replace('</svg>','<path d="M'+c.X(s)+' 0v180" stroke="#163e5b" stroke-dasharray="4 3"/></svg>')
  $('read').textContent=read(d,s).replace('Рельеф',g.sources[0].design)
  return c
 }
 const c=render(d.a.L/2);d.follow=render
 function move(e,click){
  const s=Math.min(d.a.L,Math.max(0,c.station(e.clientX-el.getBoundingClientRect().left)))
  const a=at(d.a,s),b=at(d.b,s)
  cursor=sample(...point(d.line,s),a??NaN,b??NaN)
  if(click){
   const y=e.clientY-el.getBoundingClientRect().top
   const h=[a,b].filter(Number.isFinite).sort((l,r)=>Math.abs(c.Y(l)-y)-Math.abs(c.Y(r)-y))[0]
   if(h!=null){
    if(marks.length===2)marks.length=0
    marks.push([s,h])
    const m=marks.length===2&&measure(...marks)
    $('manual').textContent=m?'По горизонтали '+fmt(m.x)+' м · ΔH '+fmt(m.h)+' м · длина '+fmt(m.length)+' м · угол сечения '+fmt(m.angle)+'°':'Выберите вторую точку'
   }
  }
  render(s);info(cursor);draw()
 }
 el.onpointermove=e=>move(e,false);el.onclick=e=>move(e,true)
}
function locate(e){
 const r=canvas.getBoundingClientRect(),x=Math.floor(e.clientX-r.left),y=Math.floor(e.clientY-r.top)
 const i=pick.ids[y*canvas.width+x]
 if(i>=0)return sample(...xy(g,i),g.a[i],g.b[i])
}
canvas.onpointerdown=e=>{if(g){drag={x:e.clientX,y:e.clientY,cam};canvas.setPointerCapture(e.pointerId)}}
canvas.onpointermove=e=>{
 if(!g)return
 if(!drag){const p=locate(e);if(p){
   info(p)
   if(profile){
    const [[x,z],[X,Z]]=profile.line
    const station=((p.x-x)*(X-x)+(p.z-z)*(Z-z))/profile.a.L
    if(station>=0&&station<=profile.a.L)profile.follow(station)
   }
  }else out.textContent='Нет данных';return}
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y
 if(Math.hypot(dx,dy)>3){
  drag.moved=true;cam={...cam,x:drag.cam.x-dx/pick.k,z:drag.cam.z-dy/pick.k/pick.tilt};draw()
 }
}
canvas.onpointerup=e=>{
 if(g&&drag&&!drag.moved){
  const p=locate(e)
  if(p&&directing&&selected){
   $('angle').value=Math.atan2(p.z-selected.z,p.x-selected.x)*180/Math.PI
   directing=false;foot.textContent='Направление задано';slice()
  }else if(p)worker.postMessage({type:'pick',p:[p.x,p.z]})
 }
 drag=null
}
canvas.onpointercancel=()=>drag=null
function zoom(q){if(g){cam={...cam,zoom:Math.max(.3,Math.min(20,cam.zoom*q))};draw()}}
canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.8:1.25)}
$('plus').onclick=()=>zoom(1.4);$('minus').onclick=()=>zoom(.7)
$('home').onclick=overview;$('back').onclick=()=>{if(previous){cam=previous;draw()}}
$('tilt').onclick=()=>{if(g){cam={...cam,tilt:!cam.tilt};draw()}}
$('peak').onclick=()=>{close();focus(high)}
$('through').onclick=()=>{if(g){focus(high);slice()}}
$('slice').onclick=()=>slice();$('cross').onclick=()=>slice(90);$('reverse').onclick=()=>slice(180)
$('close').onclick=close
$('clear').onclick=()=>{pins=[];selected=null;out.textContent='';list();close()}
$('iso').onchange=isolines;$('pair').onchange=()=>load(true);$('res').onchange=()=>load(false)
for(const id of ['alpha','mode','neg','pos','smooth','alt','sym'])$(id).oninput=draw
$('zero').onchange=()=>{summary();draw()}
$('reset').onclick=()=>{
 if(!g)return
 for(const id of ['lock','smooth','alt','sym'])$(id).checked=false
 $('zero').value=.1;$('alpha').value=8;auto();summary();draw()
}
for(const f of ['PNG','SVG','JSON','Точки CSV','Площади CSV']){
 const b=document.createElement('button');b.textContent=f
 b.onclick=()=>{if(g)download(f,g,cam,options(),lines,pins,high,low,s,$('warning').textContent)}
 $('files').append(b)
}
$('direction').onclick=()=>{
 if(!selected){foot.textContent='Сначала выберите точку';return}
 directing=true;foot.textContent='Укажите направление на карте'
}
$('lowest').onclick=()=>{close();focus(low)}
$('manualPick').onclick=()=>{
 if(g&&$('coordX').value&&$('coordZ').value)worker.postMessage({type:'manual',p:[num('coordX'),num('coordZ')]})
}
new ResizeObserver(()=>requestAnimationFrame(()=>{draw();show()})).observe(canvas)
window.addEventListener('pagehide',()=>worker?.terminate())
window.addEventListener('pageshow',e=>{if(e.persisted)load(false)})
load(true)
