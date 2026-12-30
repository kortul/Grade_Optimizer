import {scale,paint} from './render.mjs'
export function download(f,g,cam,o,lines,pins,high,low,s,warning){
 const project='Светлое',sources=g.sources.map(({file,...m})=>m)
 const report={project,sources,method:g.method,version:g.version,x:g.x,z:g.z,n:g.n,m:g.m,h:g.h,units:'m, m²',direction:'B-A',warning,s,high,low,pins,display:o}
 const save=blob=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download='Светлое-'+sources[1].design+'-'+f.replace(' ','.').toLowerCase()
  if(!f.includes(' '))a.download='Светлое-'+sources[1].design+'.'+f.toLowerCase()
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 const stops=scale(o).stops
 if(f==='PNG'){
  const c=document.createElement('canvas'),map=document.createElement('canvas')
  c.width=2400;c.height=1697;map.width=2110;map.height=1380
  paint(map,g,cam,o,lines,[high,...pins])
  const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(map,32,140)
  function text(t,x,y,size=25){ctx.fillStyle='#173343';ctx.font=size+'px Arial';ctx.fillText(t,x,y,2320)}
  text(project+'   /   '+sources[1].label+' − '+sources[0].label+'    ·    '+document.querySelector('#mode').value,36,56,36)
  text('TIN · шаг '+g.h+' м    /    выборка '+low.d.toFixed(3)+' … '+high.d.toFixed(3)+' м    /    покрытие '+s.valid+' м² ('+s.percent.toFixed(2)+' %)',36,109)
  text('Шкала, м',2170,169)
  stops.forEach(([c,t],i)=>{ctx.fillStyle=c;ctx.fillRect(2170,200+i*52,38,40);text(t,2220,230+i*52)})
  sources.forEach((m,i)=>text(m.design+'   SHA-256 '+m.revision,36,1560+i*36))
  text(warning,36,1655)
  return c.toBlob(save)
 }
 if(f==='SVG')return save(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="240" height="800"><text x="10" y="20">Светлое · Δ, м</text>'+stops.map(([c,t],i)=>'<rect x="10" y="'+(35+i*30)+'" width="26" height="25" fill="'+c+'"/><text x="48" y="'+(53+i*30)+'">'+t+'</text>').join('')+'</svg>'],{type:'image/svg+xml'}))
 if(f==='JSON')return save(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
 const rows=f.startsWith('Т')?[high,low,...pins]:s.bins
 save(new Blob(['\ufeff'+[Object.keys(rows[0]),...rows.map(Object.values)].map(r=>r.join(';')).join('\r\n')],{type:'text/csv'}))
}
