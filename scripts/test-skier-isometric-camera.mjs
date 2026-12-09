import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SkierController } from '../skier-controller.v121.js';

function makeIsometricController(tangent={tangentX:0,tangentZ:-1}){
  const controller=Object.create(SkierController.prototype);
  controller.camera=new THREE.PerspectiveCamera(60,1,0.1,2000);
  controller.keys=new Set();
  controller.velocity=new THREE.Vector3();
  controller.position=new THREE.Vector3(10,20,30);
  controller.airborneWorldY=null;
  controller.airborneVelocityY=0;
  controller.airborneHeight=0;
  controller.eyeHeight=2.05;
  controller.headingYaw=0;
  controller.lookYaw=0;
  controller.lookPitch=-0.035;
  controller.airborneCameraPitch=0;
  controller.skiSteerAngle=0;
  controller.stanceCameraBlend=0;
  controller.cameraEuler=new THREE.Euler(0,0,0,'YXZ');
  controller.firstPersonPosition=new THREE.Vector3();
  controller.firstPersonQuaternion=new THREE.Quaternion();
  controller.thirdPersonCameraPosition=new THREE.Vector3();
  controller.thirdPersonCameraQuaternion=new THREE.Quaternion();
  controller.thirdPersonCameraLookTarget=new THREE.Vector3();
  controller.thirdPersonDesiredPosition=new THREE.Vector3();
  controller.thirdPersonLookTarget=new THREE.Vector3();
  controller.thirdPersonCameraInitialized=false;
  controller.isometricCameraHeadingYaw=null;
  controller.cameraGroundSample=null;
  controller.cameraPresentation='isometric';
  controller.isometricCameraOrbitYaw=0;
  controller.isometricCameraOrbitPitch=0;
  controller.isometricCameraOrbitActive=false;
  controller.isometricCameraOrbitPointerId=null;
  controller.isometricMouseSteerAnchorX=null;
  controller.active=true;
  controller.inputEnabled=true;
  controller.touchMode=false;
  controller.viewBlend=1;
  controller.viewBlendTarget=1;
  controller.cameraFovBase=60;
  controller.firstPersonFovScale=1.3125;
  controller.getNearestPiste=()=>tangent;
  controller._groundAt=()=>null;
  return controller;
}

test('desktop isometric camera is 4x farther behind the skier and centers the skier',()=>{
  const controller=makeIsometricController();
  controller.touchMode=false;
  controller._syncCamera(0,5);
  const target=controller.position.clone().add(new THREE.Vector3(0,1.35,0));
  const offset=controller.camera.position.clone().sub(target);
  assert.ok(offset.z>30,'camera must be behind the skier so the downhill view is ahead');
  assert.ok(offset.x>15,'camera must retain a three-quarter lateral angle');
  const expectedDistance=4*Math.hypot(8.5,4.8,5.6);
  assert.ok(Math.abs(offset.length()-expectedDistance)<0.02,'desktop camera offset must be exactly 4x the original distance');
  const projectedSkierCenter=target.clone().project(controller.camera);
  assert.ok(Math.abs(projectedSkierCenter.x)<1e-4,'the skier must be horizontally centered');
  assert.ok(Math.abs(projectedSkierCenter.y)<1e-4,'the skier must be vertically centered');
  const expectedDirection=target.clone().sub(controller.camera.position).normalize();
  const actualDirection=controller.camera.getWorldDirection(new THREE.Vector3());
  assert.ok(actualDirection.dot(expectedDirection)>0.999,'camera must aim at the skier center');
});

test('mobile isometric camera stays 6x farther behind and to the right over the skier's shoulder',()=>{
  const controller=makeIsometricController();
  controller.touchMode=true;
  controller._syncCamera(0,5);
  const target=controller.position.clone().add(new THREE.Vector3(0,1.35,0));
  const offset=controller.camera.position.clone().sub(target);
  assert.ok(offset.z>18,'mobile camera must sit behind the skier and look down the piste');
  assert.ok(offset.x>9,'mobile camera keeps its lateral three-quarter angle at the wider distance');
  const expectedDistance=6*Math.hypot(8.5,4.8,5.6);
  assert.ok(Math.abs(offset.length()-expectedDistance)<0.02,
    'mobile camera offset must be exactly 6x the original distance');
});

