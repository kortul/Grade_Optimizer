import {parkingMask} from './parking-clearance.mjs'
// Preview only. All queries are in world XZ metres, never in mesh-local units.
export function activePistes(assets,layer){
  return assets.filter(a=>a.root?.isObject3D&&a.meta?.category==='slope'&&
    (a.meta.phase==='stage_2'?layer==='queue2':
      a.meta.phase!=='analysis'&&a.meta.visible!==false))
}
function triangles(T,root,visit){
  root.updateWorldMatrix(true,true)
  const a=new T.Vector3(),b=a.clone(),c=a.clone()
  root.traverse(o=>{
    if(!o.isMesh||!o.geometry.attributes.position)return
    const {index,attributes:{position:p}}=o.geometry
    const count=index?index.count:p.count
    const read=(v,i)=>v.fromBufferAttribute(p,index?index.getX(i):i).applyMatrix4(o.matrixWorld)
    for(let i=0;i+2<count;i+=3)visit(read(a,i),read(b,i+1),read(c,i+2))
  })
}
function distanceSq(x,z,a,b){
  const u=b.x-a.x,v=b.z-a.z
  const t=Math.max(0,Math.min(1,((x-a.x)*u+(z-a.z)*v)/(u*u+v*v||1)))
  return (x-a.x-t*u)**2+(z-a.z-t*v)**2
}
function random(i){
  i=Math.imul(i^(i>>>16),0x7feb352d)
  i=Math.imul(i^(i>>>15),0x846ca68b)
  return ((i^(i>>>16))>>>0)/4294967296
}
export function sampleForest(T,terrain,bounds,pistes,minY,records,layer){
  // Maximum billboard half-width 14.6 * 1.08 * .64 / 2, rounded up.
  const pad=5.1, x0=bounds.min.x,z0=bounds.min.z
  const step=Math.max(9,Math.max(bounds.max.x-x0,bounds.max.z-z0)/750)
  const w=Math.ceil((bounds.max.x-x0)/step),h=Math.ceil((bounds.max.z-z0)/step)
  const n=w*h,x=new Float64Array(n),z=new Float64Array(n)
  const y=new Float64Array(n).fill(-Infinity),d=new Float32Array(n).fill(Infinity)
  for(let i=0;i<n;i++){
    x[i]=x0+(i%w+.14+.72*random(i*2+37))*step
    z[i]=z0+(Math.floor(i/w)+.14+.72*random(i*2+38))*step
  }
  // Rasterize directly at jittered sample positions. A triangle's bounding
  // rectangle limits iteration only and is never itself an exclusion mask.
  function raster(block){
    const margin=block?pad:0
    return (a,b,c)=>{
      const x1=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-margin-x0)/step))
      const x2=Math.min(w-1,Math.floor((Math.max(a.x,b.x,c.x)+margin-x0)/step))
      const z1=Math.max(0,Math.floor((Math.min(a.z,b.z,c.z)-margin-z0)/step))
      const z2=Math.min(h-1,Math.floor((Math.max(a.z,b.z,c.z)+margin-z0)/step))
      const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-a.x,vz=c.z-a.z,det=ux*vz-uz*vx
      if(!block&&Math.abs(det)<1e-10)return
      for(let j=z1;j<=z2;j++)for(let i=j*w+x1;i<=j*w+x2;i++){
        if(d[i]===0)continue
        const dx=x[i]-a.x,dz=z[i]-a.z
        const u=(dx*vz-dz*vx)/det,v=(dz*ux-dx*uz)/det
        const inside=u>=0&&v>=0&&u+v<=1
        if(block){
          if(inside||distanceSq(x[i],z[i],a,b)<=pad*pad||
             distanceSq(x[i],z[i],b,c)<=pad*pad||distanceSq(x[i],z[i],c,a)<=pad*pad)d[i]=0
        }else if(inside)y[i]=Math.max(y[i],a.y+u*(b.y-a.y)+v*(c.y-a.y))
      }
    }
  }
  for(const a of pistes)triangles(T,a.root,raster(true))
  triangles(T,terrain,raster(false))
  // Approximate distance is for density only. The exact exclusion above always wins.
  for(const s of [1,-1]){
    for(let i=s===1?0:n-1;i>=0&&i<n;i+=s){
      const col=i%w,prev=i-s*w
      if(col-s>=0&&col-s<w)d[i]=Math.min(d[i],d[i-s]+step)
      if(prev<0||prev>=n)continue
      d[i]=Math.min(d[i],d[prev]+step)
      if(col>0)d[i]=Math.min(d[i],d[prev-1]+step*Math.SQRT2)
      if(col<w-1)d[i]=Math.min(d[i],d[prev+1]+step*Math.SQRT2)
    }
  }
  const points=[]
  for(let i=0;i<n;i++)if(d[i]>0&&y[i]>=minY&&(d[i]<=135||random(i+973)<.04))
    points.push({x:x[i],y:y[i],z:z[i],edgeDistance:d[i],order:random(i+673)})
  points.sort((a,b)=>a.order-b.order)
  return records?.length?points.concat(pocketSeeds(T,terrain,pistes,records,layer,minY)):points
}

