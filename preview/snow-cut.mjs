import {DataTexture,RedFormat,NearestFilter,Vector3} from 'three'
import {uniform,positionWorld,texture} from 'three/tsl'

// A transient aperture in the ride materials. The indexed trail mesh
// supplies the actual walls and floor below the original terrain triangles.
// Texels encode contact elevation so an overpass cannot cut the lower run.
const SIZE=512, SCALE=32, HALF=SIZE/2, HEIGHT_SCALE=10
export class SnowCut {
  constructor(){
    this.data=new Uint8Array(SIZE*SIZE)
    this.map=new DataTexture(this.data,SIZE,SIZE,RedFormat)
    this.map.minFilter=this.map.magFilter=NearestFilter
    this.map.needsUpdate=true
    this.center=uniform(new Vector3())
    this.active=false
  }
  keepSurface(){
    const local=positionWorld.sub(this.center)
    const uv=local.xz.mul(SCALE/SIZE).add(.5)
    const code=texture(this.map,uv).r.mul(255)
    return code.lessThan(.5).or(code.sub(128).sub(local.y.mul(HEIGHT_SCALE)).abs().greaterThan(2.4))
  }
  reset(){
    if(!this.active)return
    this.data.fill(0)
    this.map.needsUpdate=true
    this.active=false
  }
  rebuild(samples){
    const tail=samples.at(-1)
    if(!tail)return this.reset()
    const c=this.center.value
    // Align texels to the world, not the moving skier.
    c.set(Math.round(tail.position.x),Math.round(tail.position.y),Math.round(tail.position.z))
    this.data.fill(0)
    for(let i=samples.length-1;i>0;i--){
      const b=samples[i],a=samples[i-1]
      if(tail.odometer-a.odometer>7)break
      if(!b.connectFromPrevious)continue
      if(!a.cut||!b.cut)continue
      for(let j=0;j<2;j++)this.stamp(a.cut[j],b.cut[j])
    }
    this.map.needsUpdate=true
    this.active=true
  }
  stamp(a,b){
    const c=this.center.value
    const x=(a.x-c.x)*SCALE+HALF, z=(a.z-c.z)*SCALE+HALF
    const dx=(b.x-a.x)*SCALE,dz=(b.z-a.z)*SCALE
    const length2=dx*dx+dz*dz
    if(length2<1e-6)return
    const pad=Math.max(a.radius,b.radius)*SCALE+1
    const x0=Math.max(1,Math.floor(x+Math.min(0,dx)-pad)),x1=Math.min(SIZE-2,x+Math.max(0,dx)+pad)
    const z0=Math.max(1,Math.floor(z+Math.min(0,dz)-pad)),z1=Math.min(SIZE-2,z+Math.max(0,dz)+pad)
    for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
      const u=i+.5-x,v=j+.5-z
      const t=Math.max(0,Math.min(1,(u*dx+v*dz)/length2))
      const r=(a.radius+(b.radius-a.radius)*t)*SCALE
      if((u-t*dx)**2+(v-t*dz)**2>r*r)continue
      this.data[j*SIZE+i]=Math.round(128+HEIGHT_SCALE*(a.y+(b.y-a.y)*t-c.y))
    }
  }
  dispose(){this.map.dispose()}
}
