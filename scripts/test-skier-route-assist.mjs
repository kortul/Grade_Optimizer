import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SkierController } from '../skier-controller.v112.js';
import {
  buildRouteAssistPath,
  sampleRouteAssistAtDistance,
  projectRouteAssist,
  computeRouteAssistSteering,
  constrainRouteAssistPosition
} from '../skier-route-assist.v1.js';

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


test('route-assist HUD state is initialized before the controller constructor can invoke onHud',()=>{
  const appSource=readFileSync(new URL('../app.webgpu.v6.js',import.meta.url),'utf8');
  const stateDeclaration=appSource.indexOf("let skierRouteAssistHudStateKey='';");
  const controllerConstruction=appSource.indexOf('const skierController = new SkierController({');
  const onHudCallback=appSource.indexOf('updateSkierRouteAssistHud();',controllerConstruction);
  assert.ok(stateDeclaration>=0,'HUD state declaration must exist');
  assert.ok(controllerConstruction>=0,'skier controller construction must exist');
  assert.ok(stateDeclaration<controllerConstruction,
    'HUD state must be initialized before constructing SkierController because its constructor synchronously emits onHud');
  assert.ok(onHudCallback>controllerConstruction,'controller onHud must continue to refresh route-assist HUD');
});
