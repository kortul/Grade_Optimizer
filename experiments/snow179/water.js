import * as T from 'three/webgpu';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {WaterMesh} from 'three/addons/objects/WaterMesh.js';
import {cameraPosition,positionWorld,vec3,mix} from 'three/tsl';
import {winter} from './surface.js';

const renderer=new T.WebGPURenderer({forceWebGL:location.search.includes('gl')});
await renderer.init();
renderer.toneMapping=T.AgXToneMapping;
document.body.append(renderer.domElement);
const scene=new T.Scene(), camera=new T.PerspectiveCamera(42,1,.25,9000);
camera.position.set(0,5,39);
const controls=new OrbitControls(camera,renderer.domElement);
controls.target.set(0,2,-30);
controls.maxPolarAngle=Math.PI*.49;
controls.enablePan=false;
controls.maxDistance=73;
controls.update();
const sun=new T.DirectionalLight(), ambient=new T.HemisphereLight(0xc5deff,0xaab3c0);
scene.add(sun,ambient);
const winterMaterial=winter(scene,sun,ambient,new T.Vector3())('day',true,false);
const land=new T.Mesh(new T.BoxGeometry(320,5,90),winterMaterial);
land.position.set(0,-1.7,-95);
scene.add(land);

const atlas=await new T.TextureLoader().loadAsync('../../assets/trees/snowy_conifer_atlas.webp');
const cell=document.createElement('canvas');
cell.width=408;cell.height=600;
cell.getContext('2d').drawImage(atlas.image,0,0,408,600,0,0,408,600);
atlas.dispose();
const map=new T.CanvasTexture(cell);
map.colorSpace=T.SRGBColorSpace;
const trees=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
  map,alphaTest:.42,side:T.DoubleSide
}),540);
for(let i=0;i<trees.count;i++){
  const h=10+4*Math.sin(i*84.2)+2*Math.cos(i*.11);
  trees.setMatrixAt(i,new T.Matrix4().makeScale(h*.68,h,1)
    .setPosition(i%135*2-134,h*.49+.8,-53-10*Math.floor(i/135)-2*Math.sin(i*33)));
}
scene.add(trees);
const geometry=new T.PlaneGeometry(320,160);
function surface(material){
  const mesh=new T.Mesh(geometry,material);
  mesh.rotation.x=-Math.PI/2;
  mesh.position.z=30;
  scene.add(mesh);
  return mesh;
}
const ice=surface(new T.MeshStandardMaterial({color:0xadc9dc,roughness:.74}));
const cheap=new T.MeshBasicNodeMaterial();
const fresnel=cameraPosition.sub(positionWorld).normalize().y.abs().oneMinus().pow(5);
cheap.colorNode=mix(vec3(.02,.076,.085),vec3(.58,.75,.9),fresnel);
const sky=surface(cheap);
function mirror(scale){
  const data=new Uint8Array(128*128*4);
  for(let i=0;i<data.length/4;i++){
    const u=i%128*Math.PI/64,v=Math.floor(i/128)*Math.PI/64;
    data.set([128+17*Math.sin(3*u+v),128+12*Math.cos(5*v-u),253,255],i*4);
  }
  const normals=new T.DataTexture(data,128,128);
  normals.wrapS=normals.wrapT=T.RepeatWrapping;
  normals.magFilter=normals.minFilter=T.LinearFilter;
  normals.needsUpdate=true;
  const water=new WaterMesh(geometry,{waterNormals:normals,waterColor:0x164455,
    sunDirection:sun.position.clone().normalize(),resolutionScale:scale,distortionScale:1.6});
  water.rotation.x=-Math.PI/2;
  water.position.z=30;
  scene.add(water);
  return water;
}
const surfaces={ice,sky};
const mode=document.querySelector('select');
let pending=false;
function render(){
  pending=false;
  renderer.render(scene,camera);
  const stats={mode:mode.value,backend:renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2',
    calls:renderer.info.render.drawCalls,triangles:renderer.info.render.triangles};
  window.stats=stats;
  statusLine.textContent='Синтетическая сцена · '+stats.backend+' · Вызовы отрисовки '+stats.calls;
}
function request(){
  if(!pending){ pending=true; requestAnimationFrame(render) }
}
mode.onchange=()=>{
  surfaces[mode.value]??=mirror(mode.value==='half' ? 0.5 : 1);
  for(const [name,obj] of Object.entries(surfaces)) obj.visible=name===mode.value;
  request();
};
window.onresize=()=>{
  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight,false);
  request();
};
controls.addEventListener('change',request);
mode.onchange();
window.onresize();
