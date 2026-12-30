import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gpuFailure,observeNativeInit,initialSlopeNames} from '../startup-reliability.v1.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const html=read('analysis-integration.html');
const entry=html.match(/data-module-url="([^"]+)"/)[1];
const app=read(entry);

test('bootstrap binds the active version, preserves native-only gate and defers the first render',()=>{
  assert.ok(html.includes("const appUrl=new URL('"+entry+"'"));
  assert.match(app,/if\(renderer\.backend\?\.isWebGPUBackend!==true\)\{\s*throw/);
  assert.match(app,/initialSlopeNames\(withStartupTimeout,[\s\S]*?await loadSlopeList\(names\|\|\['A1'\]\)/);
  assert.match(app,/if\(renderedFrameSerial===0&&!state\.root\)return;/);
  assert.deepEqual(JSON.parse(read('assets/slopes.json')),['A1']);
});

test('native init observes the real exception exactly once and restores the backend',async()=>{
  const error=new Error('THREE.WebGPUBackend: Unable to create WebGPU adapter.');
  let calls=0;
  class Backend {
    isWebGPUBackend=true;
    async init(arg){assert.equal(this,backend);assert.equal(arg,renderer);calls++;throw error;}
  }
  const backend=new Backend(),renderer={backend},report={secure:true,api:true};
  observeNativeInit(renderer,report);
  await assert.rejects(backend.init(renderer),e=>e===error);
  assert.equal(backend.init,Backend.prototype.init);
  assert.equal(calls,1);
  assert.equal(gpuFailure({...report,backend:'webgl2'},new Error('fallback'))[0],'adapter-unavailable');
});
test('successful native init preserves result and does not request another device',async()=>{
  const init=async()=>42,renderer={backend:{isWebGPUBackend:true,init}},report={};
  observeNativeInit(renderer,report);
  assert.equal(await renderer.backend.init(),42);
  assert.equal(renderer.backend.init,init);
  assert.deepEqual(report,{});
});
test('diagnostic codes distinguish environment, device, timeout and unknown native failures',()=>{
  const classify=(params,error)=>gpuFailure({secure:true,api:true,...params},error)[0];
  assert.equal(classify({secure:false,api:false}),'insecure-context');
  assert.equal(classify({api:false}),'api-unavailable');
  assert.equal(classify({nativeError:'requestDevice failed'}),'device-request');
  assert.equal(classify({},{name:'TimeoutError'}),'init-timeout');
  assert.equal(classify({backend:'webgl2'}),'fallback-rejected');
  assert.equal(classify({nativeError:'unexpected failure'}),'native-init');
});
const ok=names=>({ok:true,status:200,json:async()=>names});
const pass=p=>p;
test('stalled response body is cancelled, retry wins and late data cannot replace it',async()=>{
  let finish;
  const late=new Promise(resolve=>{finish=resolve;});
  const requests=[],attempts=[];
  const names=await initialSlopeNames((request,ms)=>{
    assert.equal(ms,6000);
    return requests.length===1?Promise.race([request,Promise.reject(new Error('timeout'))]):request;
  },attempts,async(url,options)=>{
    requests.push(options);
    return requests.length===1?{...ok([]),json:()=>late}:ok(['A1','B1']);
  });
  finish(['stale']);
  assert.equal(requests[0].signal.aborted,true);
  assert.equal(requests[1].cache,'reload');
  assert.equal(attempts[0].error,'timeout');
  assert.deepEqual(names,['A1','B1']);
});
test('permanent HTTP error, invalid list and offline recovery are bounded',async()=>{
  for(const [response,count] of [[{ok:false,status:404},1],[{ok:false,status:503},2],[ok([]),2],[ok([null]),2],[null,2]]){
    const attempts=[];
    assert.equal(await initialSlopeNames(pass,attempts,async()=>{
      if(!response)throw new Error('offline');
      return response;
    }),null);
    assert.equal(attempts.length,count);
    assert.ok(attempts.every(a=>a.ms>=0&&a.error));
  }
});
