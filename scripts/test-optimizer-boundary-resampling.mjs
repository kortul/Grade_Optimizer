import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resampleByHorizontalLength,
  resampleByStationIndex
} from '../optimizer-boundary-resampling.v1.js';
import {readFileSync} from 'node:fs';

const close=(actual,expected,tolerance=1e-8)=>
  assert.ok(Math.abs(actual-expected)<=tolerance,`expected ${actual} to equal ${expected}`);

function densifyCatmullRom(points,per=20){
  if(points.length<3)return points.slice();
  const output=[];
  const get=index=>points[Math.max(0,Math.min(points.length-1,index))];
  for(let index=0;index<points.length-1;index++){
    const p0=get(index-1),p1=get(index),p2=get(index+1),p3=get(index+2);
    for(let step=0;step<per;step++){
      const t=step/per,t2=t*t,t3=t2*t;
      output.push([0,1,2].map(axis=>0.5*(
        2*p1[axis]+(-p0[axis]+p2[axis])*t+
        (2*p0[axis]-5*p1[axis]+4*p2[axis]-p3[axis])*t2+
        (-p0[axis]+3*p1[axis]-3*p2[axis]+p3[axis])*t3
      )));
    }
  }
  output.push(points[points.length-1].slice());
  return output;
}

test('centreline stations are sampled by horizontal XZ distance, not 3D grade length',()=>{
  const points=[
    [0,0,0],
    [0,100,10],
    [0,100,90]
  ];
  const result=resampleByHorizontalLength(points,3);
  close(result[0][2],0);
  close(result[1][2],45);
  close(result[1][1],100);
  close(result[2][2],90);
});

test('left and right edges retain their shared station-index correspondence',()=>{
  const left=[
    [-10,0,0],[-10,0,10],[-10,0,20],[-10,0,30]
  ];
  const right=[
    [10,0,0],[10,0,12],[10,0,24],[10,0,30]
  ];
  const L=resampleByStationIndex(left,7);
  const R=resampleByStationIndex(right,7);
  assert.equal(L.length,7);
  assert.equal(R.length,7);
  for(let i=0;i<7;i++){
    const progress=i/6;
    close(L[i][2],30*progress);
    const sourcePosition=progress*3;
    const index=Math.min(2,Math.floor(sourcePosition));
    const t=sourcePosition-index;
    close(R[i][2],right[index][2]+(right[index+1][2]-right[index][2])*t);
  }
});

test('real A1 paired boundary samples preserve the exported 38.61m mean width',()=>{
  const data=JSON.parse(readFileSync(new URL('../clients/alpine-resort/slope-optimization.json',import.meta.url),'utf8'));
  const A1=data.slopes.find(item=>String(item.centerlineName||item.name)==='A1');
  assert.ok(A1,'A1 boundary record must exist');
  const diagnostics=A1.boundaryGeneration?.diagnostics||{};
  assert.equal(A1.left.points.length,A1.right.points.length);
  assert.equal(A1.left.points.length,diagnostics.validStations);
  assert.equal(diagnostics.validStations,diagnostics.sampledStations);
  const L=resampleByStationIndex(A1.left.points,134);
  const R=resampleByStationIndex(A1.right.points,134);
  const widths=L.map((p,i)=>Math.hypot(p[0]-R[i][0],p[2]-R[i][2]));
  const mean=widths.reduce((sum,value)=>sum+value,0)/widths.length;
  close(mean,diagnostics.meanMeasuredWidthMeters,0.2);
});


test('real B1 paired boundaries preserve station alignment and reproduce the 36.7m corridor width',()=>{
  const data=JSON.parse(readFileSync(new URL('../clients/alpine-resort/slope-optimization.json',import.meta.url),'utf8'));
  const B1=data.slopes.find(item=>String(item.centerlineName||item.name).toUpperCase()==='B1');
  assert.ok(B1,'B1 boundary record must exist');
  const diagnostics=B1.boundaryGeneration?.diagnostics||{};
  assert.match(B1.boundaryGeneration?.method||'',/centreline-ownership/);
  assert.equal(B1.left.points.length,204);
  assert.equal(B1.right.points.length,204);
  assert.equal(diagnostics.validStations,204);
  assert.equal(diagnostics.sampledStations,204);
  const sourceWidths=B1.left.points.map((point,index)=>Math.hypot(point[0]-B1.right.points[index][0],point[2]-B1.right.points[index][2]));
  const sourceMean=sourceWidths.reduce((sum,value)=>sum+value,0)/sourceWidths.length;
  close(sourceMean,diagnostics.meanMeasuredWidthMeters,1e-6);
  const targetCount=127;
  const L=resampleByStationIndex(densifyCatmullRom(B1.left.points),targetCount);
  const R=resampleByStationIndex(densifyCatmullRom(B1.right.points),targetCount);
  const widths=L.map((point,index)=>Math.hypot(point[0]-R[index][0],point[2]-R[index][2]));
  const min=Math.min(...widths),mean=widths.reduce((sum,value)=>sum+value,0)/widths.length,max=Math.max(...widths);
  close(min,19.5,0.02);
  close(mean,36.6957373833,0.02);
  close(max,40.4236318791,0.02);
});

test('invalid coordinates are rejected instead of silently corrupting stations',()=>{
  assert.throws(()=>resampleByStationIndex([[0,0,0],[1,NaN,1]],3),/Invalid XYZ point/);
  assert.throws(()=>resampleByHorizontalLength([[0,0,0],[1,0,Infinity]],3),/Invalid XYZ point/);
});