test('isometric camera smoothly follows changes in the nearest piste direction',()=>{
  const controller=makeIsometricController({tangentX:0,tangentZ:-1});
  controller._syncCamera(0,5);
  const initialYaw=controller.isometricCameraHeadingYaw;
  controller.getNearestPiste=()=>({tangentX:Math.SQRT1_2,tangentZ:-Math.SQRT1_2});
  controller._syncCamera(0,0.1);
  const yawDelta=Math.atan2(
    Math.sin(controller.isometricCameraHeadingYaw-initialYaw),
    Math.cos(controller.isometricCameraHeadingYaw-initialYaw)
  );
  assert.ok(yawDelta< -0.05,'camera heading should begin turning with the piste');
  assert.ok(yawDelta> -Math.PI/4,'camera heading should ease into a bend instead of snapping');
});

test('mobile Overview touch gestures reset stale OrbitControls pointers after completion or cancellation',()=>{
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.ok(app.includes('controls.disconnect();\n    controls.connect(renderer.domElement);'));
  assert.ok(app.includes("renderer.domElement.addEventListener('pointercancel',trackMobileOverviewPointerEnd,true)"));
  assert.ok(app.includes("renderer.domElement.addEventListener('lostpointercapture',trackMobileOverviewPointerEnd,true)"));
  assert.ok(app.includes("window.addEventListener('touchend',recoverMobileOverviewAfterNativeTouchEnd"));
  assert.ok(app.includes("window.addEventListener('touchcancel',recoverMobileOverviewAfterNativeTouchEnd"));
});

test('mobile skier hides the repeated stick instructions in the top status row',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.ok(app.includes("mobileModeHint.hidden=state.mode==='skier'"));
  assert.ok(html.includes('#mobileControls .mobile-mode-hint[hidden]{display:none!important}'));
  assert.doesNotMatch(app,/skier:'ЛЕВЫЙ СТИК — управление лыжами/);
});

test('drone toolbar button is hidden outside skier mode and shown inside it',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.ok(html.includes('#app:not(.skier-mode) #sceneBar #droneModeButton{display:none!important}'));
  assert.ok(html.includes('#app.skier-mode #sceneBar #droneModeButton{display:flex!important}'));
});


test('mobile toolbar hides service buttons but keeps layer shortcuts for Overview only',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.ok(html.includes('#app.mobile-mode #sceneBar #multiplayerStatus,'));
  assert.ok(html.includes('#app.mobile-mode #sceneBar #clearMyFlags,'));
  assert.ok(html.includes('#app.mobile-mode #sceneBar #hardRefreshAppButton{display:none!important}'));
  assert.ok(html.includes('#app.mobile-mode.skier-mode #sceneLayerSwitcher,'));
  assert.ok(html.includes('#app.mobile-mode.drone-mode #sceneLayerSwitcher{display:none!important}'));
});

test('mobile skier actions provide a working isometric camera toggle',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.match(html,/<button id="mobileSkierIsometricToggle"[^>]*data-mobile-action="isometric"/);
  assert.ok(html.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
  assert.ok(app.includes("if(action==='isometric')skierController.toggleIsometricCamera()"));
  assert.ok(app.includes("if(action==='camera')skierController.cycleCameraPresentation()"));
  assert.ok(app.includes("event?.type==='pointerup'&&action!==undefined&&mobileTouch.enabled"));
  assert.ok(app.includes("window.addEventListener('pointerup',finishMobileActionPointer,true)"));
  assert.ok(app.includes("window.addEventListener('pointercancel',finishMobileActionPointer,true)"));
  assert.ok(app.includes("mobileIsometricToggle.setAttribute('aria-pressed',String(isometricActive))"));
});

