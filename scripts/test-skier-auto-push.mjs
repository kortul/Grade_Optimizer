import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkierController } from '../skier-controller.v123.js';

const UP = new THREE.Vector3(0,1,0);
const TARGET_SPEED = 11/3.6;

function makeController({
  cameraPresentation='first',
  elevation=40,
  speed=0,
  pending=true
}={}) {
  const controller=Object.create(SkierController.prototype);
  Object.assign(controller,{
    cameraPresentation,
    liftRide:null,
    airborneWorldY:null,
    position:new THREE.Vector3(0,elevation,0),
    velocity:new THREE.Vector3(0,0,-speed),
    autoSpeedAssistPending:pending,
    autoSpeedAssistCooldown:0,
    pushImpulseNs:90,
    pushInterval:0.42,
    massKg:75,
    avatarPushPulse:0,
    lastPushAt:0,
    lastLongitudinalAccel:0,
    headingYaw:0,
    routeAssist:null
  });
  return controller;
}

test('first- and third-person receive automatic push at 29 m and above',()=>{
  for(const cameraPresentation of ['first','third']){
    const controller=makeController({cameraPresentation,elevation:29});
    assert.equal(controller._applyAutomaticSpeedAssist(UP,0.1),true);
    assert.ok(controller.velocity.length()>0);
  }
});

test('first- and third-person automatic push stays disabled below 29 m',()=>{
  for(const cameraPresentation of ['first','third']){
    const controller=makeController({cameraPresentation,elevation:28.99});
    assert.equal(controller._applyAutomaticSpeedAssist(UP,0.1),false);
    assert.equal(controller.velocity.length(),0);
    assert.equal(controller.autoSpeedAssistPending,true);
  }
});

test('isometric automatic push keeps working below 29 m',()=>{
  const controller=makeController({cameraPresentation:'isometric',elevation:12});
  assert.equal(controller._applyAutomaticSpeedAssist(UP,0.1),true);
  assert.ok(controller.velocity.length()>0);
});

test('automatic acceleration is strongest at low speed and fades near 11 km/h',()=>{
  const slow=makeController({speed:0});
  const medium=makeController({speed:1.25});
  const nearTarget=makeController({speed:2.4});

  assert.equal(slow._applyAutomaticSpeedAssist(UP,0.1),true);
  assert.equal(medium._applyAutomaticSpeedAssist(UP,0.1),true);
  assert.equal(nearTarget._applyAutomaticSpeedAssist(UP,0.1),true);

  const slowDelta=slow.velocity.length();
  const mediumDelta=medium.velocity.length()-1.25;
  const nearTargetDelta=nearTarget.velocity.length()-2.4;
  assert.ok(slowDelta>mediumDelta);
  assert.ok(mediumDelta>nearTargetDelta);
  assert.ok(Math.abs(slowDelta-((90/(75*0.42))*3*0.1))<1e-6,
    'standstill assist should reach the 3x maximum acceleration');
});

test('automatic push eases to, but never exceeds, 11 km/h',()=>{
  const controller=makeController();
  for(let i=0;i<240;i++)controller._applyAutomaticSpeedAssist(UP,1/60);
  assert.ok(controller.velocity.length()<=TARGET_SPEED+1e-6);
  assert.ok(controller.velocity.length()>TARGET_SPEED-0.02);
  assert.equal(controller.autoSpeedAssistPending,false);
});


test('automatic assist is already strong at 6 km/h and tapers toward 11 km/h',()=>{
  const controller=makeController({speed:6/3.6});
  assert.equal(controller._applyAutomaticSpeedAssist(UP,1/60),true);
  const baseAcceleration=90/(75*0.42);
  const appliedAcceleration=controller.velocity.length()/(1/60);
  assert.ok(appliedAcceleration>baseAcceleration*1.9,
    '6 km/h should receive more than 1.9x the original pole-push acceleration');
});

test('assist re-arms only after speed falls below 3 km/h',()=>{
  const controller=makeController({
    speed:3.1/3.6,
    pending:false
  });
  assert.equal(controller._applyAutomaticSpeedAssist(UP,0.1),false);
  controller.velocity.set(0,0,-2.11/3.6);
  assert.equal(controller._applyAutomaticSpeedAssist(UP,0.1),true);
  assert.equal(controller.autoSpeedAssistPending,true);
});

test('assist never applies while airborne or riding a lift',()=>{
  const airborne=makeController();
  airborne.airborneWorldY=40;
  assert.equal(airborne._applyAutomaticSpeedAssist(UP,0.1),false);

  const onLift=makeController();
  onLift.liftRide={routeId:'test'};
  assert.equal(onLift._applyAutomaticSpeedAssist(UP,0.1),false);
});
