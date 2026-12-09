import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SkierController } from '../skier-controller.v121.js';
import {
  buildRouteAssistPath,
  sampleRouteAssistAtDistance,
  projectRouteAssist,
  computeRouteAssistSteering,
  constrainRouteAssistPosition
} from '../skier-route-assist.v1.js';
import { computePisteNetworkSteering, constrainToNearestPiste } from '../skier-route-assist.v2.js';

const straight=[ [0,100,0],[0,90,-25],[0,80,-50],[0,70,-75],[0,60,-100] ];

test('route path is resampled at a bounded interval and preserves both endpoints',()=>{
  const route=buildRouteAssistPath(straight,{sampleSpacingMeters:3});
  assert.ok(route);
  assert.ok(route.points.length<40,'dense Maya samples must be reduced to a lightweight runtime path');
  assert.deepEqual(route.points[0],{x:0,y:100,z:0});
  assert.deepEqual(route.points.at(-1),{x:0,y:60,z:-100});
  assert.ok(Math.abs(route.lengthMeters-100)<1e-6);
  assert.ok(route.points.length>=30);
});

test('route direction can be reversed so the selected summit is always its start',()=>{
  const route=buildRouteAssistPath(straight,{reverse:true,sampleSpacingMeters:5});
  assert.deepEqual(route.points[0],{x:0,y:60,z:-100});
  assert.deepEqual(route.points.at(-1),{x:0,y:100,z:0});
  const quarter=sampleRouteAssistAtDistance(route,25);
  assert.ok(Math.abs(quarter.z+75)<1e-6);
});

test('route projection produces a signed lateral offset on either side of the piste',()=>{
  const route=buildRouteAssistPath(straight);
  const right=projectRouteAssist(route,{x:7,z:-30});
  const left=projectRouteAssist(route,{x:-6,z:-30});
  assert.ok(right);
  assert.ok(left);
  assert.ok(Math.abs(right.signedOffsetMeters-7)<1e-6);
  assert.ok(Math.abs(left.signedOffsetMeters+6)<1e-6);
  assert.ok(Math.abs(right.distanceAlongMeters-30)<0.2);
});

test('route guidance gently returns the skier toward the center and suppresses outward steering near the edge',()=>{
  const route=buildRouteAssistPath(straight);
  const position={x:17,z:-30};
  const projection=projectRouteAssist(route,position);
  const assisted=computeRouteAssistSteering({
    projection,route,position,velocity:{x:0,z:-12},mouseSteer:1
  });
  assert.ok(assisted);
  assert.ok(assisted.steer<0,'a strong right mouse command must not steer farther out near the right corridor edge');
  assert.ok(assisted.lateralAcceleration<0,'centering force must push back toward the piste center');
  assert.ok(assisted.edgeRatio>0.5);
});

test('route guidance remains neutral at the center when the mouse is centered',()=>{
  const route=buildRouteAssistPath(straight);
  const position={x:0,z:-30};
  const projection=projectRouteAssist(route,position);
  const assisted=computeRouteAssistSteering({
    projection,route,position,velocity:{x:0,z:-12},mouseSteer:0
  });
  assert.ok(Math.abs(assisted.steer)<0.03);
  assert.ok(Math.abs(assisted.lateralAcceleration)<0.03);
});

test('the route corridor never permits a position farther than the configured lateral limit',()=>{
  const route=buildRouteAssistPath(straight);
  const safe=constrainRouteAssistPosition(route,{x:16,z:-40},-1,20);
  assert.equal(safe.clamped,false);
  const outside=constrainRouteAssistPosition(route,{x:27,z:-40},-1,20);
  assert.equal(outside.clamped,true);
  assert.ok(Math.abs(outside.position.x-20)<1e-6);
  assert.ok(Math.abs(outside.projection.signedOffsetMeters-27)<1e-6);
});

