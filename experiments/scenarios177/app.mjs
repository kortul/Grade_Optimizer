import {examples,create,copy,edit,results,compare,number,date,labels,limit,parse,mismatch} from './model.mjs'
import {openStore} from './store.mjs'
const $=id=>document.getElementById(id)
const published='Опубликованный проект'
const db=await openStore()
let rows=[],p=examples[0],d=null,token,dirty=false,a=null,busy=false
const dialog=document.querySelector('dialog')
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('svetloe-177'):null
function message(t=''){$('notice').textContent=t}
function action(id,fn){
 if($(id))$(id).onclick=()=>guard(fn)
}
async function guard(fn){
 if(busy)return
 busy=true
 try{message();await fn()}catch(e){message(e.message)}
 finally{busy=false}
}
function select(next=null,t,changed=false){
 d=next;token=t;dirty=changed;a=null;render()
}
function canLeave(){return !dirty||confirm('Отменить несохранённые изменения?')}
async function refresh(){
 const data=await db.list()
 rows=data.rows.sort((x,y)=>y.d.modified.localeCompare(x.d.modified))
 $('storage').textContent=(db.persistent?'На этом устройстве · IndexedDB':'Только в памяти вкладки · экспортируйте до закрытия')+
 (data.broken?' · Повреждено записей — '+data.broken:'')
}
async function save(next,expected){
 const version=await db.save(next,expected)
 await refresh();select(next,version);channel?.postMessage('changed')
}
channel?.addEventListener('message',()=>guard(async()=>{
 await refresh();a=null;render()
 message('Список обновлён из другой вкладки. Откройте запись заново или создайте копию.')
}))
function ask(title,value,ok,fn,hint=''){
 $('question').textContent=title
 $('name').hidden=value===null
 $('name').value=value??''
 $('hint').textContent=hint
 $('ok').textContent=ok
 $('ok').className=value===null?'danger':'primary'
 dialog.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const name=$('name').value.trim()
  if(value!==null&&(!name||!/^[\p{L}\p{N} .(),—_–-]+$/u.test(name))){
   $('hint').textContent='Введите название буквами и цифрами';return
  }
  dialog.close();guard(()=>fn(name))
 }
 dialog.showModal()
}
$('cancel').onclick=()=>dialog.close()
$('site').innerHTML=examples.map((x,i)=>'<option value="'+i+'">Очередь '+(i===2?2:1)+' · участок '+(i+1)+'</option>').join('')
$('site').onchange=()=>{
 if(!busy&&canLeave()){p=examples[$('site').value];message();select()}
 else $('site').value=examples.indexOf(p)
}
action('base',()=>{if(canLeave())select()})
action('new',()=>{if(canLeave())ask('Новый сценарий','','Создать',name=>save(create(p,name)),p.title+' · исходные значения')})
action('import',()=>{if(canLeave())$('file').click()})
$('file').onchange=()=>guard(async()=>{
 const file=$('file').files[0];$('file').value=''
 if(!file)return
 if(file.size>limit)throw Error('Файл больше 16 КБ')
 const next=parse(await file.text())
 const duplicate=rows.some(r=>r.d.id===next.id)
 const site=examples.find(x=>x.source.objectId===next.source.objectId)
 const issues=mismatch(next,site||p)
 ask('Импорт сценария',next.name,duplicate?'Создать копию':'Импортировать',async name=>{
  if(site)p=site
  const draft=duplicate?copy(next,name):name===next.name?next:copy(next,name)
  select(draft,undefined,true)
  await save(draft)
 },(duplicate?'Такой ID уже есть. Копия получит новый ID. ':'')+
 (issues.length?'Только просмотр · '+issues.join(', '):site.title+' · локальный черновик'))
})
const unit=k=>k==='usable'?'%':k==='depth'?'м':'м³'
const reason={geometryRevision:'геометрия',baselineId:'базовая поверхность',calculationRevision:'метод расчёта',referenceRevision:'опорная версия',sourceRevision:'версия источника',objectId:'неизвестный объект',alternativeId:'вариант',stageId:'очередь',gradingId:'планировка',assetId:'модель',designId:'проект'}
function render(){
 $('site').value=examples.indexOf(p)
 $('base').className=d?'':'active'
 $('list').replaceChildren()
 for(const row of rows){
  const btn=document.createElement('button')
  btn.textContent=row.d.name
  const sub=document.createElement('small')
  const site=examples.find(x=>x.source.objectId===row.d.source.objectId)
  sub.textContent=(mismatch(row.d,site).length?'Архив':site.title)+' · '+date(row.d.modified)
  btn.append(sub);if(row.d.id===d?.id)btn.className='active'
  btn.onclick=()=>guard(()=>{if(canLeave()){p=site||p;select(row.d,row.token)}})
  $('list').append(btn)
 }
 const issues=d?mismatch(d,p):[],history=issues.length>0
 const changes=Object.keys(d?.overrides||{})
 const source=d?.source||p.source
 $('work').innerHTML=`<section>
 <small class="tag">${d?'Локальный сценарий · '+(dirty?'● Не сохранено':db.persistent?'Сохранено локально':'В памяти'):'Исходные значения'} · ${source.stageId==='one'?'Очередь 1':source.stageId==='two'?'Очередь 2':source.stageId}</small>
 <h1>${d?.name||published}</h1>
 <p>${history?source.objectId:p.title} · ${source.publicationId} / ${source.sourceRevision} · ${d?'Изменено параметров — '+changes.length:'Только просмотр'}</p>
 ${d?`<div class="row">
 ${history?'':`<button id="save" class="primary" ${dirty?'':'disabled'}>${db.persistent?'Сохранить локально':'Сохранить в памяти'}</button><button id="rename">Переименовать</button><button id="copy">Создать копию</button>`}
 <button id="export">Экспортировать JSON</button>
 ${token?'<button class="danger" id="delete">Удалить сценарий</button>':''}</div>`:''}
 <details><summary>Источник и версии</summary>${Object.entries(source).map(([k,v])=>k+' — '+v).join(' · ')}</details></section>
 ${history?`<section><h2>Устаревшая версия проекта</h2><p class="warn">${issues.map(k=>reason[k]||k).join(', ')}. Расчёты и сравнение заблокированы.</p>Исторические изменения<br>${changes.map(k=>labels[k]+' — '+number(d.overrides[k])+' '+unit(k)).join('<br>')||'Нет изменений'}</section>`:panel()}`
 action('export',()=>{
  const link=document.createElement('a')
  link.download='draft-'+d.id+'.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)],{type:'application/json'}))
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
  message('Подготовлен JSON · локальный черновик без геометрии и результатов')
 })
 action('delete',()=>ask('Удалить сценарий?',null,'Удалить',async()=>{
  await db.remove(d.id,token);await refresh();select();channel?.postMessage('changed')
 },d.name+' · восстановление возможно только из файла'))
 action('save',()=>save(d,token))
 action('rename',()=>ask('Переименовать',d.name,'Применить',name=>select({...d,name,modified:new Date().toISOString()},token,true)))
 action('copy',()=>ask('Создать копию',d.name.slice(0,51)+' — копия','Создать',name=>save(copy(d,name))))
 action('reset',()=>select({...d,overrides:{},modified:new Date().toISOString()},token,true))
 if(history||!d)return
 for(const k of ['usable','depth']){
  const input=$(k)
  function change(v){
   d=edit(d,p,k,v);dirty=true;render()
  }
  input.oninput=()=>{
   if(busy)return
   if(!input.validity.valid){
    $('output').textContent='Проверьте диапазон и шаг'
    $('save').disabled=true
    return
   }
   d=edit(d,p,k,input.valueAsNumber)
   dirty=true
   $('save').disabled=false
   const fragment=document.createElement('template')
   fragment.innerHTML=panel()
   $('output').replaceWith(fragment.content.querySelector('#output'))
   input.parentElement.classList.toggle('changed',input.valueAsNumber!==p.defaults[k])
   document.querySelector('.tag').textContent='Локальный сценарий · ● Не сохранено'
   document.querySelector('#work p').textContent=p.title+' · '+p.source.publicationId+' / '+p.source.sourceRevision+' · Изменено параметров — '+Object.keys(d.overrides).length
   bindComparison()
  }
  input.onchange=()=>{if(!busy&&!input.validity.valid){message('Недопустимое значение. Возвращено последнее допустимое.');render()}}
  action('reset'+k,()=>change(p.defaults[k]))
 }
 bindComparison()
}
function bindComparison(){
 $('against').onchange=e=>{a=rows.find(r=>r.d.id===e.target.value)?.d||null;render()}
}
function panel(){
 const r=results(p,d),v=r.values
 const opts=rows.filter(x=>x.d.id!==d?.id&&!mismatch(x.d,p).length)
 return `<section><h2>Параметры планировки</h2><div class="inputs">
 ${['usable','depth'].map(k=>`<label class="${v[k]!==p.defaults[k]?'changed':''}">${labels[k]}<br>
 <input id="${k}" type="number" required ${d?'':'disabled'} value="${v[k]}" ${k==='usable'?'min="10" max="100" step="1"':'min="0" max="10" step="0.5"'}> ${unit(k)}
 ${d?`<button id="reset${k}" type="button">↺ ${number(p.defaults[k])} ${unit(k)}</button>`:''}
 <small>${k==='usable'?'10–100 % · фиксированный профиль':'0–10 м · шаг 0,5 м'}</small></label>`).join('')}</div>
 ${d?'<button id="reset">Вернуть исходные значения</button>':''}</section>
 <section id="output"><h2>Баланс грунта</h2>
 ${r.state?`<p class="warn">${r.state}. Объёмы недоступны.</p>`:`<div class="stats">${['balance','incoming','outgoing'].map(k=>`<div><small>${labels[k]} · м³</small><b>${number(v[k],k==='balance')}</b></div>`).join('')}</div>`}
 <p>${r.state?'Показаны только параметры. Исходные объёмы для этого варианта не применяются.':'Выемка и насыпь из учебной публикации. Пригодный грунт и баланс рассчитаны в браузере без подбора нового профиля. Перевозки — оценка.'}</p>
 ${d?`<h2>Сравнение · Б − А</h2><label>А　<select id="against"><option value="">${published}</option>${opts.map(x=>`<option value="${x.d.id}" ${x.d.id===a?.id?'selected':''}>${x.d.name}</option>`).join('')}</select></label><p>Б　${d.name}</p>
 ${results(p,a).state?'<p class="warn">А · '+results(p,a).state+'</p>':''}`:''}
 <table><thead><tr><th>Показатель</th>${d?'<th>А</th><th>Б</th><th>Δ</th><th>Δ %</th>':'<th>Значение</th>'}</tr></thead><tbody>
 ${compare(p,a,d).map(x=>`<tr><td>${labels[x.key]}, ${unit(x.key)}</td>${d?`<td>${number(x.A)}</td><td>${number(x.B)}</td><td>${number(x.diff,true)}</td><td>${x.A===0&&x.diff!==null?'н/д':number(x.percent,true)}</td>`:`<td>${number(x.B)}</td>`}</tr>`).join('')}</tbody></table>
 ${d?'<small>Δ доли в п. п. · Δ % от |А| · н/д при А = 0 · — нет данных</small>':''}</section>`
}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true}}
try{await refresh()}catch{message('Хранилище недоступно')}
render()
