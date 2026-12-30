import test from 'node:test';
import assert from 'node:assert/strict';
import {inspect} from './check.mjs';
import {loadedAssetSha256} from '../../analysis-selection.v1.js';
const mesh={schema:'g-mesh/0.1',role:'analytical',group:'G',up:'Y',handedness:'right',
  assetId:'test-mesh',objectId:'test-object',geometryRevision:'r1',frameId:'local',
  metersPerUnit:0.01,vertices:[[0,0,0],[300,0,0],[0,1,200]],triangles:[[0,1,2]],runIds:['test-run']};
const bytes=new TextEncoder().encode(JSON.stringify(mesh)).buffer;
const {assetId,objectId,geometryRevision,frameId,metersPerUnit}=mesh;
const common={assetId,objectId,geometryRevision,frameId,metersPerUnit,
  assetSha256:await loadedAssetSha256(bytes),publicationId:'test-publication',stageId:'S1',
  designId:'test',alternativeId:'a',gradingId:'base',baselineId:'natural',referenceRevision:'n1',
  calculationRevision:'c1',scope:'fill',domainM2:3,draft:false,fixture:false};
const a={...common,schema:'g-selection/0.1',control:[0,1],runId:'test-run'};
const b={...common,schema:'g-fill/0.1',date:'2026-12-30',unit:'m³',coverage:1,coveredM2:3,value:0,warnings:[]};
test('zero',async()=>assert.equal((await inspect(bytes,a,b,3)).value,0));
for(const [name,patch] of Object.entries({partial:{coverage:0.5,coveredM2:1.5},missing:{value:null}}))
  test(name,async()=>assert.ok(!('value' in await inspect(bytes,a,{...b,...patch},3))));
for(const [name,patch] of Object.entries({date:{date:'2026-02-30'},draft:{draft:true},fixture:{fixture:true},
  stale:{referenceRevision:'bad'},units:{unit:'cm³'},version:{schema:'provisional-167'},
  ownership:{objectId:'other'},coverage:{coveredM2:1},negative:{value:-1}}))
  test(name,()=>assert.rejects(inspect(bytes,a,{...b,...patch},3)));
test('scale',()=>assert.rejects(inspect(bytes,a,b,300),/Масштаб/));
test('bytes',()=>assert.rejects(inspect(bytes.slice(1),a,b,3),/asset/));
test('run',()=>assert.rejects(inspect(bytes,{...a,runId:'other'},b,3),/ID/));