test('assisted camera presets cycle isometric -> first-person -> third-person -> isometric',()=>{
  const controller=Object.create(SkierController.prototype);
  controller.routeAssist={};
  controller.viewBlendTarget=1;
  controller.velocity={length:()=>12};
  controller.slopeDeg=20;
  controller.active=true;
  controller.airborneWorldY=null;
  controller.lastLongitudinalAccel=0;
  controller.snowMu=0.084;
  controller.onHud=()=>{};
  controller.thirdPersonCameraInitialized=false;
  controller.setCameraPresentation('isometric');
  controller.mouseSteeringEnabled=true;
  assert.equal(controller.isMouseRoutePresentationActive(),true,
    'free-cursor steering is active in the isometric view');
  assert.equal(controller.viewBlendTarget,1);
  assert.equal(controller.cycleAssistedCameraPresentation(),'first');
  assert.equal(controller.isMouseRoutePresentationActive(),false,
    'first-person restores normal mouse look while retaining route assistance');
  assert.equal(controller.mouseSteeringEnabled,true,
    'route safety assist stays active while changing camera');

  assert.equal(controller.viewBlendTarget,0);
  assert.equal(controller.cycleAssistedCameraPresentation(),'third');
  assert.equal(controller.viewBlendTarget,1);
  assert.equal(controller.cycleAssistedCameraPresentation(),'isometric');
  assert.equal(controller.viewMode,'isometric');
});

test('returning to isometric steering releases an active browser pointer lock',()=>{
  const controller=Object.create(SkierController.prototype);
  const domElement={};
  let released=0;
  const previousDocument=globalThis.document;
  globalThis.document={
    pointerLockElement:domElement,
    exitPointerLock:()=>{released++;globalThis.document.pointerLockElement=null;}
  };
  controller.domElement=domElement;
  controller.mouseSteerTarget=0.8;
  controller.viewBlendTarget=1;
  controller.velocity={length:()=>10};
  controller.slopeDeg=18;
  controller.active=true;
  controller.airborneWorldY=null;
  controller.lastLongitudinalAccel=0;
  controller.snowMu=0.084;
  controller.onHud=()=>{};
  controller.thirdPersonCameraInitialized=false;
  try{
    controller.setCameraPresentation('isometric');
    assert.equal(released,1);
    assert.equal(controller.mouseSteerTarget,0);
    assert.equal(globalThis.document.pointerLockElement,null);
  }finally{
    if(previousDocument===undefined)delete globalThis.document;
    else globalThis.document=previousDocument;
  }
});


test('nearest-piste guidance leaves steering available near the middle and only fades outward input close to the 20m limit',()=>{
  const nearestPiste={label:'A1',pointX:0,pointZ:0,tangentX:0,tangentZ:-1};
  const middle=computePisteNetworkSteering({
    nearestPiste,position:{x:14,z:-20},velocity:{x:0,z:-8},mouseSteer:1,maxDistanceMeters:20
  });
  const nearEdge=computePisteNetworkSteering({
    nearestPiste,position:{x:19,z:-20},velocity:{x:0,z:-8},mouseSteer:1,maxDistanceMeters:20
  });
  assert.ok(middle.steer>0.35,'the skier can steer outward while near the piste edge');
  assert.ok(nearEdge.steer<middle.steer,'outward input is softened only as the 20m safety edge approaches');
  assert.ok(Math.abs(middle.lateralAcceleration)<1.2,'centering acceleration remains gentle');
  assert.ok(Math.abs(nearEdge.lateralAcceleration)<0.85,'the edge guard is limited rather than snapping to center');
});

