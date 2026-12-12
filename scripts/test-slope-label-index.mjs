import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSlopeAngleSpatialIndex, forEachSlopeAngleSpatialCandidate } from '../slope-label-index.v1.js';
import { isSlopeLabelTerrainOccluded } from '../slope-label-occlusion.v2.js';

test('spatial index preserves negative and positive world coordinates',()=>{
  const records=[{id:'west',x:-15,z:-20},{id:'center',x:15,z:20},{id:'east',x:225,z:20},{id:'far',x:1200,z:900}];
  const index=buildSlopeAngleSpatialIndex(records,100);
  assert.equal(index.recordCount,4);
  assert.equal(index.cells.size,4);
  const found=[];
  forEachSlopeAngleSpatialCandidate(index,0,0,100,record=>found.push(record.id));
  assert.deepEqual(found.sort(),['center','west']);
});

test('broad phase includes every in-radius point across cell boundaries',()=>{
  const records=[{id:'a',x:95,z:0},{id:'b',x:105,z:0},{id:'c',x:-5,z:0},{id:'d',x:310,z:0}];
  const index=buildSlopeAngleSpatialIndex(records,100);
  const candidates=new Set();
  forEachSlopeAngleSpatialCandidate(index,100,0,120,record=>candidates.add(record.id));
  assert.ok(candidates.has('a'));
  assert.ok(candidates.has('b'));
  assert.ok(candidates.has('c'));
  assert.ok(!candidates.has('d'));
});

test('invalid cell sizes fall back and non-finite records are ignored',()=>{
  const index=buildSlopeAngleSpatialIndex([{id:'valid',x:1,z:2},{id:'bad',x:NaN,z:2},{id:'missing',z:3}],0);
  assert.equal(index.cellSize,200);
  assert.equal(index.recordCount,1);
});

test('terrain height between the camera and a label occludes the CSS2D angle label',()=>{
  const camera={x:0,y:10,z:0};
  const label={x:100,y:10,z:0};
  const ridgeHeight=(x)=>x>30&&x<70?24:0;
  assert.equal(isSlopeLabelTerrainOccluded(camera,label,ridgeHeight),true);
});

test('visible labels stay visible when the sampled terrain remains below the sightline',()=>{
  const camera={x:0,y:10,z:0};
  const label={x:100,y:10,z:0};
  assert.equal(isSlopeLabelTerrainOccluded(camera,label,()=>4),false);
  assert.equal(isSlopeLabelTerrainOccluded(camera,label,null),false);
});

test('the label endpoint inset prevents its own piste surface from hiding the label',()=>{
  const camera={x:0,y:10,z:0};
  const label={x:100,y:10,z:0};
  const labelSurface=(x)=>x>95?100:null;
  assert.equal(isSlopeLabelTerrainOccluded(camera,label,labelSurface),false);
});

test('terrain occlusion work is bounded even for long camera-to-label distances',()=>{
  let samples=0;
  const camera={x:0,y:20,z:0};
  const label={x:2000,y:20,z:0};
  const sampleHeight=()=>{samples++;return 0;};
  assert.equal(isSlopeLabelTerrainOccluded(camera,label,sampleHeight,{
    sampleSpacingMeters:2,maxSamples:7
  }),false);
  assert.ok(samples<=7);
});

test('nearby slope-angle labels are checked when a ridge crosses the camera-to-label segment',()=>{
  let samples=0;
  const camera={x:0,y:10,z:0};
  const label={x:8,y:10,z:0};
  const ridgeHeight=x=>{samples++;return x>2&&x<6?24:0;};
  assert.equal(isSlopeLabelTerrainOccluded(camera,label,ridgeHeight,{
    sampleSpacingMeters:2,maxSamples:32,startInsetMeters:1,endInsetMeters:1,
    clearanceMeters:0.25,minHorizontalDistanceMeters:1.5
  }),true);
  assert.ok(samples>0);
});

test('adaptive sampling stays precise near labels and bounded for distant labels',()=>{
  let nearbySamples=0;
  const camera={x:0,y:10,z:0};
  const nearbyLabel={x:8,y:10,z:0};
  const ridgeHeight=x=>{nearbySamples++;return x>2&&x<6?24:0;};
  assert.equal(isSlopeLabelTerrainOccluded(camera,nearbyLabel,ridgeHeight,{
    sampleSpacingMeters:10,maxSamples:64,startInsetMeters:1,endInsetMeters:1,
    clearanceMeters:0.25,minHorizontalDistanceMeters:1.5
  }),true);
  assert.ok(nearbySamples>=1&&nearbySamples<=3);

  let distantSamples=0;
  assert.equal(isSlopeLabelTerrainOccluded(camera,{x:1500,y:10,z:0},()=>{distantSamples++;return 0;},{
    sampleSpacingMeters:10,maxSamples:64,startInsetMeters:1,endInsetMeters:1,
    minHorizontalDistanceMeters:1.5
  }),false);
  assert.equal(distantSamples,64);
});

test('near-vertical and very close label segments avoid unnecessary terrain samples',()=>{
  let samples=0;
  const sampleHeight=()=>{samples++;return 100;};
  assert.equal(isSlopeLabelTerrainOccluded({x:0,y:5,z:0},{x:0,y:30,z:0},sampleHeight),false);
  assert.equal(isSlopeLabelTerrainOccluded({x:0,y:5,z:0},{x:8,y:5,z:0},sampleHeight),false);
  assert.equal(samples,0);
});
