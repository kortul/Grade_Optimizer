import test from 'node:test';
import assert from 'node:assert/strict';
import { findCenterlineSlopeBoundaries, buildPisteCenterlineOwnershipIndex, findCenterlineSlopeBoundariesByOwnership } from '../safety-fences.v10.js';

function makeTriangle(a, b, c) {
  const den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  return {
    ax:a[0], ay:a[1], az:a[2],
    bx:b[0], by:b[1], bz:b[2],
    cx:c[0], cy:c[1], cz:c[2],
    den,
    minX:Math.min(a[0],b[0],c[0]), maxX:Math.max(a[0],b[0],c[0]),
    minZ:Math.min(a[2],b[2],c[2]), maxZ:Math.max(a[2],b[2],c[2])
  };
}

function makeRectSurface({minX=-10,maxX=10,minZ=0,maxZ=60,hole=null,cellSize=3}={}) {
  const cells = new Map();
  const add = triangle => {
    const ix0=Math.floor(triangle.minX/cellSize),ix1=Math.floor(triangle.maxX/cellSize);
    const iz0=Math.floor(triangle.minZ/cellSize),iz1=Math.floor(triangle.maxZ/cellSize);
    for(let iz=iz0;iz<=iz1;iz++) for(let ix=ix0;ix<=ix1;ix++){
      const key=ix+','+iz;
      if(!cells.has(key))cells.set(key,[]);
      cells.get(key).push(triangle);
    }
  };
  for(let z=minZ;z<maxZ;z+=1){
    if(hole&&z>=hole[0]&&z<hole[1])continue;
    for(let x=minX;x<maxX;x+=1){
      const a=[x,0,z],b=[x+1,0,z],c=[x+1,0,z+1],d=[x,0,z+1];
      add(makeTriangle(a,b,c));
      add(makeTriangle(a,c,d));
    }
  }
  return {cellSize,cells,large:[],triangleCount:[...cells.values()].reduce((sum,bucket)=>sum+bucket.length,0),kind:'slopes'};
}

const centerline={name:'A1',id:'A1-centerline',points:[[0,0,0],[0,0,60]]};
const options={
  stationSpacing:3,
  maxHalfWidth:48,
  crossSectionStep:0.5,
  maximumCenterOffset:12,
  maximumPisteWidthMeters:55,
  yieldControl:()=>Promise.resolve()
};

test('traces both boundaries on the measured Stage1 surface, not a constant offset',async()=>{
  const result=await findCenterlineSlopeBoundaries(centerline,makeRectSurface(),options);
  assert.equal(result.complete,true);
  assert.equal(result.diagnostics.surfaceHitRatio,1);
  assert.equal(result.leftPoints.length,result.rightPoints.length);
  assert.ok(result.leftPoints.length>=20);
  assert.ok(result.leftPoints.every(point=>Math.abs(point[0]+10)<0.51));
  assert.ok(result.rightPoints.every(point=>Math.abs(point[0]-10)<0.51));
  assert.ok(result.leftPoints.every(point=>point[2]>=0&&point[2]<=60));
  assert.ok(result.rightPoints.every(point=>point[2]>=0&&point[2]<=60));
});

test('rejects a missing Stage1 cross-section instead of bridging the gap',async()=>{
  const result=await findCenterlineSlopeBoundaries(
    centerline,makeRectSurface({hole:[28,33]}),options
  );
  assert.equal(result.complete,false);
  assert.equal(result.diagnostics.reason,'incomplete-cross-sections');
  assert.ok(result.diagnostics.invalidStations>0);
  assert.ok(result.diagnostics.longestGapStations>0);
});

test('rejects merged adjacent piste geometry wider than the configured maximum',async()=>{
  const result=await findCenterlineSlopeBoundaries(
    centerline,makeRectSurface({minX:-36,maxX:36}),options
  );
  assert.equal(result.complete,false);
  assert.ok(result.diagnostics.rejectedWideCrossSections>0);
});

test('rejects a centreline that is too short to sample safely',async()=>{
  const result=await findCenterlineSlopeBoundaries(
    {name:'short',points:[[0,0,0],[0,0,2]]},makeRectSurface(),options
  );
  assert.equal(result.complete,false);
  assert.equal(result.diagnostics.reason,'centerline-too-short');
});


test('recognizes the unnumbered Queue 1 C piste without mixing the Queue 2 duplicate',async()=>{
  const curves=[
    {name:'C',id:'c',queue:'queue1',points:[[0,0,0],[0,0,60]]},
    {name:'C',id:'c_queue1',queue:'queue2',points:[[8,0,0],[8,0,60]]}
  ];
  const ownership=buildPisteCenterlineOwnershipIndex(curves,{
    cellSize:20,segmentSpacing:3
  });
  assert.equal(ownership.curves.filter(item=>item.label==='C').length,1);
  const result=await findCenterlineSlopeBoundariesByOwnership(
    curves[0],makeRectSurface(),ownership,{
      stationSpacing:3,maxHalfWidth:24,crossSectionStep:0.5,
      maximumCenterOffset:12,minimumPisteWidthMeters:4,
      maximumPisteWidthMeters:55,yieldControl:()=>Promise.resolve()
    }
  );
  assert.equal(result.complete,true);
  assert.equal(result.diagnostics.target,'C');
  assert.equal(result.diagnostics.surfaceHitRatio,1);
  assert.ok(result.leftPoints.every(point=>Math.abs(point[0]+10)<0.51));
  assert.ok(result.rightPoints.every(point=>Math.abs(point[0]-10)<0.51));
});

test('splits a continuous merged Stage1 surface at neighbouring piste centreline Voronoi seams',async()=>{
  const surface=makeRectSurface({minX:-55,maxX:55});
  const curves=[
    {name:'A1',id:'a1',points:[[0,0,0],[0,0,60]]},
    {name:'B1',id:'b1',points:[[30,0,0],[30,0,60]]},
    {name:'C1',id:'c1',points:[[-30,0,0],[-30,0,60]]}
  ];
  const ownership=buildPisteCenterlineOwnershipIndex(curves,{
    cellSize:20,segmentSpacing:3
  });
  const result=await findCenterlineSlopeBoundariesByOwnership(
    curves[0],surface,ownership,{
      stationSpacing:3,maxHalfWidth:64,crossSectionStep:0.5,
      maximumCenterOffset:12,minimumPisteWidthMeters:4,
      maximumPisteWidthMeters:40,yieldControl:()=>Promise.resolve()
    }
  );
  assert.equal(result.complete,true);
  assert.equal(result.diagnostics.surfaceHitRatio,1);
  assert.ok(result.leftPoints.every(point=>Math.abs(point[0]+15)<0.51));
  assert.ok(result.rightPoints.every(point=>Math.abs(point[0]-15)<0.51));
  assert.equal(result.diagnostics.ownershipStops>0,true);
});
