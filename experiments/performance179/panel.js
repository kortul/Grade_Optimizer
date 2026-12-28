import {summary,schedule} from './stats.mjs'
const modes={overview:'Обзор',skier:'Лыжник',drone:'Дрон'}
const labels={pass:'Масштаб прохода 80%',wind:'Локальные стили ветра',clearance:'Проверка высоты дрона',hidden:'Пропуск скрытых меток',shadows:'Без теней',weather:'Без погоды',clouds:'Без облаков',snow:'Без снега',post:'Без оптики',
  forest:'Без леса',labels:'Без подписей',lifts:'Кресла на паузе',physics:'Без физики лыжника',network:'Без обновления сети',
  scale:'80% разрешения',cap:'DPR до 0,65',terrain:'Простой материал рельефа',fast:'Одна запись кресел',
  grade:'Цвет без размытия',adaptive:'Адаптивное разрешение',cache:'Тени раз в 4 кадра',light:'Облегчённый'}
for(const [k,v] of Object.entries(modes))mode.add(new Option(v,k))
for(const [k,v] of Object.entries(labels))variant.add(new Option(v,k))
let report,stop=false
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
document.onkeydown=e=>{if(e.key==='Escape')stop=true}
async function trial(m,k,path){
  const el=document.createElement('iframe')
  el.src='/?perf179'+(location.search.includes('flush179')?'&flush179':'')
  document.body.append(el)
  const t=performance.now()
  try{
    let pending
    while(!pending){
      if(stop||performance.now()-t>90000)throw Error(stop?'Прервано':'Не удалось запустить сцену. Проверьте WebGPU и подключение к CDN.')
      await sleep(200)
      if(el.contentWindow.bench)pending=el.contentWindow.bench.run(m,k,+size.value,path)
    }
    const done=pending.then(value=>({value}),error=>({error}))
    while(true){
      const res=await Promise.race([done,sleep(500)])
      if(res?.error)throw res.error
      if(res?.value)return structuredClone(res.value)
      if(stop||performance.now()-t>420000)throw Error(stop?'Прервано':'Превышено время заезда')
    }
  }finally{el.remove()}
}
go.onclick=async()=>{
  stop=false;results.replaceChildren();go.disabled=true;document.body.className='busy'
  report={schema:1,benchmark:'179.1',base:'9ca624bdc2194b6541a14c6430a53cd92e2514a7',three:'0.187.0',
    browser:navigator.userAgent,dpr:devicePixelRatio,start:new Date().toISOString(),runs:[]}
  const keys=variant.value==='all'?Object.keys(labels):[variant.value||'scale']
  try{
    if(!navigator.gpu&&!location.search.includes('cpu179'))throw Error('Браузер не предоставляет WebGPU')
    for(const m of mode.value?[mode.value]:Object.keys(modes)){
      let path
      const plan=schedule(keys.filter(k=>k==='clearance'?m==='drone':m==='skier'||!['physics','grade','wind'].includes(k)))
      if(plan.length===2){
        if(mode.value)throw Error('Выберите подходящий маршрут для этого варианта')
        continue
      }
      for(const [i,k] of plan.entries()){
        const name=modes[m]+' / '+(labels[k]||'Базовый')
        statusLine.textContent=name+' · '+(i+1)+' из '+plan.length+' · Esc для остановки'
        const run=await trial(m,k,path)
        path??=run.path
        const s=run.summary=summary(run)
        const baseline=report.runs.find(r=>r.mode===m)
        if(baseline)run.deltaP50=s.interval.p50-baseline.summary.interval.p50
        report.runs.push(run)
        const tr=results.insertRow()
        tr.insertCell().textContent=name+(run.cpuOnly?' · только ЦП':'')+(run.features.failed?' · сбой оптики':'')
        for(const v of [s.submissionHz,s.interval.p50,s.interval.p95,s.interval.p99,s.cpu.p50,s.gpu?.p50,s.draws.mean,run.deltaP50])
          tr.insertCell().textContent=v?.toFixed(2)??'—'
      }
    }
    statusLine.textContent='Выполнено заездов · '+report.runs.length
  }catch(e){report.error=e.message;statusLine.textContent='Остановка · '+e.message}
  finally{document.body.className='';go.disabled=false;save.disabled=false}
}
save.onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}))
  a.download='svetloe-179.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
