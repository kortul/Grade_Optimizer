export default async ({system:s,camera})=>{
 const start=s.chairBatches.map(r=>r.chairPhase),p=camera.position.clone()
 const run=(fast,n)=>{
   s.labFast=fast
   s.chairBatches.forEach((r,i)=>r.chairPhase=start[i])
   const before=performance.now()
   for(let i=0;i<n;i++){
     camera.position.copy(p);camera.position.x+=i*.5
     s.update(1/60,camera)
   }
   camera.position.copy(p)
   return (performance.now()-before)/n
 }
 const snapshot=()=>JSON.stringify(s.lodBatchRecords.map(b=>b.meshes.map(m=>[m.count,m.visible,...m.instanceMatrix.array.subarray(0,m.count*16)])))
 const rows=[]
 for(let i=0;i<14;i++){
   const fast=!!(i%2),a=run(fast,100),first=snapshot(),b=run(!fast,100)
   if(first!==snapshot())throw Error('matrix mismatch')
   if(i>=2)rows.push(fast?[b,a]:[a,b])
 }
 return {rows,routes:start.length,batches:s.lodBatchRecords.length,chairs:s.chairBatches.map(r=>r.branchPlacements.length)}
}
