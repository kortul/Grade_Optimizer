import * as T from 'three/webgpu';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';

const query=new URLSearchParams(location.search);
const select=document.querySelector('select');
const profiles={
  base:[1,0,0], compatible:[1,4,0], standard:[1.35,2,0], presentation:[1.75,1,2048]
};
for(const name of Object.keys(profiles)) if(query.has(name)) select.value=name;

async function start(forceWebGL){
  const renderer=new T.WebGPURenderer({forceWebGL,antialias:false});
  await renderer.init();
  return renderer;
}
const renderer=await start(query.has('gl')).catch(error=>{
  if(query.has('gl')) throw error;
  console.warn(error);
  return start(true);
});
const backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2';
document.body.append(renderer.domElement);
const scene=new T.Scene(), camera=new T.PerspectiveCamera(42,1,1,12000);
const controls=new OrbitControls(camera,renderer.domElement);
const assets='../../assets/';
const {mayaExport:m}=await (await fetch(assets+'real-terrain.json')).json();
if(m.cadBridge.inverseApplied!==false||m.metersPerUnit!==0.01||m.meshComponentCount!==1)
  throw Error('Проверьте версию и систему координат рельефа');
const root=await new FBXLoader().loadAsync(assets+'real-terrain.fbx');
root.scale.multiplyScalar(m.metersPerUnit);
scene.add(root);
const box=new T.Box3().setFromObject(root,true);
const center=box.getCenter(new T.Vector3());
let ground;
root.traverse(o=>{if(o.isMesh) ground=o});
const pos=ground.geometry.attributes.position;
ground.material=new T.MeshStandardMaterial({roughness:0.91,side:T.DoubleSide});
// Average face normals only at exact duplicates. Never weld or move vertices.
const original=ground.geometry.attributes.normal;
function shadingNormals(){
  const sums=new Map(), normals=[];
  for(let i=0;i<pos.count;i++){
    const key=[pos.getX(i),pos.getY(i),pos.getZ(i)].join(',');
    if(!sums.has(key)) sums.set(key,new T.Vector3());
    normals.push(sums.get(key).add(new T.Vector3().fromBufferAttribute(original,i)));
  }
  const result=original.clone();
  for(const n of sums.values()) n.normalize();
  normals.forEach((n,i)=>result.setXYZ(i,n.x,n.y,n.z));
  return result;
}
const smooth=shadingNormals();
const sun=new T.DirectionalLight(0xffe2b7,2.4);
const sky=new T.HemisphereLight(0xbcdcff,0x657590,1.65);
scene.add(sky,sun,sun.target);
sun.target.position.copy(center);
sun.position.copy(center).add(new T.Vector3(-1800,680,550));
Object.assign(sun.shadow.camera,{left:-1450,right:1450,top:1450,bottom:-1450,near:1,far:4200});
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias=0.6;
sun.shadow.bias=-0.00055;
sun.shadow.mapSize.setScalar(2048);

// Illustrative only. Sample existing vertices with a repeatable spatial thinning rule.
const atlas=await new T.TextureLoader().loadAsync(assets+'trees/snowy_conifer_atlas.webp');
const cell=document.createElement('canvas');
cell.width=408;cell.height=600;
cell.getContext('2d').drawImage(atlas.image,0,0,408,600,0,0,408,600);
atlas.dispose();
const map=new T.CanvasTexture(cell);
map.colorSpace=T.SRGBColorSpace;
const cells=new Set(), matrices=[], v=new T.Vector3();
for(let i=0;i<pos.count;i++){
  v.fromBufferAttribute(pos,i).applyMatrix4(ground.matrixWorld);
  const x=Math.floor(v.x/13), z=Math.floor(v.z/13), key=x+','+z;
  if(cells.has(key)||Math.sin(x*.13)+Math.cos(z*.17)+Math.sin((x+z)*.055)<.35) continue;
  cells.add(key);
  const h=14+5*Math.sin(x*433+z*79);
  matrices.push(new T.Matrix4().makeScale(h*.68,h,1).setPosition(v.x,v.y+h*.47,v.z));
}
const trees=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
  map,alphaTest:.42,side:T.DoubleSide
}),matrices.length);
scene.add(trees);
function reset(){
  controls.target.copy(center).add(new T.Vector3(960,0,180));
  camera.position.copy(center).add(new T.Vector3(520,195,1030));
  controls.update();
}
reset();
let pending=false, yaw=0;
function draw(){
  pending=false;
  const angle=Math.atan2(camera.position.x-controls.target.x,camera.position.z-controls.target.z);
  if(angle!==yaw) trees.geometry.rotateY(angle-yaw);
  yaw=angle;
  renderer.render(scene,camera);
}
function invalidate(){
  if(!pending){ pending=true; requestAnimationFrame(draw) }
}
function resize(){
  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio,profiles[select.value][0]));
  renderer.setSize(innerWidth,innerHeight,false);
  invalidate();
}
function apply(){
  const [,step,shadow]=profiles[select.value];
  ground.geometry.setAttribute('normal',step?smooth:original);
  scene.background=new T.Color(step?0xb7d4ee:0xe0e5ea);
  scene.fog=step?new T.FogExp2(0xd0e3f4,.00032):null;
  sky.intensity=step?1.65:2.2;
  sun.intensity=step?2.4:1;
  ground.material.color.setHex(step?0xeaf3ff:0xaaaaaa);
  trees.count=0;
  if(step) for(let j=0;j<matrices.length;j+=step) trees.setMatrixAt(trees.count++,matrices[j]);
  trees.visible=!!step;
  trees.instanceMatrix.needsUpdate=true;
  trees.boundingSphere=null;
  renderer.shadowMap.enabled=sun.castShadow=ground.receiveShadow=ground.castShadow=trees.castShadow=!!shadow;
  ground.material.needsUpdate=true;
  statusLine.textContent='r'+T.REVISION+' · '+backend+' · '+trees.count+' деревьев (иллюстрация) · Исходный рельеф';
  resize();
}
controls.addEventListener('change',invalidate);
document.querySelector('button').onclick=reset;
select.onchange=apply;
window.onresize=resize;
apply();
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
await frame();
const intervals=[];
if(query.has('bench')){
  let last;
  for(let i=0;i<26;i++){
    await frame();
    const now=performance.now();
    if(i>=6) intervals.push(now-last);
    last=now;
    draw();
  }
}
window.done={backend,vertices:pos.count,trees:trees.count,box,calls:renderer.info.render.drawCalls,intervals};
if(query.has('test')){
  const snapshot=async()=>{
    const digest=await crypto.subtle.digest('SHA-256',pos.array);
    return JSON.stringify([Array.from(new Uint8Array(digest)),ground.matrixWorld.elements,
      camera.matrixWorld.elements,ground.geometry.index?.count]);
  };
  const expected=await snapshot();
  const original=select.value;
  for(const name of [...Object.keys(profiles),original]){
    select.value=name;
    apply();
    await frame();
    if(expected!==await snapshot()) throw Error('Geometry or view changed: '+name);
  }
  window.done.parity=true;
}
