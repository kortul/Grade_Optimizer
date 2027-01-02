import {DataTexture,LinearFilter,Vector2,Vector3} from 'three'
import {texture,uniform,positionWorld} from 'three/tsl'

// World-aligned metre samples. Only complete tiles are published to the GPU.
// Channels: local concavity, snow deposition at piste edges, sun obstruction,
// and validity. The outer ring supplies context for the horizon queries.
const N=160, HALF=N/2, R=16
const clamp=x=>Math.min(1,Math.max(0,x))
const rays=[[1,0],[0,1],[1,1],[1,-1]]
export function* buildShelter(g,ox,oz,light,out){
  const h=new Float32Array(N*N).fill(-Infinity),kind=new Uint8Array(N*N)
  const ix=Math.max(0,Math.floor((ox-g.minX)/g.cellSizeX))
  const iz=Math.max(0,Math.floor((oz-g.minZ)/g.cellSizeZ))
  const ex=Math.min(g.cols-1,Math.floor((ox+N-g.minX)/g.cellSizeX))
  const ez=Math.min(g.rows-1,Math.floor((oz+N-g.minZ)/g.cellSizeZ))
  const seen=new Set()
  let ticks=0
  for(let j=iz;j<=ez;j++)for(let i=ix;i<=ex;i++){
    const bucket=g.cells[j*g.cols+i]
    if(!bucket)continue
    for(const t of bucket){
      if(!t.snowKind||seen.has(t))continue
      seen.add(t)
      if(++ticks%256===0)yield
      const x0=Math.max(0,Math.ceil(Math.min(t.ax,t.bx,t.cx)-ox)),x1=Math.min(N-1,Math.max(t.ax,t.bx,t.cx)-ox)
      const z0=Math.max(0,Math.ceil(Math.min(t.az,t.bz,t.cz)-oz)),z1=Math.min(N-1,Math.max(t.az,t.bz,t.cz)-oz)
      const groomed=t.snowKind==='groomed'
      for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
        const dx=x+ox-t.cx,dz=z+oz-t.cz,k=z*N+x
        const a=((t.bz-t.cz)*dx+(t.cx-t.bx)*dz)/t.den
        const b=((t.cz-t.az)*dx+(t.ax-t.cx)*dz)/t.den
        if(a< -1e-6||b< -1e-6||a+b>1.000001)continue
        const y=t.ay*a+t.by*b+t.cy*(1-a-b)
        if(y>h[k]+.015||groomed&&y>=h[k]-.015){
          h[k]=y;kind[k]=groomed?1:2
        }
      }
    }
  }
  out.fill(0)
  const flat=Math.hypot(light.x,light.z),rise=light.y/Math.max(.001,flat)
  const horizon=[]
  if(flat>.001&&rise>0&&rise<1.6){
    for(const d of [2,4,7,10,15]){
      const x=light.x*d/flat,z=light.z*d/flat
      const a=Math.floor(x),b=Math.floor(z)
      horizon.push({offset:b*N+a,u:x-a,v:z-b,d})
    }
  }
  for(let j=R;j<N-R;j++){
    if(j%4===0)yield
    for(let i=R;i<N-R;i++){
      const k=j*N+i
      if(!kind[k])continue
      let valley=0,edge=0,shadow=0
      for(const [x,z] of rays){
        const step=x+z*N,scale=x&&z ? .7071 : 1
        for(const d of [2,6,14]){
          const a=h[k+d*step],b=h[k-d*step]
          if(Number.isFinite(a+b))valley+=Math.max(0,(a+b-2*h[k])*scale/d)
        }
        if(kind[k]===1){
          for(let d=1;d<=4;d++){
            if(kind[k+step*d]===2||kind[k-step*d]===2){
              edge=Math.max(edge,1-(d-1)/(4*scale))
              break
            }
          }
        }
      }
      for(const {offset,u,v,d} of horizon){
        const q=k+offset
        const near=h[q]*(1-u)+h[q+1]*u,far=h[q+N]*(1-u)+h[q+N+1]*u
        if(Number.isFinite(near+far))shadow=Math.max(shadow,((near*(1-v)+far*v-h[k])/d-rise-.012)*10)
      }
      out[k*4]=255*clamp(valley*.68)
      out[k*4+1]=255*edge
      out[k*4+2]=255*clamp(shadow)
      out[k*4+3]=255
    }
  }
}

export function snowShelter(sun){
  const map=new DataTexture(new Uint8Array(N*N*4),N,N)
  map.minFilter=map.magFilter=LinearFilter
  map.needsUpdate=true
  let staging=new Uint8Array(N*N*4),job=null,grid=null
  const origin=uniform(new Vector2()),eye=uniform(new Vector2())
  const local=positionWorld.xz.sub(origin)
  const tex=texture(map,local.add(.5).div(N))
  const falloff=positionWorld.xz.sub(eye).length().smoothstep(27,45).oneMinus()
  const coverage=local.sub(HALF).abs()
  const sample=tex.rgb.mul(tex.a).mul(falloff).mul(coverage.x.max(coverage.y).smoothstep(56,63).oneMinus())
  const dir=new Vector3(),previous=new Vector3()
  let x,z
  function update(skier){
    if(!skier?.terrainLookup||!skier.active||skier.liftRide)return
    eye.value.set(skier.position.x,skier.position.z)
    dir.subVectors(sun.position,sun.target.position).normalize()
    const nx=Math.round(eye.value.x/24)*24-HALF,nz=Math.round(eye.value.y/24)*24-HALF
    if(grid!==skier.terrainLookup){grid=skier.terrainLookup;job=null;x=undefined;origin.value.set(1e6,1e6)}
    if(!job&&(nx!==x||nz!==z||dir.distanceToSquared(previous)>.0004)){
      x=nx;z=nz;previous.copy(dir)
      job=buildShelter(grid,x,z,previous,staging)
    }
    if(!job)return
    const end=performance.now()+.75
    do{
      if(job.next().done){
        const buffer=staging;staging=map.image.data
        map.image.data=buffer
        map.needsUpdate=true
        origin.value.set(x,z)
        job=null
        break
      }
    }while(performance.now()<end)
  }
  return {sample,update,dispose:()=>map.dispose()}
}