test('mouse idle blends held steering back to neutral from 3 to 10 seconds and increases center pressure',()=>{
  const controllerSource=readFileSync(new URL('../skier-controller.v121.js',import.meta.url),'utf8');
  assert.ok(controllerSource.includes('const idleRamp=THREE.MathUtils.clamp((mouseIdleSeconds-3)/7,0,1);'));
  assert.ok(controllerSource.includes('const idleReturnBlend=idleRamp*idleRamp*(3-2*idleRamp);'));
  assert.ok(controllerSource.includes('const effectiveMouseSteer=this.mouseSteerTarget*(1-idleReturnBlend);'));
  assert.ok(controllerSource.includes('const routeCenteringMultiplier=1+3*idleReturnBlend;'));

  const controller=Object.create(SkierController.prototype);
  const nearestPiste={label:'A1',pointX:0,pointZ:0,tangentX:0,tangentZ:-1};
  Object.assign(controller,{
    routeAssist:{
      points:[{x:0,y:100,z:0},{x:0,y:90,z:-100}],
      cumulative:[0,100],lengthMeters:100,lastSegmentIndex:0,corridorHalfWidthMeters:20
    },
    position:new THREE.Vector3(12,0,-20),
    velocity:new THREE.Vector3(0,0,-8),
    routeAssistSide:new THREE.Vector3(),
    headingYaw:0,
    getNearestPiste:()=>nearestPiste
  });
  const normal=new THREE.Vector3(0,1,0);
  const normalPressure=controller._getRouteAssistFrame(0,normal,1);
  const maxIdlePressure=controller._getRouteAssistFrame(0,normal,4);
  assert.ok(normalPressure.lateralAcceleration<0);
  assert.ok(maxIdlePressure.lateralAcceleration<normalPressure.lateralAcceleration,
    'at the 10-second limit, the centering force must be stronger toward the piste center');
  assert.ok(Math.abs(maxIdlePressure.lateralAcceleration)<=1.35,
    'network piste centering must remain capped rather than snapping sideways');
});

test('F, C and Z select first-person, third-person and overhead camera views directly',()=>{
  const controllerSource=readFileSync(new URL('../skier-controller.v121.js',import.meta.url),'utf8');
  assert.ok(controllerSource.includes("this.setCameraPresentation('first');"));
  assert.ok(controllerSource.includes("this.setCameraPresentation('third')"));
  assert.ok(controllerSource.includes("this.setCameraPresentation('isometric')"));
  assert.ok(controllerSource.includes('cycleAssistedCameraPresentation(){'));
});

test('mouse steering starts at 10% sensitivity and smoothly reaches full sensitivity by 28m',()=>{
  const controller=Object.create(SkierController.prototype);
  assert.ok(Math.abs(controller._getRouteStartMouseSensitivity(0)-0.10)<1e-8);
  const halfway=controller._getRouteStartMouseSensitivity(14);
  assert.ok(halfway>0.10&&halfway<1);
  assert.equal(controller._getRouteStartMouseSensitivity(28),1);
  assert.equal(controller._getRouteStartMouseSensitivity(40),1);
});

test('nearest-piste guidance remains almost neutral at the center when the mouse is centered',()=>{
  const nearestPiste={label:'A1',pointX:0,pointZ:0,tangentX:0,tangentZ:-1};
  const centered=computePisteNetworkSteering({
    nearestPiste,position:{x:0,z:0},velocity:{x:0,z:-8},mouseSteer:0,maxDistanceMeters:20
  });
  assert.ok(Math.abs(centered.steer)<0.03);
  assert.ok(Math.abs(centered.lateralAcceleration)<0.03);
});

test('selected piste spawn starts 7.5m along the oriented curve and faces down the curve',()=>{
  const app=readFileSync(new URL('../app.webgpu.v7.js',import.meta.url),'utf8');
  assert.ok(app.includes('sampleSkierCurveStartAfterDistance(orderedPoints,7.5)'));
  assert.ok(app.includes('position:routeStart.position,headingYaw:routeStart.headingYaw'));
  assert.ok(app.includes('headingYaw:Math.atan2(-dx,-dz)'));
  assert.ok(app.includes('const routePoints=[position,...normalized.slice(i+1)'));
});

test('route-assist HUD state is initialized before the controller constructor can invoke onHud',()=>{
  const appSource=readFileSync(new URL('../app.webgpu.v7.js',import.meta.url),'utf8');
  const stateDeclaration=appSource.indexOf("let skierRouteAssistHudStateKey='';");
  const controllerConstruction=appSource.indexOf('const skierController = new SkierController({');
  const onHudCallback=appSource.indexOf('updateSkierRouteAssistHud();',controllerConstruction);
  assert.ok(stateDeclaration>=0,'HUD state declaration must exist');
  assert.ok(controllerConstruction>=0,'skier controller construction must exist');
  assert.ok(stateDeclaration<controllerConstruction,
    'HUD state must be initialized before constructing SkierController because its constructor synchronously emits onHud');
  assert.ok(onHudCallback>controllerConstruction,'controller onHud must continue to refresh route-assist HUD');
});


