// One transparent batch, fixed storage, in resort metres. Visual only.
export function makePowder(T, scene, random=Math.random){
  const count=416, cloud=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,opacity:.48,color:0xe9f5ff,
    map:mist(T),toneMapped:false
  }),count)
  cloud.name='Ski edge snow'
  cloud.visible=false
  cloud.frustumCulled=false
  cloud.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(cloud)
  const pool=Array.from({length:count},()=>({p:new T.Vector3(),v:new T.Vector3(),life:0}))
  const right=new T.Vector3(),dummy=new T.Object3D(),last=new T.Vector3()
  let cursor=0,budget=0,active=false
  return function update(s,camera,elapsed,enabled){
    if(!enabled||!s.active||s.liftRide||last.distanceToSquared(s.position)>64){
      if(active)for(const f of pool)f.life=0
      budget=0
      cloud.visible=active=false
      if(!enabled||!s.active||s.liftRide)return
    }
    active=true
    const dt=Math.min(.08,Math.max(0,elapsed)),speed=s.velocity.length()
    const turn=Math.min(1,Math.abs(s.skiSteerAngle)/.46)
    const loose=s.nextGroundSample?.hit?.snowKind==='powder'
    const impact=Math.min(1,Math.max(0,s.landingPulse||0))
    const cut=Math.min(1,turn+(s.snowBraking ? .88 : 0)+impact)
    if(s.lastGroundContact&&s.airborneWorldY===null&&speed>2&&s.lastGroundNormal){
      right.crossVectors(s.velocity,s.lastGroundNormal).normalize()
      budget+=dt*Math.min(610,((loose?14:6)+(loose?65:48)*cut)*(speed-2))
      while(budget>=1){
        budget--
        const f=pool[cursor++%count]
        // The downhill velocity rotates inward. Throw snow out of the arc.
        const side=random()<.5-.39*Math.sign(s.skiSteerAngle)*turn?1:-1
        const power=((loose ? .52 : .24)+(loose ? 1.17 : .97)*cut)*Math.min(1,speed/9)
        const chip=random()<(loose ? .3 : .43)
        f.drag=chip?1.1:2.6
        f.gravity=chip?9.81:4.7
        f.p.copy(s.position).addScaledVector(right,side*.18)
          .addScaledVector(s.velocity,-(.25+random()*.48)/speed-random()*dt)
          .addScaledVector(s.lastGroundNormal,.075)
        f.v.copy(s.velocity).multiplyScalar(.17+random()*.38)
          .addScaledVector(right,side*(.5+random()*(chip?4.7:3.2))*power)
          .addScaledVector(s.lastGroundNormal,(1+random()*(chip?3.5:2.4))*power)
        f.life=f.total=chip ? .19+random()*.26 : .31+random()*.39
        f.size=chip ? .019+random()*.057 : (.36+random()*.91)*power
        f.aspect=chip ? 1 : 1+random()*.55
        f.spin=random()*Math.PI*2
      }
    }
    last.copy(s.position)
    cloud.count=0
    for(const f of pool){
      if(f.life<=0)continue
      const t=f.life/f.total
      dummy.quaternion.copy(camera.quaternion)
      dummy.rotateZ(f.spin+(1-t)*.65)
      dummy.position.copy(f.p)
      const size=f.size*Math.sin(t*2.85)
      dummy.scale.set(size*f.aspect,size,1)
      dummy.updateMatrix()
      cloud.setMatrixAt(cloud.count++,dummy.matrix)
      f.life-=dt
      f.p.addScaledVector(f.v,dt)
      f.v.multiplyScalar(Math.exp(-dt*f.drag))
      f.v.y-=f.gravity*dt
    }
    cloud.visible=cloud.count>0
    if(cloud.visible)cloud.instanceMatrix.needsUpdate=true
  }
}
function mist(T){
  const data=new Uint8Array(64*64*4).fill(255)
  for(let i=0;i<4096;i++){
    const x=(i%64)-31.5,y=(i>>6)-31.5
    const billow=.11*Math.sin(.28*x+.09*y)*Math.cos(.31*y)+.06*Math.sin(.61*x+.44*y)
    const r=Math.hypot(x,y)/32*(1+billow)
    data[i*4+3]=255*Math.max(0,1-r*r)**2.7*(.82+.11*Math.sin(i*.72)+.07*Math.sin(i*2.15))
  }
  const map=new T.DataTexture(data,64,64)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}
