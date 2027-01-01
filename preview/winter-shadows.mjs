// Orthographic light-space grid. Keep the shadow texels fixed on the snow
// while the drone moves, without increasing the selected map resolution.
export function snapShadowCenter(T,anchor,direction,halfSpan,size){
  const center=anchor.clone()
  const right=new T.Vector3(direction.z,0,-direction.x)
  if(right.lengthSq()<1e-10)return center
  right.normalize()
  const up=new T.Vector3().crossVectors(direction,right)
  const step=2*halfSpan/size
  for(const axis of [right,up]){
    const distance=anchor.dot(axis)
    center.addScaledVector(axis,Math.round(distance/step)*step-distance)
  }
  return center
}

// Skier mode runs without a scene shadow pass. One soft footprint follows
// the existing contact plane, with a second lobe projected away from the sun.
export function makeContactShadow(T){
  const size=64, data=new Uint8Array(size*size*4)
  for(let i=0;i<size*size;i++){
    const x=(i%size+.5)/size*2-1, y=(Math.floor(i/size)+.5)/size
    const contact=Math.exp(-6*x*x-130*(y-.21)**2)
    const body=Math.exp(-9*x*x-14*(y-.55)**2)
    data.set([255,255,255,Math.round(255*Math.max(contact,.76*body))],4*i)
  }
  const map=new T.DataTexture(data,size,size)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
    map,color:0x203758,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
  }))
  mesh.name='Skier_Snow_Contact'
  mesh.visible=false
  mesh.renderOrder=3
  mesh.raycast=()=>{}
  const away=new T.Vector3(), right=new T.Vector3(), basis=new T.Matrix4()
  mesh.follow=(skier,dir,sun)=>{
    mesh.visible=false
    if(!skier?.active||!skier.lastGroundContact||skier.liftRide||skier.airborneWorldY!==null||
       skier.airborneHeight>0||!sun.visible||!sun.castShadow||sun.intensity<=0)return
    const normal=skier.lastGroundNormal
    const cosine=normal.dot(dir)
    if(cosine<=0)return
    away.copy(dir).negate().addScaledVector(normal,cosine)
    const length=T.MathUtils.clamp(.9+1.6*away.length()/cosine,1,3.8)
    if(away.lengthSq()<1e-8)away.set(0,0,-1).projectOnPlane(normal)
    away.normalize()
    right.crossVectors(away,normal)
    mesh.quaternion.setFromRotationMatrix(basis.makeBasis(right,away,normal))
    mesh.scale.set(1.35,length,1)
    mesh.position.copy(skier.position).addScaledVector(normal,.014).addScaledVector(away,.29*length)
    mesh.material.opacity=.52*sun.intensity/(.65+sun.intensity)*Math.min(1,cosine*6)
    mesh.visible=true
  }
  return mesh
}
