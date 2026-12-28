// Run in the disposable CPU lab, after all four published routes are ready.
// Pass the active skiLiftSystem and camera from the instrumented app.
export async function compare(system,camera) {
  const versions=await Promise.all([14,15].map(async v=>
    (await import('../../ski-lifts.webgpu.v'+v+'.js')).SkiLiftSystem.prototype.update));
  const start=system.chairBatches.map(r=>r.chairPhase);
  const position=camera.position.clone();
  const snapshot=()=>JSON.stringify(system.lodBatchRecords.map(b=>b.meshes.map(m=>
    [m.count,m.visible,...m.instanceMatrix.array.subarray(0,m.count*16)])));
  const rows=[];
  const run=(v,verify)=>{
    system.chairBatches.forEach((r,i)=>r.chairPhase=start[i]);
    const frames=[];
    const t=performance.now();
    for(let i=0;i<100;i++){
      camera.position.copy(position);
      camera.position.x+=i*(verify?12:.5);
      versions[v].call(system,i===30&&verify?0:1/60,camera);
      if(verify)frames.push(snapshot());
    }
    const ms=(performance.now()-t)/100;
    return {ms,frames:verify?frames:[snapshot()]};
  };
  for(let i=0;i<15;i++){
    const pair=[];
    for(const v of [i%2,1-i%2])pair[v]=run(v,i===0);
    if(pair[0].frames.some((x,j)=>x!==pair[1].frames[j]))throw Error('LOD mismatch');
    if(i>=3)rows.push(pair.map(r=>r.ms));
  }
  camera.position.copy(position);
  return {routes:start.length,batches:system.lodBatchRecords.length,rows};
}
