import {BufferGeometry,BufferAttribute,Mesh,DynamicDrawUsage,Vector3,DataTexture,RepeatWrapping,LinearFilter,LinearMipmapLinearFilter} from 'three'
import {uniform,texture,positionLocal,vec3} from 'three/tsl'

// Periodic deposition field. R = height, GB = slopes, A = broken crust.
// One tile shared across all snow materials, including the moving detail mesh.
let cachedTile
function bake(size){
  const count=size*size, h=new Float32Array(count),bytes=new Uint8Array(count*4)
  const smooth=t=>t*t*(3-2*t)
  function noise(x,z,w,d){
    const i=Math.floor(x),j=Math.floor(z),a=smooth(x-i),b=smooth(z-j)
    function sample(u,v){
      let n=Math.imul((u&(w-1))+((v&(d-1))<<10)+w*711,1577334677)
      n=Math.imul(n^(n>>>13),1398269)
      return ((n^(n>>>16))&65535)/65535
    }
    return (1-b)*((1-a)*sample(i,j)+a*sample(i+1,j))+b*((1-a)*sample(i,j+1)+a*sample(i+1,j+1))
  }
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size,v=j/size,k=j*size+i
    const bank=noise(u*8,v*8,8,8),chop=noise(u*64,v*64,64,64)
    const warp=(bank-.5)*.064+(chop-.5)*.004
    const crest=noise(u*16,(v+warp)*64,16,64)
    const flake=noise(u*128,v*128,128,128)
    const rim=Math.max(0,1-Math.abs(crest-.43)*4)
    h[k]=.4*bank+.23*crest+.19*rim*rim+.12*chop+.06*flake
    bytes[4*k+3]=255*(.55*chop+.45*flake)
  }
  for(let k=0;k<count;k++){
    const x=k%size
    bytes[4*k]=255*h[k]
    bytes[4*k+1]=128+127*Math.tanh(5*(h[x?k-1:k+size-1]-h[x===size-1?k-size+1:k+1]))
    bytes[4*k+2]=128+127*Math.tanh(5*(h[(k+count-size)%count]-h[(k+size)%count]))
  }
  return bytes
}
export function deposition(size=512){
  const bytes=size===512?(cachedTile??=bake(size)):bake(size)
  const map=new DataTexture(bytes,size,size)
  map.wrapS=map.wrapT=RepeatWrapping
  map.magFilter=LinearFilter
  map.minFilter=LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

// Rasterise only nearby triangles from the immutable skier lookup. Never
// interpolate across missing snow, a change of surface or a vertical step.
const N=81, M=N*N, STEP=.2
export function makeMantle(root,materials,frames,tileMeters,map){
  const center=uniform(new Vector3())
  const geometry=new BufferGeometry()
  const attr=(Type,n,k)=>new BufferAttribute(new Type(n*k),k).setUsage(DynamicDrawUsage)
  const pos=attr(Float32Array,M,3),norm=attr(Float32Array,M,3),uv=attr(Float32Array,M,2)
  const idx=attr(Uint16Array,(N-1)**2*6,1)
  geometry.setAttribute('position',pos).setAttribute('normal',norm).setAttribute('uv',uv).setIndex(idx)
  const patch=new Mesh(geometry,materials.values().next().value)
  patch.name='Wind deposited snow'
  patch.receiveShadow=true
  patch.visible=false
  patch.frustumCulled=false
  patch.userData.physicsCollision=false
  root.add(patch)
  const copies=new Map()
  function material(kind){
    if(copies.has(kind))return copies.get(kind)
    const m=materials.get(kind).clone()
    const near=positionLocal.xz.sub(center.xz).length()
    const fade=near.smoothstep(5,7).oneMinus().mul(near.smoothstep(.35,1.1))
    const bed=texture(map,positionLocal.xz.div(9)).level(1).r
    const height=bed.mul(kind==='groomed' ? .038 : .135).add(.004)
    m.positionNode=positionLocal.add(vec3(0,height.mul(fade).sub(.004),0))
    copies.set(kind,m)
    return m
  }
  let lastKey='',lastGrid
  const valid=new Uint8Array(M)
  function update(skier){
    const g=skier?.terrainLookup,hit=skier?.nextGroundSample?.hit,kind=hit?.snowKind
    const frame=frames.get(hit?.surfaceName)
    if(!g||!materials.has(kind)||skier.liftRide||!skier.active||(kind==='groomed'&&!frame)){
      patch.visible=false
      return
    }
    center.value.copy(skier.position)
    const {x,y,z}=skier.position,ox=Math.round(x)-8,oz=Math.round(z)-8
    const key=[ox,oz,kind,hit.surfaceName].join('/')
    patch.visible=true
    if(key===lastKey&&g===lastGrid)return
    lastKey=key;lastGrid=g
    patch.material=material(kind)
    valid.fill(0)
    const seen=new Set()
    const left=Math.max(0,Math.floor((ox-g.minX)/g.cellSizeX)),right=Math.min(g.cols-1,Math.floor((ox+16-g.minX)/g.cellSizeX))
    const top=Math.max(0,Math.floor((oz-g.minZ)/g.cellSizeZ)),bottom=Math.min(g.rows-1,Math.floor((oz+16-g.minZ)/g.cellSizeZ))
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const bucket=g.cells[j*g.cols+i]
      if(!bucket)continue
      for(const t of bucket){
        if(t.snowKind!==kind||t.surfaceName!==hit.surfaceName||seen.has(t))continue
        seen.add(t)
        const x0=Math.max(0,Math.ceil((Math.min(t.ax,t.bx,t.cx)-ox)/STEP)),x1=Math.min(N-1,(Math.max(t.ax,t.bx,t.cx)-ox)/STEP)
        const z0=Math.max(0,Math.ceil((Math.min(t.az,t.bz,t.cz)-oz)/STEP)),z1=Math.min(N-1,(Math.max(t.az,t.bz,t.cz)-oz)/STEP)
        for(let v=z0;v<=z1;v++)for(let u=x0;u<=x1;u++){
          const px=ox+u*STEP,pz=oz+v*STEP,k=v*N+u
          const a=((t.bz-t.cz)*(px-t.cx)+(t.cx-t.bx)*(pz-t.cz))/t.den
          const b=((t.cz-t.az)*(px-t.cx)+(t.ax-t.cx)*(pz-t.cz))/t.den
          if(a< -1e-6||b< -1e-6||a+b>1.000001)continue
          const py=t.ay*a+t.by*b+t.cy*(1-a-b)
          if(Math.abs(py-y)>12||valid[k]&&pos.getY(k)>=py)continue
          valid[k]=1
          pos.setXYZ(k,px,py,pz)
          norm.setXYZ(k,t.fnx,t.fny,t.fnz)
          if(frame){
            const d=frame.downhillWorld,r=frame.acrossSlopeWorld
            uv.setXY(k,(px*d[0]+py*d[1]+pz*d[2])/tileMeters,(px*r[0]+py*r[1]+pz*r[2])/tileMeters)
          }
        }
      }
    }
    let n=0
    for(let j=0;j<N-1;j++)for(let i=0;i<N-1;i++){
      const k=j*N+i
      if(!(valid[k]&&valid[k+1]&&valid[k+N]&&valid[k+N+1]))continue
      const h=pos.getY(k)
      if(Math.max(Math.abs(h-pos.getY(k+1)),Math.abs(h-pos.getY(k+N)),Math.abs(h-pos.getY(k+N+1)))>.36)continue
      idx.setXYZ(n,k,k+N,k+1);idx.setXYZ(n+3,k+1,k+N,k+N+1);n+=6
    }
    geometry.setDrawRange(0,n)
    for(const a of [pos,norm,uv,idx])a.needsUpdate=true
  }
  return {patch,update,dispose(){
    patch.removeFromParent()
    geometry.dispose()
    for(const m of copies.values())m.dispose()
  }}
}
