import {at,method} from './core.mjs'
export const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—'
const safe=s=>String(s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;')
export function summary({a,b,r}){
  const extreme=p=>p?fmt(p[1])+' м на '+fmt(p[0])+' м':'—'
  return 'Длина разреза '+fmt(a.L)+' м　 Покрытие '+fmt(r.known)+' м'+(b&&r.known?
    '　 Выше +'+fmt(r.positive)+' м²　 Ниже '+fmt(r.negative)+' м²　 Баланс '+fmt(r.net)+' м²　 Макс. '+extreme(r.max)+'　 Мин. '+extreme(r.min):'')
}
export function warning({a,b,r}){
  return (r.gaps.length?'Частичное покрытие · серый фон — нет однозначных данных. ':'')+
    (b?'Пробный расчёт по сетке · Δ = '+b.meta.label+' − '+a.meta.label+'. Площадь сечения, не объём. ':'')+
    (a.walls.length||b?.walls.length?'Вертикальные грани исключены из замеров. ':'')+
    (b?.meta.design.startsWith('stage')?'Полигоны разбиты в плане, часть граней исключена.':'')
}
export function read({a,b},s){
  const y=at(a,s),Y=b?at(b,s):null
  return 'Станция '+fmt(s)+' м　 '+a.meta.label+' '+fmt(y)+' м'+(b?'　 '+b.meta.label+' '+fmt(Y)+' м　 Δ '+fmt(y===null||Y===null?null:Y-y)+' м':'')
}
export function fit({a,b},W,H){
  const ys=[...a.parts,...b?.parts||[]].flatMap(p=>p.slice(2))
  const lo=ys.length?Math.min(...ys):0,hi=ys.length?Math.max(...ys):1
  return {x:a.L/2,y:(lo+hi)/2,k:(W-78)/a.L,v:(H-64)/Math.max(1,hi-lo)}
}
export function chart(data,W,H,view,show=[true,true],marks=[]){
  const {a,b,r}=data,{x,y,k,v}=view
  const X=s=>52+(W-68)/2+(s-x)*k,Y=h=>(H-10)/2-(h-y)*v
  const station=px=>x+(px-52-(W-68)/2)/k
  const ratio='Вертикаль ×'+fmt(v/k)
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" font-family="Arial" font-size="11" fill="#345464"><rect width="100%" height="100%" fill="white"/>'
  const path=(d,color,w=1,dash='')=>'<path d="'+d+'" stroke="'+color+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'" fill="none"/>'
  const txt=(x,y,s,anchor='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+s+'</text>'
  svg+=txt(6,13,'Y, м','start')+txt(W-8,13,ratio,'end')+txt(W-5,H-5,'м','end')
  function ticks(lo,hi,spacing,draw){
    const p=10**Math.floor(Math.log10(spacing)),step=p*[1,2,5,10].find(t=>t*p>=spacing)
    for(let i=Math.ceil(lo/step);i<=hi/step;i++)draw(i*step,fmt(i*step,Math.max(0,-Math.floor(Math.log10(step)))))
  }
  ticks(station(52),station(W-16),65/k,(s,label)=>{
    svg+=path('M'+X(s)+' 18V'+(H-25),'#e0eaee')+txt(X(s),H-6,label)
  })
  const dy=(H-50)/2/v
  ticks(y-dy,y+dy,30/v,(h,label)=>{
    svg+=path('M52 '+Y(h)+'H'+(W-16),'#e0eaee')+txt(46,Y(h)+4,label,'end')
  })
  svg+='<clipPath id="plot"><rect x="52" y="16" width="'+(W-68)+'" height="'+(H-40)+'"/></clipPath><g clip-path="url(#plot)">'
  for(const [l,h] of r.gaps)svg+='<rect x="'+X(l)+'" width="'+((h-l)*k)+'" height="'+H+'" fill="#bbc6d050"/>'
  if(b&&show.every(Boolean)){
    for(const [l,h,z,Z,d,D] of r.pieces)
      svg+='<polygon shape-rendering="crispEdges" points="'+[[X(l),Y(z)],[X(h),Y(Z)],[X(h),Y(Z+D)],[X(l),Y(z+d)]].join(' ')+'" fill="'+(d+D>0?'#f7c889':'#95c7ed')+'"/>'
  }
  for(const [i,p] of [a,b].entries())if(p&&show[i]){
    svg+=path(p.parts.map(([l,h,z,Z])=>'M'+X(l)+' '+Y(z)+'L'+X(h)+' '+Y(Z)).join(''),i?'#007879':'#344a63',2,i?'':'6 2')
    for(const [l,h,z,Z] of p.walls)svg+=path('M'+X(l)+' '+Y(z)+'V'+Y(Z),'#a04231',2)
  }
  if(b&&show.every(Boolean))for(const s of r.zeros){
    const z=at(a,s)
    if(z!==null)svg+='<circle cx="'+X(s)+'" cy="'+Y(z)+'" r="3" fill="#a45b13"/>'
  }
  for(const [s,t] of [[0,'А'],[a.L,'Б']])svg+=path('M'+X(s)+' 16V'+H,'#849aa5')+txt(X(s),27,t)
  for(const [s,h] of marks)svg+='<circle cx="'+X(s)+'" cy="'+Y(h)+'" r="4" fill="#ba432f"/>'
  if(marks.length===2)svg+=path('M'+marks.map(([s,h])=>[X(s),Y(h)]).join('L'),'#ba432f',2)
  if(!r.known)svg+=txt(W/2,H/2,'Нет данных для совмещения')
  svg+='</g><path id="cursor" stroke="#c6482e" stroke-width="1.5"/></svg>'
  return {svg,X,Y,station,ratio}
}
export function sheet(data,name,ratio){
  const {a,b}=data,W=1320,H=540,view=fit(data,W,H)
  if(ratio>0)view.v=view.k*ratio
  const label=(y,s,size=16)=>'<text x="40" y="'+y+'" font-size="'+size+'">'+safe(s)+'</text>'
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="990" viewBox="0 0 1400 990" font-family="Arial" fill="#173746"><rect width="100%" height="100%" fill="white"/>'
  svg+=label(54,'СВЕТЛОЕ    /    ПОПЕРЕЧНЫЙ РАЗРЕЗ     •     '+method)+label(106,name,26)+label(145,summary(data))
  svg+='<g transform="translate(40,170)">'+chart(data,W,H,view).svg+'</g>'
  svg+=label(740,'Станция, м    •    Отметка Y, м    •    X '+fmt(view.k,4)+' пикс./м    •    Y '+fmt(view.v,4)+' пикс./м    •    Вертикаль ×'+fmt(view.v/view.k)+'    •    Печать без фиксированного масштаба')
  svg+=label(775,'А → Б (X, Z), м    '+data.line.map(p=>p.map(x=>fmt(x,3)).join(', ')).join('   →   ')+'     •     Пересечение треугольников вертикальной плоскостью')
  for(const [i,p] of [a,b].entries())if(p)svg+=label(820+i*38,(i?'Сплошная':'Штриховая')+'   /   '+p.meta.label+'   /   '+p.meta.id+'   /   SHA-256 '+p.meta.revision,14)
  return svg+label(915,warning(data),12)+label(953,'Локальная система · расчёт в браузере · оранжевый — выше, голубой — ниже · геотехническая оценка не выполнялась',14)+'</svg>'
}
export function csv(data,name){
  const {a,b,r}=data
  const stations=new Set([0,a.L,...r.zeros])
  for(const p of [a,b])if(p)for(const [x,X] of [...p.parts,...p.walls]){stations.add(x);stations.add(X)}
  const rows=[['Разрез',name],['Метод',method],['Примечания',warning(data)],['Покрытие, м',r.known]]
  for(const p of [a,b])if(p)rows.push([p.meta.label,p.meta.id,p.meta.revision,p.meta.publication])
  for(const [x,X] of r.gaps)rows.push(['Нет данных, м',x,X])
  rows.push(['Станция, м',a.meta.label+', м',(b?.meta.label||'Второй слой')+', м','Разность, м'])
  for(const s of [...stations].sort((a,b)=>a-b)){
    const y=at(a,s),Y=b?at(b,s):null
    rows.push([s,y,Y,y===null||Y===null?null:Y-y])
  }
  return '\ufeff'+rows.map(row=>row.map(x=>'"'+(typeof x==='string'&&/^[\s=+@-]/.test(x)?"'":'')+String(x??'').split('"').join('""')+'"').join(';')).join('\r\n')
}