test('isometric start assist uses the selected piste direction, reaches 9 km/h and rearms below 3 km/h',()=>{
  const controller=Object.create(SkierController.prototype);
  Object.assign(controller,{
    cameraPresentation:'first',
    isometricStartPushPending:true,
    isometricStartPushCooldown:0,
    liftRide:null,
    airborneWorldY:null,
    velocity:new THREE.Vector3(),
    // Deliberately point the skier's spawn heading the wrong way. The assist
    // must use the chosen centreline when one is available.
    headingYaw:Math.PI/2,
    routeAssist:{
      points:[{x:0,y:100,z:0},{x:0,y:90,z:-40}],
      lastSegmentIndex:0
    },
    pushImpulseNs:90,massKg:75,pushInterval:0.42,
    avatarPushPulse:0,lastPushAt:0,lastLongitudinalAccel:0
  });
  const normal=new THREE.Vector3(0,1,0);
  const targetSpeed=9/3.6;

  assert.equal(controller._applyIsometricStartPush(normal,1/60),false,
    'first- and third-person starts must keep the original physics');
  assert.equal(controller.velocity.length(),0);
  assert.equal(controller.isometricStartPushPending,true);

  controller.cameraPresentation='isometric';
  assert.equal(controller._applyIsometricStartPush(normal,1/60),true);
  assert.ok(controller.velocity.z<0&&Math.abs(controller.velocity.x)<1e-8,
    'the initial pole push must follow the selected piste centreline');
  assert.ok(controller.velocity.length()<targetSpeed);

  controller.isometricStartPushCooldown=0;
  assert.equal(controller._applyIsometricStartPush(normal,1/60),true);
  assert.ok(controller.velocity.length()<targetSpeed,
    'two regular pole pushes must still leave the skier below 9 km/h');
  controller.isometricStartPushCooldown=0;
  assert.equal(controller._applyIsometricStartPush(normal,1/60),true);
  assert.ok(Math.abs(controller.velocity.length()-targetSpeed)<1e-8,
    'the assisted start must stop at exactly 9 km/h');
  assert.equal(controller.isometricStartPushPending,false);

  controller.velocity.set(0,0,-2.9/3.6);
  controller.isometricStartPushCooldown=0;
  assert.equal(controller._applyIsometricStartPush(normal,1/60),true,
    'the assist must rearm when the skier slows below 3 km/h');
  assert.ok(controller.velocity.length()<targetSpeed,
    'one rearmed push must not overshoot the 9 km/h target');
  controller.isometricStartPushCooldown=0;
  assert.equal(controller._applyIsometricStartPush(normal,1/60),true);
  assert.ok(Math.abs(controller.velocity.length()-targetSpeed)<1e-8,
    'the rearmed pushes must again bring the skier up to 9 km/h');
  assert.equal(controller.isometricStartPushPending,false,
    'the assist disarms again once the target speed is reached');

  controller.velocity.set(0,0,10/3.6);
  controller.isometricStartPushCooldown=0;
  assert.equal(controller._applyIsometricStartPush(normal,1/60),false,
    'a speed above 9 km/h must not receive another assist push');
});

test('isometric start assist disarms when natural downhill acceleration already reaches 9 km/h',()=>{
  const controller=Object.create(SkierController.prototype);
  Object.assign(controller,{
    cameraPresentation:'isometric',isometricStartPushPending:true,
    isometricStartPushCooldown:0,liftRide:null,airborneWorldY:null,
    velocity:new THREE.Vector3(0,0,-9/3.6),headingYaw:0,
    pushImpulseNs:90,massKg:75,pushInterval:0.42,
    avatarPushPulse:0,lastPushAt:0,lastLongitudinalAccel:0
  });
  assert.equal(controller._applyIsometricStartPush(new THREE.Vector3(0,1,0),1/60),false);
  assert.equal(controller.isometricStartPushPending,false);
  assert.ok(Math.abs(controller.velocity.length()-9/3.6)<1e-8);
});


