import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {source,fixture,proposal,compare,band} from './contract.mjs'

const $=s=>document.querySelector(s)
const V=T.Vector3
const client='../../clients/alpine-resort/'
async function read(path,sha) {
  const r=await fetch(path)
  if(!r.ok) throw Error(path)
  if(!sha) return r.json()
  const data=await r.arrayBuffer()
  const digest=await crypto.subtle.digest('SHA-256',data)
  if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==sha)
    throw Error('Изменилась геометрия · '+path)
  return data
}

async function start(){
  const [meta,plan,manifest,bytes]=await Promise.all([
    read(client+'scene.json'), read(client+'data/parking-curves.json'),
    read('../../assets/real-terrain.json'),read('../../assets/real-terrain.fbx',source)])
  if(manifest.mayaExport.linearUnit!=='cm'||manifest.mayaExport.cadBridge.inverseApplied!==false)
    throw Error('Неизвестная система рельефа')
  const terrain=new FBXLoader().parse(bytes,'')
  terrain.scale.multiplyScalar(.01)
  terrain.updateMatrixWorld()
  const ground=new T.MeshStandardMaterial({color:0x91adab,flatShading:true,roughness:1})
  let topo
  terrain.traverse(m=>{if(m.isMesh){m.material=ground; topo=m}})
  const hashes=['2097c3ab56fa0f2fe482c05d7b0458b96154bab3a5c88e156609c34419969fb3',
    '1f5254169ac7dcb1342012841c7ee7f2f66dd314f898bafb0bdd1d68fd6ae799']
  const designs=await Promise.all(['AA','AB'].map(async(tag,i)=>{
    const entry=meta.assets.find(a=>a.id==='analysis_h_variant_'+(i+1))
    if(entry.file!=='models/analysis_'+tag.toLowerCase()+'.glb'||entry.mayaExport.metersPerUnit!==.01)
      throw Error('Изменился вариант '+tag)
    const {scene}=await new GLTFLoader().parseAsync(await read(client+entry.file,hashes[i]),'')
    scene.scale.setScalar(.01)
    scene.traverse(m=>{
      if(!m.isMesh)return
      const color=/Station/.test(m.name)?0x26425b:/Summit/.test(m.name)?0xffc56d:
        /Bench/.test(m.name)?0xaecfdf:/Terrace/.test(m.name)?0xeff6fa:0x2d99ca
      m.material=new T.MeshStandardMaterial({color,side:T.DoubleSide,flatShading:true})
    })
    scene.updateMatrixWorld()
    return scene
  }))
  const bounds=new T.Box3().setFromObject(designs[0]).union(new T.Box3().setFromObject(designs[1]))
  const centre=bounds.getCenter(new V()), span=bounds.getSize(new V()).length()
  const station=new T.Box3().setFromObject(
    designs[0].getObjectsByProperty('isMesh',true).find(m=>/Station/.test(m.name))).getCenter(new V())
  const lake=new T.Box3().setFromPoints(plan.curves.filter(c=>c.id.startsWith('GP26_lake'))
    .flatMap(c=>c.points.map(p=>new V(...p)))).getCenter(new V())
  const toward=lake.clone().sub(centre).setY(0).normalize()
  const side=new V(-toward.z,0,toward.x)
  const presets=[]
  function preset(name,target,forward,lateral,height){
    const eye=target.clone().addScaledVector(toward,forward*span).addScaledVector(side,lateral*span)
    eye.y+=height*span
    presets.push({name,eye:eye.toArray(),target:target.toArray(),fov:48})
  }
  preset('Общий вид',centre,1.14,.63,.94)
  preset('Центральная насыпь',centre,.52,.33,.51)
  preset('Вершина',station,.26,-.12,.20)
  preset('Боковые склоны',centre,.18,-.78,.32)
  preset('Долина',centre,1.04,0,.14)
  preset('К озеру',centre,-.67,.08,.28)

  const renderer=new T.WebGLRenderer({antialias:false})
  renderer.info.autoReset=false
  renderer.autoClear=false
  $('main').append(renderer.domElement)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,1,.5,10000)
  const controls=new OrbitControls(camera,renderer.domElement)
  controls.minDistance=10
  controls.maxDistance=3000
  renderer.setClearColor(0xc9deec)
  scene.fog=new T.FogExp2(0xc9deec,.00048)
  const sun=new T.DirectionalLight(0xffefd7,2.4)
  sun.position.set(-6,4,2)
  scene.add(terrain,...designs,sun,new T.HemisphereLight(0xe4f3ff,0x829bad,1.65))
  let mode='A',ratio=.5,width,height,pending=0,disposed=false,map
  const listeners=new AbortController()
  const on=(el,event,handler)=>el.addEventListener(event,handler,{signal:listeners.signal})
  function invalidate(){
    if(!pending&&!disposed) pending=requestAnimationFrame(draw)
  }
  function draw(){
    pending=0
    renderer.info.reset()
    const cut=Math.round(width*ratio)
    const halves=mode==='split'
    const half=Math.floor(width/2)
    renderer.setScissorTest(false)
    renderer.clear()
    renderer.setScissorTest(true)
    function pass(index,x,w){
      renderer.setViewport(halves?x:0,0,halves?half:width,height)
      renderer.setScissor(x,0,w,height)
      designs.forEach((s,i)=>s.visible=i===index)
      terrain.visible=mode!=='map'
      if(map)map.mesh.visible=!terrain.visible
      renderer.render(scene,camera)
    }
    if(halves||mode==='wipe'){
      pass(0,0,halves?half:cut)
      pass(1,halves?width-half:cut,halves?half:width-cut)
    }else pass(mode==='A'?0:mode==='B'?1:-1,0,width)
    renderer.setScissorTest(false)
  }
  function resize(){
    width=innerWidth;height=innerHeight
    if(renderer.domElement.width!==width||renderer.domElement.height!==height)renderer.setSize(width,height,false)
    camera.aspect=(mode==='split'?Math.floor(width/2):width)/height
    camera.updateProjectionMatrix()
    invalidate()
  }
  function update(){
    const t=Number($('input').value)
    $('strong').textContent=t.toFixed(1)
    map.paint(t)
    invalidate()
  }
  function select(modeId){
    if(modeId==='map'&&!map){
      map=makeMap(topo,centre,span)
      scene.add(map.mesh)
      update()
    }
    mode=modeId
    const dual=mode==='split'||mode==='wipe'
    for(const e of document.querySelectorAll('[data-mode]'))e.setAttribute('aria-pressed',e.dataset.mode===mode)
    for(const e of document.querySelectorAll('#a,#b,#divider'))e.hidden=!dual
    $('#grip').hidden=mode!=='wipe'
    $('#divider').style.left=(mode==='wipe'?ratio*100:50)+'%'
    $('aside').hidden=mode!=='map'
    $('output').textContent=mode==='map'?'Синтетический пример · Б − А, м · частичное покрытие · выберите точку':
      'Светлое  /  Насыпь H  ·  Визуальная оценка'+(dual?'  ·  Камеры связаны':'')
    resize()
  }
  const menu=$('select')
  function populate(){
    menu.replaceChildren(...presets.map((p,i)=>new Option(p.name,i)))
  }
  function viewpoint(i){
    const p=presets[i]
    menu.value=i
    camera.fov=p.fov
    camera.position.fromArray(p.eye)
    controls.target.fromArray(p.target)
    controls.update()
    resize()
  }
  on($('#save'),'click',()=>{
    presets.push({name:'Мой ракурс '+(presets.length-5),eye:camera.position.toArray(),
      target:controls.target.toArray(),fov:camera.fov})
    populate()
    menu.value=presets.length-1
  })
  on(menu,'change',()=>viewpoint(menu.value))
  on($('#reset'),'click',()=>viewpoint(0))
  on(window,'resize',resize)
  controls.addEventListener('change',invalidate)
  for(const button of document.querySelectorAll('[data-mode]'))on(button,'click',()=>select(button.dataset.mode))
  on($('input'),'input',update)
  const grip=$('#grip')
  function slide(x){
    ratio=T.MathUtils.clamp(x,.08,.92)
    $('#divider').style.left=ratio*100+'%'
    invalidate()
  }
  on(grip,'pointerdown',e=>grip.setPointerCapture(e.pointerId))
  on(grip,'pointermove',e=>{if(grip.hasPointerCapture(e.pointerId))slide(e.clientX/width)})
  on(grip,'keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')slide(ratio+(e.key==='ArrowLeft'?-.03:.03))})
  on(renderer.domElement,'click',e=>{
    if(mode!=='map')return
    const ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2(2*e.clientX/width-1,1-2*e.clientY/height),camera)
    const hit=ray.intersectObject(map.mesh)[0]
    map.show(hit?.faceIndex)
  })
  function dispose(){
    disposed=true
    listeners.abort()
    cancelAnimationFrame(pending)
    controls.removeEventListener('change',invalidate)
    controls.dispose()
    const resources=new Set()
    scene.traverse(m=>{if(m.geometry){resources.add(m.geometry);resources.add(m.material)}})
    resources.forEach(r=>r.dispose())
    scene.clear()
    renderer.dispose()
    renderer.domElement.remove()
  }
  on(window,'pagehide',e=>{if(!e.persisted)dispose()})
  populate()
  viewpoint(1)
  select('A')
  $('header').hidden=$('footer').hidden=false
  if(location.search==='?test')window.lab={camera,controls,renderer,scene,select,dispose,viewpoint,
    get ratio(){return ratio},get map(){return map}}
}

