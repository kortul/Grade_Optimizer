// Feed only the synthetic output of Maya_Toolkit #116 on stdin.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {review} from './passport.mjs';
import {inspect} from '../g111/check.mjs';
const {simulation,mesh,results}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(simulation,true);
const bytes=new TextEncoder().encode(mesh).buffer;
// Pinned test vector from #116 verify.mjs, never a trusted release registry.
const selection={simulation:true,schema:'g-selection/0.1',fixture:false,draft:false,
  assetSha256:'c18849767a41bc95e20c7edc529ff88b69e7e608b70b2ea56c229626fadb4937',
  assetId:'sim-mesh',objectId:'sim-G',runId:'sim-G4',geometryRevision:'g1',frameId:'sim-local',
  metersPerUnit:0.01,publicationId:'sim-p',stageId:'S1',designId:'sim-d',alternativeId:'sim-a',
  gradingId:'sim-grade',baselineId:'sim-ground',referenceRevision:'b1',calculationRevision:'c1',
  scope:'fill',domainM2:3,control:[0,1]};
assert.equal(results.length,4);
for(const [i,fill] of results.entries()){
  const out=await inspect(bytes,selection,fill,3);
  assert.equal(out.value,[0,2.125,undefined,undefined][i]);
  assert.deepEqual(fill.sharedParts,[{id:'sim-common',owner:'sim-G'}]);
  assert.deepEqual(await review({bytes,selection,fill,distance:3}),{state:'missing'});
}
console.log('PASS · 4 synthetic #116 transfers, no invented Q51');
