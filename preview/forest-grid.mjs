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
export function sampleForest(T,terrain,bounds,pistes,minY){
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
  return points.sort((a,b)=>a.order-b.order)
}
