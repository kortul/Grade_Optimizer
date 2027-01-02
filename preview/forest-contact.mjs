// The same base diameter drives the rendered trunk and its physical footprint.
export const trunkRadius=.012
export const pineBreadth=t=>t.billboardHeight*(1+.12*Math.sin(t.x*3+t.z))

// Index final placements, including fallback trees. LOD and shadow visibility
// never change the index. Rebuilding the forest replaces it with the group.
export function indexTrunks(trees){
  const cell=x=>Math.floor(x/12)
  const grid=new Map()
  for(const t of trees){
    const key=cell(t.x)+','+cell(t.z)
    if(!grid.has(key))grid.set(key,[])
    grid.get(key).push(t)
  }
  function sweep(skier,x,z,dx,dz){
    const a=dx*dx+dz*dz
    if(a<1e-14)return null
    const y=skier.airborneWorldY??skier.position.y
    const pad=skier.obstacleCollisionRadius+1
    let time=1,nx=0,nz=0,atBark=false
    for(let i=cell(Math.min(x,x+dx)-pad);i<=cell(Math.max(x,x+dx)+pad);i++){
      for(let j=cell(Math.min(z,z+dz)-pad);j<=cell(Math.max(z,z+dz)+pad);j++){
        const trees=grid.get(i+','+j)
        if(!trees)continue
        for(const t of trees){
          if(y+skier.obstacleCollisionHeight<t.y||y>t.y+(t.billboardHeight||t.height))continue
          const radius=skier.obstacleCollisionRadius+(t.billboardHeight?pineBreadth(t)*trunkRadius:.13)
          const u=x-t.x,v=z-t.z,b=u*dx+v*dz
          if(b>=-1e-12*Math.sqrt(a))continue // allow escape if a new placement overlaps a spawn
          const disc=b*b-a*(u*u+v*v-radius*radius)
          if(disc<=0)continue
          const hit=Math.max(0,(-b-Math.sqrt(disc))/a)
          if(hit>=time)continue
          // A tangent step can leave a submillimetre gap before the next
          // frame. Measure proximity in metres, independent of frame time.
          atBark=u*u+v*v<=(radius+.001)**2
          time=hit
          nx=u+dx*hit
          nz=v+dz*hit
        }
      }
    }
    return time===1?null:{time,nx,nz,atBark}
  }

  return (skier,target)=>{
    let {x,z}=skier.position
    let dx=target.x-x,dz=target.z-z
    const velocity=skier.velocity,n=skier.lastGroundNormal
    const speed2=velocity.x**2+velocity.z**2
    let dt=speed2?(dx*velocity.x+dz*velocity.z)/speed2:0
    // A second sweep catches adjacent trunks. Bound work in tight corners.
    for(let pass=0;pass<3;pass++){
      const hit=sweep(skier,x,z,dx,dz)
      if(!hit)return pass===0?target:{...target,x:x+dx,z:z+dz}
      const {time,nx,nz,atBark}=hit
      x+=dx*time
      z+=dz*time
      // Project onto the intersection of snow and trunk. Only the inward
      // fraction contributes to drag, so grazing contacts do not compound it.
      const ty=skier.airborneWorldY==null&&n.y>0?(nz*n.x-nx*n.z)/n.y:0
      const incidence=(dx*nx+dz*nz)**2/((dx*dx+dz*dz)*(nx*nx+nz*nz))
      const tangent2=nx*nx+ty*ty+nz*nz
      const projected=(-nz*velocity.x+ty*velocity.y+nx*velocity.z)/tangent2
      let slide=(1-.2*incidence)*projected
      // A centered hit has no natural tangent. Guide a fraction of the
      // incoming speed around the bark, never back along the approach.
      if(pass===0&&skier.airborneWorldY==null&&speed2>=1&&incidence>.8){
        const floor=.34*Math.sqrt(speed2/tangent2)*(incidence-.8)*5
        // Let deliberate steering choose the assisted slide only when the
        // natural tangent is weaker than the requested share of that slide.
        const steer=-Math.sin(skier.skiSteerAngle||0)
        const side=Math.abs(projected)<floor*Math.abs(steer)?Math.sign(steer):Math.sign(projected)||1
        if(Math.abs(slide)<floor)slide=side*floor
      }
      // At rest the controller cannot turn until speed exceeds 0.20 m/s.
      // Let edged skis guide downhill pressure around the trunk without
      // adding energy, even if each frame starts directly against the bark.
      if(pass===0&&atBark&&skier.airborneWorldY==null&&skier.skiSteerAngle&&speed2<1){
        const inward=-(velocity.x*nx+velocity.z*nz)/Math.sqrt(nx*nx+nz*nz)
        // Inward pressure adds velocity proportional to dt. Its energy
        // grows as dt², so a long step must only redirect the share that
        // equivalent 1/120 s contacts could supply. Keep the existing
        // tangential motion and never exceed the incoming energy.
        const available=(speed2+velocity.y**2)/tangent2
        const share=1/Math.max(1,120*dt)
        const limit=Math.sqrt(Math.min(available,projected**2+(available-projected**2)*share))
        slide-=Math.sin(skier.skiSteerAngle)*Math.max(0,inward)/Math.sqrt(tangent2)
        slide=Math.max(-limit,Math.min(limit,slide))
      }
      velocity.set(-nz*slide,ty*slide,nx*slide)
      dt*=1-time
      if(dt<=0||target.blockedX||target.blockedZ)break
      dx=velocity.x*dt
      dz=velocity.z*dt
      // The controller checked the original path only, before redirection.
      if(skier.staticObstacleBoxes?.length){
        const y=skier.airborneWorldY??skier.position.y
        if(!skier._canMoveAlongObstacleAxis(x,z,x+dx,z,'x',y)||
           !skier._canMoveAlongObstacleAxis(x+dx,z,x+dx,z+dz,'z',y))break
      }
    }
    return {...target,x,z}
  }
}