function makeMap(topo,centre,span){
  // A single immutable triangle stream defines both sample keys and their local frame.
  const difference=compare({...fixture},{...proposal})
  const g=topo.geometry
  const points=[],rows=[]
  const tri=[new V(),new V(),new V()]
  for(let i=0;i<(g.index?.count??g.attributes.position.count);i+=3){
    tri.forEach((p,k)=>p.fromBufferAttribute(g.attributes.position,g.index?g.index.getX(i+k):i+k).applyMatrix4(topo.matrixWorld))
    const c=tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3)
    const x=(c.x-centre.x)/span,z=(c.z-centre.z)/span
    if(Math.max(Math.abs(x),Math.abs(z))>2)continue
    for(const p of tri)points.push(...p)
    // Synthetic local ordinates, never absolute survey heights.
    const a=c.y-centre.y
    const b=x>.38&&z<.1?null:a+5*Math.sin(9*x+3*z)*Math.exp(-5*(x*x+z*z))
    rows.push(difference(a,b))
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  const colors=new T.Float32BufferAttribute(new Float32Array(points.length),3)
  geometry.setAttribute('color',colors)
  const palette={up:0xe76524,down:0x1867ba,same:0xdce7ed,missing:0x623c72}
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,fog:false}))
  function paint(t){
    const color=new T.Color()
    rows.forEach(({delta},i)=>{
      color.setHex(palette[band(delta,t)])
      for(let j=0;j<3;j++)colors.setXYZ(3*i+j,...color)
    })
    colors.needsUpdate=true
  }
  function show(i){
    const r=rows[i]
    const signed=v=>(v>0?'+':'')+v.toFixed(2)
    $('#sample').textContent=!r?'Вне участка':r.delta===null?'А '+r.a.toFixed(2)+' м · Б нет данных · Δ недоступна':
      'А '+r.a.toFixed(2)+' м · Б '+r.b.toFixed(2)+' м · Δ '+signed(r.delta)+' м · '+(r.percent===null?'А = 0, процент не определён':signed(r.percent)+' %')
  }
  $('#sample').textContent='Локальные отметки, м · пример расчёта'
  return {mesh,paint,show}
}
start().catch(e=>{console.error(e);$('output').textContent='Сравнение недоступно · '+e.message})
