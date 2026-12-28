import * as T from 'three/webgpu';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {shareStageOneMaterialsByKind} from '../../stage-one-materials.v1.js';
import {applyStageOneSnowCorduroy} from '../../stage-one-snow-materials.v1.js';

export async function piste(){
  const url='../../clients/alpine-resort/';
  const manifest=await (await fetch(url+'scene.json')).json();
  const asset=manifest.assets.find(a=>a.file==='models/slopes_stage1.fbx');
  const bridge=asset.mayaExport.cadBridge;
  if(!bridge.inverseApplied||bridge.workingGroups.length!==1||
    asset.mayaExport.metersPerUnit!==.01||!asset.transform.scale.every(v=>v===.01)||
    asset.transform.rotation.some(v=>v!==0)) throw Error('Проверьте систему координат трасс');
  const {originalOffset,originalScale}=bridge.workingGroups[0];
  if(!Number.isFinite(originalScale)||originalScale<=0||originalOffset.length!==3||
    !originalOffset.every(Number.isFinite)) throw Error('Ошибка CAD Bridge');
  const root=await new FBXLoader().loadAsync(url+asset.file);
  const seen=new Set();
  root.traverse(o=>{
    if(!o.isMesh||seen.has(o.geometry)) return;
    seen.add(o.geometry);
    const p=o.geometry.attributes.position;
    for(let i=0;i<p.count;i++) p.setXYZ(i,
      (p.getX(i)-originalOffset[0])*originalScale,
      (p.getY(i)-originalOffset[1])*originalScale,
      (p.getZ(i)-originalOffset[2])*originalScale);
    o.geometry.computeBoundingSphere();
    o.geometry.computeBoundingBox();
  });
  root.position.fromArray(asset.transform.position);
  root.scale.fromArray(asset.transform.scale);
  root.updateMatrixWorld(true);
  const report=shareStageOneMaterialsByKind(root,{defaultKind:''});
  if(report.materialCount!==2) throw Error('Проверьте материалы трасс');
  const kinds=new Map();
  root.traverse(o=>{
    if(!o.isMesh)return;
    const convert=m=>{
      const kind=m.userData.gradeOptimizerStageOneSurfaceKind;
      if(!kind) return new T.MeshStandardMaterial({name:'Unknown',color:0xbac2ce,side:T.DoubleSide});
      if(!['slopes','angled'].includes(kind)) throw Error('Неизвестный материал');
      if(!kinds.has(kind)){
        const mat=new T.MeshStandardMaterial({color:kind==='slopes'?0xffffff:0xc2d0df,roughness:.92,side:T.DoubleSide});
        mat.userData.gradeOptimizerStageOneSurfaceKind=kind;
        kinds.set(kind,mat);
      }
      return kinds.get(kind);
    };
    o.material=Array.isArray(o.material)?o.material.map(convert):convert(o.material);
  });
  // 64 ribs per 5 m across the fall line. Sixteen samples per period.
  const pixels=new Uint8Array(1024*4);
  for(let i=0;i<1024;i++){
    const rib=Math.cos(i*Math.PI/8);
    pixels.set([214+24*rib,221+23*rib,230+22*rib,255],4*i);
  }
  const map=new T.DataTexture(pixels,1,1024);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(1,24);
  map.generateMipmaps=true;
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.needsUpdate=true;
  const stats=applyStageOneSnowCorduroy(T,root,{map,bumpMap:map,bumpScale:.025,tileMeters:120});
  stats.unclassified=report.unclassifiedSlots;
  if(!stats.meshCount||kinds.get('angled').bumpMap) throw Error('Ошибка маски вельвета');
  // Select an interior sample on a broad, upward-facing groomed triangle.
  const tri=new T.Triangle();
  let best=0, eye, target;
  root.traverse(o=>{
    if(!o.isMesh||!o.geometry.userData.gradeOptimizerCorduroyFrame)return;
    const g=o.geometry, p=g.attributes.position;
    const groups=Array.isArray(o.material)?g.groups:[{start:0,count:g.index?.count??p.count}];
    for(const group of groups){
      if((Array.isArray(o.material)?o.material[group.materialIndex]:o.material)!==kinds.get('slopes'))continue;
      for(let i=group.start;i<group.start+group.count;i+=3){
        tri.setFromAttributeAndIndices(p,...[i,i+1,i+2].map(j=>g.index?g.index.getX(j):j));
        for(const v of [tri.a,tri.b,tri.c])v.applyMatrix4(o.matrixWorld);
        const area=tri.getArea();
        if(area<=best||tri.getNormal(new T.Vector3()).y<.85)continue;
        best=area;
        const at=tri.getMidpoint(new T.Vector3());
        eye=at.clone().add(new T.Vector3(0,1.55,0));
        target=at.addScaledVector(new T.Vector3().fromArray(g.userData.gradeOptimizerCorduroyFrame.downhillWorld),5);
      }
    }
  });
  if(!eye) throw Error('Нет подходящего участка трассы');
  return {root,eye,target,stats,toggle(on){
    const m=kinds.get('slopes');
    m.map=m.bumpMap=on?map:null;
    m.needsUpdate=true;
  }};
}
