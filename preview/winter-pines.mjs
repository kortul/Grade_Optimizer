import {MeshStandardNodeMaterial} from 'three/webgpu'
import {cameraPosition,cameraViewMatrix,vec4,Fn,positionLocal,positionPrevious,attribute,positionGeometry,varying,vec3} from 'three/tsl'
import {trunkRadius,pineBreadth} from './forest-contact.mjs?v=4'

// Use continuous patches in object space so a moving camera never
// resamples a screen-door pattern. Shared branch faces use the same mask.
export function enablePineFade(T,mesh){
  const range=new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count*2),2)
  for(let i=0;i<range.count;i++)range.setXY(i,0,1)
  mesh.geometry.setAttribute('pineCoverage',range.setUsage(T.DynamicDrawUsage))
  const centers=new T.InstancedBufferAttribute(new Float32Array(range.count*3),3)
  mesh.geometry.setAttribute('pineCenter',centers.setUsage(T.DynamicDrawUsage))
  const bounds=attribute('pineCoverage','vec2')
  const seed=attribute('pineCenter','vec3').dot(vec3(.137,.061,.039)).fract()
  const p=varying(positionGeometry)
  const wave=p.dot(vec3(11,7,9)).add(p.dot(vec3(19,-23,14)).sin().mul(.36)).add(seed)
  const noise=wave.fract().mul(2).sub(1).abs().min(.99999)
  mesh.material.maskNode=noise.greaterThanEqual(bounds.x).and(noise.lessThan(bounds.y))
  // Detail slots are re-sorted by distance. They do not identify the
  // same tree on consecutive frames. Retain camera motion only.
  mesh.material.positionNode=Fn(()=>{
    positionPrevious.assign(positionLocal)
    return positionLocal
  })()
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
}

// One fixed slot per distant crown. Camera-facing orientation is computed
// at its four vertices, so riding no longer streams every matrix every frame.
export function setupPineCards(T,sets){
  const slots=new Map()
  for(const {mesh,trees} of sets){
    enablePineFade(T,mesh)
    const {pineCenter,pineCoverage}=mesh.geometry.attributes
    const sizes=new T.InstancedBufferAttribute(new Float32Array(trees.length*2),2)
    mesh.geometry.setAttribute('pineSize',sizes)
    trees.forEach((t,i)=>{
      slots.set(t,{i,range:pineCoverage})
      pineCenter.setXYZ(i,t.x,t.y+t.billboardHeight*.5,t.z)
      sizes.setXY(i,t.billboardWidth,t.billboardHeight)
    })
    const center=attribute('pineCenter','vec3')
    const delta=cameraPosition.xz.sub(center.xz)
    const facing=delta.div(delta.length().max(.0001))
    const offset=positionGeometry.xy.mul(attribute('pineSize','vec2'))
    const corner=vec3(offset.x.mul(facing.y),offset.y,offset.x.mul(facing.x).negate())
    const point=center.add(corner.mul(attribute('pineCoverage','vec2').x.lessThan(1).select(1,0)))
    mesh.material.positionNode=Fn(()=>{
      positionPrevious.assign(point)
      return point
    })()
    mesh.material.normalNode=varying(cameraViewMatrix.mul(vec4(facing.x,0,facing.y,0)).xyz).normalize()
  }
  let previous=new Map()
  return selected=>{
    const dirty=new Set()
    function write(tree,value){
      const {range,i}=slots.get(tree)
      range.setX(i,value)
      dirty.add(range)
    }
    for(const tree of previous.keys())if(!selected.has(tree))write(tree,0)
    for(const [tree,value] of selected)if(value!==previous.get(tree))write(tree,value)
    for(const range of dirty)range.needsUpdate=true
    previous=selected
  }
}

// Fixed seeds keep the branches in place when the forest is rebuilt.
function randomSequence(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}

