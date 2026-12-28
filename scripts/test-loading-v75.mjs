import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {unpack} from '../startup-worker.v75.mjs';
import * as rules from '../slope-difficulty.v1.js';
import {buildPisteIndex} from '../piste-index.v75.mjs';

const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url));
const base='clients/alpine-resort/';
const v74=read('app.webgpu.v74.js').toString();
const v75=read('app.webgpu.v75.js').toString();
const json=f=>JSON.parse(read(base+f));
const scene=json('scene.json');
const meta=json('startup-v75.json');
const digest=b=>createHash('sha256').update(b).digest('hex');
assert.equal(meta.scene,digest(read(base+'scene.json').toString().replaceAll('\r\n','\n')));
assert.equal(digest(read(base+meta.pack)),meta.files[meta.pack]);
for(const a of scene.assets)assert.equal(digest(read(base+a.file)),meta.files[a.file]);
const data=await unpack(read(base+meta.pack));
const source=json(scene.dataFiles.slopeCurves);
const original=Function(...Object.keys(rules),'const SLOPE_ANALYSIS_INTERVAL_METERS=20;'+v74.slice(v74.indexOf('function slopePointAtDistance'),v74.indexOf('// Reclassify precomputed'))+';return analyzeSlopeCenterline')(...Object.values(rules));
const runtime=read('startup.v75.mjs').toString();
const prepared=new WeakMap();
const expand=Function('prepared',runtime.slice(runtime.indexOf('function expand('),runtime.indexOf('async function sha('))+';return expand')(prepared);
const actual=expand(data);
assert.deepStrictEqual(actual,source);
assert.deepStrictEqual(data.index,buildPisteIndex(source.curves));
let count=0;
for(const curve of actual.curves){
  const result=prepared.get(curve);
  assert.deepStrictEqual(result,original(curve));
  count+=curve.points.length;
}
const entry=read('index.html').toString().match(/data-module-url="\.\/(app\.webgpu\.v(\d+)\.js)\?v=\d+"/);
assert.ok(entry && Number(entry[2])>=78 && read(entry[1]).length);
assert.match(read('preview-v75.html').toString(),/data-module-url=".\/app.webgpu.v75.js/);
assert.match(v75,/if\(item===deferred\)/);
console.log('Verified all coordinates, identities, order, index, labels, angles, lengths and sections:',actual.curves.length,'curves,',count,'points');
