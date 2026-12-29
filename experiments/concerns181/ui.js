import {profile,pick,fmt} from '../passport170/model.js'
import {overview,scene,graph} from '../passport170/view.js'
import {defaults} from './screen.js'
const $=s=>document.querySelector(s), map=$('#map'),chart=$('#chart'),form=$('form'),worker=new Worker('worker.js',{type:'module'})
for(const canvas of [map,chart]){const ctx=canvas.getContext("2d");ctx.roundRect??=ctx.rect}
const fields=['Пологий ≤ %','Длина ≥ м','Разрыв ≤ м','Поперечный ≥ |%|','Ширина ≤ м','Потеря ≥ %','Перелом ≥ °','Финиш, м']
form.innerHTML=Object.entries(defaults).map(([k,v],i)=>'<label>'+fields[i]+'<input required type="number" step="any" min="0" name="'+k+'" value="'+v+'"></label>').join('')+'<button>Применить</button><button type="reset">Сбросить</button>'
let routes=[],t,current,item,m,camera,project,station,history=[],visible=[]
function apply(criteria){$('#stats').textContent='Пересчёт…';worker.postMessage(criteria)}
form.onsubmit=e=>{e.preventDefault();apply(Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,+v])))}
form.onreset=()=>apply(defaults)
worker.onerror=()=>$('#stats').textContent='Ошибка чтения модели · проверьте файлы публикации'
const label=r=>r.name+' · '+r.q.at(-1)+' оч.'+(r.owner==='shared'?' · общая':'')
function options(id,first,values){
 const el=$(id),old=el.value
 el.replaceChildren(new Option(first,''),...values.map(([k,v])=>new Option(v,k)))
 el.value=old; if(el.selectedIndex<0)el.selectedIndex=0
}
worker.onmessage=({data})=>{
 if(data.curve){
  if(current?.r.key!==data.key)return
  item=data;m=profile(item);focus();return
 }
 routes=data.routes;t=data.criteria;history=[]
 $('#stats').textContent=data.unique+' уникальных трасс　 /　 I · 22　 /　 II · 27 своих + 17 общих　 /　 Сечения · '+new Set(routes.filter(r=>r.minimum).map(r=>JSON.parse(r.key)[3])).size+' трасс'
 options('#kind','Все категории',[...new Set(routes.flatMap(r=>r.hits.map(h=>h.type)))].map(x=>[x,x]))
 filter()
}
const number=h=>fmt(h.value,2)+(h.type==='Сужение'?' м':h.type==='Перелом'?'°':' %')
const interval=h=>fmt(h.a)+'–'+fmt(h.b)+' м'
function filter(select=true){
 const rs=routes.filter(r=>!$('#queue').value||r.q===$('#queue').value)
 options('#route','Все трассы',rs.map(r=>[r.key,label(r)]))
 visible=rs.flatMap(r=>r.hits.map(h=>({r,h}))).filter(({r,h})=>
 (!$('#route').value||r.key===$('#route').value)&&(!$('#kind').value||h.type===$('#kind').value)&&
 (!$('#status').selectedIndex||$('#status').selectedIndex===(h.reason?2:1)))
 visible.sort(({h:a},{h:b})=>$('#sort').selectedIndex?Math.abs(b.value)-Math.abs(a.value):a.a-b.a)
 $('#count').textContent='Участки и проверки · '+visible.length
 $('nav').replaceChildren(...visible.map(x=>{
  const {h,r}=x,b=document.createElement('button')
  b.innerHTML='<b>'+label(r)+' · '+h.type+'</b><br><small>'+(h.reason||interval(h)+'　'+number(h))+'</small>'
  b.onclick=()=>choose(x);x.button=b;return b
 }))
 if(select&&visible.length)choose(visible.find(x=>!x.h.reason)||visible[0])
 if(!visible.length){$('article').hidden=true;current=null}
}
$('#filters').onchange=()=>filter()
function choose(x,restore){
 if(current&&!restore&&camera&&item?.key===current.r.key)history.push({x:current,camera,filters:[...document.querySelectorAll('select')].map(e=>e.value)})
 current=x; $('article').hidden=false
 for(const y of visible)y.button.classList.toggle('active',y.h===x.h&&y.r===x.r)
 camera=restore
 if(item?.key===x.r.key)focus()
 else {$('#title').textContent='Открываем '+label(x.r); worker.postMessage({q:x.r.q,key:x.r.key})}
}
function focus(){
 const {r,h}=current
 const x=h.s??(h.a+h.b)/2
 camera??=h.reason?overview(m):{...overview(m),zoom:Math.max(1,Math.min(10,m.s/(h.length+140))),center:m.at(x)?.p}
 $('#title').textContent=label(r)+'　 /　 '+h.type
 const why=h.reason?'Недостаточно данных · '+h.reason:
 h.d?'Экстремум на '+h.d+' м · '+fmt(h.deg,2)+'° · падение '+fmt(h.drop,2)+' м':
 h.type==='Перелом'?(h.delta>0?'Выпуклый':'Вогнутый')+' · '+fmt(h.before)+'° → '+fmt(h.after)+'° · 2 × 20 м · порог '+t.turn+'°':
 h.type==='Поперечный'?'Между краями · '+(h.g>0?'вправо':h.g<0?'влево':'горизонтально')+' · '+fmt(h.dy,2)+' м / '+fmt(h.w)+' м · '+fmt(h.deg)+'° · порог '+t.cross+' %':
 h.type==='Сужение'?'До / минимум / после · '+[h.before,h.w,h.after].map(x=>fmt(x)).join(' / ')+' м · потеря '+fmt(h.loss)+' % · ≤ '+t.width+' м или ≥ '+t.loss+' % за ~20 м':
 (h.type==='Обратный'?'< 0':'0…'+t.flat)+' % · от '+t.min+' м · разрыв до '+t.gap+' м · диапазон '+fmt(h.low)+'…'+fmt(h.high)+' % · падение '+fmt(h.drop)+' м'
 $('#info').innerHTML=h.reason?why:'<b>'+interval(h)+'　'+number(h)+'</b> · длина '+fmt(h.length)+' м'+(h.exit?' · зона финиша':'')+'<br>'+why+'<details><summary>Основание проверки</summary>Измерено по оси или парным краям. Назначение участка, местный рельеф и габариты требуют проверки. Положительный уклон направлен вниз по ходу или вправо.</details>'
 $('#foot').textContent='Ось '+fmt(m.s)+' м · путь '+fmt(r.ski)+' м · '+m.widths.length+' пар · модель e10ce07 · минимум ширины '+fmt(r.minimum?.w)+' м'
 draw()
}
function draw(){
 if(!map.clientWidth||!current||item?.key!==current.r.key||!camera)return
 const {h}=current,x=h.s??(h.a+h.b)/2
 project=scene(map,m,[],item,camera,h.reason?null:m.at(x),h.w?m.widths.find(v=>v.s===x):null)
 station=graph(chart,m,0,m.s,h.reason?-1:x,false)
 if(h.reason)return
 const ctx=map.getContext('2d')
 ctx.beginPath()
 ctx.moveTo(...project(m.at(h.a).p))
 for(const n of m.nodes)if(n.s>h.a&&n.s<h.b)ctx.lineTo(...project(n.p))
 ctx.lineTo(...project(m.at(h.b).p));ctx.strokeStyle='#ffae2299';ctx.lineWidth=9;ctx.stroke()
 const c=chart.getContext('2d'),k=(chart.clientWidth-72)/m.s
 c.fillStyle='#ffae2255';c.fillRect(48+h.a*k,17,Math.max(3,k*h.length),chart.clientHeight-43)
}
function locate(s){
 if(s==null)return
 const dist=x=>Math.max(0,x.h.a-s,s-x.h.b)
 const x=visible.filter(x=>x.r===current.r&&!x.h.reason).sort((a,b)=>dist(a)-dist(b)||Math.abs(a.h.a+a.h.b-2*s)-Math.abs(b.h.a+b.h.b-2*s))[0]
 if(x){choose(x);x.button.scrollIntoView({block:'nearest'})}
}
chart.onclick=e=>locate(station?.(e.offsetX))
map.onclick=e=>m&&locate(pick(m.nodes,project,e.offsetX,e.offsetY))
$('#all').onclick=()=>{camera=overview(m);draw()}
$('#rotate').onclick=()=>{camera={...camera,yaw:camera.yaw+.4};draw()}
$('#back').onclick=()=>{
 const saved=history.pop()
 if(!saved){$('#all').click();return}
 $('#queue').value=saved.x.r.q;$('#route').value='';$('#kind').value='';$('#status').selectedIndex=0
 filter(false);choose(saved.x,saved.camera)
}
window.onresize=draw