test('camera presentation API enables and disables the isometric view',()=>{
  const controller=Object.create(SkierController.prototype);
  let reportedCameraView=null;
  Object.assign(controller,{
    cameraPresentation:'third',viewBlendTarget:1,viewMode:'third-person',
    thirdPersonCameraInitialized:true,lookYaw:0.4,lookPitch:0.1,mouseSteerTarget:0.2,
    velocity:{length:()=>12},slopeDeg:17,active:true,airborneWorldY:null,
    onHud:({cameraView})=>{reportedCameraView=cameraView;}
  });
  assert.equal(controller.setCameraPresentation('isometric'),'isometric');
  assert.equal(controller.cameraPresentation,'isometric');
  assert.equal(controller.viewBlendTarget,1);
  assert.equal(controller.viewMode,'isometric');
  assert.equal(controller.thirdPersonCameraInitialized,false);
  assert.equal(reportedCameraView,'isometric');
  assert.equal(controller.setCameraPresentation('third'),'third');
  assert.equal(controller.cameraPresentation,'third');
  assert.equal(reportedCameraView,'third');
});


test('mobile camera actions reliably cycle all three views and restore the previous view from ISO',()=>{
  const controller=Object.create(SkierController.prototype);
  let reportedCameraView=null;
  Object.assign(controller,{
    cameraPresentation:'first',previousNonIsometricCamera:'first',
    viewBlendTarget:0,viewMode:'first-person',thirdPersonCameraInitialized:false,
    lookYaw:0,lookPitch:-0.035,mouseSteerTarget:0,
    velocity:{length:()=>0},slopeDeg:12,active:true,airborneWorldY:null,
    onHud:({cameraView})=>{reportedCameraView=cameraView;}
  });

  assert.equal(controller.cycleCameraPresentation(),'third');
  assert.equal(controller.cameraPresentation,'third');
  assert.equal(controller.cycleCameraPresentation(),'isometric');
  assert.equal(controller.cameraPresentation,'isometric');
  assert.equal(controller.previousNonIsometricCamera,'third');
  assert.equal(controller.toggleIsometricCamera(),'third');
  assert.equal(controller.cameraPresentation,'third');
  assert.equal(reportedCameraView,'third');

  assert.equal(controller.toggleIsometricCamera(),'isometric');
  assert.equal(controller.cameraPresentation,'isometric');
  assert.equal(controller.toggleIsometricCamera(),'third');
  assert.equal(controller.cameraPresentation,'third');

  assert.equal(controller.cycleCameraPresentation(),'isometric');
  assert.equal(controller.cycleCameraPresentation(),'first');
  assert.equal(controller.cameraPresentation,'first');
  assert.equal(reportedCameraView,'first');
});

test('mobile action buttons finish from window-level pointerup and never depend on pointer capture for taps',()=>{
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.ok(app.includes("window.addEventListener('pointerup',finishMobileActionPointer,true)"));
  assert.ok(app.includes("window.addEventListener('pointercancel',finishMobileActionPointer,true)"));
  assert.ok(app.includes("if(action==='camera')skierController.cycleCameraPresentation()"));
  assert.ok(app.includes("if(action==='isometric')skierController.toggleIsometricCamera()"));
  assert.ok(app.includes("event?.type==='pointerup'&&action!==undefined&&mobileTouch.enabled"));
});

test('left mouse drag rotates the desktop isometric camera around the skier',()=>{
  const controller=makeIsometricController();
  controller.active=true;
  controller.inputEnabled=true;
  controller.touchMode=false;
  assert.equal(controller.beginIsometricCameraOrbit(7),true);
  assert.equal(controller.updateIsometricCameraOrbit(100,50),true);
  assert.ok(Math.abs(controller.isometricCameraOrbitYaw+0.75)<1e-8);
  assert.ok(Math.abs(controller.isometricCameraOrbitPitch-0.225)<1e-8);
  assert.equal(controller.endIsometricCameraOrbit(7,780),true);
  assert.equal(controller.isometricCameraOrbitActive,false);
  assert.equal(controller.isometricCameraOrbitPointerId,null);
  assert.equal(controller.isometricMouseSteerAnchorX,780);
  assert.equal(controller.updateIsometricCameraOrbit(20,20),false);
});

