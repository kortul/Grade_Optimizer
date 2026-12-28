// Only skip a stale LOD write when the moving route will replace it this tick.
export function movingBatches(system,dt){
  const moving=new Set()
  if(dt>0 && system.settings.speedKmh>0){
    for(const route of system.chairBatches){
      if(route.chairAnchors && route.cableData.length>0)
        for(const batch of route.chairBatches||[]) moving.add(batch)
    }
  }
  return moving
}
