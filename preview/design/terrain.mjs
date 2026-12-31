// Local [x, y, z] metres, Y up. Maya sidecar contract for the preview:
// terraces: stage = preliminary|final, source label, steps[] with id, contour
// (crest), toe and berm (outer edge) polylines, measured profile [crest,toe],
// bermWidth and requiredWidth in metres, checked boolean, intersections[]
// {kind: run|infrastructure, name, point}. Intersection checks come from Maya.
// baseLine: paired city/mountain samples in station order (plan widths),
// links[] {name, station: zero-based index, connected: true|false|null,
// path: actual approach polyline ending at the observed endpoint}. No gap filling.
// Only explicit demo records or confirmed geometry may be drawn.
const point = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const curve = c => Array.isArray(c) && c.length >= 2 && c.every(point)
const plan = (a,b) => Math.hypot(a[0]-b[0], a[2]-b[2])
const fmt = n => n.toLocaleString('ru-RU',{maximumFractionDigits:2})
const mid = (a,b) => a.map((v,i)=>(v+b[i])/2)
const nominal = 20

export function sampleTerrain(i=0) {
  const offset = i%3
  const steps = [0,1,2].map(j=>{
    const z = -32+j*17, y = 18-j*4
    const span = j===1 ? 4.6+offset : 6.5+j
    const bermWidth = j===2 ? 1.6+offset*.2 : 3
    const edge = (h,d) => [[-37,h,d+2],[-16,h,d],[3,h,d],[24,h,d-2],[40,h,d]]
    const contour = edge(y,z), toe = edge(y-4,z+span)
    return {id:'T0'+(j+1),contour,toe,berm:edge(y-4,z+span+bermWidth),
      profile:[contour[2],toe[2]],bermWidth,requiredWidth:2.5,checked:j!==2,
      intersections:j===0 ? [{kind:'run',name:'G2',point:contour[1]}] :
        j===1 ? [{kind:'infrastructure',name:'004',point:toe[3]}] : []}
  })
  const city = [-44,-31,-16,0,16,30,44].map((x,k)=>[x,1,[54,55,53,52,55,54,53][k]])
  const mountain = city.map(([x,,z],k)=>[x,3,z-[20,21,20,20,23,14+offset,20][k]])
  const links = ['Выход G1','Выход G2','Выход G3','Выход G4','Подход к 004','Выход Ski Center'].map((name,k)=>{
    const station = [1,2,3,5,4,3][k]
    const end = (k===5 ? city : mountain)[station]
    const connected = k!==4
    const [x,y,z] = end
    return {name,station,connected,path:[[x-2,y+1,z+(k===5?7:-9)],connected?end:[x,y,z-3]]}
  })
  return {terraces:{demo:true,stage:offset===2?'final':'preliminary',steps},
    baseLine:{demo:true,city,mountain,links}}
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
  const ring=city.concat([...mountain].reverse())
  const area=Math.abs(ring.reduce((s,p,i)=>{
    const q=ring[(i+1)%ring.length]
    return s+p[0]*q[2]-p[2]*q[0]
  },0))/2
  return {widths,area}
}

const list = a=>Array.isArray(a)?a:[]
export function lines(variant,tab) {
  if (tab==='terraces') return list(variant.terraces?.steps).flatMap(s=>[s.contour,s.toe,s.berm,s.profile]).filter(curve)
  const b=variant.baseLine
  if (tab!=='base' || !circulation(b)) return []
  return [b.city,b.mountain,...b.city.map((p,i)=>[p,b.mountain[i]]),...list(b.links).map(l=>l.path)].filter(curve)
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
      node.onclick=()=>focus(p)
    }
  }
  if (tab==='base') {
    const b=variant.baseLine, report=circulation(b)
    add('Base Line · зона движения','gt-h')
    if (!report) return void add('Кромки не подтверждены или неполны. Привяжите исходный эскиз в Maya и загрузите вариант с парными точками кромок.')
    const {area,widths}=report
    if (b.demo) add('Учебная геометрия · без привязки к проекту')
    add(fmt(area)+' м² в плане · номинал 20 м','gt-h')
    add('По рельефу, без земляных работ. Площадь учитывается отдельно от трасс и расчистки.')
    add('Городская кромка закреплена. Ширина измерена до горной кромки по сечениям.')
    widths.forEach((w,i)=>{
      const narrow=w<nominal-1e-8
      const names=list(b.links).filter(l=>l.station===i).map(l=>l.name)
      row('Сечение '+(i+1)+' · '+fmt(w)+' м',
        [narrow?'Узкое место':w>nominal+1e-8?'Расширение':'Номинал',...names].join(' · '),
        mid(b.city[i],b.mountain[i]),narrow)
    })
    add('Связи и разрывы','gt-h')
    if (!list(b.links).length) add('Связи не проверены.')
    for (const l of list(b.links)) {
      const status=l.connected===true?'Связь подтверждена':l.connected===false?'Разрыв':'Не проверено'
      row(l.name,status,l.path?.at?.(-1) ?? b.mountain[l.station],l.connected!==true)
    }
    return
  }
  const t=variant.terraces
  add('Террасы · '+(t?.stage==='final'?'итоговая проверка':t?.stage==='preliminary'?'предварительная проверка':'этап не указан'),'gt-h')
  if (!list(t?.steps).length) return void add('В варианте нет контуров террас из Maya.')
  add(t.demo?'Учебные сечения · без привязки к проекту':t.source || 'Источник не указан')
  add('Контуры, подошвы откосов и бермы. Порог для проверки угла — 35°.')
  const issues=[]
  for (const s of t.steps) {
    const m=profileMetrics(s.profile), p=m?mid(...s.profile):s.contour?.[0]
    const width=Number.isFinite(s.bermWidth)?fmt(s.bermWidth)+' м':'нет замера'
    row(s.id+' · берма '+width,m?'Высота '+fmt(m.height)+' м · длина откоса '+fmt(m.length)+' м · '+fmt(m.angle)+'°':'Нет сечения',p)
    const issue=(text,pos=p)=>issues.push([s.id,text,pos,true])
    if (m?.steep) issue('Угол откоса '+fmt(m.angle)+'° превышает 35°')
    if (Number.isFinite(s.bermWidth) && Number.isFinite(s.requiredWidth) && s.bermWidth<s.requiredWidth)
      issue('Сужение бермы до '+width+' при требовании '+fmt(s.requiredWidth)+' м',s.berm?.[2]??p)
    if (!m || s.checked!==true || !Array.isArray(s.intersections) ||
        ![s.contour,s.toe,s.berm].every(curve) || ![s.bermWidth,s.requiredWidth].every(Number.isFinite))
      issue('Участок проверен не полностью')
    for (const hit of list(s.intersections)) issue('Пересечение · '+(hit.kind==='run'?'трасса ':'инфраструктура ')+hit.name,hit.point)
  }
  add('Замечания · '+issues.length,'gt-h')
  issues.forEach(args=>row(...args))
}
