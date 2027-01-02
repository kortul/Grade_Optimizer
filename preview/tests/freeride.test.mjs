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

test('mouse hover steers only on the active canvas and clears on interruption',()=>{
  const c=skier();
  events.getBoundingClientRect=()=>({left:100,width:800});
  const move=(clientX,extra={})=>c._onPointerMove({
    pointerId:1,pointerType:'mouse',buttons:0,target:events,clientX,clientY:100,...extra
  });
  const steer=()=>c.skiInput.read().steer;
  c.touchMode=true;
  move(620);
  assert.ok(steer()>.5);
  c.skiInput.begin({pointerId:1,button:0,clientX:620,clientY:100});
  c._onPointerUp({pointerId:1,pointerType:'mouse',buttons:0,target:events,clientX:620,clientY:100});
  c._onPointerCancel({type:'lostpointercapture',pointerId:1});
  assert.ok(steer()>.5);
  c.touchMode=false;
  move(150);
  assert.equal(steer(),-1);
  move(510);
  assert.equal(steer(),0);
  move(870);
  assert.equal(steer(),1);
  move(870,{target:{}});
  assert.equal(steer(),0);
  move(870);
  c._onPointerLeave();
  assert.equal(steer(),0);
  move(870);
  c._onBlur();
  assert.equal(steer(),0);
  c.setMouseSteeringPaused(true);
  move(870);
  assert.equal(steer(),0);
  c.setMouseSteeringPaused(false);
  move(870,{pointerType:'touch'});
  assert.equal(steer(),0);
  c.skiInput.begin({pointerId:1,button:0,clientX:500,clientY:100});
  move(870,{buttons:1});
  assert.equal(steer(),1);
  move(870);
  assert.equal(steer(),0);
  assert.equal(c.skiInput.pointer,null);
  c.dispose();
});

test('isometric radius shrinks by 15%, chase boom eases in and out on hard turns',()=>{
  const c=skier();
  c.setCameraPresentation('isometric');
  for(const mobile of [false,true]){
    c.touchMode=mobile;
    c._syncCamera();
    const radius=c.thirdPersonDesiredPosition.distanceTo(c.thirdPersonLookTarget);
    assert.ok(Math.abs(radius-Math.hypot(8.5,4.8,5.6)*(mobile?5.1:3.4)*.85)<1e-6);
  }
  c.touchMode=false;
  c.setCameraPresentation('third');
  const radius=()=>c.thirdPersonDesiredPosition.length();
  c._syncCamera();
  const straight=radius();
  for(const sign of [-1,1]){
    c.skiSteerAngle=sign*.46;
    for(let i=0;i<6;i++)c._syncCamera();
    const partial=radius();
    for(let i=0;i<45;i++)c._syncCamera();
    assert.ok(radius()<partial&&partial<straight);
    c.skiSteerAngle=0;
    for(let i=0;i<45;i++)c._syncCamera();
    assert.ok(Math.abs(radius()-straight)<1e-5);
  }
  c.dispose();
});

test('small seam is absorbed visually while the contact follows the true grade',()=>{
  const c=skier();
  c.terrain={};
  c.velocity.set(0,-2,-10);
  const normal=new THREE.Vector3(0,1,-.2).normalize();
  c.lastGroundNormal.copy(normal);
  c._groundAt=(x,z)=>({point:new THREE.Vector3(x,z*.2+(z<-.1?.06:0),z),normal});
  c.update(1/60);
  assert.ok(Math.abs(c.position.y-c.position.z*.2-.06)<1e-6);
  assert.ok(c.seamOffset<-.04&&c.seamOffset>-.06);
  assert.ok(Math.abs(c.firstPersonPosition.y-c.eyeHeight-c.position.y-c.seamOffset)<1e-6);
  assert.equal(c.skierAvatar.position.y,c.skiRig.position.y);
  for(let i=0;i<30;i++)c.update(1/60);
  assert.ok(Math.abs(c.seamOffset)<.001);
  assert.ok(Math.abs(c.slopeDeg-THREE.MathUtils.radToDeg(Math.atan(.2)))<.001);
  c.dispose();
});

test('X follows velocity through the heading seam and keeps F/C/Z and mobile cycling',()=>{
  const c=skier();
  const key=code=>c._onKeyDown({code,preventDefault(){},stopPropagation(){}});
  key('KeyX');
  assert.equal(c.cameraPresentation,'chase');
  const face=yaw=>c.velocity.set(-18*Math.sin(yaw),0,-18*Math.cos(yaw));
  face(Math.PI-.08);
  for(let i=0;i<120;i++)c._syncCamera();
  assert.ok(c.camera.fov>60);
  const old=c.chaseYaw;
  face(-Math.PI+.08);
  c._syncCamera();
  assert.ok(c.chaseYaw>old&&c.chaseYaw<old+.08);
  const straight=c.thirdPersonDesiredPosition.length();
  c.skiSteerAngle=.46;
  for(let i=0;i<55;i++)c._syncCamera();
  assert.ok(c.thirdPersonDesiredPosition.length()<straight*.85);
  assert.equal(c.toggleIsometricCamera(),'isometric');
  assert.equal(c.toggleIsometricCamera(),'chase');
  for(const [code,name] of [['KeyF','first'],['KeyC','third'],['KeyZ','isometric']]){
    key(code);
    assert.equal(c.cameraPresentation,name);
  }
  assert.equal(c.cycleCameraPresentation(),'chase');
  assert.equal(c.cycleCameraPresentation(),'first');
  c.dispose();
});
