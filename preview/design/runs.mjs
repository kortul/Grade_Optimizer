import {classifySlopeDifficulty as grade, classifySlopeDifficultyFromGradePercent as meanGrade,
  classifySlopeRouteDifficulty as classify} from '../slope-difficulty.v1.js'

const labels={green:'Зелёная',blue:'Синяя',red:'Красная',black:'Чёрная'}
const colors={green:'#32b880',blue:'#3997ee',red:'#f26159',black:'#222633'}
const keys=Object.keys(labels)
const num=x=>x.toLocaleString('ru',{maximumFractionDigits:1})
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

// variant.runs[]: id stable within variant (include queue/source for duplicate names),
// name, targets[] ordered easiest first, stations[] ordered downhill from Maya.
// Metres, local Y up. Station: axis [x,y,z] design, original (terrain Y),
// deviation (signed plan offset from reference axis), section tuples
// [signed lateral offset, terrain Y, design Y] ascending between piste edges,
// artificial boolean, note optional, shared optional pavement ID for outgoing span.
// Shared pavement belongs to each route profile. Never sum route areas for earthwork.
export function sampleRuns(i=0){
  return ['Учебная','Западная','Восточная','Обход'].map((name,k)=>{
    const targets=k===0?['green','blue']:k===3?[]:['blue','red']
    let y=20
    const stations=Array.from({length:13},(_,j)=>{
      const branch=Math.max(0,j-5)
      const x=[-35,0,0,35][k]+[0,-3,3,0][k]*branch+4*Math.sin(j/3)
      if(j)y-=.5*(k===0?(j===7?6:2+i*.15):k===2&&j>5?7:k===1&&j===8?9:4)
      const w=k===3?30+10*Math.cos(j*Math.PI/6):20+20*Math.min(1,j/9)
      const left=w*(.43+.06*Math.sin(j)),right=w-left
      const original=y+1.5*Math.sin(j*.9+i)
      const section=[-left,-left/2,0,right/2,right].map(d=>[d,original+.09*d+.002*d*d,y+.025*d])
      const common=(k===1||k===2)
      return {axis:[x,y,j*10-60],original,section,deviation:j<9?2*Math.sin(Math.PI*j/9):0,
        artificial:j<9,shared:common&&j<5?'G2 + G3':null,
        note:common&&j===5?'Разделение G2 и G3 · проверить плавность выхода':
          k===3&&j===6?'Сужение обхода · проверить видимость и запас ширины':''}
    })
    return {id:'G'+(k+1),name,intent:k===3?'Сужение обхода':k===0?'Для начинающих':'',targets,stations,simulation:true}
  })
}

// Same 20 m spatial intervals, accumulated plan distance and length weighting
// as analyzeSlopeCenterline in app.analysis.v78.1.js. Source points stay intact.
export function analyze(run){
  const {stations:s,targets}=run
  if(!Array.isArray(s)||s.length<2||!Array.isArray(targets)||
    !targets.every(t=>keys.includes(t)))throw Error('Нет оси или цели')
  const distances=[0],plan=[0],widths=[]
  for(const [j,p] of s.entries()){
    const a=p.axis,c=p.section
    if(!Array.isArray(a)||a.length!==3||!a.every(Number.isFinite)||
      !Array.isArray(c)||!c.length||!c.every((v,n)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)&&(!n||v[0]>c[n-1][0]))||
      c[0][0]>=0||c.at(-1)[0]<=0||![p.original,p.deviation].every(Number.isFinite)||typeof p.artificial!=='boolean')
      throw Error('Неполное сечение № '+(j+1))
    widths.push(c.at(-1)[0]-c[0][0])
    if(!j)continue
    const b=s[j-1].axis,h=Math.hypot(a[0]-b[0],a[2]-b[2])
    if(!h)throw Error('Разрыв оси в сечении № '+(j+1))
    plan.push(plan[j-1]+h)
    distances.push(distances[j-1]+Math.hypot(h,a[1]-b[1]))
  }
  const length=distances.at(-1),shares={green:0,blue:0,red:0,black:0},sections=[]
  let mean=0,j=1
  function at(d){
    while(distances[j]<d)j++
    const t=(d-distances[j-1])/(distances[j]-distances[j-1])
    const mix=(a,b)=>a+(b-a)*t
    return [mix(plan[j-1],plan[j]),mix(s[j-1].axis[1],s[j].axis[1])]
  }
  let [x,y]=at(0)
  for(let d=0;d<length-1e-8;d+=20){
    const end=Math.min(d+20,length),[u,v]=at(end),rise=Math.abs(v-y)
    const angle=Math.atan2(rise,u-x)*180/Math.PI,level=grade(angle)
    shares[level]+=100*(end-d)/length
    mean+=100*rise/(u-x)*(end-d)/length
    sections.push({d,end,level,angle,up:v>y})
    x=u;y=v
  }
  return {length,distances,widths,plan:plan.at(-1),shares,sections,mean,actual:classify(shares,meanGrade(mean))}
}

