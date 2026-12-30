import {session} from './session.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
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
const input={bytes,selection:a,fill:b,distance:3};
test('simulation: replacement, scale, revision, late result and clear',async()=>{
  let shown,error,station;
  const api=session({reset(){shown=error=station=null;},show(m,p){shown=p;},
    error(e){error=e;},station(s){station=s;}});
  let release;
  const late=api.select(()=>new Promise(r=>release=r));
  await api.select(()=>input);
  assert.equal(shown.value,undefined);
  api.onStation({...shown,s:2});
  assert.equal(station,2);
  for(const change of [{distance:300},{fill:{...b,geometryRevision:'other'}}]){
    await api.select(()=>({...input,...change}));
    assert.ok(error);
    assert.equal(shown,null);
    assert.equal(station,null);
  }
  release(input);
  await late;
  assert.equal(shown,null);
  await api.select(()=>input);
  api.clear();
  assert.equal(shown,null);
});
