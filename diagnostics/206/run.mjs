// From repository root. Reuse the published fixture setup without modifying its test.
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const read=p=>readFileSync(p,'utf8');
const test=read('scripts/test-webgpu-lift-grounding.mjs');
const patch=read('diagnostics/206/placement.patch').split('\n');
const old=patch.find(l=>l.startsWith('- ')).slice(1);
const replacement=patch.find(l=>l.startsWith('+ ')).slice(1);
const version=process.argv.includes('--legacy')?5:15;
const source=read('ski-lifts.webgpu.v'+version+'.js');
if(version===15) assert.equal(source.split(replacement).length,2); else assert.equal(source.split(old).length,2);
const id='probe206-'+process.pid;
const modulePath=id+'.mjs', runner='scripts/'+modulePath;
const prefix=test.slice(0,test.indexOf('  let stationCount='));
assert.ok(prefix.endsWith('0.05;\n'));
const probe=read('diagnostics/206/scan.txt');
const code=(version===5?test:prefix+probe).replace('../ski-lifts.webgpu.v5.js','../'+modulePath);
try {
  writeFileSync(modulePath,(process.argv.includes('--before')?source.replace(replacement,old):source.replace(old,replacement))+
    '\nexport {buildTerrainHeightSampler};\n',{flag:'wx'});
  try {
    writeFileSync(runner,"import {buildTerrainHeightSampler} from '../"+modulePath+"';\n"+code,{flag:'wx'});
    const child=spawnSync(process.execPath,[runner],{stdio:'inherit'});
    process.exitCode=child.status??1;
  } finally {unlinkSync(runner)}
} finally {unlinkSync(modulePath)}
