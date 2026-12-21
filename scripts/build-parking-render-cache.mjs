import {readFileSync,writeFileSync} from 'node:fs';
const root=new URL('../clients/alpine-resort/',import.meta.url);
const scene=JSON.parse(readFileSync(new URL('scene.json',root),'utf8'));
const source=scene.dataFiles.parkingCurves;
const data=JSON.parse(readFileSync(new URL(source,root),'utf8'));
const path='data/parking-render-'+data.generatedAtUtc.replace(/[^0-9]/g,'')+'.json';
writeFileSync(new URL(path,root),JSON.stringify({source:data.source,generatedAtUtc:data.generatedAtUtc,curves:data.curves.map(c=>({closed:c.closed,points:c.points}))}));
scene.parkingRenderCache={source,path};
writeFileSync(new URL('scene.json',root),JSON.stringify(scene,null,2)+'\n');
