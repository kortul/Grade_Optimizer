import * as THREE from 'three';
import assert from 'node:assert/strict';
import {SkiSnowTrailSystem} from '../ski-snow-trails.v5.js';
const scene = new THREE.Scene();
const trail = new SkiSnowTrailSystem(scene,{leadMeters:0});
const skier = {active:true,lastGroundContact:true,airborneWorldY:null,
  position:new THREE.Vector3(),velocity:new THREE.Vector3(24,0,0)};
function move(x,z=0){
  skier.position.set(x,0,z);
  trail.update(skier);
}
move(0);
move(.3);
move(.3,.3);
const point = i => Array.from(trail.positions.slice(i*3,i*3+3));
for(const lane of [0,12]){
  for(const col of [0,6]){
    const i=lane+col;
    assert.deepEqual(point(i+1),point(i+24));
    assert.deepEqual(point(i+5),point(i+26));
  }
}
const original=point(0);
scene.position.x=5;
move(.3,.61);
assert.ok(Math.abs(point(0)[0]+5-original[0])<1e-5);
skier.airborneWorldY=1;
move(.3,1);
skier.airborneWorldY=null;
move(.3,2);
move(.3,2.4);
assert.equal(trail.getStats().disconnectedSegments,1);
assert.equal(trail.getStats().segmentCount,4);
move(400);
assert.equal(trail.geometry.drawRange.count,0);
for(let i=1;i<=800;i++)move(400+i*.4);
assert.ok(trail.getStats().trailLengthMeters<=200);
assert.equal(trail.geometry.drawRange.count,666*24);
assert.ok(trail.colors[3]<.001);
assert.equal(trail.colors[trail.geometry.drawRange.count*4-1],1);
trail.clear();
assert.equal(trail.geometry.drawRange.count,0);
assert.equal(trail.getStats().trailLengthMeters,0);
trail.dispose();
