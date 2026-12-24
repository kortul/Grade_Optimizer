// Run with Node 22+ from Maya Git Export or manually with a scene.json path.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {analyzeSlopeCenterline} from '../slope-analysis-core.v75.mjs';

const scenePath=path.resolve(process.argv[2]||'clients/alpine-resort/scene.json');
const dir=path.dirname(scenePath);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sceneText=fs.readFileSync(scenePath,'utf8').replaceAll('\r\n','\n');
const scene=JSON.parse(sceneText);
const files={};
for(const file of [...scene.assets.map(a=>a.file),...Object.values(scene.dataFiles||{}),'slope-optimization.json']){
  if(!/^(?:(?:models|data)\/)?[\w.-]+\.(?:json|fbx|glb)$/i.test(file)) continue;
  const target=path.join(dir,file);
  if(fs.existsSync(target)) files[file]=hash(file.endsWith('.json')?fs.readFileSync(target,'utf8').replaceAll('\r\n','\n'):fs.readFileSync(target));
}
const meta={version:1,scene:hash(sceneText),files};
function save(file,bytes){
  const target=path.join(dir,file);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  const tmp=target+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,bytes);
  fs.renameSync(tmp,target);
  console.log(target);
}
import {forestMask} from './forest-mask-v75.mjs';
try{meta.forest=await forestMask(dir,scene,files)}catch(e){console.warn('Using full forest geometry:',e.message)}
const source=scene.dataFiles?.slopeCurves;
if(files[source]){
  const payload=JSON.parse(fs.readFileSync(path.join(dir,source),'utf8'));
  const arrays=[], analyses=[];
  for(const curve of payload.curves){
    const points=curve.points;
    const analysis=analyzeSlopeCenterline(curve,true);
    if(!analysis) throw new Error('Invalid curve '+curve.id);
    // Section interiors reference the original centerline. Only the endpoints are interpolated.
    const indices=new Map(points.map((point,index)=>[point,index]));
    for(const section of analysis.sections){
      const p=section.points;
      const start=p.length>2?indices.get(p[1]):0;
      for(let i=1;i<p.length-1;i++) if(indices.get(p[i])!==start+i-1) throw new Error('Noncontiguous section');
      section.points=[p[0],start,Math.max(0,p.length-2),p.length>1?p.at(-1):null];
    }
    analyses.push(analysis);
    const raw=Buffer.alloc(points.length*12);
    const previous=[0,0,0];
    for(let i=0;i<points.length;i++){
      if(points[i].length!==3) throw new Error('Unexpected point format');
      for(let axis=0;axis<3;axis++){
        const x=points[i][axis],scaled=Math.round(x*100000);
        if(!Number.isSafeInteger(scaled)||!Object.is(x,scaled/100000)) throw new Error('Use JSON for higher precision');
        raw.writeInt32LE(scaled-previous[axis],4*(axis*points.length+i));
        previous[axis]=scaled;
      }
    }
    arrays.push(raw);
    curve.points=points.length;
  }
  const header=Buffer.from(JSON.stringify({payload,analyses}));
  const length=Buffer.alloc(4);length.writeUInt32LE(header.length);
  const packed=gzipSync(Buffer.concat([length,header,...arrays]),{level:6});
  meta.pack='data/centerlines-v75.bin';
  files[meta.pack]=hash(packed);
  save(meta.pack,packed);
}
save('startup-v75.json',JSON.stringify(meta,null,2)+'\n');