// Extra saplings between real piste boundaries. The full mound footprint
// includes non-skiable land, so it cannot be used as a clearing here.
function pocketSeeds(T,terrain,pistes,records,layer,minY){
  const curves=[],sites=new Map()
  for(const s of records){
    if(layer!=='queue2'&&s.queue==='queue2')continue
    const l=s.left?.points,r=s.right?.points
    if(!l?.length||!r?.length)return []
    curves.push({points:l.concat([...r].reverse()),closed:true})
    const id=curves.length
    for(const line of [l,r])for(let n=1;n<line.length;n++){
      const [x,,z]=line[n-1],[u,,v]=line[n]
      const steps=Math.max(1,Math.ceil(Math.hypot(u-x,v-z)/6))
      for(let j=0;j<=steps;j++){
        const a=Math.round((x+(u-x)*j/steps)/6),b=Math.round((z+(v-z)*j/steps)/6)
        for(let i=a-4;i<=a+4;i++)for(let k=b-4;k<=b+4;k++){
          const key=i*65536+k,prev=sites.get(key)
          if(!prev)sites.set(key,{i,k,id})
          else if(prev.id!==id)prev.shared=true
        }
      }
    }
  }
  const blocked=parkingMask({curves})
  const cells=new Map(),points=[]
  for(const [key,{i,k,shared}] of sites){
    if(!shared)continue
    const x=i*6+3*(random(key)-.5),z=k*6+3*(random(key+151)-.5)
    if(blocked(x,z))continue
    const p={x,z,y:-Infinity,pocket:true,edgeDistance:6,order:random(key+51)}
    points.push(p)
    const cell=Math.floor(x/12)*65536+Math.floor(z/12)
    if(!cells.has(cell))cells.set(cell,[])
    cells.get(cell).push(p)
  }
  function drape(a,b,c){
    const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-a.x,vz=c.z-a.z,det=ux*vz-uz*vx
    if(Math.abs(det)<1e-8)return
    const right=Math.floor(Math.max(a.x,b.x,c.x)/12),bottom=Math.floor(Math.max(a.z,b.z,c.z)/12)
    for(let i=Math.floor(Math.min(a.x,b.x,c.x)/12);i<=right;i++)
      for(let j=Math.floor(Math.min(a.z,b.z,c.z)/12);j<=bottom;j++){
        const list=cells.get(i*65536+j)
        if(!list)continue
        for(const p of list){
          const dx=p.x-a.x,dz=p.z-a.z
          const u=(dx*vz-dz*vx)/det,v=(dz*ux-dx*uz)/det
          if(u>=0&&v>=0&&u+v<=1)p.y=Math.max(p.y,a.y+u*(b.y-a.y)+v*(c.y-a.y))
        }
      }
  }
  triangles(T,terrain,drape)
  for(const a of pistes)triangles(T,a.root,drape)
  return points.filter(p=>p.y>=minY).sort((a,b)=>a.order-b.order)
}