// Four snow loads on the same sized spray. Both detail bands sample this
// atlas. Leave the corner white so the bark can use vertex colours alone.
function branchAtlas(T){
  if(typeof document==='undefined')return null
  const canvas=document.createElement('canvas')
  canvas.width=512
  canvas.height=1024
  const ctx=canvas.getContext('2d'),random=randomSequence(313)
  ctx.lineCap='round'
  function line(x,y,u,v,width,color){
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.lineTo(u,v)
    ctx.strokeStyle=color
    ctx.lineWidth=width
    ctx.stroke()
  }
  function powder(x,y,r){
    const shade=ctx.createLinearGradient(x,y-r,x,y+r)
    shade.addColorStop(0,'#ffffff')
    shade.addColorStop(.38,'#e1effc')
    shade.addColorStop(1,'#7494b1')
    ctx.beginPath()
    ctx.ellipse(x,y,1.55*r,r,random()*.45,0,Math.PI*2)
    ctx.fillStyle=shade
    ctx.fill()
  }
  const greens=['#234237','#1b372f','#4a6955','#365847','#102927','#607763']
  for(let row=0;row<4;row++){
    ctx.save()
    ctx.translate(0,row*256)
    ctx.beginPath()
    ctx.rect(0,5,508,246)
    ctx.clip()
    line(0,74,466,74,12,'#524133')
    const snow=[]
    for(let i=0;i<25;i++){
      const x=i*18,y=72+random()*11
      const length=(.26+random()*.74)*Math.min(154,(490-x)*.88)
      const dx=length*(.38+random()*.38),dy=length*.82
      line(x,y,x+dx,y+dy,6,'#1a3229')
      for(let j=0;j<14;j++){
        const t=j/14,u=x+dx*t,v=y+dy*t
        const reach=(.18+random()*.32)*length*(1-t*.58)
        const a=random()*1.95-.18
        const p=reach*Math.cos(a),q=reach*Math.sin(a)
        line(u,v,u+p,v+q,4,greens[i%4])
        for(let k=0;k<16;k++){
          const s=random(),angle=a+random()*2.5-1.25
          const l=7+random()*15
          line(u+p*s,v+q*s,u+p*s+l*Math.cos(angle),v+q*s+l*Math.sin(angle),
            1.8+random()*2,greens[Math.floor(random()*greens.length)])
        }
      }
      if(random()<.18+row*.23){
        const depth=.22+random()*.61
        for(let t=depth;t>=0;t-=.12){
          snow.push([x+t*dx,y+t*dy,(8+random()*17)*(1-t)])
        }
      }
    }
    snow.sort((a,b)=>b[1]-a[1])
    for(const args of snow)powder(...args)
    for(let x=10;x<458;x+=12){
      if(row||random()<.33)powder(x,68+random()*7,(8+row*5+random()*20)*(1-x/860))
    }
    ctx.restore()
  }
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,24,24)
  const texture=new T.CanvasTexture(canvas)
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=4
  return texture
}

