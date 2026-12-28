// Appended in memory, inside v78 module scope.
function makeLab(cpuOnly){
  const backend=renderer.backend, device=backend.device, w=weatherSystem
  const flush=new URLSearchParams(location.search).has('flush179')
  const clock=()=>performance.now()
  let running=false,config,frame,total,warm,finish,fail,path,reference,origin,target
  let row,previous,raf,base,first,query,skips,invalid
  const frames=[],callbacks=[],tasks=[],targets=new Set()
  const memory=()=>({...renderer.info.memory,heap:performance.memory?.usedJSHeapSize??null})
  const off=k=>config===k||(config==='light'&&['clouds','fast','scale','grade'].includes(k))
  if(PerformanceObserver.supportedEntryTypes.includes('longtask'))
    new PerformanceObserver(l=>{for(const t of l.getEntries())if(running)tasks.push([t.startTime,t.duration])}).observe({type:'longtask'})
  document.addEventListener('visibilitychange',()=>{if(running)invalid='Скрытая вкладка'})
  window.addEventListener('resize',()=>{if(running)invalid='Изменение размера'})
  window.addEventListener('error',e=>{if(e.message)invalid=e.message})
  device?.addEventListener('uncapturederror',e=>invalid=e.error.message)
  device?.lost.then(e=>invalid=e.message||'GPU lost')
  function wrap(obj,key,fn){
    if(!obj?.[key])return
    const old=obj[key].bind(obj)
    obj[key]=(...args)=>running&&row?fn(old,...args):old(...args)
  }
  wrap(backend,'beginRender',(old,c)=>{
    row.passes++
    if(c.camera===sun.shadow.camera||c.renderTarget===sun.shadow.map&&sun.shadow.map)row.shadow++
    else if(c.camera?.isOrthographicCamera&&c.camera!==camera)row.fullscreen++
    if(c.renderTarget)targets.add(c.renderTarget)
    return old(c)
  })
  for(const key of ['createTexture','createAttribute','createIndexAttribute','createRenderPipeline']){
    wrap(backend,key,(old,...args)=>{
      const t=clock(),v=old(...args)
      row.alloc++
      if(key==='createRenderPipeline'){row.pipelines++;row.pipelineMs+=clock()-t}
      return v
    })
  }
  wrap(device?.queue,'writeBuffer',(old,b,o,data,start=0,size)=>{
    row.writeBytes+=(size??((data.length??data.byteLength)-start))*(data.BYTES_PER_ELEMENT||1)
    return old(b,o,data,start,size)
  })
  for(const [object,key] of [[projectAnnotationSystem,'annotations'],[droneController,'drone'],[multiplayerClient,'multiplayer']]){
    wrap(object,'update',(old,...args)=>{
      const t=clock(),v=old(...args)
      row[key]=clock()-t
      return v
    })
  }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms))
  const ready=async test=>{
    const t=clock()
    while(!test()){
      if(invalid||clock()-t>120000)throw Error(invalid||'Сцена не готова')
      await sleep(200)
    }
  }
  function resize(r){
    renderer.setPixelRatio(r)
    renderer.setSize(view.clientWidth,view.clientHeight,false)
    cameraOptics.setSize(view.clientWidth,view.clientHeight)
  }
  async function run(mode,key,n,ref){
    await ready(()=>state.mode==='overview'&&state.terrain&&state.importedAssets.length>=7&&
      skiLiftSystem.chairBatches.length===4&&!sceneLoadingEl.getClientRects().length)
    await sleep(1500)
    await setSceneMode(mode)
    await ready(()=>state.mode===mode&&!modeCameraTransition&&!skierModePreparing)
    if(key==='clearance')(await import('./experiments/performance179/clearance.js')).install(droneController)
    config=key;window.labWind=key==='wind';window.labHidden=key==='hidden';warm=Math.min(90,n);total=n+warm;frame=0;path=[];reference=ref
    origin=camera.position.clone();target=controls.target.clone()
    base=renderer.getPixelRatio()
    if(off('scale'))resize(base*.8)
    if(off('cap'))resize(Math.min(base,.65))
    if(off('shadows')){renderer.shadowMap.enabled=false;sun.castShadow=false}
    if(off('post'))cameraOptics.enabled=false
    if(off('pass'))cameraOptics.scenePass?.setResolutionScale(.8)
    if(off('grade')&&mode==='skier'){cameraOptics.labGrade=true;cameraOptics.rebuildPipeline()}
    if(off('clouds')||off('weather')){w.setCloudsVisible(false);w.setVolumetricsVisible(false)}
    if(off('snow')||off('weather')){w.activeSnowflakes=0;w.cameraWeatherRig.visible=false}
    if(off('weather'))for(const o of [w.skyMesh,w.sunGlow,w.moon,w.moonGlow])o.visible=false
    if(off('forest'))for(const b of state.billboardMeshes)b.mesh.visible=false
    if(off('labels')){labelRenderer.domElement.style.display='none';slopeAngleMeshLabelSystem.setVisible(false)}
    if(off('terrain')){
      const mat=new THREE.MeshBasicMaterial({color:0xe4edf8,side:THREE.DoubleSide})
      state.terrain.traverse(o=>{if(o.isMesh)o.material=Array.isArray(o.material)?o.material.map(()=>mat):mat})
    }
    skiLiftSystem.labFast=off('fast')
    if(mode==='skier')skierController.keys.add('w')
    if(mode==='drone')droneController.keys.add('w')
    if(invalid)throw Error(invalid)
    return new Promise((resolve,reject)=>{finish=resolve;fail=reject;running=true})
  }
  window.bench={run,cpuOnly,clearanceCheck:async()=> (await import('./experiments/performance179/clearance.js')).compare(droneController,path),liftCheck:async()=> (await import('./experiments/performance179/lift-check.js')).default({system:skiLiftSystem,camera})}
  return {
    off,get running(){return running},
    tick(){
      const t=clock()
      if(running&&frame>=warm&&raf)callbacks.push(t-raf)
      raf=t
    },
    begin(){
      if(!running)return
      if(frame===warm){first=memory();skips=runtimePerformance.callbacksSkippedByCap}
      row={passes:0,shadow:0,fullscreen:0,alloc:0,pipelines:0,pipelineMs:0,writeBytes:0,gpu:null}
      if(off('cache')&&renderer.shadowMap.enabled){
        sun.shadow.autoUpdate=false
        sun.shadow.needsUpdate=frame%4===0
      }
    },
    pose(){
      if(!running)return
      if(reference){
        const p=reference[frame]
        camera.position.fromArray(p);camera.quaternion.fromArray(p,3)
        if(camera.fov!==p[7]){camera.fov=p[7];camera.updateProjectionMatrix()}
      }else{
        if(state.mode==='overview'){
          camera.position.copy(origin).sub(target).applyAxisAngle(camera.up,frame/total*.45).add(target)
          camera.lookAt(target)
        }
        path.push([...camera.position.toArray(),...camera.quaternion.toArray(),camera.fov])
      }
      camera.updateMatrixWorld()
    },
    lifts(dt){
      const t=clock()
      skiLiftSystem.update(off('lifts')?0:dt,camera)
      if(running)row.lift=clock()-t
    },
    submit(fn){
      const t=clock();fn()
      if(running)row.submit=clock()-t
    },
    end(now){
      if(!running)return
      if(invalid){running=false;fail(Error(invalid));return}
      const r=runtimePerformance
      if(flush){const t=clock();void renderer.domElement.clientHeight;row.flush=clock()-t}
      Object.assign(row,{interval:previous?now-previous:null,cpu:clock()-now,draws:r.drawCalls,triangles:r.triangles,
        skier:r.skierUpdateMs,trails:r.skiTrailsUpdateMs,weather:r.weatherUpdateMs,forest:r.forestUpdateMs,
        labels:r.labelsMs,dpr:renderer.getPixelRatio(),bytes:renderer.info.memory.total})
      previous=now
      if(backend.trackTimestamp&&backend.timestampQueryPool.render?.currentQueryIndex>0&&!backend.timestampQueryPool.render.pendingResolve&&!query&&frame%5===0){
        const sample=row
        query=renderer.resolveTimestampsAsync('render').then(ms=>{if(ms>0)sample.gpu=ms})
          .catch(()=>{}).finally(()=>query=null)
      }
      frames.push(row)
      frame++
      if(off('adaptive')&&frame<total&&frame%60===0){
        const p=frames.slice(-60).map(f=>f.interval).sort((a,b)=>a-b)[53]
        const scale=row.dpr/base
        const next=Math.max(.7,Math.min(1,scale+(p>26?-.1:p<18?.05:0)))
        if(Math.abs(next-scale)>.001)resize(base*next)
      }
      if(frame<total)return
      running=false
      const info=device?.adapterInfo||backend.adapter?.info
      const rt=new Set()
      for(const t of targets)for(const tex of [...t.textures,t.depthTexture])if(tex)rt.add(tex)
      const features={flush,networkConnected:!!multiplayerClient.connected,stage:state.sceneLayer,assets:state.importedAssets.length,msaa:renderer.samples,
        shadowCaster:sun.castShadow,passScale:cameraOptics.scenePass?.getResolutionScale?.(),
        sky:w.skyMesh.visible,weatherPreset:w.params.preset,wind:w.params.wind,cloudCover:w.params.clouds,
        shadows:renderer.shadowMap.enabled,shadowSize:sun.shadow.mapSize.x,
        post:cameraOptics.enabled,failed:cameraOptics.composerFailed,grade:!!cameraOptics.labGrade,
        bloom:cameraOptics.bloomPass.enabled,dof:cameraOptics.bokehPass.enabled,lens:cameraOptics.lensPass.enabled,
        clouds:w.cloudsVisible,volume:w.cloudVolume.visible,snow:w.activeSnowflakes,
        forest:state.billboardMeshes.filter(b=>b.mesh.visible).reduce((a,b)=>a+b.mesh.count,0),
        labels:labelRenderer.domElement.style.display!=='none',lifts:skiLiftSystem.root.visible,
        networkUpdate:!MULTIPLAYER_DISABLED_DEMO_MODE&&!off('network'),physics:state.mode==='skier'&&!off('physics')}
      if(!cpuOnly&&(!row.draws||!row.passes)){fail(Error('Нет вызовов отрисовки'));return}
      finish({path,mode:state.mode,key:config,cpuOnly,features,backend:cpuOnly?'WebGL2 initialization only':'WebGPU',
        gpu:info?[info.vendor,info.architecture]:null,timestamps:!!backend.trackTimestamp,
        viewport:[view.clientWidth,view.clientHeight],buffer:renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
        base,warm,frames,callbacks,tasks,skips:r.callbacksSkippedByCap-skips,first,last:memory(),
        targetBytes:[...rt].reduce((n,t)=>n+(renderer.info.memoryMap.get(t)||0),0),
        terrain:skierController.getTerrainPerformanceDiagnostics()})
    }
  }
}
