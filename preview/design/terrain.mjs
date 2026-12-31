// Local [x, y, z] metres, Y up. Maya sidecar contract for the preview:
// terraces: stage = preliminary|final, source label, steps[] with id, contour
// (crest), toe and berm (outer edge) polylines, measured profile [crest,toe],
// bermWidth and requiredWidth in metres, checked boolean, intersections[]
// {kind: run|infrastructure, name, point}. Intersection checks come from Maya.
// baseLine: paired city/mountain samples in station order (plan widths),
// links[] {name, targetId, baseId, revision, chainageM along city in XZ, connected: true|false|null,
// path: actual approach polyline ending at the observed endpoint}. No gap filling.
// Only explicit demo records or confirmed geometry may be drawn.
const point = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const curve = c => Array.isArray(c) && c.length >= 2 && c.every(point)
const plan = (a,b) => Math.hypot(a[0]-b[0], a[2]-b[2])
const fmt = n => n.toLocaleString('ru-RU',{maximumFractionDigits:2})
const mid = (a,b) => a.map((v,i)=>(v+b[i])/2)
const nominal = 20

export function sampleTerrain(i=0,revision="G-0"+(i+1)) {
  const offset = i%3
  const steps = [0,1,2].map(j=>{
    const z = -32+j*17, y = 18-j*4
    const span = j===1 ? 4.6+offset : 6.5+j
    const bermWidth = j===2 ? 1.6+offset*.2 : 3
    const edge = (h,d) => [[-37,h,d+2],[-16,h,d],[3,h,d],[24,h,d-2],[40,h,d]]
    const contour = edge(y,z), toe = edge(y-4,z+span)
    return {id:'T0'+(j+1),contour,toe,berm:edge(y-4,z+span+bermWidth),
      profile:[contour[2],toe[2]],bermWidth,requiredWidth:3,checked:j!==2,
      intersections:j===0 ? [{kind:'run',runId:'G2',point:contour[2]},{kind:'run',runId:'G1',point:contour[0],relation:'intrusion',planM2:4,maxRiseM:0.35}] :
        j===1 ? [{kind:'infrastructure',name:'004',point:toe[3]}] : []}
  })
  const city = [-44,-31,-16,0,16,30,44].map((x,k)=>[x,1,[54,55,53,52,55,54,53][k]])
  const mountain = city.map(([x,,z],k)=>[x,3,z-[20,21,20,20,23,14+offset,20][k]])
  const id='BL-G', distances=chainages(city)
  const targetIds=['G1','G2','G3','G4','004','ski-center']
  const links = ['Выход G1','Выход G2','Выход G3','Выход G4','Подход к 004','Выход Ski Center'].map((name,k)=>{
    const station = [1,2,3,5,4,3][k]
    const end = (k===5 ? city : mountain)[station]
    const connected = k===5 ? null : k!==4
    const [x,y,z] = end
    return {name,targetId:targetIds[k],baseId:id,
      revision,chainageM:distances[station],connected,path:connected===null?[]:[[x-2,y+1,z+(k===5?7:-9)],connected?end:[x,y,z-3]]}
  })
  return {terraces:{demo:true,revision,approval:'pending',stage:offset===2?'final':'preliminary',steps},
    baseLine:{demo:true,id,targetIds,revision,city,mountain,links}}
}

export function profileMetrics(profile) {
  if (!curve(profile) || profile.length!==2) return null
  const [a,b]=profile, height=Math.abs(a[1]-b[1]), span=plan(a,b)
  if (!height && !span) return null
  const angle=Math.atan2(height,span)*180/Math.PI
  return {height,length:Math.hypot(height,span),angle,steep:angle>35+1e-10}
}

export function circulation(base) {
  if (!(base?.demo===true || base?.confirmed===true) || !curve(base.city) ||
      !curve(base.mountain) || base.city.length!==base.mountain.length) return null
  const {city,mountain}=base
  const widths=city.map((p,i)=>plan(p,mountain[i]))
  let projectedM2=0, surfaceM2=0
  // Fixed diagonal city[i-1] to mountain[i]. Reject inverted cells.
  let orientation
  for(let i=1;i<city.length;i++){
    const a=city[i-1], c=mountain[i]
    for(const [b,d] of [[city[i],c],[c,mountain[i-1]]]){
      const [x,y,z]=b.map((v,k)=>v-a[k])
      const [u,v,w]=d.map((value,k)=>value-a[k])
      const normal=[y*w-z*v,z*u-x*w,x*v-y*u]
      orientation??=Math.sign(normal[1])
      if(!orientation || Math.sign(normal[1])!==orientation) return null
      projectedM2+=Math.abs(normal[1])/2
      surfaceM2+=Math.hypot(...normal)/2
    }
  }
  return {widths,projectedM2,surfaceM2,chainages:chainages(city)}
}

