import {bands} from './engine.mjs'
const warm=['#ffebb4','#ffda88','#ffc162','#ffa34c','#f88334','#e96329','#d34022','#b52823','#91172a','#67122b']
const gold=['#fff6af','#ffe57c','#ffcf55','#ffbb23','#eea210','#d68800','#b67000','#915300','#703c00','#492100']
const blue=['#c4e9fa','#9ed8fb','#76c0ef','#52a9e1','#338bce','#2272ad','#155a96','#11467d','#0a3367','#06254b']
const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16))
export function scale(o){
 const {mode,neg,pos,zero,smooth,alt}=o
 const stops=[]
 function color(d){
  if(mode===6)return '#188878'
  if(mode===1||mode===2)return '#acbfba'
  if(mode===5)d=Math.abs(d)
  if(Math.abs(d)<=zero||mode===3&&d<0||mode===4&&d>0)return '#f1eee2'
  const ramp=d<0?blue:alt?gold:warm,limit=d<0?neg:pos
  const u=Math.min(1,Math.abs(d)/limit)
  if(!smooth)return ramp[bands.findLastIndex(x=>x<=50*u)]
  const t=Math.sqrt(u)*9,i=Math.floor(t)
  return '#'+rgb(ramp[i]).map((v,k)=>Math.round(v+(rgb(ramp[Math.min(9,i+1)])[k]-v)*(t-i)).toString(16).padStart(2,'0')).join('')
 }
 if(mode===6)stops.push(['#188878','Обе'])
 else if(mode===1||mode===2)stops.push(['#acbfba',mode===1?'A':'B'])
 else{
  const levels=smooth?[0,5,15,30,50]:bands
  for(const sign of [1,-1]){
   if(sign===-1)stops.push(['#f1eee2','±'+zero])
   if(sign<0&&[3,5].includes(mode)||sign>0&&mode===4)continue
   for(const v of sign>0?[...levels].reverse():levels){
    const limit=sign>0?pos:neg,value=v*limit/50
    if(value<zero&&levels[levels.indexOf(v)+1]*limit/50<=zero)continue
    const edge=Math.max(value,zero)
    stops.push([color(sign*(edge+1e-7)),(sign>0?'+':'−')+Number(edge.toFixed(2))])
   }
  }
 }
 stops.push(['#b5c3c8','Нет данных'],['#913b91','Спорно'])
 return {color,stops}
}
// Orthographic software point raster. Each depth cell owns a pick ID.
export function paint(canvas,g,cam,o,lines,marks,line){
 const W=canvas.width,H=canvas.height,ctx=canvas.getContext('2d'),img=ctx.createImageData(W,H)
 const pixels=new Uint32Array(img.data.buffer),ids=new Int32Array(W*H).fill(-1)
 pixels.fill(0xffedf1f2)
 const {n,m,h,x,z,a,b}=g,{color}=scale(o),{mode}=o
 const tilt=cam.tilt?.61:1,rise=cam.tilt?.792:0
 const k=Math.min(W*.82/(n*h),H*.82/(m*h*tilt+rise*110))*cam.zoom
 const X=u=>W*.47+(u-cam.x)*k,Y=(v,y)=>H*.51+((v-cam.z)*tilt-(y-cam.y)*rise)*k
 const width=k*h,depth=width*tilt
 const lut=new Map()
 function ink(c,s){
  if(!lut.has(c))lut.set(c,rgb(c))
  const [r,g,b]=lut.get(c)
  const mix=v=>Math.min(255,(v*(1-o.alpha)+207*o.alpha)*s)|0
  return (255<<24)|(mix(b)<<16)|(mix(g)<<8)|mix(r)
 }
 for(let j=0;j<m;j++){
  const v=z+j*h
  for(let l=0;l<n;l++){
   const i=j*n+l,u=x+l*h,px=X(u),left=Math.max(0,Math.round(px-width/2)),right=Math.min(W,Math.round(px+width/2))
   if(left>=right)continue
   const ok=Number.isFinite(a[i]),top=Number.isFinite(b[i]),both=ok&&top
   const y=mode===1?a[i]:mode===2?b[i]:top?b[i]:a[i]
   const amb=a[i]===Infinity||b[i]===Infinity
   if(!Number.isFinite(y)&&!amb)continue
   const py=Y(v,Number.isFinite(y)?y:cam.y)
   const arr=mode===1||!top?a:b
   function boundary(dir){
    const q=i+dir*n,dy=arr[q]-y
    const join=both&&Number.isFinite(a[q])&&Number.isFinite(b[q])&&Math.abs(dy)<1.5*h
    return Math.round(py+(dir*depth-(join?rise*k*dy:0))/2)
   }
   const start=Math.max(0,boundary(-1)),end=Math.min(H,boundary(1))
   if(start>=end)continue
   const slope=(arr[i-1]-arr[i]+arr[i-n]-arr[i])/h
   const shade=1+Math.max(-.21,Math.min(.13,(slope||0)*.23))
   const c=amb?'#913b91':both||mode===1||mode===2?color(b[i]-a[i]):((j+l)%8<2?'#b5c3c8':'#ced8dc')
   const val=ink(c,shade)
   for(let row=start;row<end;row++){
    pixels.fill(val,row*W+left,row*W+right);ids.fill(i,row*W+left,row*W+right)
   }
  }
 }
 ctx.putImageData(img,0,0)
 function stroke(points,c,w){
  ctx.beginPath()
  for(const p of points)ctx.lineTo(...p)
  ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke()
 }
 if(lines&&![1,2,6].includes(mode))for(let i=0;i<lines.length;i+=7){
  const p=j=>[X(lines[j]),Y(lines[j+1],lines[j+2])]
  stroke([p(i+1),p(i+4)],lines[i]?'#192f4266':'#003935',lines[i]?.8:2.4)
 }
 if(line){
  const {b}=line
  for(const [s,t,y,h] of b.parts){
   const p=(d,e)=>{const [u,v]=b.line[0].map((x,i)=>x+d/b.L*(b.line[1][i]-x));return [X(u),Y(v,e)]}
   stroke([p(s,y),p(t,h)],'#103948',2)
  }
 }
 marks.forEach(({x,z,a,b},i)=>{
  const px=X(x),py=Y(z,b??a??cam.y)
  if(a!=null&&b!=null)stroke([[px,Y(z,a)],[px,py]],'#101f28',3)
  ctx.beginPath();ctx.arc(px,py,8,0,7);ctx.fillStyle='#112f40';ctx.fill()
  ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke()
  ctx.fillStyle='white';ctx.textAlign='center';ctx.fillText(i?i:'+',px,py+3)
 })
 return {ids,k,tilt}
}
