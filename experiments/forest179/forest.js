import * as T from 'three/webgpu'
import {attribute, cameraPosition, positionGeometry, texture, uv, vec3, vec2, normalize} from 'three/tsl'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

const V=T.Vector3, up=new V(0,1,0), q=new T.Quaternion(), matrix=new T.Matrix4(), pos=new V(), scale=new V()
const plane=new T.PlaneGeometry()
const cross=mergeGeometries([plane,plane.clone().rotateY(Math.PI/2)])
// Folded radial foliage with real depth. Preserve the atlas silhouette and vary yaw per tree.
function spruce(n){
  const cards=[]
  for(let i=0;i<n;i++){
    const g=new T.PlaneGeometry(1,1,6,6),a=g.attributes.position
    for(let j=0;j<a.count;j++){
      const x=a.getX(j),y=a.getY(j)
      a.setZ(j,Math.abs(x)*(.5-y)*.36*(i%2?1:-1))
    }
    g.computeVertexNormals()
    cards.push(g.rotateY(Math.PI*i/n))
  }
  return mergeGeometries(cards)
}
const shapes=[null,plane,cross,spruce(3),spruce(5),new T.CircleGeometry(.31,10).rotateX(-Math.PI/2).translate(0,-.49,0)]
export function materials(image){
  if(image.width!==1632||image.height!==1200) throw Error('Atlas changed')
  const pixels=new Uint8Array(408*600*4*8)
  const maps=Array.from({length:8},(_,i)=>{
    const c=document.createElement('canvas')
    c.width=408;c.height=600
    const ctx=c.getContext('2d')
    ctx.drawImage(image,i%4*408,Math.floor(i/4)*600,408,600,0,0,408,600)
    const rgba=ctx.getImageData(0,0,408,600).data
    pixels.set(rgba,i*rgba.length)
    const t=new T.CanvasTexture(c)
    t.colorSpace=T.SRGBColorSpace
    return t
  })
  const array=new T.DataArrayTexture(pixels,408,600,8)
  Object.assign(array,{colorSpace:T.SRGBColorSpace,generateMipmaps:true,minFilter:T.LinearMipMapLinearFilter,magFilter:T.LinearFilter,needsUpdate:true})
  const opts={side:T.DoubleSide,roughness:.98,alphaTest:.1,alphaToCoverage:true,emissive:0xffffff,emissiveIntensity:.275}
  const existing=maps.map(map=>new T.MeshStandardMaterial({...opts,map,emissiveMap:map}))
  const sample=texture(array,vec2(uv().x,uv().y.oneMinus())).depth(attribute('variant','float').round())
  const base=attribute('baseHeight','vec4'), delta=cameraPosition.sub(base.xyz)
  const right=normalize(vec3(delta.z,0,delta.x.negate()).add(vec3(.00001,0,0)))
  const cache=new Map()
  function get(type,gpu,debug){
    const key=[type,gpu,debug].join()
    if(cache.has(key))return cache.get(key)
    let m
    if(type===5)m=new T.MeshBasicMaterial({color:0x273849,transparent:true,opacity:.22,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2})

    else {
      m=new T.MeshStandardNodeMaterial(opts)
      m.colorNode=sample
      m.emissiveNode=sample.rgb.mul(.275)
      if(debug){m.colorNode=vec3(...(type===1?[.1,.5,1]:type===2?[.1,1,.2]:[1,.35,.03]));m.opacityNode=sample.a}
      if(type===1&&gpu){
        m.positionNode=base.xyz.add(right.mul(positionGeometry.x.mul(.64).mul(base.w)))
          .add(vec3(0,positionGeometry.y.add(.5).mul(base.w),0))
        m.normalNode=Tnormal()
      }
    }
    cache.set(key,m)
    return m
  }
  function Tnormal(){return normalViewMatrix.mul(normalize(vec3(delta.x,.2,delta.z)))}
  return {existing,get}
}
import {cameraViewMatrix,mat3} from 'three/tsl'
const normalViewMatrix=mat3(cameraViewMatrix)
function face(mesh,trees,camera){
  trees.forEach(([x,y,z,h],i)=>{
    q.setFromAxisAngle(up,Math.atan2(camera.position.x-x,camera.position.z-z))
    mesh.setMatrixAt(i,matrix.compose(pos.set(x,y+.5*h,z),q,scale.set(.64*h,h,1)))
  })
  mesh.instanceMatrix.needsUpdate=true
  return trees.length*64
}
function batch(rows,type,mat,gpu){
  const g=shapes[type].clone()
  if(type<5){
    g.setAttribute('variant',new T.InstancedBufferAttribute(new Float32Array(rows.map(t=>t[4])),1))
    if(gpu&&type===1)g.setAttribute('baseHeight',new T.InstancedBufferAttribute(new Float32Array(rows.flatMap(t=>t.slice(0,4))),4))
  }
  const mesh=new T.InstancedMesh(g,mat,rows.length)
  mesh.frustumCulled=false
  rows.forEach(([x,y,z,h,v],i)=>{
    q.setFromAxisAngle(up,v*.41)
    const w=type<5?.64*h:h
    mesh.setMatrixAt(i,matrix.compose(pos.set(x,y+h/2,z),q,scale.set(w,h,w)))
  })
  return mesh
}
export function partition(rows,size){
  const cells=new Map()
  for(const t of rows){
    const [x,y,z,h]=t, key=[Math.floor(x/size),Math.floor(z/size)].join()
    if(!cells.has(key))cells.set(key,{rows:[],box:new T.Box3(),height:0,level:null,meshes:new Map()})
    const c=cells.get(key), r=h*.35
    c.rows.push(t)
    c.box.expandByPoint(new V(x-r,y-.01,z-r)).expandByPoint(new V(x+r,y+h+.01,z+r))
    c.height=Math.max(h,c.height)
  }
  return [...cells.values()]
}
const thresholds={compatible:[2.25,Infinity,Infinity],standard:[2,56,180],presentation:[1,36,128]}
export function choose(px,profile,old){
  const limits=thresholds[profile]
  let level=old??0
  while(level<3&&px>=limits[level]*(old==null?1:1.12))level++
  while(level>0&&px<limits[level-1]*.88)level--
  return level
}
export function forest(rows,mats,cfg,camera){
  const group=new T.Group(), cells=partition(rows,cfg.mode==='single'?Infinity:cfg.size), gpu=cfg.method==='GPU'
  const baseline=[],frustum=new T.Frustum(),vp=new T.Matrix4()
  if(cfg.mode==='existing')mats.existing.forEach((mat,i)=>{
    const trees=rows.filter(t=>t[4]===i)
    const mesh=new T.InstancedMesh(plane,mat,trees.length)
    mesh.frustumCulled=false
    group.add(mesh);baseline.push({trees,mesh});face(mesh,trees,camera)
  })
  if(cfg.boxes)for(const c of cells){
    c.helper=new T.Box3Helper(c.box)
    group.add(c.helper)
  }
  let last=-Infinity,x=NaN,z=NaN
  function update(now,height){
    const p=camera.position
    const due=now-last>=(cfg.path==='skier'?100:66)&&(!Number.isFinite(x)||(p.x-x)**2+(p.z-z)**2>=.0001)
    if(due){last=now;x=p.x;z=p.z}
    let bytes=0,submitted=0,active=0,near=0,medium=0
    if(cfg.mode==='existing'){
      if(due)for(const b of baseline)bytes+=face(b.mesh,b.trees,camera)
      submitted=rows.length
    }
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
    if((cfg.mode!=='off'&&cfg.mode!=='existing')||cfg.boxes)for(const c of cells){
      const visible=frustum.intersectsBox(c.box)
      if(c.helper)c.helper.material.color.setHex(visible?0x16b489:0xff3355)
      if(cfg.mode!=='optimized'&&cfg.mode!=='single')continue
      for(const mesh of c.meshes.values())mesh.visible=false
      if(!visible&&cfg.mode!=='single'){c.wasFar=false;continue}
      const pixels=c.height*height*.5*camera.projectionMatrix.elements[5]/Math.max(.1,c.box.distanceToPoint(p))
      c.level=cfg.mode==='single'?1:choose(pixels,cfg.profile,c.level)
      if(!c.level){c.wasFar=false;continue}
      active++;submitted+=c.rows.length
      if(c.level===3)near+=c.rows.length
      if(c.level===2)medium+=c.rows.length
      const type=c.level===3&&cfg.profile==='presentation'?4:c.level
      for(const k of type>=3?[type,5]:[type]){
        const fresh=!c.meshes.has(k)
        if(fresh){
          const mesh=batch(c.rows,k,mats.get(k,gpu,cfg.lod),gpu)
          c.meshes.set(k,mesh);group.add(mesh)
        }
        const mesh=c.meshes.get(k)
        mesh.visible=true
        if(k===1&&!gpu&&(due||fresh||!c.wasFar))bytes+=face(mesh,c.rows,camera)
      }
      c.wasFar=type===1
    }
    return {bytes,submitted,active,near,medium}
  }
  const sphere=new T.Sphere()
  function inView(){
    let n=0
    for(const [x,y,z,h] of rows){
      sphere.center.set(x,y+.5*h,z);sphere.radius=.60*h
      if(frustum.intersectsSphere(sphere))n++
    }
    return n
  }
  function dispose(){
    group.removeFromParent()
    for(const mesh of group.children){
      mesh.dispose?.()
      if(mesh.geometry!==plane)mesh.geometry.dispose()
    }
  }
  function rewind(){last=-Infinity;for(const c of cells)c.level=null}
  return {group,update,inView,dispose,cells:cells.length,rewind}
}
