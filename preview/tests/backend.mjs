import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {observeNativeInit,gpuFailure} from '../startup-reliability.v1.js'
const src=readFileSync(new URL('../app.analysis.v78.1.js',import.meta.url),'utf8')
const block=src.slice(src.indexOf('try{\n  observeNativeInit'),src.indexOf('const originalOnDeviceLost'))
const start=Function('renderer','startupReport','webgpuPreviewStatus','webgpuPreviewError','observeNativeInit','gpuFailure','console',
 'const markStartup=()=>{},withStartupTimeout=p=>p;return (async()=>{'+block+'})()')
for(const mode of ['webgpu','webgl2','unknown','failed']){
 const report={secure:true,api:true},status={dataset:{}},alert={style:{}}
 const renderer={backend:{isWebGPUBackend:true,async init(){
   if(mode!=='webgpu')throw Error('Unable to create WebGPU adapter')
 }},async init(){
   try{await this.backend.init()}catch{
     this.backend={isWebGLBackend:mode==='webgl2'}
     if(mode==='failed')throw Error('WebGL2 unavailable')
   }
 }}
 const run=start(renderer,report,status,alert,observeNativeInit,gpuFailure,{error(){}})
 if(['unknown','failed'].includes(mode)){
   await assert.rejects(run)
   assert.equal(report.status,'failed')
   if(mode==='failed')assert.match(alert.textContent,/WebGL2 unavailable/)
 }else{
   await run
   assert.equal(report.backend,mode)
   assert.ok(status.textContent.startsWith(mode.toUpperCase()))
   if(mode==='webgl2')assert.match(report.nativeError,/adapter/)
 }
}
console.log('Simulated native, fallback, unknown and failed startup OK')

const installLossHandler=Function('renderer','startupReport','webgpuPreviewStatus','webgpuPreviewError','document','window',
 src.slice(src.indexOf('const originalOnDeviceLost'),src.indexOf('renderer.setPixelRatio',src.indexOf('const originalOnDeviceLost')))+';return deviceLifetime.signal')
for(const backend of ['webgpu','webgl2']){
 const renderer={onDeviceLost(){}}, report={backend}, alert={style:{},append(node){this.child=node}}
 const href='https://example.test/preview/?snowReview=1&renderer='+backend+'#view'
 const signal=installLossHandler(renderer,report,null,alert,{createElement:()=>({style:{}})},{location:{href}})
 renderer.onDeviceLost({message:'Lost'})
 assert.equal(signal.aborted,true)
 assert.equal(report.status,'device-lost')
 assert.equal(alert.child.href,backend==='webgpu'?'https://example.test/preview/?snowReview=1&renderer=webgl2#view':undefined)
}
assert.equal(gpuFailure({forceWebGL:true},Error())[0],'webgl2-init')

const waitFrames=Function('startupReport','window','document','requestAnimationFrame','cancelAnimationFrame',
 'let renderedFrameSerial=0;'+src.slice(src.indexOf('function waitForRenderedFrames'),src.indexOf('const snowReviewRequested'))+
 'return {waitForRenderedFrames,draw:()=>renderedFrameSerial++}')
let tick
const timer={setTimeout(fn,delay){assert.equal(delay,60000); tick=fn; return 1}}
const frames=waitFrames({backend:'webgl2'},timer,{addEventListener(){},removeEventListener(){}},()=>1,()=>{})
const ready=frames.waitForRenderedFrames(2)
frames.draw()
tick()
frames.draw()
tick()
await ready
const stalled=frames.waitForRenderedFrames(1)
tick()
await assert.rejects(stalled,/WEBGL2/)
