import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkierController } from '../skier-controller.v123.js';

const events={addEventListener(){},removeEventListener(){},style:{}};
globalThis.window=globalThis.document=events;

function skier(){
  const camera=new THREE.PerspectiveCamera(55,16/9,.5,20000);
  const c=new SkierController({camera,scene:new THREE.Scene(),domElement:events});
  c.active=c.skiRig.visible=true;
  c.cameraFovBase=55;
  c.lastGroundNormal.set(0,Math.cos(.36),-Math.sin(.36));
  c.velocity.set(0,-6,-16);
  c._syncCamera();
  c._updateSkiRig();
  return c;
}

test('first-person kit stays local, tips visible below gaze, lift and overview hide hands',()=>{
  const c=skier();
  assert.ok(c.gear.pov.visible);
  assert.equal(c.skiRig.getObjectByName('POV_Glove'),undefined);
  for(const slot of c.skiSlots){
    const tip=slot.group.localToWorld(new THREE.Vector3(0,.09,-1.05)).project(c.camera);
    assert.ok(tip.y<-.3&&tip.y>-.95&&Math.abs(tip.x)<.4);
  }
  c.liftRide={};
  c._updateSkiRig();
  assert.ok(!c.gear.pov.visible);
  c.liftRide=null;
  c._updateSkiRig();
  c.showForOverview();
  assert.ok(!c.gear.pov.visible);
  c.dispose();
  assert.equal(c.scene.children.length,0);
});

test('moving chase pivot keeps the same framing at 30 and 120 fps',()=>{
  function sample(fps){
    const c=skier();
    c.setCameraPresentation('third');
    c.skiSteerAngle=.25;
    for(let i=0;i<fps*3;i++){
      c.position.addScaledVector(c.velocity,1/fps);
      c._syncCamera(.5,1/fps);
    }
    c._updateSkiRig();
    assert.ok(!c.gear.pov.visible);
    const chest=c.skiRig.localToWorld(new THREE.Vector3(0,1,0)).project(c.camera);
    assert.ok(Math.abs(chest.x)<.25&&Math.abs(chest.y)<.65);
    c.dispose();
    return chest;
  }
  assert.ok(sample(30).distanceTo(sample(120))<.001);
});
