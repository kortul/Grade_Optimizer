import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';


import {Reflector} from 'three/addons/objects/Reflector.js';
const select=document.querySelector('select'), status=document.querySelector('output');
const canvas=document.createElement('canvas'), context=canvas.getContext('webgl2');
if(!context) throw Error('Требуется WebGL 2');
const renderer=new T.WebGLRenderer({canvas,context});
renderer.info.autoReset=false;
const advanced=renderer.extensions.has('EXT_color_buffer_float') && renderer.capabilities.maxTextureSize>=2048;
if(!advanced) select.value='Compatible';
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();
  status.textContent='Контекст потерян · ожидаем восстановления';
});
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


const client='../../clients/alpine-resort/';
async function json(path){
  const res=await fetch(client+path);
  if(!res.ok) throw Error(path);
  return res.json();
}
const [manifest,lifts,plan]=await Promise.all(['scene.json','data/ski-lifts.json','data/parking-curves.json'].map(json));
const asset=manifest.assets.find(a=>a.id==='slopes_stage1');
if(lifts.units!=='meters'||plan.units!=='meters'||asset.transform.rotation.some(Boolean)) throw Error('Проверьте координаты');
const runs=await new FBXLoader().loadAsync(client+asset.file);
restoreCadBridgeWorkingCoordinates(runs,asset.mayaExport);
runs.scale.fromArray(asset.transform.scale);
runs.position.fromArray(asset.transform.position);
const piste=new T.MeshStandardMaterial({side:T.DoubleSide});
runs.traverse(o=>{if(o.isMesh){o.material=piste;o.receiveShadow=o.castShadow=true}});
scene.add(runs);
const cable=new T.LineBasicMaterial({color:0x263645});
for(const route of lifts.routes.filter(r=>r.visible)){
  const points=route.cable.pointsMeters.map(p=>new T.Vector3(...p));
  scene.add(new T.Line(new T.BufferGeometry().setFromPoints(points),cable));
}
const water=new T.MeshStandardMaterial({roughness:.22});
let mirror, pool;
const lakes=plan.curves.filter(c=>c.closed&&c.id.startsWith('GP26_lake'));
for(const lake of lakes){
  const shape=new T.Shape(lake.points.map(([x,y,z])=>new T.Vector2(x,-z)));
  const geo=new T.ShapeGeometry(shape);
  const surface=new T.Mesh(geo,water);
  surface.rotation.x=-Math.PI/2;
  surface.position.y=lake.points[0][1];
  scene.add(surface);
  if(advanced && lake.id==='GP26_lake12'){
    pool=surface;
    mirror=new Reflector(geo,{textureWidth:512,textureHeight:512,multisample:0,color:0x719bad});
    mirror.rotation.copy(surface.rotation);
    mirror.position.copy(surface.position);
    scene.add(mirror);
  }
}
// Illustrative only. Sample existing vertices with a repeatable spatial thinning rule.
const atlas=await new T.TextureLoader().loadAsync(assets+'trees/snowy_conifer_atlas.webp');
const cell=document.createElement('canvas');
cell.width=408;cell.height=600;
cell.getContext('2d').drawImage(atlas.image,0,0,408,600,0,0,408,600);
atlas.dispose();
const map=new T.CanvasTexture(cell);
map.colorSpace=T.SRGBColorSpace;
const blocked=new Set();
runs.updateMatrixWorld(true);
runs.traverse(o=>{
  if(!o.isMesh)return;
  const p=o.geometry.attributes.position, point=new T.Vector3();
  for(let i=0;i<p.count;i++){
    point.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld);
    blocked.add(Math.floor(point.x/13)+","+Math.floor(point.z/13));
  }
});
const cells=new Set(), matrices=[], v=new T.Vector3();
for(let i=0;i<pos.count;i++){
  v.fromBufferAttribute(pos,i).applyMatrix4(ground.matrixWorld);
  const x=Math.floor(v.x/13), z=Math.floor(v.z/13), key=x+','+z;
  if(blocked.has(key)||cells.has(key)||Math.sin(x*.13)+Math.cos(z*.17)+Math.sin((x+z)*.055)<.35) continue;
  cells.add(key);
  const h=14+5*Math.sin(x*433+z*79);
  matrices.push(new T.Matrix4().makeScale(h*.68,h,1).setPosition(v.x,v.y+h*.47,v.z));
}
const trees=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
  map,alphaTest:.42,side:T.DoubleSide
}),matrices.length);
scene.add(trees);

