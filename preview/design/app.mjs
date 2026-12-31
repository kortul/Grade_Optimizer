import {demo,groups} from './data.mjs'
import * as runs from './runs.mjs'
import * as terrain from './terrain.mjs'
const $=id=>document.getElementById(id)
const catalog=groups(demo)
let tab='compare',mode='split',view,variants
for(const key of catalog.keys()) $('group').add(new Option(key,key))
function choose(){
  variants=catalog.get($('group').value)
  for(const id of ['left','right']){
    $(id).replaceChildren(...variants.map(v=>new Option(v.name,v.revision)))
    $(id).onchange=draw
  }
  $('left').value=variants[0].reference
  $('right').selectedIndex=Math.min(3,variants.length-1)
  draw()
}
$('group').onchange=choose
for(const [key,title] of Object.entries({compare:'Сравнение',runs:'Трассы',terraces:'Террасы',base:'Base Line'})){
  const b=document.createElement('button')
  b.textContent=title
  b.id=key
  b.onclick=()=>{tab=key;draw()}
  $('tabs').append(b)
}
for(const key of ['split','overlay']) $(key).onclick=()=>{mode=key;drawScene()}
function current(id){return variants[$(id).selectedIndex]}
function drawScene(){
  const b=current('right')
  for(const id of ['split','overlay']) $(id).setAttribute('aria-pressed',mode===id)
  const paths=tab==='runs'?b.runs.map(r=>r.stations.map(s=>s.axis)):terrain.lines(b,tab)
  view?.update(current('left'),b,mode,paths)
  $('hint').textContent='A · синий   /   B · бирюзовый. '+(mode==='split'?'Перетащите границу. Камера общая.':'Сетка A поверх B.')+' Вращение мышью, масштаб колесом. '+(paths.length?'Жёлтые линии показывают данные B поверх модели. ':'')+'Учебные профили и сетка независимы.'
}
function draw(){
  drawScene()
  const el=$('panel'), b=current('right'), a=current('left')
  el.replaceChildren()
  for(const btn of $('tabs').children) btn.setAttribute('aria-pressed',btn.id===tab)
  const focus=p=>view?.focus(p)
  if(tab==='runs') return runs.render(el,b,focus)
  if(tab!=='compare') return terrain.render(el,b,focus,tab)
  el.innerHTML='<b>Земляные работы · м³</b><p>Выберите строку для просмотра в B. Паспорта, террасы и Base Line относятся к варианту B.</p><table><thead><tr><th>Вариант</th><th>Насыпь</th><th>Выемка</th></tr></thead><tbody></tbody></table>'
  const fmt=n=>Number.isFinite(n)?n.toLocaleString('ru'):'н/д'
  for(const v of variants){
    const row=el.querySelector('tbody').insertRow()
    row.classList.toggle('active',v===b)
    const btn=document.createElement('button')
    btn.textContent=v.name
    btn.onclick=()=>{$('right').value=v.revision;draw()}
    row.insertCell().append(btn)
    for(const n of [v.fillM3,v.cutM3]) row.insertCell().textContent=fmt(n)
  }
  const delta=k=>fmt(Number.isFinite(b[k])&&Number.isFinite(a[k])?b[k]-a[k]:null)
  const p=document.createElement('p')
  p.textContent=b===a?'Выбрана одна ревизия.':b.revision+' − '+a.revision+' · насыпь '+delta('fillM3')+' м³, выемка '+delta('cutM3')+' м³.'
  el.append(p)
  el.insertAdjacentHTML('beforeend','<small>Названия обозначают цели проектирования. Оптимальность и сохранение отметки площадки и положения 004 не проверены.</small>')
}
choose()
try{
 const {viewer}=await import('./view.mjs')
 view=viewer($('scene'))
 drawScene()
}catch(e){$('scene').textContent='3D недоступно. Проверьте WebGL 2 и загрузку Three.js.'; console.error(e)}