function chart(data,mark,title){
  const xs=data.map(p=>p[0]),ys=data.flatMap(p=>p.slice(1))
  const low=Math.min(...ys),high=Math.max(...ys)
  const x=v=>42+300*(v-xs[0])/(xs.at(-1)-xs[0])
  const y=v=>high===low?48:85-72*(v-low)/(high-low)
  return `<svg role="img" aria-label="${title}" viewBox="0 0 360 110">
    ${[low,high].map(v=>`<text x="0" y="${y(v)+4}">${num(v)}</text><path d="M42 ${y(v)}h300" stroke="currentColor" opacity=".16"/>`).join('')}
    <text x="42" y="105">${num(xs[0])} м</text><text x="348" y="105" text-anchor="end">${num(xs.at(-1))} м</text>
    ${[1,2].map(n=>`<polyline fill="none" stroke="${n===1?'#bd955f':'#26b5bc'}" stroke-width="2.4" stroke-dasharray="${n===1?'5 3':'none'}" points="${data.map(p=>x(p[0])+','+y(p[n])).join(' ')}"/>`).join('')}
    <path d="M${x(mark)} 6V88" stroke="currentColor" opacity=".65"/></svg>`
}

export function render(el,variant,focus){
  const runs=variant.runs
  if(!Array.isArray(runs)||!runs.length){el.textContent='Нет паспортов трасс для этого варианта.';return}
  el.innerHTML=`<style>
  .goRun{font-size:13px;line-height:1.55;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
  .goRun nav,.goRun .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
  .goRun button{cursor:pointer;font:inherit;color:inherit;background:transparent;border:1px solid #8797a655;border-radius:7px;padding:4px 9px}
  .goRun button:hover,.goRun button[aria-pressed=true]{background:#27b4bc24;border-color:#27b4bc}
  .goRun h3{margin:12px 0 4px;font-size:15px}
  .goRun svg{width:100%;display:block;max-height:180px;fill:currentColor;font:11px system-ui}
  .goRun input{width:100%;accent-color:#26b5bc}
  .goRun .stripe{display:flex;height:8px;overflow:hidden;border-radius:4px;margin:6px 0}
  .goRun .issue{margin:5px 0;padding-left:9px;border-left:3px solid #d39a45}
  .goRun small{display:block;opacity:.78;font-size:12px}
  </style><div class="goRun"><nav></nav><div class="runBody"></div></div>`
  const nav=el.querySelector('.goRun nav'),body=el.querySelector('.runBody')
  function open(r,index){
    Array.from(nav.children).forEach((b,j)=>b.setAttribute('aria-pressed',j===index))
    let a
    try{a=analyze(r)}catch(e){body.textContent='Паспорт недоступен. '+e.message;return}
    const s=r.stations,cap=r.targets.length?Math.max(...r.targets.map(t=>keys.indexOf(t))):Infinity
    const issues=a.sections.filter(t=>t.up||keys.indexOf(t.level)>cap)
    let streak=0,longest=0
    for(const segment of a.sections){
      streak=issues.includes(segment)?0:streak+segment.end-segment.d
      longest=Math.max(longest,streak)
    }
    const jump=a.sections.slice(1).map((t,j)=>({d:t.d,value:Math.abs(t.angle-a.sections[j].angle)})).sort((a,b)=>b.value-a.value)[0]
    body.innerHTML=`<h3>${esc(r.name||r.id)} · ${num(a.length)} м</h3>
      <small>${r.simulation?'Демонстрационные данные · ':''}Правки геометрии выполняются в Maya</small>
      Цель · ${r.intent?esc(r.intent)+' · ':''}${r.targets.length?r.targets.map(t=>labels[t]).join(' / '):'категория не задана'}<br>
      По профилю · <b>${labels[a.actual]}</b> · средний уклон ${num(a.mean)} %
      <div>${r.targets.length?(r.targets.includes(a.actual)?'Категория соответствует цели':'Категория вне цели'):'Назначение обхода требует проверки в Maya'}</div>
      <div class="stripe">${keys.map(t=>`<span style="width:${a.shares[t]}%;background:${colors[t]}"></span>`).join('')}</div>
      <div class="row">${keys.map(t=>`<span><b style="color:${colors[t]}">●</b> ${labels[t]} ${num(a.shares[t])}%</span>`).join('')}</div>
      <small>Интервалы по 20 м вдоль оси · доли по длине. Категорию определяют распределение и средний уклон.</small>
      <h3>Продольный профиль · м</h3>
      План ${num(a.plan)} м · перепад ${num(s[0].axis[1]-s.at(-1).axis[1])} м<br>
      <span style="color:#bd955f">┄ Исходный</span>　<span style="color:#26b5bc">━ Проект</span>
      <div class="long"></div><input type="range" min="0" max="${s.length-1}" aria-label="Сечение по длине трассы">
      <div class="detail"></div><button class="locate">Показать на модели</button>
      <h3>Комфорт и непрерывность</h3>
      Без контруклонов${r.targets.length?" и превышения целевой категории":""} подряд до ${num(longest)} м по интервалам профиля.<br>
      Ширина ${num(Math.min(...a.widths))}–${num(Math.max(...a.widths))} м
      ${jump?`<small>Наибольшее изменение крутизны · ${num(jump.value)}° на ${num(jump.d)} м</small>`:''}
      <div class="alerts"></div><small>Проверка по сечениям. Между ними требуется проверка поверхности и стыков в Maya.</small>`
    const slider=body.querySelector('input')
    function select(j){
      slider.value=j
      const p=s[j],c=p.section,d=a.distances[j]
      body.querySelector('.long').innerHTML=chart(s.map((t,n)=>[a.distances[n],t.original,t.axis[1]]),d,'Продольный профиль')
      body.querySelector('.detail').innerHTML=`<h3>Поперечник · ${num(d)} м от старта</h3>
        ${p.artificial?'Искусственный':'Естественный'} участок · ширина ${num(a.widths[j])} м
        ${chart(c,0,'Поперечный профиль')}
        Слева ${num(-c[0][0])} м · справа ${num(c.at(-1)[0])} м<br>
        Смещение оси ${num(p.deviation)} м · отметка ${num(p.axis[1])} м
        ${p.shared?'<div>Общее полотно · '+esc(p.shared)+'</div>':''}`
    }
    slider.oninput=()=>select(+slider.value)
    body.querySelector('.locate').onclick=()=>focus(s[+slider.value].axis)
    function alertAt(j,label){
      const b=document.createElement('button')
      b.className='issue';b.textContent=label
      b.onclick=()=>{select(j);focus(s[j].axis)}
      body.querySelector('.alerts').append(b)
    }
    s.forEach((p,j)=>{if(p.note)alertAt(j,num(a.distances[j])+' м · '+p.note)})
    for(const t of issues){
      const j=a.distances.findLastIndex(d=>d<=t.d)
      alertAt(j,`${num(t.d)}–${num(t.end)} м · ${t.up?'Контруклон':'Выше цели'} · ${num(t.angle)}°`)
    }
    select(Math.floor(s.length/2))
  }
  runs.forEach((r,j)=>{
    const b=document.createElement('button')
    b.textContent=r?.id||'—';b.onclick=()=>open(r,j);nav.append(b)
  })
  open(runs[0],0)
}
