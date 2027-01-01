// One shared mesh. Coordinates are fractions of the existing tree height.
export function makeWinterPines(T,limit=48){
  const vertices=[],colors=[]
  function face(a,b,c,hex){
    vertices.push(...a,...b,...c)
    const color=new T.Color(hex)
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b)
  }
  const point=(angle,r,y)=>[Math.cos(angle)*r,y,Math.sin(angle)*r]
  for(let i=0;i<8;i++){
    const a=point(i*Math.PI/4,.013,0),b=point((i+1)*Math.PI/4,.013,0)
    face(a,b,[0,.99,0],0x604532)
  }
  for(let k=0;k<14;k++){
    const y=.22+k*.055,n=10-Math.floor(k/3)
    for(let j=0;j<n;j++){
      const angle=k*2.4+j*Math.PI*2/n
      const length=(1-y)*(.24+.065*Math.sin(13*k+7*j))
      const base=[0,y,0], tip=point(angle,length,y-length*.46)
      const l=point(angle-2.7/n,length*.52,y-length*.35)
      const r=point(angle+2.7/n,length*.52,y-length*.35)
      const cap=point(angle,length*.45,y+.014)
      face(base,l,tip,0x203e36);face(base,r,tip,0x2a4b41)
      const snow=(j+k)%4!==0
      for(const side of [l,r]){
        face(base,side,cap,snow?0xb7cede:0x38594d)
        face(side,tip,cap,snow?0xe2eef5:0x29473c)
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
  mesh.castShadow=mesh.receiveShadow=true
  mesh.name='WinterPines'
  const dummy=new T.Object3D()
  let selected=new Set()
  function update(sets,camera){
    const candidates=[]
    for(const set of sets)for(const t of set.trees){
      const h=t.billboardHeight
      const d=(camera.x-t.x)**2+(camera.z-t.z)**2+
        Math.max(0,Math.abs(camera.y-t.y-h/2)-h/2)**2
      const known=selected.has(t)
      if(d<(known?48:40)**2)candidates.push({t,d:d*(known ? 0.8 : 1)})
    }
    candidates.sort((a,b)=>a.d-b.d)
    selected=new Set()
    mesh.count=0
    for(const {t} of candidates.slice(0,limit)){
      selected.add(t)
      dummy.position.set(t.x,t.y,t.z)
      dummy.rotation.y=t.x*7+t.z
      dummy.scale.setScalar(t.billboardHeight)
      dummy.updateMatrix()
      mesh.setMatrixAt(mesh.count++,dummy.matrix)
    }
    mesh.visible=mesh.count>0
    if(mesh.visible){
      mesh.instanceMatrix.needsUpdate=true
      mesh.computeBoundingSphere()
    }
    return selected
  }
  return {mesh,update}
}
