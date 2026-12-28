// Only valid for an unchanged static terrain with current world bounds.
export function clearAboveBounds(controller,p){
  const max=controller.terrainBounds.max.y
  return Number.isFinite(max)&&p.y>max+controller.minimumTerrainClearance+.001
}
export function install(controller){
  const check=controller.enforceTerrainClearance.bind(controller)
  controller.enforceTerrainClearance=p=>clearAboveBounds(controller,p)?false:check(p)
}
export function compare(controller,path){
  const original=controller.enforceTerrainClearance.bind(controller)
  const velocity=controller.velocity.clone()
  const p=velocity.clone(),rows=[]
  let skipped=0
  for(const a of path){
    p.fromArray(a)
    if(clearAboveBounds(controller,p)){
      skipped++
      if(original(p))throw Error('Incorrect clearance')
    }
  }
  for(let i=0;i<8;i++){
    const pair=[]
    for(const fast of [i%2,1-i%2]){
      const start=performance.now()
      for(const a of path){
        p.fromArray(a)
        if(!fast||!clearAboveBounds(controller,p))original(p)
      }
      pair[fast]=(performance.now()-start)/path.length
    }
    if(i>1)rows.push(pair)
  }
  controller.velocity.copy(velocity)
  return {skipped,n:path.length,max:controller.terrainBounds.max.y,rows}
}
