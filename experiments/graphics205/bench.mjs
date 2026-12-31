export const caps={Original:Infinity,Compatible:1,Standard:1.35,Presentation:1.75};
export function stats(values){
  if(!values.length) throw Error('No frame intervals');
  const a=[...values].sort((a,b)=>a-b), n=a.length;
  return {n,median:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(.95*n)-1]};
}

export function mount({renderer,camera,state,visualComparison,THREE,view},target){
  const panel=document.createElement('div');
  panel.style.cssText='position:fixed;bottom:6px;right:6px;z-index:99999;background:#172734;color:white;padding:6px;font:13px system-ui;max-width:92vw';
  panel.innerHTML='<button>Запустить замер</button> <button>JSON</button> <span>Готово</span>';
  if(target)panel.style.cssText='';
  (target||document.body).append(panel);
  const [run,save,status]=panel.children;
  const adapter=renderer.backend.device?.adapterInfo;
  const device=['vendor','architecture','device','description','isFallbackAdapter']
    .map(k=>[k,adapter?.[k]??'unavailable']);
  const params=new URLSearchParams(location.search);
  const report={revision:params.get('rev')||'unverified',device:Object.fromEntries(device),
    backend:renderer.backend.isWebGPUBackend?'WebGPU':'unknown',browser:navigator.userAgent,
    rendering:/swiftshader|llvmpipe|software/i.test(JSON.stringify(device))||adapter?.isFallbackAdapter?'software/fallback':'unverified',
    environment:params.get('env')||'unknown (emulation possible)',vram:'unavailable',
    warmupMs:2000,sampleMs:8000,samples:[],failures:[],recovery:[]};
  let active,lost=false,locked=false;
  function fail(reason){
    report.failures.push({reason,time:performance.now(),profile:active?.profile});
    active?.reject(Error(reason));
    status.textContent=reason;
  }
  renderer.backend.device?.lost.then(info=>{lost=true;fail('Device lost '+info.message)});
  addEventListener('error',e=>fail(e.message));
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)fail('Hidden')});
  const pose=()=>[...camera.matrixWorld.elements,...camera.projectionMatrix.elements];
  const mode=()=>[state.mode,state.sceneLayer,visualComparison.active()].join('/');
  function pick(){
    if(!state.baseTerrain?.isObject3D)return null;
    const ray=new THREE.Raycaster();
    ray.setFromCamera({x:0,y:0},camera);
    return ray.intersectObject(state.baseTerrain,true)[0]?.point.toArray()??null;
  }
  function sample(profile,context){
    status.textContent=profile;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Frame timeout')),60000);
      active={profile,context,reject,resolve,timer,start:performance.now(),ms:[],calls:[]};
    }).finally(()=>{clearTimeout(active.timer);active=null});
  }
  function frame(now,calls){
    const a=active;
    if(!a)return;
    if(mode()!==a.context.mode||renderer.getPixelRatio()!==a.context.ratio||document.hidden)
      return a.reject(Error('Mode, DPR or visibility changed'));
    if(now-a.start<report.warmupMs)return;
    if(!a.first){a.first=a.prev=now;a.pose=pose();return}
    a.ms.push(now-a.prev);a.prev=now;a.calls.push(calls);
    if(pose().some((x,i)=>Math.abs(x-a.pose[i])>1e-6))a.moving=true;
    if(now-a.first<report.sampleMs)return;
    const {width,height}=renderer.domElement;
    a.resolve({...a.context,profile:a.profile,width,height,dpr:devicePixelRatio,
      elapsed:now-a.first,warmup:a.first-a.start,ms:a.ms,frameMs:stats(a.ms),
      drawCalls:a.calls.every(Number.isFinite)?stats(a.calls):'unavailable',
      memory:{...renderer.info.memory,heap:performance.memory?.usedJSHeapSize??'unavailable'},
      camera:a.pose,moving:!!a.moving,terrain:state.baseTerrain?.name,centerPick:pick()});
  }
  async function suite(){
    if(locked||run.disabled||lost||!state.root||document.querySelector('#sceneLoading')?.getClientRects().length){
      status.textContent='Wait for scene or reload';return;
    }
    run.disabled=true;
    const original=renderer.getPixelRatio(), shadows=renderer.shadowMap.enabled,initial=mode();
    const set=(ratio,enabled)=>{
      renderer.shadowMap.enabled=enabled;
      renderer.setPixelRatio(ratio);
      renderer.setSize(view.clientWidth,view.clientHeight,false);
    };
    const rows=[];
    try{
      for(const profile of [...Object.keys(caps),'Rollback']){
        const ratio=Math.min(original,caps[profile]??Infinity);
        set(ratio,shadows&&profile!=='Compatible');
        const row=await sample(profile,{mode:initial,ratio,shadows:renderer.shadowMap.enabled});
        row.matched=!row.moving&&(!rows.length||row.camera.every((x,i)=>Math.abs(x-rows[0].camera[i])<=1e-6));
        rows.push(row);
        report.samples.push(row);
      }
      status.textContent=rows.every(r=>r.matched)?'Camera matched':'Camera moved';
    }catch(e){fail(e.message)}
    finally{
      run.disabled=locked;
      if(!lost&&mode()===initial){
        set(original,shadows);
        report.recovery.push({time:performance.now(),ratio:renderer.getPixelRatio(),shadows:renderer.shadowMap.enabled});
      }
    }
  }
  run.onclick=suite;
  save.onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
    a.download='graphics205.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  return window.graphics205={frame,suite,report,caps,
    busy:()=>!!active||lost,
    lock(value){locked=value;if(!active)run.disabled=locked;}
  };
}
