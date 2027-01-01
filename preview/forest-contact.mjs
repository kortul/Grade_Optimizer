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
  return (skier,target)=>{
    const {x,z}=skier.position,dx=target.x-x,dz=target.z-z
    const a=dx*dx+dz*dz
    if(a<1e-14)return target
    const y=skier.airborneWorldY??skier.position.y
    const pad=skier.obstacleCollisionRadius+1
    let time=1,nx=0,nz=0
    for(let i=cell(Math.min(x,target.x)-pad);i<=cell(Math.max(x,target.x)+pad);i++){
      for(let j=cell(Math.min(z,target.z)-pad);j<=cell(Math.max(z,target.z)+pad);j++){
        const trees=grid.get(i+','+j)
        if(!trees)continue
        for(const t of trees){
          if(y+skier.obstacleCollisionHeight<t.y||y>t.y+(t.billboardHeight||t.height))continue
          const radius=skier.obstacleCollisionRadius+(t.billboardHeight?pineBreadth(t)*trunkRadius:.13)
          const u=x-t.x,v=z-t.z,b=u*dx+v*dz
          if(b>=0)continue // allow escape if a new placement overlaps a spawn
          const disc=b*b-a*(u*u+v*v-radius*radius)
          if(disc<=0)continue
          const hit=Math.max(0,(-b-Math.sqrt(disc))/a)
          if(hit>=time)continue
          time=hit
          nx=u+dx*hit
          nz=v+dz*hit
        }
      }
    }
    if(time===1)return target

    // Inelastic impact. Retain the component tangent to both trunk and snow.
    // Ground sampling, avatar, trails and camera all use the corrected point.
    const n=skier.lastGroundNormal
    const ty=skier.airborneWorldY==null&&n.y>0?(nz*n.x-nx*n.z)/n.y:0
    const velocity=skier.velocity
    const slide=.8*(-nz*velocity.x+ty*velocity.y+nx*velocity.z)/(nx*nx+ty*ty+nz*nz)
    velocity.set(-nz*slide,ty*slide,nx*slide)
    return {...target,x:x+dx*time,z:z+dz*time}
  }
}
