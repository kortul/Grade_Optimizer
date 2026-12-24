// Generate exactly the padded mesh rectangles used by isTreePointOnSlope.
// Every projected triangle lies inside its mesh rectangle. Reject large meshes
// where the triangle test's 1e-5 tolerance could extend past the 1.5m margin.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
export async function forestMask(dir,scene,files){
  const stages=scene.assets.filter(a=>a.phase==='stage_2');
  const a=stages[0];
  if(stages.length!==1||a.id!=='stage_2'||!files[a.file]||!a.file.endsWith('.fbx')||
    a.nodeVisibility?.length||a.templateOnly||a.collision||a.activeTerrain||
    scene.editorSettings?.assets?.some(x=>x.id===a.id||x.sourceFile===a.file||x.name===a.name))return;
  const signature=createHash('sha256').update(JSON.stringify([1,files[a.file],a])).digest('hex');
  try{
    const old=JSON.parse(fs.readFileSync(path.join(dir,'startup-v75.json'),'utf8')).forest;
    if(old?.signature===signature&&old.bounds?.length)return old;
  }catch{}
  const require=createRequire(import.meta.url);
  const loader=await import(pathToFileURL(require.resolve('three/addons/loaders/FBXLoader.js')));
  const THREE=require('three');
  if(THREE.REVISION!=='187')return;
  const bytes=fs.readFileSync(path.join(dir,a.file));
  const root=new loader.FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const bridge=a.mayaExport?.cadBridge;
  if(bridge?.inverseApplied){
    const group=bridge.workingGroups.find(g=>g.originalOffset?.length===3&&g.originalScale>0);
    const offset=group.originalOffset,scale=group.originalScale,seen=new Set();
    root.traverse(node=>{
      if(!node.isMesh||seen.has(node.geometry))return;
      seen.add(node.geometry);
      const p=node.geometry.attributes.position;
      for(let i=0;i<p.count;i++)p.setXYZ(i,(p.getX(i)-offset[0])*scale,(p.getY(i)-offset[1])*scale,(p.getZ(i)-offset[2])*scale);
    });
  }
  const t=a.transform;
  root.position.fromArray(t.position);
  root.rotation.set(...t.rotation);
  root.scale.fromArray(t.scale);
  root.visible=true;
  root.updateWorldMatrix(true,true);
  const bounds=[];
  root.traverseVisible(node=>{
    if(!node.isMesh)return;
    node.geometry.computeBoundingBox();
    const {min,max}=node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
    if(![min.x,min.z,max.x,max.z].every(Number.isFinite)||Math.max(max.x-min.x,max.z-min.z)>70000)
      throw new Error('Unsupported forest bounds');
    bounds.push({minX:min.x-1.5,maxX:max.x+1.5,minZ:min.z-1.5,maxZ:max.z+1.5,meshName:node.name});
  });
  if(bounds.length)return {signature,bounds};
}