test('network steering follows the nearest of all pistes, including an adjacent slope',()=>{
  const nearestPiste={
    label:'B1',pointX:15,pointZ:0,tangentX:0,tangentZ:-1,distance:16
  };
  const frame=computePisteNetworkSteering({
    nearestPiste,position:{x:31,z:-5},velocity:{x:0,z:-5},
    preferredDirection:{x:0,z:-1},mouseSteer:0,maxDistanceMeters:20
  });
  assert.ok(frame);
  assert.equal(frame.label,'B1');
  assert.equal(frame.networkPiste,true);
  assert.ok(Math.abs(frame.distanceMeters-Math.hypot(16,5))<1e-8);
  assert.ok(frame.lateralAcceleration<0,
    'the centering force must use the neighbouring piste, not the originally selected piste');
});

test('the 20m limit is measured from the nearest piste, not the selected piste centreline',()=>{
  const nearestAdjacentPiste={
    label:'A2',pointX:15,pointZ:0,tangentX:0,tangentZ:-1,distance:16
  };
  const position={x:31,z:0};
  const inside=constrainToNearestPiste(position,nearestAdjacentPiste,20);
  assert.equal(inside.clamped,false,
    '16m from the adjacent piste is safe even if it is more than 20m from the originally selected piste');

  const outside=constrainToNearestPiste({x:39,z:0},nearestAdjacentPiste,20);
  assert.equal(outside.clamped,true);
  assert.ok(Math.abs(outside.position.x-35)<1e-8);
  assert.ok(Math.abs(outside.position.z)<1e-8);
  assert.ok(Math.abs(Math.hypot(outside.position.x-15,outside.position.z)-20)<1e-8);
});

test('controller assisted steering uses the resort-wide nearest-piste provider',()=>{
  const controller=Object.create(SkierController.prototype);
  const nearestPiste={label:'G2',pointX:15,pointZ:0,tangentX:0,tangentZ:-1,distance:12};
  Object.assign(controller,{
    routeAssist:{
      points:[{x:0,y:100,z:0},{x:0,y:90,z:-100}],
      cumulative:[0,100],lengthMeters:100,lastSegmentIndex:0,corridorHalfWidthMeters:20
    },
    position:new THREE.Vector3(27,0,-5),
    velocity:new THREE.Vector3(0,0,-4),
    routeAssistSide:new THREE.Vector3(),
    headingYaw:0,
    getNearestPiste:()=>nearestPiste
  });
  const result=controller._getRouteAssistFrame(0,new THREE.Vector3(0,1,0));
  assert.ok(result?.networkPiste);
  assert.equal(result.label,'G2');
  assert.equal(result.nearestPiste,nearestPiste);
});


test('entering isometric mode captures the existing cursor as neutral instead of steering from canvas center',()=>{
  const controller=Object.create(SkierController.prototype);
  Object.assign(controller,{
    cameraPresentation:'first',
    previousNonIsometricCamera:'first',
    lastMouseClientX:1370,
    velocity:{length:()=>0},
    slopeDeg:0,
    lastLongitudinalAccel:0,
    snowMu:0.084,
    onHud:()=>{},
    active:false,
    airborneWorldY:null,
    domElement:{},
    isometricCameraOrbitYaw:0,
    isometricCameraOrbitPitch:0,
    mouseSteerTarget:0
  });
  const previousDocument=globalThis.document;
  globalThis.document={pointerLockElement:null};
  try{
    controller.setCameraPresentation('isometric');
    assert.equal(controller.isometricMouseSteerAnchorX,1370);
    assert.equal(controller.mouseSteeringNeedsReanchor,false);
    assert.equal(controller.mouseSteerTarget,0);
  }finally{
    if(previousDocument===undefined)delete globalThis.document;
    else globalThis.document=previousDocument;
  }
});

test('first mouse move re-anchors after an unknown starting position or a suspended steering area',()=>{
  const source=readFileSync(new URL('../skier-controller.v121.js',import.meta.url),'utf8');
  assert.ok(source.includes('this.lastMouseClientX=e.clientX;'));
  assert.ok(source.includes('if(this.mouseSteeringNeedsReanchor||!Number.isFinite(this.isometricMouseSteerAnchorX)){'));
  assert.ok(source.includes('this.isometricMouseSteerAnchorX=e.clientX;'));
  assert.ok(source.includes('this.mouseSteeringNeedsReanchor=true;'));
});