const target=new T.Vector3(415,42,-1020);
sun.target.position.copy(target);
sun.position.copy(target).add(new T.Vector3(-1250,710,450));
ground.castShadow=ground.receiveShadow=true;
renderer.shadowMap.type=T.PCFShadowMap;
renderer.shadowMap.autoUpdate=false;
scene.background=new T.Color();
let summer=false, lastCell='', level;
function forest(){
  const p=camera.position;
  const x=Math.round(p.x/80)*80,z=Math.round(p.z/80)*80;
  const key=[x,z,level].join();
  if(key===lastCell)return;
  lastCell=key;
  trees.count=0;
  matrices.forEach((matrix,i)=>{
    const a=matrix.elements,d=Math.hypot(a[12]-x,a[14]-z);
    const stride=d<500?1:d<1100?2:6;
    if(d<2200 && i%(stride*[1,4,2,1][level])===0) trees.setMatrixAt(trees.count++,matrix);
  });
  trees.instanceMatrix.needsUpdate=true;
  trees.computeBoundingSphere();
}
function reset(){
  controls.target.copy(target);
  camera.position.set(320,152,-440);
  controls.update();
}
reset();
let yaw=0;
function draw(){
  forest();
  const angle=Math.atan2(camera.position.x-controls.target.x,camera.position.z-controls.target.z);
  trees.geometry.rotateY(angle-yaw);
  yaw=angle;
  renderer.info.reset();
  renderer.render(scene,camera);
  status.textContent='WebGL 2 · '+renderer.info.render.calls+' вызовов · '+trees.count+' деревьев'+(advanced?'':' · безопасный режим');
}
function apply(){
  if(!advanced&&select.selectedIndex>1) select.value='Compatible';
  level=select.selectedIndex;
  scene.background.set(summer?0x9acae9:0xc2d8ec);
  scene.fog=level?new T.FogExp2(scene.background,summer?.00039:.00051):null;
  ground.geometry.setAttribute('normal',level?smooth:original);
  ground.material.color.set(summer?0x80965d:0xdce9fa);
  piste.color.set(summer?0xa4b974:0xffffff);
  water.color.set(summer?0x35788b:0x99b9ce);
  trees.material.color.set(summer?0x517442:0xffffff);
  trees.visible=level>0;
  sun.intensity=level?2.15:1.55;
  sky.intensity=level?1.32:1.8;
  renderer.shadowMap.enabled=level>=2;
  renderer.shadowMap.needsUpdate=true;
  if(mirror){mirror.visible=level===3;pool.visible=!mirror.visible}
  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio,[1,1,1.35,1.75][level]));
  renderer.setSize(innerWidth,innerHeight);
  draw();
}
document.querySelector('#season').onclick=e=>{
  summer=!summer;
  e.target.textContent=summer?'Лето':'Зима';
  apply();
};
document.querySelector('#home').onclick=()=>{reset();draw()};
select.onchange=apply;
controls.addEventListener('change',draw);
window.onresize=apply;
canvas.addEventListener('webglcontextrestored',()=>{select.value='Compatible';apply()});
apply();
window.lab={renderer,camera,controls,draw,reset,ground,runs,lifts,lakes,mirror};
// Same working frame as app.webgpu.v78.js, applied to the private FBX copy.
function restoreCadBridgeWorkingCoordinates(root,mayaExport,assetLabel='Maya asset'){
  const bridge=mayaExport?.cadBridge;
  if(bridge?.inverseApplied!==true)return null;

  const groups=Array.isArray(bridge.workingGroups)?bridge.workingGroups:[];
  const record=groups.find(item=>
    Array.isArray(item?.originalOffset)&&item.originalOffset.length===3&&
    Number.isFinite(Number(item?.originalScale))&&Number(item.originalScale)>0
  );
  if(!record){
    throw new Error(assetLabel+': CAD Bridge отмечен как inverseApplied, но исходные offset / scale отсутствуют.');
  }
  const offset=record.originalOffset.map(Number);
  const scale=Number(record.originalScale);
  if(!offset.every(Number.isFinite)){
    throw new Error(assetLabel+': CAD Bridge содержит некорректный originalOffset.');
  }

  const geometries=new Set();
  let meshCount=0,vertexCount=0;
  const transformAttribute=(attribute,{relative=false}={})=>{
    if(!attribute)return;
    for(let index=0;index<attribute.count;index++){
      const x=attribute.getX(index),y=attribute.getY(index),z=attribute.getZ(index);
      attribute.setXYZ(
        index,
        relative?x*scale:(x-offset[0])*scale,
        relative?y*scale:(y-offset[1])*scale,
        relative?z*scale:(z-offset[2])*scale
      );
    }
    attribute.needsUpdate=true;
    vertexCount+=attribute.count;
  };

  root.traverse(object=>{
    if(!object.isMesh||!object.geometry||geometries.has(object.geometry))return;
    const geometry=object.geometry;
    const position=geometry.attributes?.position;
    if(!position||position.count<3)return;
    geometries.add(geometry);
    transformAttribute(position);
    for(const morphPosition of geometry.morphAttributes?.position||[]){
      transformAttribute(morphPosition,{relative:geometry.morphTargetsRelative===true});
    }
    geometry.boundingBox=null;
    geometry.boundingSphere=null;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshCount++;
  });

  if(!meshCount){
    throw new Error(assetLabel+': CAD Bridge correction requested, but no polygon mesh positions were found.');
  }
  root.updateMatrixWorld(true,true);
  const result={strategy:'restore-original-cad-working-world',offset,scale,meshCount,vertexCount};
  root.userData=root.userData||{};
  root.userData.gradeOptimizerCadBridgeRestoration=result;
  console.info('[Grade Optimizer] Restored CAD Bridge working-world coordinates:',{asset:assetLabel,...result});
  return result;
}
