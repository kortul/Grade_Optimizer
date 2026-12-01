import test from 'node:test';
import assert from 'node:assert/strict';
import {integrateTriangleEarthwork,integrateMaskedSegmentEarthwork,integrateEarthworkQuad} from '../optimizer-earthwork-volumes.v2.js';
const triangle=(vertices,options)=>integrateTriangleEarthwork(vertices,options);
const close=(actual,expected,tolerance=1e-9)=>assert.ok(Math.abs(actual-expected)<=tolerance,'expected '+actual+' to equal '+expected);

test('a triangle crossing the design surface counts cut and fill separately',()=>{
  const r=triangle([
    {x:0,z:0,designHeight:-1,originalHeight:0},
    {x:1,z:0,designHeight:1,originalHeight:0},
    {x:0,z:1,designHeight:1,originalHeight:0}
  ]);
  close(r.cut,1/24);close(r.fill,5/24);
});
test('a uniformly cut triangle contributes only to cut',()=>{
  const r=triangle([
    {x:0,z:0,designHeight:-2,originalHeight:0},
    {x:2,z:0,designHeight:-2,originalHeight:0},
    {x:0,z:2,designHeight:-2,originalHeight:0}
  ]);
  close(r.cut,4);close(r.fill,0);
});
test('a uniformly filled triangle contributes only to fill',()=>{
  const r=triangle([
    {x:0,z:0,designHeight:3,originalHeight:0},
    {x:2,z:0,designHeight:3,originalHeight:0},
    {x:0,z:2,designHeight:3,originalHeight:0}
  ]);
  close(r.cut,0);close(r.fill,6);
});
test('existing Stage 1 fill is excluded from the triangle integration',()=>{
  const r=triangle([
    {x:0,z:0,designHeight:-1,originalHeight:0,stageOneHeight:2},
    {x:2,z:0,designHeight:-1,originalHeight:0,stageOneHeight:2},
    {x:0,z:2,designHeight:-1,originalHeight:0,stageOneHeight:2}
  ]);
  close(r.cut,0);close(r.fill,0);
});
test('partially existing fill clips only the raised half of a triangle',()=>{
  const r=triangle([
    {x:0,z:0,designHeight:-1,originalHeight:0,stageOneHeight:1},
    {x:2,z:0,designHeight:-1,originalHeight:0,stageOneHeight:-1},
    {x:0,z:2,designHeight:-1,originalHeight:0,stageOneHeight:1}
  ],{tolerance:0});
  close(r.cut,0.5);close(r.fill,0);
});
test('a ray strip crossing from cut to fill is split instead of netted',()=>{
  const r=integrateMaskedSegmentEarthwork({designHeight:-1,originalHeight:0},{designHeight:1,originalHeight:0},10,1);
  close(r.cut,2.5);close(r.fill,2.5);
});
test('a ray strip in existing Stage 1 fill is excluded',()=>{
  const r=integrateMaskedSegmentEarthwork(
    {designHeight:-1,originalHeight:0,stageOneHeight:2},{designHeight:-1,originalHeight:0,stageOneHeight:2},10,1
  );
  close(r.cut,0);close(r.fill,0);
});
test('a ray strip clips the existing-fill half before integrating cut and fill',()=>{
  const r=integrateMaskedSegmentEarthwork(
    {designHeight:-1,originalHeight:0,stageOneHeight:1},{designHeight:1,originalHeight:0,stageOneHeight:-1},10,1,{tolerance:0}
  );
  close(r.cut,0);close(r.fill,2.5);
});
test('a ray strip with an existing-fill boundary and cut/fill crossing preserves the active fill region',()=>{
  const r=integrateMaskedSegmentEarthwork(
    {designHeight:-2,originalHeight:0,stageOneHeight:1},{designHeight:2,originalHeight:0,stageOneHeight:-1},10,1,{tolerance:0}
  );
  close(r.cut,0);close(r.fill,5);
});
test('invalid inputs return zero without NaN propagation',()=>{
  assert.deepEqual(triangle([]),{cut:0,fill:0});
  assert.deepEqual(integrateMaskedSegmentEarthwork(null,null,1),{cut:0,fill:0});
});


test('a 5m by 10m skirt quad integrates its real 50m² footprint',()=>{
  const vertices=[
    {x:0,z:0,designHeight:2,originalHeight:0},
    {x:5,z:0,designHeight:2,originalHeight:0},
    {x:5,z:10,designHeight:2,originalHeight:0},
    {x:0,z:10,designHeight:2,originalHeight:0}
  ];
  const r=integrateEarthworkQuad(vertices);
  close(r.cut,0);close(r.fill,100);
});

test('a skirt quad crossing the original surface counts cut and fill separately',()=>{
  const vertices=[
    {x:0,z:0,designHeight:-2,originalHeight:0},
    {x:5,z:0,designHeight:2,originalHeight:0},
    {x:5,z:10,designHeight:2,originalHeight:0},
    {x:0,z:10,designHeight:-2,originalHeight:0}
  ];
  const r=integrateEarthworkQuad(vertices);
  close(r.cut,25);close(r.fill,25);
});

test('a skirt quad clips the existing Stage 1 half before integrating volume',()=>{
  const vertices=[
    {x:0,z:0,designHeight:2,originalHeight:0,stageOneHeight:1},
    {x:5,z:0,designHeight:2,originalHeight:0,stageOneHeight:-1},
    {x:5,z:10,designHeight:2,originalHeight:0,stageOneHeight:-1},
    {x:0,z:10,designHeight:2,originalHeight:0,stageOneHeight:1}
  ];
  const r=integrateEarthworkQuad(vertices,{tolerance:0});
  close(r.cut,0);close(r.fill,50);
});
