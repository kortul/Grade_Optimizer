// Shared geometry per detail band. Coordinates are fractions of the existing tree height.
function pineMesh(T,limit,detail){
  const vertices=[],colors=[]
  function face(a,b,c,hex){
    vertices.push(...a,...b,...c)
    const color=new T.Color(hex)
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b)
  }
  const point=(angle,r,y)=>[Math.cos(angle)*r,y,Math.sin(angle)*r]
  for(let i=0;i<8;i++){
    const a=point(i*Math.PI/4,.013,0),b=point((i+1)*Math.PI/4,.013,0)
    const bark=[0x604532,0x765741,0x47372d,0x50382c]
    face(a,b,[0,.99,0],bark[i%4])
    if(detail){
      const ridge=point((i+.5)*Math.PI/4,.014,.025)
      const top=point((i+.5)*Math.PI/4,.011,.24+.09*Math.sin(i))
      face(a,ridge,top,bark[(i+1)%4])
      face(b,ridge,top,bark[(i+2)%4])
    }
  }
  for(let k=0;k<(detail?14:7);k++){
    const y=.22+k*(detail ? .055 : .12),n=detail?10-Math.floor(k/3):5
    for(let j=0;j<n;j++){
      const angle=k*2.4+j*Math.PI*2/n
      const length=(1-y)*(.24+.065*Math.sin(13*k+7*j))
      const base=[0,y,0], tip=point(angle,length,y-length*.46)
      const l=point(angle-2.7/n,length*.52,y-length*.35)
      const r=point(angle+2.7/n,length*.52,y-length*.35)
      const cap=point(angle,length*.45,y+.014)
      if(!detail){
        for(const side of [l,r]){
          face(base,side,cap,0x345248)
          face(side,tip,cap,(j+k)%4?0xcadbe7:0x38594d)
        }
        continue
      }
      face(base,l,tip,0x203e36);face(base,r,tip,0x2a4b41)
      const snow=(j+k)%4!==0
      // Split sprays droop below the snow ridge on either side.
      for(const sign of [-1,1]){
        const side=sign<0?l:r
        const spray=point(angle+sign*2.9/n,length*.83,y-length*.56)
        face(side,spray,tip,0x223e35)
        face(cap,spray,tip,snow?0xbbd1e0:0x33564b)
        face(base,side,cap,snow?0xb7cede:0x38594d)
        face(side,cap,spray,snow?0xe2eef5:0x29473c)
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.computeVertexNormals()
  const mesh=new T.InstancedMesh(geometry,new T.MeshStandardMaterial({
    vertexColors:true,side:T.DoubleSide,roughness:.96
  }),limit)
  mesh.count=0
  mesh.castShadow=mesh.receiveShadow=detail
  mesh.name=detail?'WinterPines':'WinterPinesMiddle'
  return mesh
}

export function makeWinterPines(T,limit=48){
  const mesh=pineMesh(T,limit,true)
  const middle=pineMesh(T,limit*3,false)
  const dummy=new T.Object3D()
  let selected=new Set(),detailed=new Set()
  function update(sets,camera){
    const candidates=[]
    for(const set of sets)for(const t of set.trees){
      const h=t.billboardHeight
      const d=(camera.x-t.x)**2+(camera.z-t.z)**2+
        Math.max(0,Math.abs(camera.y-t.y-h/2)-h/2)**2
      if(d>96**2)continue
      const known=selected.has(t)
      if(d<(known?96:84)**2)candidates.push({t,d,score:d*(detailed.has(t) ? .8 : known ? .9 : 1)})
    }
    candidates.sort((a,b)=>a.score-b.score)
    const previous=detailed
    detailed=new Set()
    selected=new Set()
    mesh.count=middle.count=0
    for(const {t,d} of candidates){
      const close=mesh.count<limit && d<(previous.has(t)?48:40)**2
      if(!close && middle.count>=limit*3)continue
      if(close)detailed.add(t)
      selected.add(t)
      dummy.position.set(t.x,t.y,t.z)
      dummy.rotation.y=t.x*7+t.z
      const breadth=t.billboardHeight*(1+.12*Math.sin(t.x*3+t.z))
      dummy.scale.set(breadth,t.billboardHeight,breadth)
      dummy.updateMatrix()
      const target=close?mesh:middle
      target.setMatrixAt(target.count++,dummy.matrix)
    }
    for(const target of [mesh,middle]){
      target.visible=target.count>0
      if(target.visible){
        target.instanceMatrix.needsUpdate=true
        target.computeBoundingSphere()
      }
    }
    return selected
  }
  return {mesh,middle,update}
}