function pineMesh(T,limit,detail,map){
  const vertices=[],colors=[],uv=[],indices=[]
  function quad(points,rect,base,tip=base){
    const i=vertices.length/3
    for(const p of points)vertices.push(...p)
    for(const c of [base,tip,tip,base])colors.push(c.r,c.g,c.b)
    const [u,v,w,h]=rect
    uv.push(u,v,w,v,w,h,u,h)
    indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  const point=(angle,r,y)=>[Math.cos(angle)*r,y,Math.sin(angle)*r]
  const bark=[0x604532,0x765741,0x47372d,0x50382c]
  const sides=detail?16:6
  for(let i=0;i<sides;i++){
    const a=2*Math.PI*i/sides,b=2*Math.PI*(i+1)/sides
    quad([point(a,trunkRadius,-.025),point(a,.001,.99),point(b,.001,.99),point(b,trunkRadius,-.025)],
      [.022,.988,.022,.988],new T.Color(bark[i%4]))
  }
  const random=randomSequence(819)
  // Two hanging fans meet along the branch spine. The distant band keeps
  // a steeper single fan per branch on alternating whorls.
  for(let k=0;k<19;k++){
    const height=.182+k*.044,n=12-Math.floor(k/3)
    for(let j=0;j<n;j++){
      const angle=k*2.4+(j+random()*.45)*Math.PI*2/n
      const y=height+(random()-.5)*.045
      const length=Math.pow(1-y,.76)*(.15+random()*.16)
      const drop=length*(.22+random()*.37)-.009
      const row=Math.min(3,Math.floor(random()*3.6+height*.8))
      const slope=.68+random()*.53
      if(!detail && k%2)continue
      for(const sign of detail?[-1,1]:[j%2?1:-1]){
        const spread=length*.68
        function vertex(t,edge){
          const p=point(angle,length*t,y-drop*t)
          const d=spread*edge*(.94+t*.14)
          p[0]-=sign*Math.sin(angle)*d*Math.cos(slope)
          p[1]=Math.max(.018,p[1]-d*Math.sin(slope))
          p[2]+=sign*Math.cos(angle)*d*Math.cos(slope)
          return p
        }
        quad([vertex(0,-.18),vertex(1,-.18),vertex(1,.72),vertex(0,.72)],
          [0,1-row/4-.025,1,1-(row+1)/4],new T.Color(.19,.24,.31),new T.Color(1,1,1))
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.computeVertexNormals()
  const mesh=new T.InstancedMesh(geometry,new MeshStandardNodeMaterial({
    vertexColors:true,side:T.DoubleSide,roughness:.96,map,alphaTest:.26,alphaToCoverage:true
  }),limit)
  enablePineFade(T,mesh)
  mesh.count=0
  mesh.castShadow=mesh.receiveShadow=detail
  mesh.name=detail?'WinterPines':'WinterPinesMiddle'
  return mesh
}

export function makeWinterPines(T,limit=48){
  const map=branchAtlas(T)
  const mesh=pineMesh(T,limit,true,map)
  const middle=pineMesh(T,limit*3,false,map)
  const dummy=new T.Object3D()
  function add(target,t,low,high){
    if(high<=low)return
    dummy.position.set(t.x,t.y,t.z)
    dummy.rotation.y=t.x*7+t.z
    const breadth=pineBreadth(t)
    dummy.scale.set(breadth,t.billboardHeight,breadth)
    dummy.updateMatrix()
    target.geometry.attributes.pineCenter.setXYZ(target.count,t.x,t.y+t.billboardHeight*.5,t.z)
    target.geometry.attributes.pineCoverage.setXY(target.count,low,high)
    target.setMatrixAt(target.count++,dummy.matrix)
  }
  function coverage(distance,end){
    const t=Math.max(0,Math.min(1,(end-distance)/(end*.375)))
    return t*t*(3-2*t)
  }
  // A set belongs to one forest build. Refresh the index on a rebuild.
  let indexedSets,tiles
  function update(sets,camera){
    if(sets!==indexedSets){
      indexedSets=sets
      tiles=new Map()
      for(const set of sets)for(const t of set.trees){
        const key=Math.floor(t.x/96)+','+Math.floor(t.z/96)
        if(!tiles.has(key))tiles.set(key,[])
        tiles.get(key).push(t)
      }
    }
    const candidates=[]
    const cx=Math.floor(camera.x/96),cz=Math.floor(camera.z/96)
    for(let i=cx-1;i<=cx+1;i++)for(let j=cz-1;j<=cz+1;j++){
      const group=tiles.get(i+','+j)
      if(!group)continue
      for(const t of group){
      const h=t.billboardHeight
      const d=(camera.x-t.x)**2+(camera.z-t.z)**2+
        Math.max(0,Math.abs(camera.y-t.y-h/2)-h/2)**2
      if(d<96**2)candidates.push({t,d:Math.sqrt(d)})
      }
    }
    candidates.sort((a,b)=>a.d-b.d)
    // Taper to zero before the first omitted tree even when a budget binds.
    // Two trees exchanging rank then have identical coverage at the boundary.
    const closeEnd=Math.min(48,candidates[limit]?.d??Infinity)
    const middleEnd=Math.min(96,candidates[limit*3]?.d??Infinity)
    const selected=new Map()
    mesh.count=middle.count=0
    for(const {t,d} of candidates){
      if(d>=middleEnd)break
      const close=coverage(d,closeEnd)
      const total=coverage(d,middleEnd)
      add(mesh,t,0,close)
      add(middle,t,close,total)
      selected.set(t,total)
    }
    for(const target of [mesh,middle]){
      target.visible=target.count>0
      if(target.visible){
        target.geometry.attributes.pineCenter.needsUpdate=true
        target.geometry.attributes.pineCoverage.needsUpdate=true
        target.instanceMatrix.needsUpdate=true
        target.computeBoundingSphere()
      }
    }
    return selected
  }
  return {mesh,middle,update}
}