function chainages(city){
  let length=0
  return city.map((p,i)=>i ? length+=plan(city[i-1],p) : 0)
}

// Links in this schema bind to sampled sections. Do not snap to a nearby station.
export function connections(b,revision){
  const report=circulation(b)
  // Keep expected targets in the denominator even when observations are missing.
  const records=list(b?.links)
  const expected=list(b?.targetIds)
  const links=records.map(l=>{
    const index=report?.chainages.findIndex(x=>Math.abs(x-l.chainageM)<1e-6)??-1
    const bound=!!b.id && l.baseId===b.id && !!l.targetId && !!revision &&
      (!expected.length || expected.includes(l.targetId)) &&
      records.filter(other=>other.targetId===l.targetId).length===1 &&
      revision===b.revision && revision===l.revision && Number.isFinite(l.chainageM) && index>=0
    return {...l,index:bound?index:-1,connected:bound && typeof l.connected==='boolean'?l.connected:null}
  })
  const known=links.filter(l=>l.connected!==null).length
  return {links,known,total:expected.length||links.length,gaps:links.filter(l=>l.connected===false).length}
}

const list = a=>Array.isArray(a)?a:[]
export function lines(variant,tab) {
  if (!variant.revision) return []
  if (tab==='terraces' && variant.terraces?.revision===variant.revision) return list(variant.terraces?.steps).flatMap(s=>[s.contour,s.toe,s.berm,s.profile]).filter(curve)
  const b=variant.baseLine
  if (tab!=='base' || !circulation(b) || b.revision!==variant.revision) return []
  return [b.city,b.mountain,...b.city.map((p,i)=>[p,b.mountain[i]]),...connections(b,variant.revision).links.filter(l=>l.index>=0).map(l=>l.path)].filter(curve)
}