test('isometric orbit changes the camera angle while keeping the skier as the look target and preserving distance',()=>{
  const controller=makeIsometricController();
  controller.active=true;
  controller.inputEnabled=true;
  controller.touchMode=false;
  controller._syncCamera(0,5);
  const initialPosition=controller.camera.position.clone();
  const target=controller.position.clone().add(new THREE.Vector3(0,1.35,0));
  const initialDistance=initialPosition.distanceTo(target);
  controller.isometricCameraOrbitYaw=0.75;
  controller.isometricCameraOrbitPitch=0.22;
  controller.thirdPersonCameraInitialized=false;
  controller._syncCamera(0,5);
  const offset=controller.camera.position.clone().sub(target);
  assert.ok(controller.camera.position.distanceTo(initialPosition)>5);
  assert.ok(Math.abs(offset.length()-initialDistance)<0.02);
  const expectedDirection=target.clone().sub(controller.camera.position).normalize();
  assert.ok(controller.camera.getWorldDirection(new THREE.Vector3()).dot(expectedDirection)>0.999);
});

test('isometric mouse control is more sensitive and orbit uses pointer capture without enabling pointer lock',()=>{
  const controller=readFileSync(new URL('../skier-controller.v121.js',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.ok(controller.includes('ISOMETRIC_MOUSE_STEERING_SENSITIVITY=2.0'));
  assert.ok(controller.includes('this.isometricMouseSteerAnchorX'));
  assert.ok(controller.includes("this.domElement.addEventListener('pointerdown',this._onPointerDown)"));
  assert.ok(controller.includes("window.addEventListener('pointermove',this._onPointerMove,true)"));
  assert.ok(controller.includes("window.addEventListener('pointerup',this._onPointerUp,true)"));
  assert.ok(controller.includes("window.removeEventListener('pointermove',this._onPointerMove,true)"));
  assert.ok(controller.includes('this._onPointerMove=(e)=>'));
  assert.ok(controller.includes('this.domElement.setPointerCapture?.(e.pointerId)'));
  assert.ok(controller.includes("this.cameraPresentation!=='isometric' && !this.isMouseRoutePresentationActive()"));
  assert.ok(app.includes('ЛКМ + движение — вращение камеры'));
});

test('motion blur is forced off while the skier camera is isometric',()=>{
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.ok(app.includes("skierController.cameraPresentation!=='isometric'"));
  assert.ok(app.includes('cameraOptics.setMotionBlurSpeed('));
});


test('mobile isometric camera stick orbit changes camera direction while preserving its distance',()=>{
  const controller=makeIsometricController();
  controller.touchMode=true;
  controller._syncCamera(0,5);
  const target=controller.position.clone().add(new THREE.Vector3(0,1.35,0));
  const initialPosition=controller.camera.position.clone();
  const initialDistance=initialPosition.distanceTo(target);
  controller.isometricCameraOrbitYaw=0.72;
  controller.isometricCameraOrbitPitch=0.24;
  controller._syncCamera(0,5);
  assert.ok(controller.camera.position.distanceTo(initialPosition)>5,'mobile camera stick orbit must move the camera');
  assert.ok(Math.abs(controller.camera.position.distanceTo(target)-initialDistance)<0.02,'camera orbit must preserve the 6x follow distance');
  const expectedDirection=target.clone().sub(controller.camera.position).normalize();
  assert.ok(controller.camera.getWorldDirection(new THREE.Vector3()).dot(expectedDirection)>0.999);
});

test('isometric mobile steering uses the movement stick while desktop retains mouse-route steering',()=>{
  const controller=Object.create(SkierController.prototype);
  controller.mouseSteeringEnabled=true;
  controller.cameraPresentation='isometric';
  controller.touchMode=true;
  assert.equal(controller.isMouseRoutePresentationActive(),false,'mobile joystick key input must not be blocked by mouse steering');
  controller.touchMode=false;
  assert.equal(controller.isMouseRoutePresentationActive(),true,'desktop isometric mode must retain mouse steering');
});

test('mobile right stick is routed to isometric orbit instead of unused first-person look values',()=>{
  const app=readFileSync(new URL('../app.webgpu.v8.js',import.meta.url),'utf8');
  assert.ok(app.includes("if(skierController.cameraPresentation==='isometric'){") );
  assert.ok(app.includes('skierController.isometricCameraOrbitYaw-=mobileTouch.lookX*0.8*dt;'));
  assert.ok(app.includes('skierController.isometricCameraOrbitPitch+mobileTouch.lookY*0.6*dt'));
});
