import {relief} from "./terrain.js"
import {colors,fmt} from './model.js'

function drawing(canvas){
  const W=canvas.clientWidth,H=canvas.clientHeight,d=Math.min(devicePixelRatio,2)
  if(canvas.width!==Math.round(W*d)||canvas.height!==Math.round(H*d)){
    canvas.width=Math.round(W*d)
    canvas.height=Math.round(H*d)
  }
  const c=canvas.getContext('2d')
  c.setTransform(d,0,0,d,0,0)
  c.clearRect(0,0,W,H)
  c.font='12px Arial'
  c.lineJoin=c.lineCap='round'
  function path(points,color,width=1,fill=false){
    c.beginPath()
    for(const p of points)c.lineTo(...p)
    if(fill){c.fillStyle=color;c.fill()}
    else {c.strokeStyle=color;c.lineWidth=width;c.stroke()}
  }
  function dot([x,y],r,color){
    c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill()
  }
  function label([x,y],str,bg='#102938'){
    const w=c.measureText(str).width+18
    x=Math.min(W-w-2,Math.max(1,x-w/2))
    y=Math.min(H-25,Math.max(1,y))
    c.fillStyle=bg;c.beginPath();c.roundRect(x,y,w,23,5);c.fill()
    c.fillStyle='white';c.fillText(str,x+9,y+16)
  }
  return {W,H,c,path,dot,label}
}

// Static geometry is redrawn only after a route, viewport or camera change.
const poses=new WeakMap()
const layers=new WeakMap()
function layer(canvas,c,model,key,render){
  const cached=layers.get(canvas)
  if(cached?.model===model&&cached.key===key&&cached.image.width===canvas.width){
    c.drawImage(cached.image,0,0,canvas.clientWidth,canvas.clientHeight)
    return
  }
  render()
  const image=cached?.image||document.createElement('canvas')
  image.width=canvas.width;image.height=canvas.height
  image.getContext('2d').drawImage(canvas,0,0)
  layers.set(canvas,{model,key,image})
}

const good=p=>p&&Number.isFinite(p[1])
export function overview(m){
  const a=m.nodes[0].p,b=m.nodes.at(-1).p
  return {yaw:Math.atan2(b[2]-a[2],b[0]-a[0]),pitch:.76,zoom:1}
}

export function scene(canvas,m,list,item,camera,station,row){
  const {W,H,c,path,dot,label}=drawing(canvas)
  const {yaw,pitch,zoom,center}=camera
  const cos=Math.cos(yaw),sin=Math.sin(yaw)
  const rotate=([x,y,z])=>[x*cos+z*sin,(z*cos-x*sin)*Math.sin(pitch)-y*Math.cos(pitch)]
  const last=poses.get(canvas)
  const points=last?.model===m&&last.yaw===yaw&&last.pitch===pitch?null:m.nodes.filter(n=>good(n.p)).map(n=>rotate(n.p))
  const bounds=!points?last.bounds:[0,1].map(i=>{
    const v=points.map(p=>p[i])
    return [v.reduce((a,b)=>Math.min(a,b)),v.reduce((a,b)=>Math.max(a,b))]
  })
  if(points)poses.set(canvas,{model:m,yaw,pitch,bounds})
  const scale=zoom*Math.min(...bounds.map(([a,b],i)=>(i?H-145:W-90)/(b-a+45)))
  const [u,v]=center?rotate(center):bounds.map(([a,b])=>(a+b)/2)
  const project=p=>{
    const [x,y]=rotate(p)
    return [W/2+(x-u)*scale,H/2+12+(y-v)*scale]
  }
  const key=[W,H,yaw,pitch,zoom,u,v,m.models?.length].join()
  layer(canvas,c,m,key,()=>{
    if(m.models?.length)relief(c,m.models,project,([x,y,z])=>(z*cos-x*sin)*Math.cos(pitch)+y*Math.sin(pitch),W,H)
    for(const other of list){
      if(other===item)continue
      for(const side of ['left','right']){
        const pts=other.r?.[side]?.points
        if(pts?.every(good))path(pts.map(project),'#57748a72')
      }
    }
    if(m.widths.length){
      const L=m.widths.map(a=>project(a.l)),R=m.widths.map(a=>project(a.b))
      path([...L,...[...R].reverse()],'#f9fdffcb',1,true)
      for(let i=0;i<L.length;i+=5)path([L[i],R[i]],'#c4dbe6')
      path(L,'#7096a9',1.4);path(R,'#7096a9',1.4)
    }
    const color=colors[m.analysis?.routeDifficulty]||'#17678c'
    for(let i=1;i<m.nodes.length;i++){
      const a=m.nodes[i-1].p,b=m.nodes[i].p
      if(good(a)&&good(b))path([project(a),project(b)],color,3)
    }
    for(const [n,str] of [[m.nodes[0],'Старт'],[m.nodes.at(-1),'Финиш']]){
      if(!good(n.p))continue
      const p=project(n.p)
      dot(p,6,'white');dot(p,4,color)
      if(zoom===1)label([p[0],p[1]+(str==='Старт'?-32:9)],str)
    }
  })
  if(row)path([project(row.l),project(row.b)],'#e4830f',4)
  if(station){
    const p=project(station.p)
    dot(p,14,'#ffc55466');dot(p,8,'white');dot(p,5,'#e4830f')
    label([p[0],p[1]-38],fmt(station.s)+' м')
  }
  return project
}

