import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';

class TestVector3 {
  constructor(){this.x=0;this.y=0;this.z=0;}
  fromBufferAttribute(attribute,index){
    this.x=attribute.getX(index);
    this.y=attribute.getY(index);
    this.z=attribute.getZ(index);
    return this;
  }
  applyMatrix4(){return this;}
}

function makeRectMesh(y){
  const vertices=[
    [0,y,0],[10,y,0],[10,y,10],
    [0,y,0],[10,y,10],[0,y,10]
  ];
  const position={
    count:vertices.length,
    getX:index=>vertices[index][0],
    getY:index=>vertices[index][1],
    getZ:index=>vertices[index][2]
  };
  return {
    isMesh:true,visible:true,matrixWorld:{},
    geometry:{attributes:{position},index:null,drawRange:{start:0,count:vertices.length}},
    updateWorldMatrix(){}
  };
}

function makeRoot(meshes){
  return {
    visible:true,
    updateWorldMatrix(){},
    traverseVisible(visitor){for(const mesh of meshes)if(mesh.visible!==false)visitor(mesh);}
  };
}

test('terrain height lookup samples exact triangle heights and returns the upper surface',async()=>{
  const root=makeRoot([makeRectMesh(100),makeRectMesh(125)]);
  const lookup=await buildTerrainHeightLookup({Vector3:TestVector3},root,{
    cellSize:5,yieldEveryVertices:2,yieldEveryTriangles:1,yieldControl:async()=>{}
  });
  assert.equal(lookup.meshCount,2);
  assert.equal(lookup.vertexCount,12);
  assert.equal(lookup.triangleCount,4);
  assert.ok(Math.abs(sampleTerrainHeight(lookup,3,3)-125)<1e-8);
  assert.ok(Math.abs(sampleTerrainHeight(lookup,7,8)-125)<1e-8);
  assert.equal(sampleTerrainHeight(lookup,-1,3),null);
  assert.equal(sampleTerrainHeight(lookup,11,3),null);
});

test('the browser optimizer builds the height index before rebuild and does not copy every terrain triangle',()=>{
  const app=readFileSync(new URL('../app.v251.js',import.meta.url),'utf8');
  const rebuildStart=app.indexOf('function rebuild(){');
  assert.ok(rebuildStart>=0,'rebuild function must exist');
  const terrainSetupEnd=app.indexOf('const cv=state.curves;',rebuildStart);
  assert.ok(terrainSetupEnd>rebuildStart,'rebuild terrain setup must be discoverable');
  const terrainSetup=app.slice(rebuildStart,terrainSetupEnd);
  assert.ok(terrainSetup.includes('terrainProjectedWinding(state.terrain)'));
  assert.ok(terrainSetup.includes('slopeOptimizerHeightLookupRoot===state.terrain'));
  assert.ok(!terrainSetup.includes('const verts=[],tris=[];'));
  assert.ok(app.includes('sampleTerrainHeight(slopeOptimizerHeightLookup,x,z)'));
  assert.ok(app.includes('async function ensureTerrainHeightLookup(root,options={})'));
  assert.ok(app.includes('terrainLookup=await ensureTerrainHeightLookup(terrainRoot)'));
  assert.ok(app.includes('sharedWithSafetyFences:state.safetyFenceTerrainLookupRoot===root'));
  assert.ok(app.includes('const eng=new Engine(P,terrainUp);'));
  const resampleStart=app.indexOf('function resampleByLength3(pts,count){');
  const resampleEnd=app.indexOf('if(cv.centre_stations',resampleStart);
  const resampler=app.slice(resampleStart,resampleEnd);
  assert.ok(resampler.includes('const out=[];let acc=0,i=0;'));
  const stationLoop=resampler.slice(resampler.indexOf('for(let k=0;k<count;k++)'));
  assert.ok(!stationLoop.includes('let acc=0,i=0;'),'resampling must not restart its segment scan for every station');
  const optimizerStart=app.indexOf('async function setOptimizerOpen(open)');
  const optimizerEnd=app.indexOf('optimizerToggleButton.addEventListener',optimizerStart);
  const optimizerOpen=app.slice(optimizerStart,optimizerEnd);
  assert.ok(optimizerOpen.indexOf('await ensureSlopeOptimizerHeightLookup()')<optimizerOpen.indexOf('rebuild()'));
});

test('the published precomputed sidecar overrides stale optimizer records in the scene manifest',()=>{
  const app=readFileSync(new URL('../app.v251.js',import.meta.url),'utf8');
  const start=app.indexOf('async function buildSlopeAnalysisFromManifest(manifest)');
  const end=app.indexOf('function',start+20);
  const loader=app.slice(start,end);
  assert.ok(loader.includes('const merged=new Map();'));
  assert.ok(loader.includes('for(const item of sidecar.slopes)'));
  assert.ok(loader.includes('slopes:[...merged.values()]'));
});