const css = `
.go-terrain {display:grid;gap:9px;font-size:13px;line-height:1.45;font-variant-numeric:tabular-nums}
.go-terrain .gt-h {font-weight:700;font-size:14px;margin-top:6px}
.go-terrain .gt-note {opacity:.78;font-size:12px}
.go-terrain .gt-row {display:grid;gap:3px;text-align:left;width:100%;padding:10px 12px;color:inherit;font:inherit;white-space:normal;height:auto;overflow-wrap:anywhere;background:color-mix(in srgb,currentColor 5%,transparent);border:1px solid color-mix(in srgb,currentColor 15%,transparent);border-radius:9px}
.go-terrain button.gt-row {cursor:pointer}
.go-terrain button.gt-row:hover,.go-terrain button.gt-row:focus-visible {border-color:#29b6a4}
.go-terrain .gt-warn {border-left:3px solid #e59638;background:#e5963814}
.go-terrain .gt-sub {font-size:12px;opacity:.84}
`
export function render(el,variant,focus,tab) {
  const root=document.createElement('div')
  root.className='go-terrain'
  const style=document.createElement('style')
  style.textContent=css
  el.replaceChildren(style,root)
  function add(text,cls='gt-note',parent=root,tag='div') {
    const node=document.createElement(tag)
    node.className=cls
    node.textContent=text
    parent.append(node)
    return node
  }
  function row(title,detail,p,warn=false) {
    const clickable=point(p) && typeof focus==='function'
    const node=add('','gt-row'+(warn?' gt-warn':''),root,clickable?'button':'div')
    add(title+(clickable?'  ↗':''),'',node,'strong')
    add(detail,'gt-sub',node,'span')
    if (clickable) {
      node.type='button'
      node.title='Показать в 3D'
      if(warn) add('XYZ · '+p.map(fmt).join(' / ')+' м','gt-sub',node,'span')
      node.onclick=()=>focus(p)
    }
  }
  if (tab==='base') {
    const b=variant.baseLine, report=circulation(b)
    add('Base Line · зона движения','gt-h')
    if (!report) return void add('Кромки не подтверждены или неполны. Привяжите исходный эскиз в Maya и загрузите вариант с парными точками кромок.')
    if (!variant.revision || b.revision!==variant.revision) return void add('Нет привязки к выбранной ревизии.')
    const {projectedM2,surfaceM2,widths,chainages}=report
    const {links,known,total,gaps}=connections(b,variant.revision)
    add(b.id+' · ревизия '+b.revision)
    if (b.demo) add('Учебная геометрия · без привязки к проекту')
    add(fmt(projectedM2)+' м² в плане · '+fmt(surfaceM2)+' м² по поверхности','gt-h')
    add('По треугольникам между кромками · номинал 20 м')
    add('Проверено связей '+known+' из '+total+' · разрывов '+gaps+' · неизвестно '+(total-known))
    add('По рельефу, без земляных работ. Площадь учитывается отдельно от трасс и расчистки.')
    add('Городская кромка закреплена. Ширина измерена до горной кромки по сечениям.')
    widths.forEach((w,i)=>{
      const narrow=w<nominal-1e-8
      const names=links.filter(l=>l.index===i).map(l=>l.name)
      row('ПК '+fmt(chainages[i])+' м'+' · '+fmt(w)+' м',
        [narrow?'Узкое место':w>nominal+1e-8?'Расширение':'Номинал',...names].join(' · '),
        mid(b.city[i],b.mountain[i]),narrow)
    })
    add('Связи и разрывы · пикетаж по городской кромке XZ','gt-h')
    if (!list(b.links).length) add('Связи не проверены.')
    for (const l of links) {
      if(l.index<0){
        row(l.name,'Нет привязки по ID, ревизии или пикетажу',null,true)
        continue
      }
      const status=l.connected===true?'Связь подтверждена':l.connected===false?'Разрыв':'Не проверено'
      row(l.name,status+' · ПК '+fmt(l.chainageM)+' м',curve(l.path)?l.path.at(-1):mid(b.city[l.index],b.mountain[l.index]),l.connected!==true)
    }
    return
  }
  const t=variant.terraces
  add('Террасы · '+(t?.stage==='final'?'итоговая проверка':t?.stage==='preliminary'?'предварительная проверка':'этап не указан'),'gt-h')
  if (!list(t?.steps).length) return void add('В варианте нет контуров террас из Maya.')
  if(!variant.revision || t.revision!==variant.revision) return void add('Нет привязки к выбранной ревизии.')
  add('Ревизия '+t.revision+' · проверено сечений '+t.steps.filter(s=>s.checked===true).length+' из '+t.steps.length)
  add(t.demo?'Учебные сечения · без привязки к проекту':t.source || 'Источник не указан')
  add('Контуры, подошвы откосов и бермы. Откос до 35°, высота до 6 м, длина до 10 м. Берма 3 м.')
  const acceptance=add('')
  const issues=[]
  for (const s of t.steps) {
    const m=profileMetrics(s.profile), p=m?mid(...s.profile):s.contour?.[0]
    const width=Number.isFinite(s.bermWidth)?fmt(s.bermWidth)+' м':'нет замера'
    row(s.id+' · берма '+width,m?'Высота '+fmt(m.height)+' м · длина откоса '+fmt(m.length)+' м · '+fmt(m.angle)+'°':'Нет сечения',p)
    const issue=(text,pos=p)=>issues.push([s.id,text,pos,true])
    if (m?.steep) issue('Угол откоса '+fmt(m.angle)+'° превышает 35°')
    if (m?.height>6) issue('Высота уступа превышает 6 м')
    if (m?.length>10) issue('Длина откоса превышает 10 м')
    if (s.terrainClipped===true) issue('Обрезано рельефом · требуется сверка границы')
    if (Number.isFinite(s.bermWidth) && Number.isFinite(s.requiredWidth) && s.bermWidth<s.requiredWidth)
      issue('Сужение бермы до '+width+' при требовании '+fmt(s.requiredWidth)+' м',s.berm?.[2]??p)
    if (!m || s.checked!==true || !Array.isArray(s.intersections) ||
        ![s.contour,s.toe,s.berm].every(curve) || ![s.bermWidth,s.requiredWidth].every(Number.isFinite))
      issue('Участок проверен не полностью')
    for (const hit of list(s.intersections)) {
      const type=({touch:'касание',projection:'перекрытие в плане',intrusion:'заход на полотно'})[hit.relation]
      const detail=type?' · '+type+(Number.isFinite(hit.planM2)?' · '+fmt(hit.planM2)+' м²':'')+(Number.isFinite(hit.maxRiseM)?' · превышение '+fmt(hit.maxRiseM)+' м':''):''
      issue('Пересечение · '+(hit.kind==='run'?'трасса '+(hit.runId??hit.name):'инфраструктура '+hit.name)+detail,hit.point)
    }
  }
  acceptance.textContent='Приёмка · '+(t.approval==='rejected'?'отклонено':
    issues.length?'есть замечания, не принято':
    t.stage==='final' && t.approval==='approved'?'принято':'ожидает решения')
  add('Замечания · '+issues.length,'gt-h')
  issues.forEach(args=>row(...args))
}