const ranges=new WeakMap()
export function graph(canvas,m,x0,span,selected,width){
  const {W,H,c,path,dot,label}=drawing(canvas)
  const data=width?m.widths:m.nodes
  const val=n=>width?n.w:n.p[1]
  if(!ranges.has(data)){
    let min=Infinity,max=-Infinity
    for(const n of data)if(Number.isFinite(val(n))){
      min=Math.min(min,val(n));max=Math.max(max,val(n))
    }
    ranges.set(data,[Math.floor(min),Math.max(Math.floor(min)+1,Math.ceil(max))])
  }
  const [low,high]=ranges.get(data)
  const X=s=>48+(W-72)*(s-x0)/span
  const Y=y=>H-29-(H-51)*(y-low)/(high-low)
  layer(canvas,c,m,[W,H,x0,span,width].join(),()=>{
    c.fillStyle='#516c7c'
    for(let i=0;i<=4;i++){
      const z=low+i*(high-low)/4
      path([[46,Y(z)],[W-22,Y(z)]],'#dce7ec')
      c.fillText(fmt(z,high-low<5?1:0),4,Y(z)+4)
    }
    const count=Math.max(2,Math.floor(W/120))
    for(let i=0;i<=count;i++){
      const x=x0+span*i/count
      c.fillText(fmt(x,span<10?1:0),X(x)-10,H-7)
    }
    c.save();c.beginPath();c.rect(46,0,W-68,H-24);c.clip()
    const fill=c.createLinearGradient(0,0,0,H)
    fill.addColorStop(0,'#8dc6dd88');fill.addColorStop(1,'#c7e4f433')
    for(let i=1;i<data.length;i++){
      const a=data[i-1],b=data[i]
      if(a.s>x0+span||b.s<x0)continue
      if(![val(a),val(b)].every(Number.isFinite)){
        c.fillStyle='#ffdeaa';c.fillRect(X(a.s),22,X(b.s)-X(a.s)+1,H-51);continue
      }
      const p=[X(a.s),Y(val(a))],q=[X(b.s),Y(val(b))]
      path([p,q,[q[0],H-29],[p[0],H-29]],fill,1,true)
      if(width||!m.analysis)path([p,q],'#17678c',2.5)
      else {
        // Split long edges at exact 3D classification breakpoints.
        const total=m.analysis.totalLengthMeters
        const start=m.reverse?total-b.h:a.h,end=m.reverse?total-a.h:b.h
        const pos=h=>{
          const f=((m.reverse?total-h:h)-a.h)/(b.h-a.h)
          return [p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1])]
        }
        for(let j=Math.floor(start/20);j<m.analysis.sections.length;j++){
          const section=m.analysis.sections[j]
          if(!section||section.startMeters>=end)break
          path([pos(Math.max(start,section.startMeters)),pos(Math.min(end,section.endMeters))],colors[section.difficulty],3)
        }
      }
    }
    c.restore()
    for(const n of [data[0],data.at(-1)])if(Number.isFinite(val(n))&&n.s>=x0&&n.s<=x0+span)
      dot([X(n.s),Y(val(n))],4,'#102938')
  })
  if(selected>=x0&&selected<=x0+span){
    const x=X(selected),n=width?data.find(a=>a.s===selected):m.at(selected)
    path([[x,17],[x,H-26]],'#d77d0b',1.5)
    if(n){dot([x,Y(val(n))],6,'white');dot([x,Y(val(n))],4,'#e4830f')}
    label([x,0],fmt(selected)+' м')
  }
  return x=>x0+(x-48)*span/(W-72)
}
