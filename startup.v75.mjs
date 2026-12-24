const params=new URLSearchParams(location.search);
const diagnostic=params.get('perf')==='1';
const refresh=!!params.get('__go_force_refresh');
export const mobile=matchMedia('(pointer: coarse)').matches;
export const prepared=new WeakMap();
const stages=[], errors=[];
let panel;
function show(){
  if(!diagnostic)return;
  if(!panel){
    panel=document.createElement('details');
    panel.style.cssText='position:fixed;bottom:8px;left:50%;transform:translateX(-50%);max-width:min(94vw,540px);max-height:50vh;overflow:auto;background:#092332ed;color:#edffff;font:12px/1.55 monospace;padding:9px;z-index:2147483646;white-space:pre-wrap;overflow-wrap:anywhere';
    const title=document.createElement('summary');
    title.textContent='v75 · Диагностика';
    panel.append(title,document.createElement('div'));
    document.body.append(panel);
  }
  const rows=performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin+'/'));
  const heap=performance.memory?.usedJSHeapSize;
  panel.lastChild.textContent=[...stages,'Память JS: '+(heap?Math.round(heap/1e6)+' МБ':'недоступна'),...errors,
    'Ресурсы · время / передано / распаковано',...rows.map(r=>r.name.split('?')[0].split('/').pop()+' '+Math.round(r.duration)+' мс / '+Math.round(r.transferSize/1000)+' / '+Math.round(r.decodedBodySize/1000)+' КБ')].join('\n');
}
if(diagnostic){
  performance.setResourceTimingBufferSize(1500);
  window.addEventListener('error',e=>{errors.push(e.message||'Ошибка ресурса');show()});
  window.addEventListener('unhandledrejection',e=>{errors.push(String(e.reason));show()});
  setInterval(show,2000);
}
export function mark(name){
  performance.mark('go:'+name);
  if(diagnostic){stages.push(Math.round(performance.now())+' мс · '+name);show();}
}
export function expand({payload,analyses,coords,index}){
  prepared.set(payload.curves,index);
  let j=0;
  for(const [i,curve] of payload.curves.entries()){
    const points=new Array(curve.points);
    for(let k=0;k<points.length;k++)points[k]=[coords[j++],coords[j++],coords[j++]];
    curve.points=points;
    const analysis=analyses[i];
    for(const section of analysis.sections){
      const [first,start,count,last]=section.points;
      section.points=[first,...points.slice(start,start+count)];
      if(last)section.points.push(last);
    }
    prepared.set(curve,analysis);
  }
  return payload;
}
async function sha(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
function decode(bytes){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./startup-worker.v75.mjs',import.meta.url),{type:'module'});
    const finish=(err,value)=>{clearTimeout(timer);worker.terminate();if(err)reject(err);else resolve(value)};
    const timer=setTimeout(()=>finish(new Error('Worker timeout')),30000);
    worker.onerror=e=>{e.preventDefault();finish(new Error(e.message))};
    worker.onmessage=e=>e.data.error?finish(new Error(e.data.error)):finish(null,e.data);
    worker.postMessage(bytes,[bytes]);
  });
}
export async function publication(slug,sceneText){
  const base='./clients/'+slug+'/';
  const meta=await fetch(base+'startup-v75.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null);
  if(!meta||meta.version!==1||meta.scene!==await sha(new TextEncoder().encode(sceneText.replaceAll('\r\n','\n'))))return null;
  async function read(file){
    const hash=meta.files[file];
    if(!/^[a-f0-9]{64}$/.test(hash))throw new Error('Missing version '+file);
    const response=await fetch(base+file+'?rev='+hash,{cache:refresh?'reload':'force-cache'});
    if(!response.ok)throw new Error('HTTP '+response.status);
    const bytes=await response.arrayBuffer();
    if(await sha(file.endsWith('.json')?new TextEncoder().encode(new TextDecoder().decode(bytes).replaceAll('\r\n','\n')):bytes)!==hash)throw new Error('Version mismatch '+file);
    return bytes;
  }
  return {meta,read};
}
export function prepareAssets(pub,manifest,skip){
  const jobs=new Map();
  const queue=manifest.assets.filter(a=>a!==skip&&a.phase!=='analysis'&&!/^analysis_h_variant_/.test(a.id)&&
    /^models\/[\w.-]+\.(glb|fbx)$/i.test(a.file)&&pub.meta.files[a.file]&&!(a.id==='slopes_stage1'&&/\.glb$/i.test(a.file)));
  function enqueue(){
    const asset=queue.shift();
    if(asset)jobs.set(asset.file,pub.read(asset.file).catch(e=>{console.warn(e);return null}));
  }
  for(let i=0;i<(mobile?1:3);i++)enqueue();
  return async file=>{
    if(!jobs.has(file))return null;
    const promise=jobs.get(file);jobs.delete(file);enqueue();
    return promise;
  };
}
export async function prepareCurves(pub,manifest){
  if(pub.meta.pack!=='data/centerlines-v75.bin'||manifest.slopeCurves)return;
  try{
    const bytes=await pub.read(pub.meta.pack);
    mark('Получены оси');
    const data=await decode(bytes);
    const payload=expand(data);
    manifest.slopeCurves=payload;
    mark('Оси и углы готовы');
    return payload;
  }catch(e){console.warn('Using source centerlines',e);mark('Резервный JSON');}
}

// Start the published viewer's independent downloads while Three.js and the terrain initialize.
// Draft selection still precedes data loading for editable projects.
let early=null;
const project=params.get('project')||params.get('client')||'alpine-resort';
if(params.get('remote')==='1'&&!params.has('demo')&&!refresh&&/^[a-z0-9_-]+$/i.test(project)){
  early=(async()=>{
    const response=await fetch('./clients/'+project+'/scene.json',{cache:'no-store'});
    if(!response.ok)return null;
    const text=await response.text();
    const manifest=JSON.parse(text);
    if(manifest.clientId!==project||manifest.schemaVersion!=='1.0'||!Array.isArray(manifest.assets))return null;
    const pub=await publication(project,text);
    if(!pub)return null;
    const skip=pub.meta.forest?.bounds?.length?manifest.assets.find(a=>a.id==='stage_2'):null;
    const model=prepareAssets(pub,manifest,skip);
    const curves=prepareCurves(pub,manifest);
    return {text,pub,curves,model};
  })().catch(()=>null);
}
export function takeEarly(slug){
  if(slug!==project)return null;
  const result=early;
  early=null;
  return result;
}
export async function projectJSON(pub,slug,file){
  if(pub?.meta.files[file]){
    try{return JSON.parse(new TextDecoder().decode(await pub.read(file)))}
    catch(e){console.warn('Refreshing '+file,e)}
  }
  const response=await fetch('./clients/'+slug+'/'+file,{cache:'no-store'});
  if(!response.ok)throw Object.assign(new Error('HTTP '+response.status),{status:response.status});
  return response.json();
}
