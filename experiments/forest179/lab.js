import * as T from 'three/webgpu'
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {materials,forest} from './forest.js'

const el=id=>document.getElementById(id), clock=()=>performance.now()
const params=new URLSearchParams(location.search)
const renderer=new T.WebGPURenderer({forceWebGL:params.has('gl'),antialias:true})
await renderer.init()
const backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL2'
const width=Number(params.get('w'))||960,height=Math.round(width*9/16)
renderer.setSize(width,height,false)
document.querySelector('main').append(renderer.domElement)
const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,width/height,.25,10000)
camera.coordinateSystem=renderer.coordinateSystem
camera.updateProjectionMatrix()
const controls=new OrbitControls(camera,renderer.domElement)
const assets='../../assets/'
const [snap,root,atlas,manifest]=await Promise.all([
 fetch('snapshot.json').then(r=>r.json()),new FBXLoader().loadAsync(assets+'real-terrain.fbx'),
 new T.TextureLoader().loadAsync(assets+'trees/snowy_conifer_atlas.webp'),fetch(assets+'real-terrain.json').then(r=>r.json())
])
const mats=materials(atlas.image)
atlas.dispose()
if(manifest.mayaExport.metersPerUnit!==.01||manifest.mayaExport.cadBridge.inverseApplied!==false)throw Error('Check terrain units')
root.scale.multiplyScalar(.01)
root.updateMatrixWorld(true)
let ground
root.traverse(o=>{if(o.isMesh)ground=o})
if(ground.geometry.attributes.position.count!==snap.terrain[0][1]||!ground.matrixWorld.equals(new T.Matrix4().fromArray(snap.terrain[0][2])))throw Error('Terrain mismatch')
ground.material=new T.MeshStandardMaterial({color:0xe4eff7,side:T.DoubleSide})
scene.background=new T.Color(0x9abbd2)
scene.fog=new T.FogExp2(0xc9ddea,.00032)
const sun=new T.DirectionalLight(0xffefd7,2)
sun.position.set(-4,5,3)
scene.add(root,sun,new T.HemisphereLight(0xe4f0ff,0xa5abb9,1.35))
const ray=new T.Raycaster()
const track=Array.from({length:31},(_,i)=>{
 const v=new T.Vector3(-65+i*.32,400,-1750+i*1.6)
 ray.set(v,new T.Vector3(0,-1,0))
 return ray.intersectObject(ground,false)[0].point
})
function pose(path,t){
 const p=camera.position,target=controls.target
 if(path==='skier'){
   const k=t*30,i=Math.min(29,Math.floor(k))
   p.lerpVectors(track[i],track[i+1],k-i);p.y+=1.75
   target.set(p.x+14,p.y-4,p.z+38)
 }else if(path==='overview'){
   p.set(-600+950*t,910,-160);target.set(-120,65,-1430)
 }else{
   p.set(-255+360*t,167,-1840+300*t);target.set(-30+180*t,45,-1550+260*t)
 }
 camera.lookAt(target);camera.updateMatrixWorld()
}
let model,cfg,busy=false
function config(){
 return {...Object.fromEntries(['mode','profile','path','size','method'].map(k=>[k,el(k).value])),lod:el('lod').checked,boxes:el('boxes').checked}
}
function select(c){
 model?.dispose();cfg=c
 pose(c.path,0)
 model=forest(snap.trees,mats,c,camera)
 scene.add(model.group)
}
// Optional asynchronous GPU timing. Keep readback outside the frame loop.
const timer=params.has('timer')?new T.GPUTimer(renderer):null
function frame(t,queries){
 if(t!=null)pose(cfg.path,t)
 camera.updateMatrixWorld()
 const start=clock(), data=model.update(start,height),cpu=clock()-start
 renderer.info.reset()
 if(timer&&queries)timer.begin()
 renderer.render(scene,camera)
 if(timer&&queries)queries.push(timer.end().catch(()=>null))
 const {drawCalls,triangles}=renderer.info.render
 return {...data,cpu,drawCalls,triangles,inView:model.inView(),geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,trackedBytes:renderer.info.memory.total}
}
function show(t){
 const s=frame(t)
 el('stats').textContent=backend+' · '+width+'×'+height+' · '+snap.trees.length+' trees · '+model.cells+' cells · blue far / green crossed / orange near\n'+JSON.stringify(s)
 return s
}
function reset(){select(config());return show(el('phase').value/100)}
el('panel').oninput=reset
controls.addEventListener('change',()=>{if(!busy)show()})
const raf=()=>new Promise(r=>requestAnimationFrame(()=>r(clock())))
const meta={backend,width,height,revision:T.REVISION,ua:navigator.userAgent,loadToSubmitMs:null}
reset()
meta.loadToSubmitMs=clock()
function summarize(samples){
 const numbers=samples.map(s=>s.ms).sort((a,b)=>a-b)
 const pct=q=>numbers[Math.ceil(q*numbers.length)-1]
 const mean=k=>samples.reduce((a,s)=>a+s[k],0)/samples.length
 return {...Object.fromEntries(Object.keys(samples[0]).map(k=>[k,mean(k)])),p50:pct(.5),p95:pct(.95),p99:pct(.99),writes:samples.filter(s=>s.bytes).length}
}
async function bench(c,n){
 select(c)
 for(let i=0;i<6;i++){frame(i/5);await raf()}
 // Reset LOD history without discarding warmed geometry.
 model.rewind()
 const samples=[],queries=[]
 let before=await raf()
 for(let i=0;i<n;i++){
   const data=frame(i/(n-1),queries),after=await raf()
   samples.push({...data,ms:after-before});before=after
 }
 const timings=(await Promise.all(queries)).filter(x=>Number.isFinite(x?.delta))
 const gpuMs=timings.length?timings.reduce((sum,t)=>sum+t.delta,0)/timings.length:null
 return {...c,n,gpuMs,gpuSamples:timings.length,cells:model.cells,...summarize(samples),heapEnd:performance.memory?.usedJSHeapSize}
}
async function run(sweep=false){
 if(busy)return
 busy=true;controls.enabled=false
 const inputs=document.querySelectorAll('button,select,input')
 inputs.forEach(i=>i.disabled=true)
 const rows=[],base={...config(),lod:false,boxes:false},n=Math.max(3,Math.min(1800,Math.floor(+el('samples').value)||120))
 try{
  for(const path of ['overview','skier','drone']){
   for(const size of sweep?['64','128','256']:[base.size]){
    for(const mode of sweep?['optimized']:['off','existing','single','optimized']){
     el('stats').textContent=[backend,path,size,mode].join(' · ')
     rows.push(await bench({...base,path,size,mode},n))
    }
   }
  }
  const data={meta,rows}
  const link=el('save')
  if(link.href)URL.revokeObjectURL(link.href)
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)]));link.hidden=false
  reset()
  el('stats').textContent=rows.map(r=>[r.path,r.mode,r.size,r.ms.toFixed(2)+' ms',r.drawCalls.toFixed(1)+' draws',r.submitted.toFixed(1)+' submitted'].join(' · ')).join('\n')
  return data
 }finally{inputs.forEach(i=>i.disabled=false);controls.enabled=true;busy=false}
}
el('run').onclick=()=>run()
el('sweep').onclick=()=>run(true)
// Replay a 60 Hz simulation clock to decouple dirty flags from software raster speed.
function replay(c,n=600){
 select(c)
 function pass(){
   let bytes=0,writes=0,submitted=0,active=0,cpu=0,writeMs=0
   model.rewind()
   for(let i=0;i<n;i++){
     pose(c.path,i/(n-1))
     const start=clock(),v=model.update(i*1000/60,height),elapsed=clock()-start
     cpu+=elapsed;bytes+=v.bytes;submitted+=v.submitted;active+=v.active
     if(v.bytes){writes++;writeMs+=elapsed}
   }
   return {...c,n,bytes,writes,cpu:cpu/n,perWrite:writes?writeMs/writes:null,submitted:submitted/n,active:active/n}
 }
 pass()
 return pass()
}
window.lab={replay,run,reset,meta,config,bench,frame,select}
