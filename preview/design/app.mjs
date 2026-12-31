import {demo,groups,complete,sharedPaths} from './data.mjs'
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
  $('right').selectedIndex=Math.min(1,variants.length-1)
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
  const paths=tab==='runs'?sharedPaths(b):terrain.lines(b,tab)
  view?.update(current('left'),b,mode,paths)
  $('hint').textContent='Слева '+current('left').variantId+' · синий / справа '+b.variantId+' · бирюзовый. '+(mode==='split'?'Перетащите границу. Камера общая.':'Сетка левого варианта поверх правого.')+' Вращение мышью, масштаб колесом. '+(paths.length?'Жёлтые линии показывают данные правого варианта поверх модели. ':'')+'Учебные профили и сетка независимы.'
}
function draw(){
  drawScene()
  const el=$('panel'), b=current('right'), a=current('left')
  el.replaceChildren()
  for(const btn of $('tabs').children) btn.setAttribute('aria-pressed',btn.id===tab)
  const focus=p=>view?.focus(p)
  if(tab==='runs') return runs.render(el,b,focus)
  if(tab!=='compare') return terrain.render(el,b,focus,tab)
  el.innerHTML='<b>Земляные работы · м³</b><p>Выберите строку для просмотра справа. Трассы, террасы и Base Line относятся к правому варианту.</p><table><thead><tr><th>Вариант</th><th>Насыпь</th><th>Выемка</th></tr></thead><tbody></tbody></table>'
  const fmt=n=>Number.isFinite(n)?n.toLocaleString('ru'):'н/д'
  for(const v of variants){
    const row=el.querySelector('tbody').insertRow()
    row.classList.toggle('active',v===b)
    const btn=document.createElement('button')
    btn.textContent=v.name
    btn.onclick=()=>{$('right').value=v.revision;draw()}
    row.insertCell().append(btn)
    for(const m of [v.metrics.fill,v.metrics.cut]) row.insertCell().textContent=complete(m)?fmt(m.value):m.status==='partial'?'Часть · '+m.coverage.join('/'):'н/д'
  }
  const delta=k=>fmt(complete(b.metrics[k])&&complete(a.metrics[k])?b.metrics[k].value-a.metrics[k].value:null)
  const p=document.createElement('p')
  p.textContent=b===a?'Выбрана одна ревизия.':b.variantId+' − '+a.variantId+' · насыпь '+delta('fill')+' м³, выемка '+delta('cut')+' м³.'
  el.append(p)
  const shared=document.createElement('p')
  shared.textContent='G2 и G3 · одно общее полотно. '+(complete(b.metrics.area)?'Контрольный пример площадей для B · 100 + 80 − 20 = 160 м². При толщине 2 м насыпь 320 м³.':'Общая площадь не опубликована.')+' Неполные объёмы исключены из сравнения.'
  el.append(shared)
  el.insertAdjacentHTML('beforeend','<small>Названия обозначают цели проектирования. Оптимальность и сохранение отметки площадки и положения 004 не проверены.</small>')
}
choose()
try{
 const {viewer}=await import('./view.mjs')
 view=viewer($('scene'))
 drawScene()
}catch(e){$('scene').textContent='3D недоступно. Проверьте WebGL 2 и загрузку Three.js.'; console.error(e)}
