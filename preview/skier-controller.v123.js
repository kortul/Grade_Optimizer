import * as THREE from 'three';
import {
  MIN_TERRAIN_NORMAL_Y,
  selectGroundContactCandidate,
  blendGroundNormal,
  evaluateCustomSpawnRunout,
  isCustomSpawnSlopeAllowed,
  resolvePhysicsContactNormal
} from './skier-terrain-contact.v4.js';
import { resolveSkierViewFov } from './skier-view-presentation.v1.js';
import { buildRouteAssistPath, projectRouteAssist, computeRouteAssistSteering, constrainRouteAssistPosition } from './skier-route-assist.v1.js';
import { computePisteNetworkSteering, constrainToNearestPiste } from './skier-route-assist.v2.js?v=3';

/**
 * Terrain-following alpine skier point-mass model.
 *
 * Forces:
 *  - gravity projected onto the local terrain tangent plane
 *  - ski/snow kinetic friction: mu * normal load
 *  - quadratic aerodynamic drag: 0.5 * rho * CdA * v_rel^2 / mass
 *  - static-friction hold at very low speeds
 *  - steering rotates the velocity around the terrain normal (no energy gain);
 *    turn rate is limited by available edge-force / normal load.
 *
 * It is a useful engineering approximation, not a validated full-body ski
 * biomechanics model. Ski flex, edge penetration, snow cutting and balance
 * control are represented by simplified effective parameters.
 */
export class SkierController {
  constructor({ camera, domElement, scene, onHud = () => {}, onPointerLock = () => {}, onLiftInteract = () => {}, getNearestPiste = () => null }) {
    this.camera = camera;
    this.domElement = domElement;
    this.scene = scene || null;
    this.onHud = onHud;
    this.onPointerLock = onPointerLock;
    this.onLiftInteract = typeof onLiftInteract === 'function' ? onLiftInteract : () => {};
    this.getNearestPiste = typeof getNearestPiste === 'function' ? getNearestPiste : () => null;

    this.terrain = null;
    this.active = false;
    this.inputEnabled = true;
    this.liftRide = null;
    this.staticObstacleBoxes = [];
    this.obstacleCollisionRadius = 0.6;
    this.obstacleCollisionHeight = 1.8;
    this.touchMode = false;
    this.keys = new Set();
    this.raycaster = new THREE.Raycaster();
    this.down = new THREE.Vector3(0, -1, 0);
    this.normalMatrix = new THREE.Matrix3();
    this.gravity = new THREE.Vector3(0, -9.81, 0);
    this.windVelocity = new THREE.Vector3(0, 0, 0);

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.bounds = new THREE.Box3();
    this.terrainLookup = null;
    this.nextGroundSample = null;
    this.cameraGroundSample = null;
    this.terrainBuildToken = 0;
    this.terrainPerformance = {
      queryCount:0,lookupHits:0,lookupMisses:0,
      raycastFallbacks:0,raycastHits:0,raycastMisses:0,
      totalQueryMs:0,maxQueryMs:0,buildMs:0,
      triangleCount:0,meshCount:0,occupiedCells:0,
      cellReferences:0,maxBucketSize:0,averageTrianglesPerCell:0,
      rejectedSteepTriangles:0,rejectedHiddenMeshes:0
    };
    this.lastStartError = null;
    this.lastStartDiagnostics = null;
    this.lastSpawnInfo = null;
    this.lastGroundNormal = new THREE.Vector3(0, 1, 0);
    this.lastInput=null;this.lastPushAt=0;this.lastJumpAt=0;this.lastUpdateAt=0;this.lastGroundContact=false;

    // Reference skier / environment parameters.
    this.massKg = 75;
    this.airDensity = 1.0;        // kg/m^3; proxy for an alpine-altitude atmosphere
    this.cdaUpright = 0.53;       // m^2, effective drag area
    this.cdaTuck = 0.34;          // m^2, reduced frontal area in a tuck
    this.snowMu = 0.084;          // default groomed snow resistance
    this.staticMu = 0.092;
    this.brakeMu = 0.16;          // additional effective snow-machining resistance
    this.turnScrubMu = 0.008;     // small extra loss while edging / turning
    this.maxEdgeG = 1.25;
    this.maxTurnRate = 0.88;
    this.maxSafeSpeed = 60;
    this.pushImpulseNs = 90; // N·s; 1.2 m/s at 75 kg for a clearly visible pole push
    this.pushInterval = 0.42;
    this.pushCooldown = 0;
    this.skiSteerAngle = 0;
    this.skiSlots = [];
    this.customSkiSource = null;
    this.airborneHeight = 0;
    // Visual-only clearance above the collision surface; physics keeps using this.position.
    this.visualHeightOffset = 0.10;
    this.airborneVelocityY = 0;
    this.airborneWorldY = null;
    this.manualJumpImpulseNs = 255; // N·s; 3.4 m/s take-off at 75 kg
    this.bumpJumpImpulseNs = 202.5; // N·s; 2.7 m/s at 75 kg
    this.jumpCooldown = 0;
    this.normalForceN = this.massKg * 9.81;
    this.lateralForceN = 0;
    this.totalSkiLoadN = this.normalForceN;
    this.outsideSkiLoadN = this.totalSkiLoadN * 0.5;
    this.insideSkiLoadN = this.totalSkiLoadN * 0.5;
    this.outsideLoadShare = 0.5;
    this.lateralAcceleration = 0;
    this.jumpTakeoffPulse = 0;
    this.landingPulse = 0;

    this.eyeHeight = 2.05; // calibrated eye point above the ski plane, in metres
    this.headingYaw = 0;
    this.lookYaw = 0;
    this.lookPitch = -0.035;
    this.airborneCameraPitch = 0;
    this.slopeDeg = 0;
    this.lastLongitudinalAccel = 0;

    this.viewMode = 'first-person';
    this.cameraFovBase = null;
    this.firstPersonFovScale = 1.3125;
    this.viewBlend = 0;
    this.viewBlendTarget = 0;
    this.thirdPersonCameraInitialized = false;
    this.thirdPersonCameraPosition = new THREE.Vector3();
    this.thirdPersonCameraQuaternion = new THREE.Quaternion();
    this.thirdPersonDesiredPosition = new THREE.Vector3();
    this.thirdPersonDesiredQuaternion = new THREE.Quaternion();
    this.thirdPersonLookTarget = new THREE.Vector3();
    this.thirdPersonCameraLookTarget = new THREE.Vector3();
    this.isometricCameraHeadingYaw = null;
    this.stanceCameraBlend = 0;
    this.avatarLegs = [];
    this.avatarArms = [];
    this.avatarAnimationTime = 0;
    this.avatarPushPulse = 0;
    this.autoSpeedAssistPending = false;
    this.autoSpeedAssistCooldown = 0;
    this.avatarTorsoBaseY = 0.87;
    this.avatarPose = Object.create(null);
    this.firstPersonPosition = new THREE.Vector3();
    this.firstPersonQuaternion = new THREE.Quaternion();
    this.cameraEuler = new THREE.Euler(0,0,0,'YXZ');
    this.cameraPresentation='first';
    this.previousNonIsometricCamera='first';
    this.mouseSteeringEnabled=false;
    this.mouseSteeringPaused=false;
    this.mouseSteerTarget=0;
    this.lastMouseSteeringActivityAt=0;
    this.isometricCameraOrbitYaw=0;
    this.isometricCameraOrbitPitch=0;
    this.isometricCameraOrbitPointerId=null;
    this.isometricCameraOrbitActive=false;
    this.isometricCameraOrbitLastX=null;
    this.isometricCameraOrbitLastY=null;
    this.lastMouseClientX=null;
    this.isometricMouseSteerAnchorX=null;
    this.mouseSteeringNeedsReanchor=true;
    this.routeAssist=null;
    this.routeAssistSide=new THREE.Vector3();


    this.skiRig = this._createSkiRig();
    this.skierAvatar = this._createSkierAvatar();
    for (const root of [this.skiRig, this.skierAvatar]) {
      root?.traverse(object => {
        if (object.isMesh) object.castShadow = false;
      });
    }
    if (this.scene && this.skiRig) this.scene.add(this.skiRig);
    if (this.scene && this.skierAvatar) this.scene.add(this.skierAvatar);

    this._onKeyDown = (e) => {
      if (!this.active) return;
      const target=e.target;
      if(target?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName||''))return;
      const key=this._readKey(e);
      this.lastInput={code:e.code||'',key,at:performance.now()};
      if (e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat && this.inputEnabled) this.onLiftInteract();
        return;
      }
      if (this.liftRide) return;
      if(e.code==='KeyF'){
        e.preventDefault();e.stopPropagation();
        if(!e.repeat&&this.inputEnabled){
          this.setCameraPresentation('first');
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat && this.inputEnabled) this._tryManualJump();
        return;
      }
      if (!this.inputEnabled) return;
      if(e.code==='KeyC'){
        e.preventDefault();e.stopPropagation();
        if(!e.repeat&&this.inputEnabled)this.setCameraPresentation('third');
        return;
      }
      if(e.code==='KeyZ'){
        e.preventDefault();e.stopPropagation();
        if(!e.repeat&&this.inputEnabled)this.setCameraPresentation('isometric');
        return;
      }
      if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','shift'].includes(key)) {
        e.preventDefault();e.stopPropagation();
        if(!this.isMouseRoutePresentationActive())this.keys.add(key);
      }
    };
    this._onKeyUp = (e) => this.keys.delete(this._readKey(e));
    this._onBlur = () => {
      this.keys.clear();
      this.endIsometricCameraOrbit(this.isometricCameraOrbitPointerId);
    };
    this._onPointerDown=(e)=>{
      if(e.button!==0||!this.beginIsometricCameraOrbit(e.pointerId,e.clientX,e.clientY))return;
      e.preventDefault();e.stopPropagation();
      try{this.domElement.setPointerCapture?.(e.pointerId);}catch(error){}
    };
    this._onPointerMove=(e)=>{
      if(!this.isometricCameraOrbitActive||e.pointerId!==this.isometricCameraOrbitPointerId)return;
      const x=Number(e.clientX),y=Number(e.clientY);
      const deltaX=Number.isFinite(this.isometricCameraOrbitLastX)&&Number.isFinite(x)
        ?x-this.isometricCameraOrbitLastX:(Number(e.movementX)||0);
      const deltaY=Number.isFinite(this.isometricCameraOrbitLastY)&&Number.isFinite(y)
        ?y-this.isometricCameraOrbitLastY:(Number(e.movementY)||0);
      if(Number.isFinite(x))this.isometricCameraOrbitLastX=x;
      if(Number.isFinite(y))this.isometricCameraOrbitLastY=y;
      this.updateIsometricCameraOrbit(deltaX,deltaY);
      e.preventDefault?.();
    };
    this._onPointerUp=(e)=>{
      if(!this.endIsometricCameraOrbit(e.pointerId,e.clientX))return;
      try{
        if(this.domElement.hasPointerCapture?.(e.pointerId))this.domElement.releasePointerCapture(e.pointerId);
      }catch(error){}
    };
    this._onPointerCancel=(e)=>{
      if(!this.endIsometricCameraOrbit(e.pointerId,e.clientX))return;
      try{
        if(this.domElement.hasPointerCapture?.(e.pointerId))this.domElement.releasePointerCapture(e.pointerId);
      }catch(error){}
    };
    this._onLostPointerCapture=(e)=>this.endIsometricCameraOrbit(e.pointerId,e.clientX);
    this._onMouseMove = (e) => {
      // Remember the visible cursor position, but ignore synthetic coordinates while pointer-locked.
      if(document.pointerLockElement!==this.domElement&&Number.isFinite(e.clientX)){
        this.lastMouseClientX=e.clientX;
      }
      if (!this.active || !this.inputEnabled) return;
      if(this.isometricCameraOrbitActive){
        this.lastMouseSteeringActivityAt=performance.now();
        this.mouseSteerTarget=0;
        return;
      }
      if(this.isMouseRoutePresentationActive()&&document.pointerLockElement!==this.domElement){
        const rect=this.domElement.getBoundingClientRect();
        const overHud=!!e.target?.closest?.(
          '#skierHud,#skierRouteAssistPanel,#sceneBar,#fpsHud,#homeBtn,#measureBtn,#screenshotBtn,#sceneLayerSwitcher,#modeSwitchFeedback'
        );
        const outsideCanvas=!rect.width||!rect.height||
          e.clientX<rect.left||e.clientX>rect.right||
          e.clientY<rect.top||e.clientY>rect.bottom;
        if(this.mouseSteeringPaused||overHud||outsideCanvas){
          this.mouseSteerTarget=0;
          this.mouseSteeringNeedsReanchor=true;
          return;
        }
        // The first valid move after entering the mode (or returning from a HUD/outside area)
        // establishes a neutral cursor baseline; it must never steer from the cursor's old screen position.
        if(this.mouseSteeringNeedsReanchor||!Number.isFinite(this.isometricMouseSteerAnchorX)){
          this.isometricMouseSteerAnchorX=e.clientX;
          this.mouseSteeringNeedsReanchor=false;
          this.mouseSteerTarget=0;
          this.lastMouseSteeringActivityAt=performance.now();
          return;
        }
        // A real mouse-move event on the slope restarts the 3-second idle grace.
        this.lastMouseSteeringActivityAt=performance.now();
        const steeringOriginX=Number.isFinite(this.isometricMouseSteerAnchorX)
          ?this.isometricMouseSteerAnchorX
          :rect.left+rect.width*0.5;
        const ISOMETRIC_MOUSE_STEERING_SENSITIVITY=2.0;
        const normalizedX=THREE.MathUtils.clamp(
          ((e.clientX-steeringOriginX)/(rect.width*0.5))*ISOMETRIC_MOUSE_STEERING_SENSITIVITY,
          -1,1
        );
        const magnitude=Math.abs(normalizedX),deadZone=0.07;
        this.mouseSteerTarget=magnitude<=deadZone?0:
          Math.sign(normalizedX)*THREE.MathUtils.clamp((magnitude-deadZone)/(1-deadZone),0,1);
        return;
      }
      if(document.pointerLockElement!==this.domElement)return;
      this.lookYaw=THREE.MathUtils.clamp(this.lookYaw-e.movementX*0.0018,-1.5,1.5);
      this.lookPitch=THREE.MathUtils.clamp(this.lookPitch-e.movementY*0.0015,-0.58,0.45);
    };
    this._onMouseLeave=()=>{
      if(this.mouseSteeringEnabled){
        this.mouseSteerTarget=0;
        this.mouseSteeringNeedsReanchor=true;
      }
    };
    this._onPointerLock = () => {
      const locked=document.pointerLockElement===this.domElement;
      if(!locked)this.keys.clear();
      this.onPointerLock(locked);
    };
    this._onCanvasClick = () => {
      if (this.active && !this.touchMode && this.cameraPresentation!=='isometric' && !this.isMouseRoutePresentationActive() && document.pointerLockElement !== this.domElement) {
        const result = this.domElement.requestPointerLock?.();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false, capture: true });
    window.addEventListener('keyup', this._onKeyUp, true);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('pointerlockchange', this._onPointerLock);
    this.domElement.addEventListener('pointerdown',this._onPointerDown);
    window.addEventListener('pointermove',this._onPointerMove,true);
    window.addEventListener('pointerup',this._onPointerUp,true);
    window.addEventListener('pointercancel',this._onPointerCancel,true);
    this.domElement.addEventListener('lostpointercapture',this._onLostPointerCapture);
    this.domElement.addEventListener('click', this._onCanvasClick);
    this.domElement.addEventListener('mouseleave',this._onMouseLeave);
  }


  _makeAvatarCapsule(parent, start, end, radius, material, radialSegments=9) {
    const direction = new THREE.Vector3().subVectors(end,start);
    const totalLength = direction.length();
    const geometry = new THREE.CapsuleGeometry(
      radius,
      Math.max(0.025,totalLength-radius*2),
      4,
      radialSegments
    );
    const mesh = new THREE.Mesh(geometry,material);
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  _createSkierAvatar() {
    const avatar = new THREE.Group();
    avatar.name = 'Third_Person_Skier_Avatar';
    avatar.visible = false;
    avatar.frustumCulled = false;
    this.avatarFadeMaterials = [];

    // All character parts share a small set of materials. The rig fades as a
    // single character when switching between first- and third-person views.
    // Make the skier read clearly against the deliberately low-saturation
    // snow, forest and resort environment. Work in perceptual sRGB HSL so the
    // original lightness is preserved; only character material colors change.
    const AVATAR_SATURATION_MULTIPLIER=1.28;
    const AVATAR_SATURATION_CEILING=0.96;
    const saturateAvatarColor=value=>{
      // Three.Color stores working-space linear RGB internally. getHSL and
      // setHSL perform the requested sRGB conversion themselves, so do not
      // pre/post-convert the color a second time.
      const color=new THREE.Color(value);
      const hsl={h:0,s:0,l:0};
      color.getHSL(hsl,THREE.SRGBColorSpace);
      if(hsl.s>0.08){
        color.setHSL(
          hsl.h,
          Math.min(AVATAR_SATURATION_CEILING,hsl.s*AVATAR_SATURATION_MULTIPLIER),
          hsl.l,
          THREE.SRGBColorSpace
        );
      }
      return color;
    };
    const material = (color,roughness=0.72,metalness=0.02) => {
      const result = new THREE.MeshStandardMaterial({
        color:saturateAvatarColor(color),roughness,metalness,
        transparent:true,opacity:0,depthWrite:false
      });
      this.avatarFadeMaterials.push(result);
      return result;
    };
    const jacket = material(0x12647b,0.82);
    const jacketDark = material(0x0a4056,0.88);
    const jacketTrim = material(0xe2edf0,0.58);
    const orange = material(0xf08a36,0.62);
    const pants = material(0x202b38,0.9);
    const kneeFabric = material(0x344351,0.82);
    const boots = material(0x151c25,0.5,0.12);
    const bootAccent = material(0xd45b35,0.5,0.08);
    const helmet = material(0xf0f3f1,0.32,0.08);
    const helmetDark = material(0x26313b,0.42,0.16);
    const visor = material(0x27788b,0.18,0.42);
    const face = material(0x9a7664,0.92);
    const gloves = material(0x171f27,0.62,0.08);
    const poleMetal = material(0x8799a6,0.28,0.72);
    const poleGrip = material(0x202b34,0.66,0.12);
    const poleBasket = material(0xe87532,0.58,0.04);
    const metal = material(0x9cabb4,0.26,0.76);

    const sphere = (parent,radius,position,mat,scale=new THREE.Vector3(1,1,1),segments=18) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius,segments,Math.max(10,Math.floor(segments*0.72))),
        mat
      );
      mesh.position.copy(position);
      mesh.scale.copy(scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const box = (parent,size,position,mat,name='') => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x,size.y,size.z),mat);
      mesh.position.copy(position);
      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const cylinder = (parent,radiusTop,radiusBottom,height,position,mat,radialSegments=12) => {
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radiusTop,radiusBottom,height,radialSegments),
        mat
      );
      mesh.position.copy(position);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Lower body: separate hip and knee pivots let the skier absorb terrain
    // changes and move into a genuine flexed racing stance.
    this.avatarPelvis = new THREE.Group();
    this.avatarPelvis.name = 'Skier_Pelvis_Pivot';
    this.avatarPelvis.position.y = 0.78;
    this.avatarPelvisBaseY = 0.78;
    avatar.add(this.avatarPelvis);
    sphere(this.avatarPelvis,0.205,new THREE.Vector3(0,0.01,0.015),pants,new THREE.Vector3(1.12,0.84,0.88),18);
    this.avatarLegs = [];
    for (const side of [-1,1]) {
      const leg = new THREE.Group();
      leg.name = side<0?'Skier_Leg_Left':'Skier_Leg_Right';
      leg.position.set(side*0.13,0,0.012);
      this.avatarPelvis.add(leg);

      const kneePoint = new THREE.Vector3(side*0.025,-0.285,-0.035);
      this._makeAvatarCapsule(leg,new THREE.Vector3(0,0,0),kneePoint,0.108,pants,12);
      sphere(leg,0.102,kneePoint,kneeFabric,new THREE.Vector3(0.98,0.92,0.9),14);

      const lowerLeg = new THREE.Group();
      lowerLeg.name = side<0?'Skier_Knee_Left':'Skier_Knee_Right';
      lowerLeg.position.copy(kneePoint);
      leg.add(lowerLeg);
      const ankle = new THREE.Vector3(side*0.012,-0.35,0.065);
      this._makeAvatarCapsule(lowerLeg,new THREE.Vector3(0,0,0),ankle,0.079,pants,11);
      sphere(lowerLeg,0.064,ankle,pants,new THREE.Vector3(1,1,1),12);

      // Realistic ski boot silhouette: high cuff, reinforced toe and visible
      // buckles rather than a single featureless block.
      box(lowerLeg,new THREE.Vector3(0.178,0.155,0.31),new THREE.Vector3(side*0.012,-0.36,-0.042),boots,'Ski_Boot');
      box(lowerLeg,new THREE.Vector3(0.182,0.035,0.325),new THREE.Vector3(side*0.012,-0.444,-0.042),helmetDark,'Boot_Sole');
      box(lowerLeg,new THREE.Vector3(0.155,0.09,0.085),new THREE.Vector3(side*0.012,-0.292,-0.125),bootAccent,'Boot_Toe');
      for (let buckle=0;buckle<3;buckle++) {
        const y=-0.285-buckle*0.047;
        box(lowerLeg,new THREE.Vector3(0.018,0.018,0.082),new THREE.Vector3(side*0.105,y,-0.035),metal,'Boot_Buckle');
      }
      box(lowerLeg,new THREE.Vector3(0.012,0.105,0.02),new THREE.Vector3(side*0.105,-0.335,-0.045),bootAccent,'Boot_Accent');
      box(lowerLeg,new THREE.Vector3(0.19,0.032,0.21),new THREE.Vector3(side*0.012,-0.255,0.025),jacketDark,'Boot_Cuff');
      box(lowerLeg,new THREE.Vector3(0.185,0.018,0.24),new THREE.Vector3(side*0.012,-0.458,-0.042),metal,'Boot_Welt');
      box(lowerLeg,new THREE.Vector3(0.185,0.028,0.22),new THREE.Vector3(side*0.012,-0.31,0.075),jacketTrim,'Boot_Gaiter_Seam');
      // Layered kneepad and stitched seams stay attached to the moving lower leg.
      sphere(lowerLeg,0.073,new THREE.Vector3(0,0.018,-0.073),kneeFabric,new THREE.Vector3(1.22,0.94,0.48),16);
      box(lowerLeg,new THREE.Vector3(0.112,0.018,0.018),new THREE.Vector3(0,0.074,-0.092),jacketDark,'Kneepad_Upper_Strap');
      box(lowerLeg,new THREE.Vector3(0.104,0.014,0.016),new THREE.Vector3(0,-0.045,-0.091),metal,'Kneepad_Lower_Stitch');
      box(lowerLeg,new THREE.Vector3(0.024,0.20,0.012),new THREE.Vector3(side*0.061,-0.17,-0.075),bootAccent,'Shin_Reflective_Piping');
      box(leg,new THREE.Vector3(0.14,0.085,0.025),new THREE.Vector3(0,-0.18,-0.092),kneeFabric,'Knee_Reinforcement');
      box(leg,new THREE.Vector3(0.018,0.27,0.018),new THREE.Vector3(side*0.085,-0.31,0.004),jacketDark,'Trouser_Seam');
      this.avatarLegs.push({hip:leg,knee:lowerLeg,side});
    }

    // Core and jacket. Overlapping tailored volumes give the torso a shoulder,
    // chest and waist profile instead of one long primitive capsule.
    this.avatarTorso = new THREE.Group();
    this.avatarTorso.position.y = 0.87;
    this.avatarTorsoBaseY = 0.87;
    this.avatarTorso.name = 'Skier_Upper_Body';
    avatar.add(this.avatarTorso);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.218,0.49,7,16),jacket);
    torso.position.set(0,0.29,0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.avatarTorso.add(torso);
    sphere(this.avatarTorso,0.205,new THREE.Vector3(0,0.12,0.006),jacketDark,new THREE.Vector3(1.08,0.56,0.88),16);
    sphere(this.avatarTorso,0.225,new THREE.Vector3(0,0.47,0),jacket,new THREE.Vector3(1.18,0.62,0.88),18);

    // Collar, hood and neck form a clean transition into the helmet.
    cylinder(this.avatarTorso,0.115,0.13,0.16,new THREE.Vector3(0,0.59,0.012),jacketDark,18);
    sphere(this.avatarTorso,0.12,new THREE.Vector3(0,0.69,-0.006),face,new THREE.Vector3(0.92,1.08,0.84),16);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145,0.038,9,24),jacketTrim);
    collar.rotation.x=Math.PI/2;
    collar.position.set(0,0.585,0.005);
    collar.castShadow=true;
    this.avatarTorso.add(collar);

    // Jacket paneling, front zip, chest pockets, reflective piping and cuffs.
    box(this.avatarTorso,new THREE.Vector3(0.014,0.43,0.014),new THREE.Vector3(0,0.31,-0.218),jacketDark,'Jacket_Front_Zip');
    box(this.avatarTorso,new THREE.Vector3(0.025,0.30,0.012),new THREE.Vector3(0.018,0.32,-0.228),metal,'Zip_Pull');
    for (const side of [-1,1]) {
      box(this.avatarTorso,new THREE.Vector3(0.094,0.13,0.018),new THREE.Vector3(side*0.116,0.24,-0.207),jacketDark,'Jacket_Pocket');
      box(this.avatarTorso,new THREE.Vector3(0.074,0.012,0.012),new THREE.Vector3(side*0.116,0.295,-0.219),orange,'Pocket_Trim');
      box(this.avatarTorso,new THREE.Vector3(0.018,0.29,0.012),new THREE.Vector3(side*0.195,0.36,-0.12),jacketTrim,'Reflective_Seam');
      box(this.avatarTorso,new THREE.Vector3(0.10,0.025,0.012),new THREE.Vector3(side*0.11,0.49,-0.18),orange,'Shoulder_Piping');
    }
    box(this.avatarTorso,new THREE.Vector3(0.39,0.035,0.03),new THREE.Vector3(0,0.065,-0.012),jacketDark,'Jacket_Hem');
    box(this.avatarTorso,new THREE.Vector3(0.38,0.025,0.018),new THREE.Vector3(0,0.075,-0.185),jacketTrim,'Waist_Reflector');
    box(this.avatarTorso,new THREE.Vector3(0.045,0.12,0.018),new THREE.Vector3(0,0.40,-0.232),orange,'Chest_Brand_Tab');
    for(const side of [-1,1]){
      box(this.avatarTorso,new THREE.Vector3(0.07,0.018,0.012),new THREE.Vector3(side*0.12,0.17,-0.218),metal,'Pocket_Zip');
      box(this.avatarTorso,new THREE.Vector3(0.018,0.18,0.025),new THREE.Vector3(side*0.208,0.34,-0.085),jacketDark,'Sleeve_Seam');
    }

    // Helmet shell is a domed open-bottom cap, with a raised crown, vents,
    // goggle strap and a curved, reflective lens.
    const helmetShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.168,24,16,0,Math.PI*2,0,Math.PI*0.64),
      helmet
    );
    helmetShell.name='Helmet_Shell';
    helmetShell.position.set(0,0.845,0.004);
    helmetShell.scale.set(1.04,1.02,1.08);
    helmetShell.castShadow=true;
    helmetShell.receiveShadow=true;
    this.avatarTorso.add(helmetShell);
    box(this.avatarTorso,new THREE.Vector3(0.225,0.026,0.19),new THREE.Vector3(0,0.79,0.018),helmetDark,'Helmet_Edge');
    box(this.avatarTorso,new THREE.Vector3(0.095,0.026,0.10),new THREE.Vector3(0,0.99,0.01),helmet,'Helmet_Crown_Ridge');
    for (const side of [-1,1]) {
      box(this.avatarTorso,new THREE.Vector3(0.058,0.012,0.025),new THREE.Vector3(side*0.058,0.955,-0.018),helmetDark,'Helmet_Vent');
    }
    const goggleFrame = box(
      this.avatarTorso,new THREE.Vector3(0.285,0.078,0.052),
      new THREE.Vector3(0,0.775,-0.137),helmetDark,'Goggle_Frame'
    );
    goggleFrame.scale.set(1,1,0.82);
    const goggleLens = sphere(
      this.avatarTorso,0.112,new THREE.Vector3(0,0.78,-0.166),
      visor,new THREE.Vector3(1.18,0.40,0.23),24
    );
    goggleLens.name='Goggle_Lens';
    for (const side of [-1,1]) {
      box(this.avatarTorso,new THREE.Vector3(0.075,0.028,0.025),new THREE.Vector3(side*0.17,0.775,-0.095),helmetDark,'Goggle_Strap');
      box(this.avatarTorso,new THREE.Vector3(0.018,0.105,0.018),new THREE.Vector3(side*0.095,0.685,-0.105),helmetDark,'Helmet_Chin_Strap');
    }
    sphere(this.avatarTorso,0.019,new THREE.Vector3(0,0.71,-0.105),face,new THREE.Vector3(0.8,1,0.7),10);

    // Compact back protector / pack with shoulder and waist straps.
    const backpack = box(avatar,new THREE.Vector3(0.30,0.39,0.145),new THREE.Vector3(0,1.19,0.205),pants,'Back_Protector');
    backpack.castShadow=true;
    box(avatar,new THREE.Vector3(0.25,0.055,0.03),new THREE.Vector3(0,1.02,0.285),jacketTrim,'Pack_Lower_Stripe');
    for (const side of [-1,1]) {
      box(this.avatarTorso,new THREE.Vector3(0.035,0.55,0.035),new THREE.Vector3(side*0.15,0.29,0.17),jacketDark,'Pack_Shoulder_Strap');
      box(this.avatarTorso,new THREE.Vector3(0.09,0.035,0.035),new THREE.Vector3(side*0.13,0.06,0.12),orange,'Waist_Buckle');
    }

    // Individually articulated arms. Pole rigs are children of the hands, so
    // they follow the shoulder and elbow rather than floating beside the body.
    this.avatarArms = [];
    for (const side of [-1,1]) {
      const armRoot = new THREE.Group();
      armRoot.name=side<0?'Skier_Arm_Left':'Skier_Arm_Right';
      armRoot.position.set(side*0.222,0.475,0.005);
      this.avatarTorso.add(armRoot);

      const elbowPoint = new THREE.Vector3(side*0.105,-0.205,-0.008);
      this._makeAvatarCapsule(armRoot,new THREE.Vector3(0,0,0),elbowPoint,0.085,jacket,11);
      sphere(armRoot,0.078,elbowPoint,jacket,new THREE.Vector3(1,0.96,0.98),12);

      const elbowPivot = new THREE.Group();
      elbowPivot.name=side<0?'Skier_Elbow_Left':'Skier_Elbow_Right';
      elbowPivot.position.copy(elbowPoint);
      armRoot.add(elbowPivot);
      const handPoint = new THREE.Vector3(side*0.055,-0.16,-0.17);
      this._makeAvatarCapsule(elbowPivot,new THREE.Vector3(0,0,0),handPoint,0.065,jacketTrim,10);
      sphere(elbowPivot,0.067,handPoint,gloves,new THREE.Vector3(1.08,0.9,1.0),12);
      box(elbowPivot,new THREE.Vector3(0.13,0.055,0.09),handPoint.clone().add(new THREE.Vector3(0,-0.015,0.015)),jacketDark,'Glove_Cuff');
      this._makeAvatarCapsule(
        elbowPivot,
        handPoint.clone().add(new THREE.Vector3(0,0.012,-0.005)),
        handPoint.clone().add(new THREE.Vector3(side*0.055,-0.018,-0.025)),
        0.027,gloves,8
      );

      const poleRoot = new THREE.Group();
      poleRoot.name=side<0?'Ski_Pole_Left':'Ski_Pole_Right';
      poleRoot.position.copy(handPoint);
      elbowPivot.add(poleRoot);
      const poleTip = new THREE.Vector3(side*0.12,-0.98,0.62);
      this._makeAvatarCapsule(poleRoot,new THREE.Vector3(0,0,0),poleTip,0.009,poleMetal,7);
      cylinder(poleRoot,0.013,0.012,0.12,new THREE.Vector3(0,-0.045,0),poleGrip,10);
      cylinder(poleRoot,0.018,0.016,0.025,new THREE.Vector3(0,-0.115,0),metal,10);
      cylinder(poleRoot,0.052,0.052,0.014,new THREE.Vector3(poleTip.x,poleTip.y+0.12,poleTip.z),poleBasket,14);
      this._makeAvatarCapsule(
        poleRoot,
        poleTip.clone().add(new THREE.Vector3(0,0.04,0)),
        poleTip.clone().add(new THREE.Vector3(0,-0.065,0)),
        0.006,metal,6
      );
      this.avatarArms.push({shoulder:armRoot,elbow:elbowPivot,pole:poleRoot,side});
    }

    avatar.traverse(object=>{
      if(object.isMesh){
        object.frustumCulled=false;
        object.castShadow=false;
        object.receiveShadow=true;
        // Tiny trim pieces add shape but do not need individual shadow maps.
        if(/Zip|Vent|Reflect|Trim|Buckle|Strap|Ridge|Seam/.test(object.name))object.castShadow=false;
      }
    });
    return avatar;
  }

  beginIsometricCameraOrbit(pointerId,clientX=null,clientY=null){
    if(!this.active||!this.inputEnabled||this.touchMode||this.cameraPresentation!=='isometric')return false;
    this.isometricCameraOrbitPointerId=pointerId;
    this.isometricCameraOrbitActive=true;
    this.isometricCameraOrbitLastX=clientX!==null&&Number.isFinite(Number(clientX))?Number(clientX):null;
    this.isometricCameraOrbitLastY=clientY!==null&&Number.isFinite(Number(clientY))?Number(clientY):null;
    this.mouseSteerTarget=0;
    return true;
  }

  updateIsometricCameraOrbit(deltaX=0,deltaY=0){
    if(!this.isometricCameraOrbitActive)return false;
    this.isometricCameraOrbitYaw-=Number(deltaX||0)*0.0075;
    this.isometricCameraOrbitPitch=THREE.MathUtils.clamp(
      this.isometricCameraOrbitPitch+Number(deltaY||0)*0.0045,
      -0.38,0.65
    );
    return true;
  }

  endIsometricCameraOrbit(pointerId,clientX=null){
    if(!this.isometricCameraOrbitActive||pointerId!==this.isometricCameraOrbitPointerId)return false;
    this.isometricCameraOrbitActive=false;
    this.isometricCameraOrbitPointerId=null;
    this.isometricCameraOrbitLastX=null;
    this.isometricCameraOrbitLastY=null;
    if(Number.isFinite(clientX)){
      this.lastMouseClientX=clientX;
      this.isometricMouseSteerAnchorX=clientX;
      this.mouseSteeringNeedsReanchor=false;
    }
    this.mouseSteerTarget=0;
    return true;
  }

  setCameraPresentation(mode){
    if(!['first','third','isometric'].includes(mode))return false;
    if(mode==='isometric'){
      if(this.cameraPresentation!=='isometric'){
        this.previousNonIsometricCamera=this.cameraPresentation==='third'?'third':'first';
      }
      this.lastMouseSteeringActivityAt=performance.now();
      this.isometricMouseSteerAnchorX=Number.isFinite(this.lastMouseClientX)
        ?this.lastMouseClientX:null;
      this.mouseSteeringNeedsReanchor=!Number.isFinite(this.isometricMouseSteerAnchorX);
    }else{
      this.previousNonIsometricCamera=mode;
      this.isometricCameraOrbitActive=false;
      this.isometricCameraOrbitPointerId=null;
      this.isometricMouseSteerAnchorX=null;
      this.mouseSteeringNeedsReanchor=true;
    }
    this.cameraPresentation=mode;
    this.viewBlendTarget=mode==='first'?0:1;
    this.viewMode=mode==='first'?'first-person':mode==='third'?'third-person':'isometric';
    this.thirdPersonCameraInitialized=false;
    this.isometricCameraHeadingYaw=null;
    if(mode==='isometric'){
      this.lookYaw=0;this.lookPitch=-0.035;
      this.mouseSteerTarget=0;
      this.isometricCameraOrbitYaw=0;
      this.isometricCameraOrbitPitch=0;
      this.isometricCameraOrbitActive=false;
      this.isometricCameraOrbitPointerId=null;
      // Relative pointer-lock movement is incompatible with absolute cursor steering.
      if(globalThis.document&&globalThis.document.pointerLockElement===this.domElement){
        globalThis.document.exitPointerLock?.();
      }
    }
    this.onHud({
      speed:this.velocity.length(),slope:this.slopeDeg,
      grounded:this.active&&this.airborneWorldY===null,
      acceleration:this.lastLongitudinalAccel,snowMu:this.snowMu,cameraView:mode
    });
    return mode;
  }

  toggleCameraView(){
    return this.setCameraPresentation(this.viewBlendTarget<0.5?'third':'first');
  }

  toggleIsometricCamera(){
    const next=this.cameraPresentation==='isometric'
      ?(this.previousNonIsometricCamera==='third'?'third':'first')
      :'isometric';
    return this.setCameraPresentation(next);
  }

  cycleCameraPresentation(){
    const order=['first','third','isometric'];
    const index=Math.max(0,order.indexOf(this.cameraPresentation));
    return this.setCameraPresentation(order[(index+1)%order.length]);
  }

  cycleAssistedCameraPresentation(){
    const order=['isometric','first','third'];
    const index=Math.max(0,order.indexOf(this.cameraPresentation));
    return this.setCameraPresentation(order[(index+1)%order.length]);
  }

  setRouteAssist(rawPoints,{label='',corridorHalfWidthMeters=20,sampleSpacingMeters=3}={}){
    const path=buildRouteAssistPath(rawPoints,{sampleSpacingMeters});
    if(!path)return false;
    this.routeAssist={
      ...path,label:String(label||''),
      corridorHalfWidthMeters:THREE.MathUtils.clamp(Number(corridorHalfWidthMeters)||20,5,50),
      lastSegmentIndex:0
    };
    this.mouseSteeringEnabled=true;
    this.mouseSteeringPaused=false;
    this.mouseSteerTarget=0;
    this.lastMouseSteeringActivityAt=performance.now();
    this.keys.clear();
    if(document.pointerLockElement===this.domElement)document.exitPointerLock?.();
    this.setCameraPresentation('isometric');
    return {
      label:this.routeAssist.label,lengthMeters:this.routeAssist.lengthMeters,
      corridorHalfWidthMeters:this.routeAssist.corridorHalfWidthMeters,
      pointCount:this.routeAssist.points.length
    };
  }

  clearRouteAssist({resetCamera=true}={}){
    const wasActive=!!this.routeAssist||this.mouseSteeringEnabled;
    this.routeAssist=null;
    this.mouseSteeringEnabled=false;
    this.mouseSteeringPaused=false;
    this.mouseSteerTarget=0;
    this.lastMouseSteeringActivityAt=0;
    this.keys.clear();
    if(resetCamera&&this.cameraPresentation==='isometric')this.setCameraPresentation('third');
    return wasActive;
  }

  isMouseRoutePresentationActive(){
    return !!(this.mouseSteeringEnabled&&this.cameraPresentation==='isometric'&&!this.touchMode);
  }

  setMouseSteeringPaused(paused){
    this.mouseSteeringPaused=!!paused;
    this.lastMouseSteeringActivityAt=performance.now();
    if(this.mouseSteeringPaused){
      this.mouseSteerTarget=0;
      this.mouseSteeringNeedsReanchor=true;
    }else{
      this.isometricMouseSteerAnchorX=Number.isFinite(this.lastMouseClientX)
        ?this.lastMouseClientX:null;
      this.mouseSteeringNeedsReanchor=!Number.isFinite(this.isometricMouseSteerAnchorX);
    }
  }

  _getRouteStartMouseSensitivity(distanceAlongMeters){
    const progress=THREE.MathUtils.clamp((Number(distanceAlongMeters)||0)/28,0,1);
    const eased=progress*progress*(3-2*progress);
    return 0.10+0.90*eased;
  }

  _getRouteAssistFrame(mouseSteer,normal,centeringMultiplier=1){
    const route=this.routeAssist;
    if(!route)return null;
    const projection=projectRouteAssist(route,this.position,route.lastSegmentIndex);
    if(projection)route.lastSegmentIndex=projection.segmentIndex;
    // Keep pointer steering deliberately gentle near the spawn. The camera
    // cursor can already be far left/right when the skier appears on a run.
    const startMouseSensitivity=projection
      ?this._getRouteStartMouseSensitivity(projection.distanceAlongMeters)
      :1;
    const pisteMouseSteer=mouseSteer*startMouseSensitivity;

    let nearestPiste=null;
    try{nearestPiste=this.getNearestPiste(this.position,100);}
    catch(error){console.warn('Не удалось определить ближайший склон для route assist:',error);}
    const networkResult=computePisteNetworkSteering({
      nearestPiste,position:this.position,velocity:this.velocity,mouseSteer:pisteMouseSteer,
      preferredDirection:projection
        ?{x:projection.tangentX,z:projection.tangentZ}
        :{x:-Math.sin(this.headingYaw),z:-Math.cos(this.headingYaw)},
      maxDistanceMeters:20
    });
    if(networkResult){
      this.routeAssistSide.set(networkResult.rightX,0,networkResult.rightZ).projectOnPlane(normal);
      if(this.routeAssistSide.lengthSq()>1e-8)this.routeAssistSide.normalize();
      route.lastNetworkPisteLabel=networkResult.label;
      return {
        ...networkResult,
        lateralAcceleration:THREE.MathUtils.clamp(
          (Number(networkResult.lateralAcceleration)||0)*centeringMultiplier,-1.35,1.35
        ),
        segmentIndex:projection?.segmentIndex??route.lastSegmentIndex??0,
        projection,nearestPiste,networkPiste:true
      };
    }

    if(!projection)return null;
    const result=computeRouteAssistSteering({
      projection,route,position:this.position,velocity:this.velocity,
      mouseSteer:pisteMouseSteer,corridorHalfWidthMeters:route.corridorHalfWidthMeters
    });
    if(!result)return null;
    this.routeAssistSide.set(projection.rightX,0,projection.rightZ).projectOnPlane(normal);
    if(this.routeAssistSide.lengthSq()>1e-8)this.routeAssistSide.normalize();
    return {
      ...result,
      lateralAcceleration:THREE.MathUtils.clamp(
        (Number(result.lateralAcceleration)||0)*centeringMultiplier,-4.2,4.2
      ),
      segmentIndex:projection.segmentIndex,projection,
      rightX:projection.rightX,rightZ:projection.rightZ,networkPiste:false
    };
  }

  _updateSkierAvatar(forceVisible=false,dt=1/60,motion={},updatePoseWhenHidden=false) {
    if(!this.skierAvatar||!this.skiRig)return;
    const thirdPersonRequested=this.viewBlendTarget>0.5;
    const showAvatar=forceVisible||thirdPersonRequested;
    const blend=forceVisible?1:(thirdPersonRequested
      ?THREE.MathUtils.clamp((this.viewBlend-0.035)/0.65,0,1)
      :0);
    if(!showAvatar){
      this.skierAvatar.visible=false;
      if(!this.avatarHiddenForFirstPerson){
        for(const mat of this.avatarFadeMaterials||[])mat.opacity=0;
        this.avatarHiddenForFirstPerson=true;
      }
      // Keep the pose current for multiplayer while the local camera is first-person.
      if(!updatePoseWhenHidden)return;
    }else{
      this.avatarHiddenForFirstPerson=false;
      this.skierAvatar.visible=true;
      const fullyVisible=blend>=0.995;
      for(const mat of this.avatarFadeMaterials||[]){
        const transparent=!fullyVisible;
        if(mat.transparent!==transparent||mat.depthWrite!==fullyVisible){
          mat.transparent=transparent;
          mat.depthWrite=fullyVisible;
          mat.needsUpdate=true;
        }
        mat.opacity=fullyVisible?1:blend;
      }
    }
    this.skierAvatar.position.copy(this.skiRig.position);
    this.skierAvatar.quaternion.copy(this.skiRig.quaternion);

    // Damped, frame-rate-independent pose response. A second smoothed turn
    // signal gives the body and knees momentum rather than mirroring key states.
    dt=THREE.MathUtils.clamp(Number(dt)||0,0,0.05);
    const smooth=(key,target,rate=8)=>{
      const current=Number(this.avatarPose[key])||0;
      const next=current+(target-current)*(1-Math.exp(-rate*dt));
      this.avatarPose[key]=next;
      return next;
    };
    this.avatarAnimationTime=(this.avatarAnimationTime||0)+dt;
    this.avatarPushPulse=Math.max(0,(this.avatarPushPulse||0)-dt*2.9);
    const time=this.avatarAnimationTime;
    const speed=this.velocity.length();
    const speedBlend=THREE.MathUtils.clamp(speed/32,0,1);
    const turnSpeedBlend=THREE.MathUtils.clamp((speed-1.5)/17.5,0,1);
    const tuck=motion.tuck===undefined?this.stanceCameraBlend:(motion.tuck?1:0);
    const brake=motion.brake?1:0;
    const airborne=motion.airborne?1:0;
    const steer=THREE.MathUtils.clamp(motion.steer===undefined?this.skiSteerAngle/0.46:motion.steer,-1,1);
    const lateralG=THREE.MathUtils.clamp(Number(motion.lateralG)||0,0,this.maxEdgeG);
    const loadShift=THREE.MathUtils.clamp(((Number(motion.outsideLoadShare)||0.5)-0.5)/0.1,0,1);
    this.jumpTakeoffPulse=Math.max(0,(this.jumpTakeoffPulse||0)-dt*4.8);
    this.landingPulse=Math.max(0,(this.landingPulse||0)-dt*3.6);
    const jumpTakeoff=this.jumpTakeoffPulse;
    const landing=this.landingPulse;
    const carve=smooth('carveWeight',Math.max(Math.abs(steer),lateralG/Math.max(0.1,this.maxEdgeG))*turnSpeedBlend,4.6);
    const turnSide=smooth('turnDirection',steer,4.2);
    const turnLean=turnSide*carve*THREE.MathUtils.clamp(lateralG/0.75,0,1);
    const breathing=Math.sin(time*1.8)*0.0045;
    const suspension=Math.sin(time*(4.4+speedBlend*2.2))*0.006*(0.2+speedBlend*0.8);
    const push=this.avatarPushPulse;

    if(this.avatarTorso){
      const turnCompression=smooth('torsoCompression',carve*(0.014+speedBlend*0.014),5.2);
      this.avatarTorso.position.y=this.avatarTorsoBaseY+breathing+suspension-turnCompression+airborne*0.018-landing*0.028-jumpTakeoff*0.012;
      this.avatarTorso.rotation.x=smooth('torsoPitch',-0.055-speedBlend*0.10-0.43*tuck+0.12*brake+0.14*airborne-0.045*carve-0.10*jumpTakeoff+0.10*landing,6.8);
      this.avatarTorso.rotation.z=smooth('torsoRoll',-turnLean*(0.045+speedBlend*0.22),5.4);
      this.avatarTorso.rotation.y=smooth('torsoYaw',-turnLean*(0.035+speedBlend*0.13)+Math.sin(time*1.1)*0.008,5.8);
    }
    if(this.avatarPelvis){
      const pelvisCompression=smooth('pelvisCompression',carve*(0.026+speedBlend*0.025),5.5);
      this.avatarPelvis.position.y=this.avatarPelvisBaseY-pelvisCompression;
      this.avatarPelvis.rotation.x=smooth('pelvisPitch',0.035+0.10*tuck-0.055*brake-0.12*airborne-0.075*carve,6.8);
      this.avatarPelvis.rotation.z=smooth('pelvisRoll',turnLean*(0.02+speedBlend*0.11),5.5);
      this.avatarPelvis.rotation.y=smooth('pelvisYaw',turnLean*(0.065+speedBlend*0.10),5.8);
    }

    this.avatarLegs.forEach((leg,index)=>{
      const side=leg.side;
      const outsideLoad=Math.max(0,side*turnSide)*carve*(0.85+0.15*loadShift);
      const insideLoad=Math.max(0,-side*turnSide)*carve*(1-0.12*loadShift);
      const alternating=Math.sin(time*4.1+index*Math.PI)*0.009*speedBlend;

      // Alpine stance: both knees absorb the turn; the inside knee folds
      // deeper while the outside leg stays longer and carries more pressure.
      const sharedKneeFlex=0.17*carve;
      const insideKneeFlex=0.27*insideLoad;
      const outsideSupport=-0.025*outsideLoad;
      const kneeTurnFlex=sharedKneeFlex+insideKneeFlex+outsideSupport;
      const hipTurnFlex=0.085*carve+0.045*insideLoad;

      leg.hip.rotation.x=smooth(
        'hipX'+index,
        -0.055-0.19*tuck-0.10*brake+0.14*airborne+alternating-hipTurnFlex-0.07*jumpTakeoff+0.06*landing,
        7.2
      );
      leg.hip.rotation.z=smooth(
        'hipZ'+index,
        turnLean*(0.055+speedBlend*0.035)+side*0.018*tuck+outsideLoad*0.025-insideLoad*0.018,
        6.8
      );
      leg.knee.rotation.x=smooth(
        'kneeX'+index,
        -0.12-0.40*tuck-0.17*brake+0.30*airborne+Math.max(0,alternating)*0.4-kneeTurnFlex-0.20*jumpTakeoff-0.24*landing,
        6.2
      );
      const kneeLateralLean=turnLean*(0.085+speedBlend*0.035)+(insideLoad-outsideLoad)*0.015;
      leg.knee.rotation.z=smooth(
        'kneeZ'+index,
        kneeLateralLean,
        6.5
      );
    });

    this.avatarArms.forEach((arm,index)=>{
      const side=arm.side;
      const outsideLoad=Math.max(0,side*turnSide)*carve;
      const insideLoad=Math.max(0,-side*turnSide)*carve;
      arm.shoulder.rotation.x=smooth('shoulderX'+index,-0.045-0.12*tuck-0.08*brake+0.22*push+0.11*airborne+outsideLoad*0.055,7.2);
      arm.shoulder.rotation.z=smooth('shoulderZ'+index,side*(0.10+0.075*tuck)+turnLean*(0.035+speedBlend*0.045)+outsideLoad*0.10-insideLoad*0.035,6.8);
      arm.elbow.rotation.x=smooth('elbowX'+index,-0.14-0.10*tuck+0.58*push+0.15*airborne-insideLoad*0.12,7.2);
      arm.elbow.rotation.z=smooth('elbowZ'+index,side*(0.03-turnLean*0.06)+outsideLoad*0.055,6.8);
      arm.pole.rotation.x=smooth('poleX'+index,-0.025+0.72*push+0.09*airborne+outsideLoad*0.11,6.6);
      arm.pole.rotation.z=smooth('poleZ'+index,-side*turnLean*(0.03+speedBlend*0.045)+outsideLoad*0.06,6.6);
    });

    // Ski edge follows the same eased turn momentum as the athlete's joints.
    this.skiSlots.forEach((slot,index)=>{
      const side=slot.group.position.x<0?-1:1;
      const edgeTarget=-side*(turnLean*(0.045+speedBlend*0.065)+brake*0.016);
      slot.group.rotation.z=smooth('skiEdge'+index,edgeTarget,7.8);
      const outsideLoad=Math.max(0,side*turnSide)*carve*(0.85+0.15*loadShift);
      slot.group.rotation.x=smooth('skiFlex'+index,Math.sin(time*5.1+index*Math.PI)*0.0025+airborne*0.012-0.004*outsideLoad+0.008*landing,8.2);
    });
  }

  showForOverview(){
    if(!this.skierAvatar||!this.skiRig)return;
    this.skiRig.visible=true;
    this._updateSkierAvatar(true);
  }

  showForDrone(){
    this.showForOverview();
  }

  hideForOverview(){
    if(this.skierAvatar)this.skierAvatar.visible=false;
    if(this.skiRig)this.skiRig.visible=false;
    for(const material of this.avatarFadeMaterials||[])material.opacity=0;
  }

  _createSkiRig() {
    const rig = new THREE.Group();
    rig.name = 'Skier_FirstPerson_Skis';
    const outline = new THREE.Shape();
    // Keep bindings and tails fixed; extend only the front ski nose by another 10%.
    outline.moveTo(-0.047,-0.92);
    outline.quadraticCurveTo(-0.052,-0.58,-0.050,0.60);
    outline.lineTo(-0.050,0.87225);
    outline.quadraticCurveTo(-0.048,1.86225,0,2.04375);
    outline.quadraticCurveTo(0.048,1.86225,0.050,0.87225);
    outline.lineTo(0.050,0.60);
    outline.quadraticCurveTo(0.052,-0.58,0.047,-0.92);
    outline.closePath();
    const boardGeometry = new THREE.ExtrudeGeometry(outline,{
      depth:0.035,bevelEnabled:true,bevelSegments:2,steps:1,
      bevelSize:0.006,bevelThickness:0.006,curveSegments:8
    });
    boardGeometry.rotateX(-Math.PI/2);
    boardGeometry.translate(0,-0.0175,0);
    boardGeometry.computeVertexNormals();
    const boardMaterial=new THREE.MeshStandardMaterial({color:0x273b50,metalness:0.28,roughness:0.42});
    const topMaterial=new THREE.MeshStandardMaterial({color:0xd8e3eb,metalness:0.18,roughness:0.5});
    const bindingMaterial=new THREE.MeshStandardMaterial({color:0x171d24,metalness:0.42,roughness:0.38});
    const metalMaterial=new THREE.MeshStandardMaterial({color:0x9aa9b5,metalness:0.72,roughness:0.28});
    for(const side of [-1,1]){
      const ski=new THREE.Group();
      ski.position.x=side*0.18;
      const board=new THREE.Mesh(boardGeometry,boardMaterial);
      board.castShadow=false;board.receiveShadow=false;ski.add(board);
      const stripe=new THREE.Mesh(new THREE.BoxGeometry(0.009,0.004,1.7875),topMaterial);
      stripe.position.set(0,0.022,-0.13375);ski.add(stripe);
      const customMount=new THREE.Group();
      customMount.name='Custom_Ski_Model_Mount';
      ski.add(customMount);
      this.skiSlots.push({group:ski,board,stripe,customMount});
      const plate=new THREE.Mesh(new THREE.BoxGeometry(0.105,0.025,0.31),bindingMaterial);
      plate.position.set(0,0.043,0.015);ski.add(plate);
      const toe=new THREE.Mesh(new THREE.BoxGeometry(0.112,0.075,0.085),bindingMaterial);
      toe.position.set(0,0.090,-0.105);ski.add(toe);
      const heel=new THREE.Mesh(new THREE.BoxGeometry(0.108,0.066,0.075),bindingMaterial);
      heel.position.set(0,0.084,0.145);ski.add(heel);
      const rail=new THREE.Mesh(new THREE.BoxGeometry(0.116,0.012,0.018),metalMaterial);
      rail.position.set(0,0.128,-0.105);ski.add(rail);
      rig.add(ski);
    }
    rig.visible=false;
    rig.frustumCulled=false;
    return rig;
  }

  _disposeSkiSourceResources(root) {
    if(!root)return;
    const geometries=new Set(),materials=new Set(),textures=new Set();
    root.traverse(object=>{
      if(object.geometry)geometries.add(object.geometry);
      const list=Array.isArray(object.material)?object.material:(object.material?[object.material]:[]);
      list.forEach(material=>{
        materials.add(material);
        for(const value of Object.values(material)){
          if(value&&value.isTexture)textures.add(value);
        }
      });
    });
    geometries.forEach(item=>item.dispose());
    materials.forEach(item=>item.dispose());
    textures.forEach(item=>item.dispose());
  }

  setSkiModel(source) {
    const previousSource=this.customSkiSource;

    if(!source){
      for(const slot of this.skiSlots){
        while(slot.customMount.children.length){
          slot.customMount.remove(slot.customMount.children[0]);
        }
        slot.board.visible=true;
        slot.stripe.visible=true;
      }
      this.customSkiSource=null;
      if(previousSource)this._disposeSkiSourceResources(previousSource);
      return false;
    }

    // Prepare and validate the next model completely before removing the
    // current pair. An empty / malformed GLB must never destroy working skis.
    let preparedModels=[];
    try{
      source.updateWorldMatrix(true,true);
      const model=source.clone(true);
      model.updateWorldMatrix(true,true);
      const sizeBox=new THREE.Box3().setFromObject(model);
      if(sizeBox.isEmpty())throw new Error('В GLB не найдена геометрия лыжи.');
      const size=sizeBox.getSize(new THREE.Vector3());
      const longestAxis=size.x>=size.y&&size.x>=size.z?'x':(size.y>=size.z?'y':'z');

      const fitted=new THREE.Group();
      fitted.name='Fitted_Custom_Ski';
      fitted.add(model);
      if(longestAxis==='x')fitted.rotation.y=Math.PI/2;
      else if(longestAxis==='y')fitted.rotation.x=-Math.PI/2;
      fitted.updateMatrixWorld(true);

      const rotatedBox=new THREE.Box3().setFromObject(fitted);
      const rotatedSize=rotatedBox.getSize(new THREE.Vector3());
      const length=rotatedSize.z;
      if(!Number.isFinite(length)||length<0.05)throw new Error('Не удалось определить длину лыжи в GLB.');
      fitted.scale.setScalar(2.22/length);
      fitted.updateMatrixWorld(true);
      const finalBox=new THREE.Box3().setFromObject(fitted);
      const center=finalBox.getCenter(new THREE.Vector3());
      fitted.position.set(-center.x,-0.02-finalBox.min.y,-center.z);
      fitted.updateMatrixWorld(true);

      fitted.traverse(object=>{
        if(object.isMesh){
          object.castShadow=false;
          object.receiveShadow=false;
          object.frustumCulled=false;
        }
      });
      preparedModels=this.skiSlots.map(()=>fitted.clone(true));
      preparedModels.forEach(item=>item.updateMatrixWorld(true));
    }catch(error){
      if(source!==previousSource)this._disposeSkiSourceResources(source);
      throw error;
    }

    for(let index=0;index<this.skiSlots.length;index++){
      const slot=this.skiSlots[index];
      while(slot.customMount.children.length){
        slot.customMount.remove(slot.customMount.children[0]);
      }
      slot.board.visible=false;
      slot.stripe.visible=false;
      slot.customMount.add(preparedModels[index]);
    }
    this.customSkiSource=source;
    if(previousSource&&previousSource!==source)this._disposeSkiSourceResources(previousSource);
    return true;
  }

  _updateSkiRig() {
    if(!this.skiRig)return;
    const normal=this.lastGroundNormal.clone();
    if(![normal.x,normal.y,normal.z].every(Number.isFinite)||normal.lengthSq()<1e-8){
      normal.set(0,1,0);
    }else{
      normal.normalize();
      if(normal.y<0)normal.negate();
    }

    let forward=this.velocity.clone().projectOnPlane(normal);
    if(forward.lengthSq()<1e-4){
      const idleYaw=this.headingYaw;
      forward.set(-Math.sin(idleYaw),0,-Math.cos(idleYaw)).projectOnPlane(normal);
    }
    if(forward.lengthSq()<1e-4){
      const reference=Math.abs(normal.y)<0.85
        ?new THREE.Vector3(0,1,0)
        :new THREE.Vector3(0,0,-1);
      forward.copy(reference).projectOnPlane(normal);
    }
    if(forward.lengthSq()<1e-8)forward.set(1,0,0).projectOnPlane(normal);
    if(forward.lengthSq()<1e-8)forward.set(0,0,-1);
    forward.normalize();

    if(Math.abs(this.skiSteerAngle)>1e-4){
      forward.applyAxisAngle(normal,-this.skiSteerAngle).projectOnPlane(normal);
      if(forward.lengthSq()<1e-8)forward.set(0,0,-1).projectOnPlane(normal);
      forward.normalize();
    }
    let right=new THREE.Vector3().crossVectors(forward,normal);
    if(right.lengthSq()<1e-8){
      forward.set(1,0,0).projectOnPlane(normal).normalize();
      right.crossVectors(forward,normal);
    }
    right.normalize();
    const back=new THREE.Vector3().crossVectors(right,normal).normalize();
    forward.copy(back).negate().normalize();
    right.crossVectors(forward,normal).normalize();

    this.skiRig.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(right,normal,back)
    );
    this.skiRig.position.copy(this.position)
      .addScaledVector(forward,0.95)
      .addScaledVector(normal,0.055);
    // Lift only the rendered ski/avatar rig in world Y; contact position and forces stay untouched.
    this.skiRig.position.y+=this.airborneHeight+this.visualHeightOffset;
  }  _readKey(e) {
    const physical = {
      KeyW:'w', KeyA:'a', KeyS:'s', KeyD:'d',
      ArrowUp:'arrowup', ArrowDown:'arrowdown',
      ArrowLeft:'arrowleft', ArrowRight:'arrowright',
      ShiftLeft:'shift', ShiftRight:'shift'
    };
    return physical[e.code] || (e.key || '').toLowerCase();
  }

  setSnowFriction(value) {
    this.snowMu = THREE.MathUtils.clamp(Number(value) || 0.084, 0.02, 0.14);
    this.staticMu = Math.min(0.16, this.snowMu + 0.008);
    this.onHud({
      speed: this.velocity.length(),
      slope: this.slopeDeg,
      grounded: this.active&&this.airborneWorldY===null,
      acceleration: this.lastLongitudinalAccel,
      snowMu: this.snowMu,
      tuck: this.keys.has('w') || this.keys.has('arrowup')
    });
  }

  async _buildTerrainLookup(onProgress=()=>{},isCurrent=()=>true) {
    const buildStarted=performance.now();
    const stats=this.terrainPerformance;
    Object.assign(stats,{
      queryCount:0,lookupHits:0,lookupMisses:0,
      raycastFallbacks:0,raycastHits:0,raycastMisses:0,
      totalQueryMs:0,maxQueryMs:0,buildMs:0,spawnSearchMs:0,startupMs:0,
      triangleCount:0,meshCount:0,occupiedCells:0,
      cellReferences:0,maxBucketSize:0,averageTrianglesPerCell:0,
      rejectedSteepTriangles:0,rejectedHiddenMeshes:0
    });
    this.terrainLookup=null;
    if(!this.terrain)return false;
    this.terrain.updateWorldMatrix(true,true);
    this.bounds.setFromObject(this.terrain);
    if(this.bounds.isEmpty())return false;

    const cols=192,rows=192;
    const minX=this.bounds.min.x,minZ=this.bounds.min.z;
    const rangeX=Math.max(1e-6,this.bounds.max.x-minX);
    const rangeZ=Math.max(1e-6,this.bounds.max.z-minZ);
    const maxX=minX+rangeX,maxZ=minZ+rangeZ;
    const cellSizeX=rangeX/cols,cellSizeZ=rangeZ/rows;
    const cells=new Array(cols*rows);
    const meshes=[];
    this.terrain.traverse(object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      if(this._isTerrainCollisionMesh(object))meshes.push(object);
      else stats.rejectedHiddenMeshes++;
    });
    const totalTriangles=meshes.reduce((sum,mesh)=>{
      const geometry=mesh.geometry;
      const count=geometry.index?geometry.index.count:geometry.attributes.position.count;
      return sum+Math.floor(count/3);
    },0);
    let triangleCount=0,processedTriangles=0,occupiedCells=0;
    let lastYield=performance.now();
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    const edge1=new THREE.Vector3(),edge2=new THREE.Vector3(),faceNormal=new THREE.Vector3();

    for(const mesh of meshes){
      mesh.updateWorldMatrix(true,false);
      const geometry=mesh.geometry;
      const positions=geometry.attributes.position;
      const index=geometry.index;
      const elementCount=index?index.count:positions.count;
      for(let offset=0;offset+2<elementCount;offset+=3){
        const ia=index?index.getX(offset):offset;
        const ib=index?index.getX(offset+1):offset+1;
        const ic=index?index.getX(offset+2):offset+2;
        a.fromBufferAttribute(positions,ia).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(positions,ib).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(positions,ic).applyMatrix4(mesh.matrixWorld);
        const den=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);
        edge1.subVectors(b,a);
        edge2.subVectors(c,a);
        faceNormal.crossVectors(edge1,edge2);
        const faceLengthSq=faceNormal.lengthSq();
        processedTriangles++;

        if(Math.abs(den)>=1e-10&&faceLengthSq>=1e-12){
          faceNormal.multiplyScalar(1/Math.sqrt(faceLengthSq));
          if(faceNormal.y<0)faceNormal.negate();
          if(faceNormal.y<MIN_TERRAIN_NORMAL_Y){
            stats.rejectedSteepTriangles++;
          }else{
            const triangle={
              ax:a.x,ay:a.y,az:a.z,
              bx:b.x,by:b.y,bz:b.z,
              cx:c.x,cy:c.y,cz:c.z,
              fnx:faceNormal.x,fny:faceNormal.y,fnz:faceNormal.z,
              surfaceName:mesh.name||mesh.uuid,den
            };
            const ix0=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-minX)/cellSizeX));
            const ix1=Math.min(cols-1,Math.floor((Math.max(a.x,b.x,c.x)-minX)/cellSizeX));
            const iz0=Math.max(0,Math.floor((Math.min(a.z,b.z,c.z)-minZ)/cellSizeZ));
            const iz1=Math.min(rows-1,Math.floor((Math.max(a.z,b.z,c.z)-minZ)/cellSizeZ));
            for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
              const key=iz*cols+ix;
              let bucket=cells[key];
              if(!bucket){bucket=[];cells[key]=bucket;occupiedCells++;}
              bucket.push(triangle);
              stats.cellReferences++;
              if(bucket.length>stats.maxBucketSize)stats.maxBucketSize=bucket.length;
            }
            triangleCount++;
          }
        }
        if(performance.now()-lastYield>=7){
          onProgress({
            phase:'index',processed:processedTriangles,total:totalTriangles,
            progress:totalTriangles?processedTriangles/totalTriangles:1
          });
          await new Promise(resolve=>requestAnimationFrame(resolve));
          if(!isCurrent()){
            this.terrainLookup=null;
            return false;
          }
          lastYield=performance.now();
        }
      }
    }
    stats.buildMs=performance.now()-buildStarted;
    stats.triangleCount=triangleCount;
    stats.meshCount=meshes.length;
    stats.occupiedCells=occupiedCells;
    stats.averageTrianglesPerCell=occupiedCells?stats.cellReferences/occupiedCells:0;
    this.terrainLookup={
      cols,rows,minX,minZ,maxX,maxZ,cellSizeX,cellSizeZ,
      cells,triangleCount,meshCount:meshes.length,occupiedCells
    };
    onProgress({phase:'index',processed:totalTriangles,total:totalTriangles,progress:1});
    return triangleCount>0;
  }

  _isTerrainCollisionMesh(object){
    if(!object?.isMesh||!object.geometry?.attributes?.position)return false;
    let node=object;
    while(node){
      if(node.visible===false||node.userData?.physicsCollision===false)return false;
      node=node.parent;
    }
    return true;
  }

  _groundFromLookup(x,z,referenceY=null,maxVerticalDelta=Infinity){
    const grid=this.terrainLookup;
    if(!grid)return null;
    const maxX=grid.maxX??(grid.minX+grid.cellSizeX*grid.cols);
    const maxZ=grid.maxZ??(grid.minZ+grid.cellSizeZ*grid.rows);
    const edgeTolerance=1e-5;
    if(x<grid.minX-edgeTolerance||z<grid.minZ-edgeTolerance||x>maxX+edgeTolerance||z>maxZ+edgeTolerance)return null;
    const ix=THREE.MathUtils.clamp(Math.floor((x-grid.minX)/grid.cellSizeX),0,grid.cols-1);
    const iz=THREE.MathUtils.clamp(Math.floor((z-grid.minZ)/grid.cellSizeZ),0,grid.rows-1);
    const bucket=grid.cells[iz*grid.cols+ix];
    if(!bucket)return null;

    const candidates=[];
    for(const t of bucket){
      const wa=((t.bz-t.cz)*(x-t.cx)+(t.cx-t.bx)*(z-t.cz))/t.den;
      const wb=((t.cz-t.az)*(x-t.cx)+(t.ax-t.cx)*(z-t.cz))/t.den;
      const wc=1-wa-wb;
      if(wa < -1e-6||wb < -1e-6||wc < -1e-6)continue;
      const y=wa*t.ay+wb*t.by+wc*t.cy;
      const normal=resolvePhysicsContactNormal({x:t.fnx,y:t.fny,z:t.fnz});
      if(!normal)continue;
      candidates.push({
        point:new THREE.Vector3(x,y,z),
        normal:new THREE.Vector3(normal.x,normal.y,normal.z),
        surfaceName:t.surfaceName,
        source:'lookup'
      });
    }
    return selectGroundContactCandidate(candidates,{
      referenceY,maxVerticalDelta,referenceNormal:this.lastGroundNormal
    });
  }

  _normalFromRayHit(hit){
    if(!hit?.object||!this._isTerrainCollisionMesh(hit.object)||!hit.face?.normal)return null;
    const geometricNormal=hit.face.normal.clone();
    this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
    geometricNormal.applyMatrix3(this.normalMatrix).normalize();
    const normal=resolvePhysicsContactNormal(geometricNormal);
    return normal?new THREE.Vector3(normal.x,normal.y,normal.z):null;
  }

  _finishTerrainQuery(queryStarted) {
    const elapsed=performance.now()-queryStarted;
    const stats=this.terrainPerformance;
    stats.totalQueryMs+=elapsed;
    if(elapsed>stats.maxQueryMs)stats.maxQueryMs=elapsed;
  }

  getTerrainPerformanceDiagnostics() {
    const stats=this.terrainPerformance;
    const queryCount=stats.queryCount||0;
    return {
      ...stats,
      averageQueryMs:queryCount?stats.totalQueryMs/queryCount:0,
      lookupHitRate:queryCount?stats.lookupHits/queryCount:0,
      raycastFallbackRate:queryCount?stats.raycastFallbacks/queryCount:0
    };
  }

  _groundAt(x,z,referenceY=null,maxVerticalDelta=Infinity){
    if(!this.terrain)return null;
    const queryStarted=performance.now();
    const stats=this.terrainPerformance;
    stats.queryCount++;
    const lookupHit=this._groundFromLookup(x,z,referenceY,maxVerticalDelta);
    if(lookupHit){
      stats.lookupHits++;
      this._finishTerrainQuery(queryStarted);
      return lookupHit;
    }
    stats.lookupMisses++;
    stats.raycastFallbacks++;
    this.raycaster.set(
      new THREE.Vector3(x,this.bounds.max.y+250,z),
      this.down
    );
    this.raycaster.near=0;
    this.raycaster.far=Math.max(500,this.bounds.max.y-this.bounds.min.y+600);
    const intersections=this.raycaster.intersectObject(this.terrain,true);
    const candidates=[];
    for(const hit of intersections){
      const normal=this._normalFromRayHit(hit);
      if(!normal)continue;
      candidates.push({
        point:hit.point,
        normal,
        surfaceName:hit.object.name||hit.object.uuid,
        source:'raycast'
      });
      if(referenceY===null||referenceY===undefined||!Number.isFinite(Number(referenceY)))break;
    }
    const hit=selectGroundContactCandidate(candidates,{
      referenceY,maxVerticalDelta,referenceNormal:this.lastGroundNormal
    });
    if(!hit){
      stats.raycastMisses++;
      this._finishTerrainQuery(queryStarted);
      return null;
    }
    stats.raycastHits++;
    this._finishTerrainQuery(queryStarted);
    return hit;
  }

  _smoothGroundNormal(target,dt){
    const blended=blendGroundNormal(this.lastGroundNormal,target,dt,3.6);
    this.lastGroundNormal.set(blended.x,blended.y,blended.z);
    return this.lastGroundNormal;
  }

  _gravityAlongSurface(normal) {
    return this.gravity.clone().addScaledVector(normal, -this.gravity.dot(normal));
  }

  _findSpawn(spawnIndex=0) {
    this.terrain.updateWorldMatrix(true,true);
    this.bounds.setFromObject(this.terrain);
    const center=this.bounds.getCenter(new THREE.Vector3());
    const requestedSlot=((Math.floor(Number(spawnIndex)||0)%4)+4)%4;
    const selectSpawnPool=candidates=>{
      if(!candidates.length)return [];
      let bestPool=[];
      for(const minimumSpacing of [10,7,5,3,1.8]){
        const pool=[];
        for(const candidate of candidates){
          const point=candidate.hit.point;
          if(pool.every(other=>{
            const otherPoint=other.hit.point;
            return Math.hypot(point.x-otherPoint.x,point.z-otherPoint.z)>=minimumSpacing;
          }))pool.push(candidate);
          if(pool.length===4)break;
        }
        if(pool.length>bestPool.length)bestPool=pool;
        if(bestPool.length===4)break;
      }
      return bestPool.length?bestPool:candidates.slice(0,1);
    };
    const meshes=[];
    this.terrain.traverse(object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      if(this._isTerrainCollisionMesh(object))meshes.push(object);
      else stats.rejectedHiddenMeshes++;
    });
    if(!meshes.length)return null;

    const totalVertices=meshes.reduce((total,mesh)=>total+mesh.geometry.attributes.position.count,0);
    if(!totalVertices)return null;
    const sampleStride=Math.max(1,Math.ceil(totalVertices/3500));
    const candidates=[];
    const vertex=new THREE.Vector3();
    for(const mesh of meshes){
      const attr=mesh.geometry.attributes.position;
      for(let i=0;i<attr.count;i+=sampleStride){
        vertex.fromBufferAttribute(attr,i).applyMatrix4(mesh.matrixWorld);
        candidates.push({x:vertex.x,y:vertex.y,z:vertex.z});
      }
    }
    // Search from the highest world-space vertices first. This works for a
    // collection of separate piste meshes and does not assume a fixed A1 layout.
    candidates.sort((a,b)=>b.y-a.y);

    const starts=[];
    const tested=new Set();
    let probes=0;
    const evaluateHit=hit=>{
      if(!hit?.point||!hit?.normal)return {hit:null,usable:false};
      const slope=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
      if(slope<4||slope>58)return {hit,slope,usable:false};
      const downhill=this._gravityAlongSurface(hit.normal);
      downhill.y=0;
      if(downhill.lengthSq()<1e-8)return {hit,slope,downhill,usable:false};
      downhill.normalize();
      const clearance=this._downhillClearance(hit.point.x,hit.point.z,hit.normal,[6,12,18,26]);
      if(clearance<12)return {hit,slope,downhill,clearance,usable:false};
      const candidate={hit,slope,clearance};
      starts.push(candidate);
      return {...candidate,downhill,usable:true};
    };
    const evaluatePosition=(x,z)=>{
      if(probes>=280)return null;
      const key=Math.round(x/1.5)+':'+Math.round(z/1.5);
      if(tested.has(key))return null;
      tested.add(key);
      probes++;
      return evaluateHit(this._groundAt(x,z));
    };

    const topSamples=candidates.slice(0,Math.min(180,candidates.length));
    let flatProbeBudget=6;
    for(const point of topSamples){
      const direct=evaluatePosition(point.x,point.z);
      if(direct?.usable||!direct?.hit)continue;

      // At an almost-flat summit, inspect a small ring around the crest to find
      // the nearest real fall line. Do not walk toward the mesh bounding-box
      // centre: parallel pistes often make that point unrelated to the slope.
      if(direct.slope!==undefined&&direct.slope<4&&flatProbeBudget>0){
        flatProbeBudget--;
        for(const radius of [2,4]){
          let found=false;
          for(let spoke=0;spoke<8;spoke++){
            const angle=spoke*Math.PI/4;
            const candidate=evaluatePosition(
              direct.hit.point.x+Math.cos(angle)*radius,
              direct.hit.point.z+Math.sin(angle)*radius
            );
            if(candidate?.usable)found=true;
          }
          if(found)break;
        }
        continue;
      }

      const downhill=direct.downhill||this._gravityAlongSurface(direct.hit.normal);
      downhill.y=0;
      if(downhill.lengthSq()<1e-8)continue;
      downhill.normalize();
      // If the highest vertex itself lies on an edge/over-steep patch, move a
      // few metres down its actual fall line and keep the start near the summit.
      for(const offset of [2,4,7]){
        const candidate=evaluatePosition(
          direct.hit.point.x+downhill.x*offset,
          direct.hit.point.z+downhill.z*offset
        );
        if(candidate?.usable)break;
      }
    }

    starts.sort((a,b)=>
      b.hit.point.y-a.hit.point.y ||
      b.clearance-a.clearance
    );
    if(starts.length){
      // If the piste has only one usable summit sample, probe laterally across
      // the same fall line to find separate, valid starts on the actual mesh.
      if(starts.length<4){
        const seed=starts[0];
        const downhill=this._gravityAlongSurface(seed.hit.normal);downhill.y=0;
        if(downhill.lengthSq()>1e-8){
          downhill.normalize();
          const across=new THREE.Vector3().crossVectors(downhill,seed.hit.normal).normalize();
          for(const distance of [3,5,7,9,11,13,15]){
            for(const sign of [-1,1]){
              const hit=this._groundAt(seed.hit.point.x+across.x*distance*sign,seed.hit.point.z+across.z*distance*sign);
              if(!hit)continue;
              const slope=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
              if(slope<4||slope>58)continue;
              const clearance=this._downhillClearance(hit.point.x,hit.point.z,hit.normal,[6,12,18,24]);
              if(clearance<10)continue;
              if(starts.every(other=>Math.hypot(hit.point.x-other.hit.point.x,hit.point.z-other.hit.point.z)>=2.5)){
                starts.push({hit,slope,clearance});
              }
            }
          }
        }
      }
      // Pick as many genuinely separate starts as this piste supports.
      const pool=selectSpawnPool(starts);
      const index=requestedSlot%pool.length;
      const hit=this._setSpawn(pool[index].hit,center);
      this.lastSpawnInfo={...this.lastSpawnInfo,multiplayerSlot:requestedSlot,spawnPoolSize:pool.length,selectedSpawnIndex:index};
      return hit;
    }

    // Bounded fallback grid for irregular / heavily triangulated piste meshes.
    const gridStarts=[];
    for(let ix=1;ix<12;ix++)for(let iz=1;iz<12;iz++){
      const x=THREE.MathUtils.lerp(this.bounds.min.x,this.bounds.max.x,ix/12);
      const z=THREE.MathUtils.lerp(this.bounds.min.z,this.bounds.max.z,iz/12);
      const hit=this._groundAt(x,z);
      if(!hit||!this._isUsableSkiStart(hit,6))continue;
      const slope=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
      const clearance=this._downhillClearance(hit.point.x,hit.point.z,hit.normal,[6,12,18,26]);
      const score=hit.point.y+clearance*0.10-Math.abs(slope-16)*0.04;
      if(gridStarts.every(other=>Math.hypot(hit.point.x-other.hit.point.x,hit.point.z-other.hit.point.z)>=1.8)){
        gridStarts.push({hit,slope,clearance,score});
      }
    }
    gridStarts.sort((a,b)=>b.score-a.score);
    if(gridStarts.length){
      const pool=selectSpawnPool(gridStarts);
      const index=requestedSlot%pool.length;
      const hit=this._setSpawn(pool[index].hit,center);
      this.lastSpawnInfo={...this.lastSpawnInfo,multiplayerSlot:requestedSlot,spawnPoolSize:pool.length,selectedSpawnIndex:index,spawnSearch:'grid-fallback'};
      return hit;
    }

    // Last-resort adaptive scan: preserve a valid start on unusual meshes even
    // when the top-first surface search could not find a long clear run.
    const fallbackCandidates=[];
    const fallbackDivisions=12;
    for(let ix=1;ix<fallbackDivisions;ix++){
      const x=THREE.MathUtils.lerp(this.bounds.min.x,this.bounds.max.x,ix/fallbackDivisions);
      for(let iz=1;iz<fallbackDivisions;iz++){
        const z=THREE.MathUtils.lerp(this.bounds.min.z,this.bounds.max.z,iz/fallbackDivisions);
        const hit=this._groundAt(x,z);
        if(!hit)continue;
        const slope=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
        if(slope<0||slope>85)continue;
        const angleQuality=18-Math.abs(slope-18)*0.38;
        const elevationQuality=(hit.point.y-center.y)*0.004;
        fallbackCandidates.push({hit,slope,baseScore:angleQuality+elevationQuality});
      }
    }
    fallbackCandidates.sort((a,b)=>b.baseScore-a.baseScore);
    const evaluatedFallbacks=fallbackCandidates.map(candidate=>{
      const clearance=this._downhillClearance(
        candidate.hit.point.x,candidate.hit.point.z,candidate.hit.normal,[6,12,18,24]
      );
      return {...candidate,clearance,score:candidate.baseScore+clearance*0.9};
    }).sort((a,b)=>b.score-a.score);
    if(!evaluatedFallbacks.length)return null;
    const pool=selectSpawnPool(evaluatedFallbacks);
    const index=requestedSlot%pool.length;
    const chosen=pool[index];
    const hit=this._setSpawn(chosen.hit,center);
    this.lastSpawnInfo={
      ...this.lastSpawnInfo,
      multiplayerSlot:requestedSlot,
      spawnPoolSize:pool.length,
      selectedSpawnIndex:index,
      spawnSearch:'last-resort'
    };
    return hit;
  }

  _setSpawn(hit, center) {
    this.liftRide=null;
    this.nextGroundSample=null;
    this.cameraGroundSample=null;
    this.viewBlend=0;
    this.viewBlendTarget=0;
    this.viewMode='first-person';
    this.cameraPresentation='first';
    this.previousNonIsometricCamera='first';
    this.routeAssist=null;
    this.mouseSteeringEnabled=false;
    this.mouseSteeringPaused=false;
    this.mouseSteerTarget=0;
    this.thirdPersonCameraInitialized=false;
    this.isometricCameraHeadingYaw=null;
    this.stanceCameraBlend=0;
    this.skiSteerAngle=0;
    this.avatarPushPulse=0;
    // The automatic speed assist can help the skier out of slow station areas.
    this.autoSpeedAssistPending=true;
    this.autoSpeedAssistCooldown=0;
    this.avatarPose=Object.create(null);
    if(this.avatarPelvis)this.avatarPelvis.position.y=this.avatarPelvisBaseY;
    if(this.avatarTorso)this.avatarTorso.position.y=this.avatarTorsoBaseY;
    this.position.copy(hit.point);
    this.lastGroundNormal.copy(hit.normal);
    this.lastSpawnInfo={
      terrainName:this.terrain?.name||this.terrain?.type||'terrain',
      position:hit.point.toArray().map(value=>Number(value.toFixed(2))),
      slopeDeg:Number(THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1))).toFixed(2))
    };
    this.slopeDeg=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
    const downhill=this._gravityAlongSurface(hit.normal);
    if(downhill.lengthSq()<1e-8) downhill.set(center.x-hit.point.x,0,center.z-hit.point.z);
    this.headingYaw=Math.atan2(-downhill.x,-downhill.z);
    this.velocity.set(0,0,0);
    this.lookYaw=0;
    this.lookPitch=-0.035;
    this.airborneCameraPitch=0;
    this.lastLongitudinalAccel=0;
    this.airborneHeight=0;
    this.airborneVelocityY=0;
    this.jumpCooldown=0;
    this._syncCamera(0);
    this._updateSkiRig();
    return hit;
  }


  _applyAutomaticSpeedAssist(normal,dt) {
    const cameraPresentation=this.cameraPresentation;
    const isometric=cameraPresentation==='isometric';
    if((!isometric&&cameraPresentation!=='first'&&cameraPresentation!=='third')||
       this.liftRide||this.airborneWorldY!==null)return false;

    // First- and third-person assists are reserved for terrain at or above 29 m.
    // Isometric retains the existing assist at any elevation.
    const groundElevation=Number(this.position?.y);
    if(!isometric&&(!Number.isFinite(groundElevation)||groundElevation<29))return false;

    const frameDt=Math.max(0,Number(dt)||0);
    if(frameDt<=0)return false;

    const targetSpeed=11/3.6;
    const rearmSpeed=3/3.6;
    const currentSpeed=this.velocity.length();

    // Complete the start assist at 9 km/h, then re-arm only after a strong
    // slowdown below 3 km/h.
    if(!this.autoSpeedAssistPending){
      if(currentSpeed>=rearmSpeed-1e-3)return false;
      this.autoSpeedAssistPending=true;
      this.autoSpeedAssistCooldown=0;
    }
    if(currentSpeed>=targetSpeed-1e-3){
      this.autoSpeedAssistPending=false;
      return false;
    }

    // Follow the selected piste centreline when available; otherwise use the
    // skier's downhill heading, projected onto the current slope.
    const direction=new THREE.Vector3();
    const points=this.routeAssist?.points;
    if(Array.isArray(points)&&points.length>1){
      const segmentIndex=THREE.MathUtils.clamp(
        Math.floor(Number(this.routeAssist.lastSegmentIndex)||0),0,points.length-2
      );
      const from=points[segmentIndex],to=points[segmentIndex+1];
      if(Number.isFinite(from?.x)&&Number.isFinite(from?.z)&&
         Number.isFinite(to?.x)&&Number.isFinite(to?.z)){
        direction.set(to.x-from.x,0,to.z-from.z);
      }
    }
    if(direction.lengthSq()<1e-8){
      direction.set(-Math.sin(this.headingYaw),0,-Math.cos(this.headingYaw));
    }
    direction.projectOnPlane(normal);
    if(direction.lengthSq()<1e-8)return false;
    direction.normalize();

    // Assist acceleration is up to 3x the existing pole-push acceleration.
    // It scales with the remaining speed gap, so it is strongest when slow
    // and eases continuously as the skier approaches 11 km/h.
    const pushInterval=Math.max(0.05,Number(this.pushInterval)||0.42);
    const massKg=Math.max(1,Number(this.massKg)||75);
    const speedDeficitRatio=THREE.MathUtils.clamp(
      (targetSpeed-currentSpeed)/targetSpeed,0,1
    );
    const speedAssistCurve=Math.sqrt(speedDeficitRatio);
    const basePushAcceleration=(Number(this.pushImpulseNs)||90)/(massKg*pushInterval);
    const pushAcceleration=basePushAcceleration*3*speedAssistCurve;
    const requestedDeltaV=Math.min(pushAcceleration*frameDt,targetSpeed-currentSpeed);
    if(requestedDeltaV<=1e-5)return false;

    const before=this.velocity.clone();
    this.velocity.addScaledVector(direction,requestedDeltaV);
    const pushedSpeed=this.velocity.length();
    if(pushedSpeed>targetSpeed)this.velocity.multiplyScalar(targetSpeed/pushedSpeed);

    const appliedDeltaV=this.velocity.distanceTo(before);
    if(appliedDeltaV<=1e-5)return false;

    // Keep the avatar's pole animation rhythmic while the speed assist itself
    // remains smooth and frame-rate independent.
    this.autoSpeedAssistCooldown=Math.max(0,(this.autoSpeedAssistCooldown||0)-frameDt);
    if(this.autoSpeedAssistCooldown<=1e-5){
      this.avatarPushPulse=Math.max(this.avatarPushPulse||0,0.9);
      this.lastPushAt=performance.now();
      this.autoSpeedAssistCooldown=pushInterval/3;
    }
    this.lastLongitudinalAccel=appliedDeltaV/frameDt;
    if(this.velocity.length()>=targetSpeed-0.01)this.autoSpeedAssistPending=false;
    return true;
  }


  _syncCamera(steer=0,dt=1/60) {
    // Keep lookAt and the blended first-person quaternion in the same Euler order.
    this.camera.rotation.order='YXZ';
    const tuck=this.keys.has('w')||this.keys.has('arrowup');
    const stanceTarget=tuck?1:0;
    this.stanceCameraBlend+=(stanceTarget-this.stanceCameraBlend)*(1-Math.exp(-dt*7.5));
    if(Math.abs(stanceTarget-this.stanceCameraBlend)<0.001)this.stanceCameraBlend=stanceTarget;

    // Keep the first-person eye point vertical in world space.
    const horizontalSpeed=Math.hypot(this.velocity.x,this.velocity.z);
    const verticalTravelVelocity=this.airborneWorldY!==null?this.airborneVelocityY:this.velocity.y;
    const totalTravelSpeed=Math.hypot(horizontalSpeed,verticalTravelVelocity);
    if(totalTravelSpeed>0.15 && horizontalSpeed>0.03) {
      this.headingYaw=Math.atan2(-this.velocity.x,-this.velocity.z);
    }
    // Keep first-person gaze stable through take-off and landing. A tiny,
    // damped flight cue preserves a sense of lift without pitching the horizon
    // directly with the rapidly changing vertical velocity.
    const flightPitchTarget=this.airborneWorldY!==null
      ?THREE.MathUtils.clamp(
        Math.atan2(verticalTravelVelocity,Math.max(horizontalSpeed,2.5))*0.08,
        -0.035,0.035
      )
      :0;
    this.airborneCameraPitch+=(flightPitchTarget-this.airborneCameraPitch)*(1-Math.exp(-dt*5.5));
    this.cameraEuler.set(
      THREE.MathUtils.clamp(this.airborneCameraPitch+this.lookPitch-0.085*this.stanceCameraBlend,-0.85,0.55),
      this.headingYaw+this.lookYaw,
      -THREE.MathUtils.clamp(this.skiSteerAngle/0.46,-1,1)*0.055,
      'YXZ'
    );
    this.firstPersonPosition.set(
      this.position.x,
      this.position.y+this.eyeHeight+this.airborneHeight-0.26*this.stanceCameraBlend,
      this.position.z
    );
    this.firstPersonQuaternion.setFromEuler(this.cameraEuler);

    // Isometric mode uses a cinematic front three-quarter view: the skier's
    // face stays visible while the camera follows the current piste direction.
    // The regular first/third-person camera placement below remains unchanged.
    const isometric=this.cameraPresentation==='isometric';
    if(isometric){
      let targetYaw=this.headingYaw;
      try{
        const nearest=typeof this.getNearestPiste==='function'
          ?this.getNearestPiste(this.position,40)
          :null;
        let tangentX=Number(nearest?.tangentX),tangentZ=Number(nearest?.tangentZ);
        const tangentLength=Math.hypot(tangentX,tangentZ);
        if(Number.isFinite(tangentLength)&&tangentLength>1e-5){
          tangentX/=tangentLength;tangentZ/=tangentLength;
          const referenceX=horizontalSpeed>0.75
            ?this.velocity.x/horizontalSpeed
            :-Math.sin(this.headingYaw);
          const referenceZ=horizontalSpeed>0.75
            ?this.velocity.z/horizontalSpeed
            :-Math.cos(this.headingYaw);
          const alignment=tangentX*referenceX+tangentZ*referenceZ;
          if(alignment<0){tangentX=-tangentX;tangentZ=-tangentZ;}
          if(horizontalSpeed<=0.75||Math.abs(alignment)>=0.12){
            targetYaw=Math.atan2(-tangentX,-tangentZ);
          }
        }
      }catch(error){
        // Keep the camera usable when a piste index is unavailable.
      }
      if(!Number.isFinite(this.isometricCameraHeadingYaw)){
        this.isometricCameraHeadingYaw=targetYaw;
      }
      const yawDelta=Math.atan2(
        Math.sin(targetYaw-this.isometricCameraHeadingYaw),
        Math.cos(targetYaw-this.isometricCameraHeadingYaw)
      );
      this.isometricCameraHeadingYaw+=yawDelta*(1-Math.exp(-dt*3.8));
      const desktopIsometric=!this.touchMode;
      const viewYaw=this.isometricCameraHeadingYaw+this.isometricCameraOrbitYaw;
      const forwardX=-Math.sin(viewYaw),forwardZ=-Math.cos(viewYaw);
      const rightX=Math.cos(viewYaw),rightZ=-Math.sin(viewYaw);
      this.thirdPersonLookTarget.set(
        this.position.x,
        this.position.y+this.airborneHeight+1.35-0.12*this.stanceCameraBlend,
        this.position.z
      );
      // Isometric framing: desktop keeps its established 4x overview; mobile stays at
      // the preferred 6x distance. Both views sit behind and to the skier's right,
      // looking down the piste over the right shoulder. Flipping the forward offset
      // changes only the viewing direction, not the camera-to-skier distance.
      const isometricDistanceScale=desktopIsometric?4:6;
      const forwardOffset=-8.5*isometricDistanceScale;
      const lateralOffset=4.8*isometricDistanceScale;
      const heightOffset=5.6*isometricDistanceScale;
      const baseHorizontalDistance=Math.hypot(forwardOffset,lateralOffset);
      const totalCameraDistance=Math.hypot(baseHorizontalDistance,heightOffset);
      const baseElevation=Math.atan2(heightOffset,baseHorizontalDistance);
      const cameraElevation=THREE.MathUtils.clamp(
        baseElevation+this.isometricCameraOrbitPitch,
        0.12,1.15
      );
      const horizontalScale=Math.cos(cameraElevation)/Math.cos(baseElevation);
      const adjustedForwardOffset=forwardOffset*horizontalScale;
      const adjustedLateralOffset=lateralOffset*horizontalScale;
      const adjustedHeightOffset=totalCameraDistance*Math.sin(cameraElevation);
      this.thirdPersonDesiredPosition.set(
        this.thirdPersonLookTarget.x+forwardX*adjustedForwardOffset+rightX*adjustedLateralOffset,
        this.thirdPersonLookTarget.y+adjustedHeightOffset,
        this.thirdPersonLookTarget.z+forwardZ*adjustedForwardOffset+rightZ*adjustedLateralOffset
      );
    }else{
      const viewYaw=this.headingYaw+this.lookYaw;
      const elevation=THREE.MathUtils.clamp(0.28-this.lookPitch,0.08,0.78);
      const distance=6.45-0.48*this.stanceCameraBlend;
      const horizontal=distance*Math.cos(elevation);
      const forwardX=-Math.sin(this.headingYaw),forwardZ=-Math.cos(this.headingYaw);
      this.thirdPersonLookTarget.set(
        this.position.x,
        this.position.y+this.airborneHeight+1.18-0.16*this.stanceCameraBlend,
        this.position.z
      );
      this.thirdPersonDesiredPosition.set(
        this.thirdPersonLookTarget.x+Math.sin(viewYaw)*horizontal,
        this.thirdPersonLookTarget.y+distance*Math.sin(elevation),
        this.thirdPersonLookTarget.z+Math.cos(viewYaw)*horizontal
      );
    }
    const needsThirdPerson=this.viewBlendTarget>0.001||this.viewBlend>0.001;
    if(needsThirdPerson){
      const cameraX=this.thirdPersonDesiredPosition.x,cameraZ=this.thirdPersonDesiredPosition.z;
      const cachedCameraGround=this.cameraGroundSample;
      const now=performance.now();
      const cacheClose=cachedCameraGround&&
        (cameraX-cachedCameraGround.x)**2+(cameraZ-cachedCameraGround.z)**2<4;
      const cameraGround=cacheClose&&now-cachedCameraGround.at<100
        ?cachedCameraGround.hit
        :this._groundAt(cameraX,cameraZ);
      if(!cacheClose||now-cachedCameraGround.at>=100){
        this.cameraGroundSample={x:cameraX,z:cameraZ,hit:cameraGround,at:now};
      }
      if(cameraGround){
        this.thirdPersonDesiredPosition.y=Math.max(
          this.thirdPersonDesiredPosition.y,
          cameraGround.point.y+1.35
        );
      }
      if(!this.thirdPersonCameraInitialized){
        this.thirdPersonCameraPosition.copy(this.camera.position);
        this.thirdPersonCameraQuaternion.copy(this.camera.quaternion);
        this.thirdPersonCameraLookTarget.copy(this.thirdPersonLookTarget);
        this.thirdPersonCameraInitialized=true;
      }
      const follow=1-Math.exp(-dt*(isometric?4.8:8.5));
      this.thirdPersonCameraPosition.lerp(this.thirdPersonDesiredPosition,follow);
      this.camera.position.copy(this.thirdPersonCameraPosition);
      if(isometric){
        const lookFollow=1-Math.exp(-dt*5.2);
        this.thirdPersonCameraLookTarget.lerp(this.thirdPersonLookTarget,lookFollow);
        this.camera.lookAt(this.thirdPersonCameraLookTarget);
      }else{
        this.camera.lookAt(this.thirdPersonLookTarget);
        this.thirdPersonCameraLookTarget.copy(this.thirdPersonLookTarget);
      }
      this.thirdPersonCameraQuaternion.copy(this.camera.quaternion);
    }

    const blendFollow=1-Math.exp(-dt*4.2);
    this.viewBlend+=(this.viewBlendTarget-this.viewBlend)*blendFollow;
    if(Math.abs(this.viewBlendTarget-this.viewBlend)<0.001)this.viewBlend=this.viewBlendTarget;
    const targetFov=resolveSkierViewFov(this.cameraFovBase,this.viewBlend,this.firstPersonFovScale);
    if(Number.isFinite(targetFov)&&Math.abs(this.camera.fov-targetFov)>0.01){
      this.camera.fov=targetFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.copy(this.firstPersonPosition).lerp(
      needsThirdPerson?this.thirdPersonCameraPosition:this.firstPersonPosition,
      this.viewBlend
    );
    this.camera.quaternion.copy(this.firstPersonQuaternion);
    if(needsThirdPerson)this.camera.quaternion.slerp(this.thirdPersonCameraQuaternion,this.viewBlend);
    this.camera.rotation.order='YXZ';
    this.camera.updateMatrixWorld(true);
    if(this.viewBlend<=0.001&&this.viewBlendTarget<=0.001){
      this.thirdPersonCameraInitialized=false;
    }
  }

  _downhillClearance(x,z,normal,distances=[6,12,18,26]) {
    const downhill=this._gravityAlongSurface(normal);
    downhill.y=0;
    if(downhill.lengthSq()<1e-8)return 0;
    downhill.normalize();
    let clearance=0;
    for(const distance of distances){
      if(!this._groundAt(x+downhill.x*distance,z+downhill.z*distance))break;
      clearance=distance;
    }
    return clearance;
  }

  _isUsableSkiStart(hit,minClearance=8) {
    if(!hit?.point||!hit?.normal)return false;
    const slope=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
    if(slope<4||slope>55)return false;
    return this._downhillClearance(hit.point.x,hit.point.z,hit.normal)>=(minClearance-1e-4);
  }

  async start(terrain,spawnHint=null,{deferInput=false,onProgress=()=>{},isCurrent=()=>true,requestPointerLock=true}={}) {
    const cameraFov=Number(this.camera?.fov);
    this.cameraFovBase=Number.isFinite(cameraFov)?cameraFov:null;
    const startupStarted=performance.now();
    const buildToken=++this.terrainBuildToken;
    this.active=false;
    this.inputEnabled=false;
    if(!terrain||typeof terrain.traverse!=='function'){
      this.lastStartError='INVALID_TERRAIN';
      this.lastStartDiagnostics={receivedTerrain:!!terrain,hasTraverse:typeof terrain?.traverse==='function'};
      return false;
    }
    this.terrain=terrain;
    this.nextGroundSample=null;
    this.cameraGroundSample=null;
    this.lastStartError=null;
    this.lastStartDiagnostics=null;
    this.lastSpawnInfo=null;
    this.liftRide=null;
    this.terrain.updateWorldMatrix(true,true);
    this.bounds.setFromObject(this.terrain);
    if(this.bounds.isEmpty()){
      this.terrain=null;this.lastStartError='EMPTY_TERRAIN';
      this.lastStartDiagnostics={terrainType:terrain.type||'unknown'};
      return false;
    }
    const lookupReady=await this._buildTerrainLookup(
      progress=>onProgress(progress),
      ()=>buildToken===this.terrainBuildToken&&isCurrent()
    );
    if(buildToken!==this.terrainBuildToken||!isCurrent())return false;
    onProgress({phase:'spawn',progress:0});
    const spawnStarted=performance.now();
    const isDroneSpawn=spawnHint?.fromDrone===true;
    const isPisteSpawn=spawnHint?.fromPiste===true;
    let spawnFound=false;

    if(isDroneSpawn){
      const rawPosition=spawnHint.position;
      const droneX=Number(Array.isArray(rawPosition)?rawPosition[0]:rawPosition?.x);
      const droneZ=Number(Array.isArray(rawPosition)?rawPosition[2]:rawPosition?.z);
      const hit=Number.isFinite(droneX)&&Number.isFinite(droneZ)
        ?this._groundAt(droneX,droneZ)
        :null;

      if(hit){
        const center=this.bounds.getCenter(new THREE.Vector3());
        this._setSpawn(hit,center);
        const downhill=this._gravityAlongSurface(this.lastGroundNormal);
        downhill.y=0;

        if(downhill.lengthSq()>1e-8){
          downhill.normalize();
          // On drone handoff, orient the skis along the camera's horizontal
          // viewing direction, projected onto the piste surface.
          const droneYaw=Number(spawnHint.yaw);
          const droneForward=Number.isFinite(droneYaw)
            ?new THREE.Vector3(-Math.sin(droneYaw),0,-Math.cos(droneYaw)).projectOnPlane(this.lastGroundNormal)
            :new THREE.Vector3();
          if(droneForward.lengthSq()>1e-8){
            droneForward.normalize();
            this.headingYaw=Math.atan2(-droneForward.x,-droneForward.z);
          }else{
            droneForward.copy(downhill);
            this.headingYaw=Math.atan2(-downhill.x,-downhill.z);
          }
          const droneVelocity=spawnHint.velocity?.clone?.()||new THREE.Vector3();
          droneVelocity.projectOnPlane(this.lastGroundNormal);
          const downhillCarry=Math.max(0,droneVelocity.dot(downhill));
          const initialSpeed=THREE.MathUtils.clamp(1.25+downhillCarry*0.35,1.25,6);
          // Keep the existing handoff speed, but start travelling in the
          // direction the drone camera was facing when the switch was made.
          this.velocity.copy(droneForward).multiplyScalar(initialSpeed);
        }else{
          // Flat aprons have no gravity fall-line: face the drone heading and
          // start stationary instead of inheriting the drone's flight speed.
          const droneVelocity=spawnHint.velocity?.clone?.()||new THREE.Vector3();
          const yaw=Number(spawnHint.yaw);
          this.headingYaw=Number.isFinite(yaw)
            ?yaw
            :(droneVelocity.lengthSq()>1e-6
              ?Math.atan2(-droneVelocity.x,-droneVelocity.z)
              :0);
          this.velocity.set(0,0,0);
        }

        this.lookYaw=0;
        this.lookPitch=-0.035;
        this._syncCamera(0);
        this._updateSkiRig();
        this.lastSpawnInfo={
          ...this.lastSpawnInfo,
          spawnType:'drone-ground-projection',
          dronePosition:[
            Number(droneX.toFixed(2)),
            Number((Number(rawPosition?.y)||hit.point.y).toFixed(2)),
            Number(droneZ.toFixed(2))
          ],
          groundHeight:Number(hit.point.y.toFixed(2))
        };
        spawnFound=true;
      }else{
        this.lastStartError='NO_GROUND_UNDER_DRONE';
        this.lastStartDiagnostics={
          dronePosition:rawPosition?[
            Number.isFinite(droneX)?droneX:null,
            Number.isFinite(Number(rawPosition?.y))?Number(rawPosition.y):null,
            Number.isFinite(droneZ)?droneZ:null
          ]:null,
          bounds:{min:this.bounds.min.toArray(),max:this.bounds.max.toArray()},
          lookupReady:!!lookupReady
        };
      }
    }else if(spawnHint?.position&&!spawnHint.startAtTop){
      // Authored Scene Editor spawn points stay exact and retain ski-start checks.
      const rawPosition=spawnHint.position;
      const x=Number(Array.isArray(rawPosition)?rawPosition[0]:rawPosition?.x);
      const z=Number(Array.isArray(rawPosition)?rawPosition[2]:rawPosition?.z);
      const hit=Number.isFinite(x)&&Number.isFinite(z)?this._groundAt(x,z):null;
      if(hit&&this._isUsableSkiStart(hit,6)){
        const center=this.bounds.getCenter(new THREE.Vector3());
        this._setSpawn(hit,center);
        if(Number.isFinite(spawnHint.headingYaw)){
          this.headingYaw=spawnHint.headingYaw;
          this._syncCamera(0);
          this._updateSkiRig();
        }
        this.lastSpawnInfo={
          ...this.lastSpawnInfo,
          spawnType:isPisteSpawn?'selected-piste':'scene-editor',
          slot:String(spawnHint.slot||'')
        };
        spawnFound=true;
      }else if(isPisteSpawn){
        this.lastStartError='SELECTED_PISTE_START_NOT_USABLE';
        this.lastStartDiagnostics={
          selectedPisteSlot:String(spawnHint.slot||''),
          requestedPosition:[x,Number.isFinite(Number(rawPosition?.y))?Number(rawPosition.y):null,z],
          groundFound:!!hit
        };
      }
    }

    // A drone handoff or a selected piste must never silently relocate to
    // Stage 1 / spawn 1 when its explicitly requested position is invalid.
    if(!spawnFound&&!isDroneSpawn&&!isPisteSpawn){
      // Match the explicit key-1 summit respawn; never use a multiplayer slot here.
      const defaultHit=this._findSpawn(0);
      spawnFound=!!defaultHit;
      if(defaultHit)this.lastSpawnInfo={...this.lastSpawnInfo,spawnType:'stage1-summit'};
    }
    this.terrainPerformance.spawnSearchMs=performance.now()-spawnStarted;
    if(buildToken!==this.terrainBuildToken||!isCurrent())return false;
    onProgress({phase:'spawn',progress:1});
    if(!spawnFound){
      if(!isDroneSpawn&&!isPisteSpawn)this.lastStartError='NO_USABLE_SLOPE';
      this.lastStartDiagnostics=this.lastStartDiagnostics||{
        bounds:{min:this.bounds.min.toArray(),max:this.bounds.max.toArray()},
        lookupReady:!!lookupReady,
        meshCount:this.terrainLookup?.meshCount||0,
        triangleCount:this.terrainLookup?.triangleCount||0,
        occupiedCells:this.terrainLookup?.occupiedCells||0
      };
      return false;
    }

    this.active=true;
    this.inputEnabled=!deferInput;
    this.airborneWorldY=null;this.airborneHeight=0;this.airborneVelocityY=0;
    this.keys.clear();
    this.pushCooldown=0;
    this.avatarPushPulse=0;
    this.skiSteerAngle=0;
    if(this.skiRig)this.skiRig.visible=true;
    this._syncCamera(0);
    this._updateSkiRig();
    this._updateSkierAvatar();
    this.domElement.style.cursor=this.touchMode?'':'crosshair';
    this.lastPointerLockError=null;
    if(requestPointerLock&&!this.touchMode){
      try{
        const result=this.domElement.requestPointerLock?.();
        if(result&&typeof result.catch==='function'){
          result.catch(error=>{
            this.lastPointerLockError=error?.message||String(error);
            this.onPointerLock(false);
          });
        }
      }catch(error){
        this.lastPointerLockError=error?.message||String(error);
        this.onPointerLock(false);
      }
    }else{
      this.onPointerLock(false);
    }
    this.terrainPerformance.startupMs=performance.now()-startupStarted;
    this.onHud({
      speed:this.velocity.length(),slope:this.slopeDeg,grounded:true,
      acceleration:this.lastLongitudinalAccel,snowMu:this.snowMu,tuck:false,
      cameraView:this.cameraPresentation==='isometric'?'isometric':(this.viewBlendTarget>0.5?'third':'first'),massKg:this.massKg
    });
    return true;
  }

  respawnAtCustomSpawn(spawn){
    if(!this.active||!this.terrain||!this.terrainLookup||!spawn)return false;
    this.lastCustomSpawnError=null;
    const rawPosition=spawn.position;
    const x=Number(Array.isArray(rawPosition)?rawPosition[0]:rawPosition?.x);
    const savedY=Number(Array.isArray(rawPosition)?rawPosition[1]:rawPosition?.y);
    const z=Number(Array.isArray(rawPosition)?rawPosition[2]:rawPosition?.z);
    const headingYaw=Number(spawn.headingYaw);
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(headingYaw)){
      this.lastCustomSpawnError={code:'INVALID_POSITION',message:'сохранённые координаты точки повреждены'};
      return false;
    }

    // Use the stored world-space Y to select the exact piste surface the user
    // clicked, rather than accidentally choosing another overlapping mesh.
    const hasReferenceY=Number.isFinite(savedY);
    const hit=this._groundAt(x,z,hasReferenceY?savedY:null,hasReferenceY?2.5:Infinity);
    if(!hit){
      this.lastCustomSpawnError={code:'SURFACE_NOT_FOUND',message:'не найдена поверхность на высоте сохранённой точки'};
      return false;
    }

    const slope=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y,-1,1)));
    if(!isCustomSpawnSlopeAllowed(slope,55)){
      this.lastCustomSpawnError={
        code:'UNSUITABLE_SLOPE',
        message:'уклон в этой точке '+slope.toFixed(1)+'° превышает допустимые 55°'
      };
      return false;
    }

    const runout=evaluateCustomSpawnRunout({
      x:hit.point.x,z:hit.point.z,headingYaw,normal:hit.normal,
      hasGroundAt:(sampleX,sampleZ)=>!!this._groundAt(sampleX,sampleZ)
    });
    if(!runout.usable){
      this.lastCustomSpawnError={
        code:'NO_RUNOUT',
        message:'перед точкой нет непрерывного рельефа хотя бы на 3 м — проверь направление маркера'
      };
      return false;
    }
    const center=this.bounds.getCenter(new THREE.Vector3());
    this.airborneWorldY=null;
    this.airborneHeight=0;
    this.airborneVelocityY=0;
    this.keys.clear();
    this.pushCooldown=0;
    this.avatarPushPulse=0;
    this.skiSteerAngle=0;
    this.jumpCooldown=0;
    this.jumpTakeoffPulse=0;
    this.landingPulse=0;
    this.normalForceN=0;
    this.lateralForceN=0;
    this.totalSkiLoadN=0;
    this.outsideSkiLoadN=0;
    this.insideSkiLoadN=0;
    this.outsideLoadShare=0.5;
    this.lateralAcceleration=0;
    this.active=true;
    this.inputEnabled=true;
    if(this.skiRig)this.skiRig.visible=true;
    if(this.skierAvatar)this.skierAvatar.visible=true;
    this._setSpawn(hit,center);
    this.headingYaw=headingYaw;
    this._syncCamera(0);
    this._updateSkiRig();
    this.lastCustomSpawnError=null;
    this.lastSpawnInfo={...this.lastSpawnInfo,spawnType:'scene-editor',slot:String(spawn.slot||''),runoutMeters:runout.clearance,runoutDirection:runout.direction};
    this._updateSkierAvatar();
    this.onHud({
      speed:0,slope:this.slopeDeg,grounded:true,
      acceleration:0,snowMu:this.snowMu,tuck:false,
      cameraView:this.cameraPresentation==='isometric'?'isometric':(this.viewBlendTarget>0.5?'third':'first'),massKg:this.massKg
    });
    this.lastStartError=null;
    this.lastStartDiagnostics=null;
    return true;
  }

  respawnAtTop(){
    if(!this.active||!this.terrain||!this.terrainLookup)return false;
    this.terrain.updateWorldMatrix(true,true);
    this.bounds.setFromObject(this.terrain);
    if(this.bounds.isEmpty())return false;
    const center=this.bounds.getCenter(new THREE.Vector3());
    const hit=this._findSpawn(0);
    if(!hit){
      this.lastStartError='NO_USABLE_SLOPE';
      return false;
    }
    this.airborneWorldY=null;
    this.airborneHeight=0;
    this.airborneVelocityY=0;
    this.keys.clear();
    this.pushCooldown=0;
    this.avatarPushPulse=0;
    this.skiSteerAngle=0;
    this.jumpCooldown=0;
    this.jumpTakeoffPulse=0;
    this.landingPulse=0;
    this.normalForceN=0;
    this.lateralForceN=0;
    this.totalSkiLoadN=0;
    this.outsideSkiLoadN=0;
    this.insideSkiLoadN=0;
    this.outsideLoadShare=0.5;
    this.lateralAcceleration=0;
    this.active=true;
    this.inputEnabled=true;
    if(this.skiRig)this.skiRig.visible=true;
    if(this.skierAvatar)this.skierAvatar.visible=true;
    this._setSpawn(hit,center);
    this.lastSpawnInfo={...this.lastSpawnInfo,spawnType:'stage1-summit'};
    this._updateSkierAvatar();
    this.onHud({
      speed:0,slope:this.slopeDeg,grounded:true,
      acceleration:0,snowMu:this.snowMu,tuck:false,
      cameraView:this.cameraPresentation==='isometric'?'isometric':(this.viewBlendTarget>0.5?'third':'first'),massKg:this.massKg
    });
    this.lastStartError=null;
    this.lastStartDiagnostics=null;
    return true;
  }

  enableInput(){
    this.inputEnabled=true;
    this.keys.clear();
  }

  stop({keepSceneModel=false}={}) {
    this.terrainBuildToken++;
    this.liftRide=null;
    this.active=false;
    this.inputEnabled=false;
    this.keys.clear();
    this.clearRouteAssist({resetCamera:false});
    this.cameraPresentation='first';
    this.previousNonIsometricCamera='first';
    this.pushCooldown=0;
    this.avatarPushPulse=0;
    this.autoSpeedAssistPending=false;
    this.autoSpeedAssistCooldown=0;
    this.skiSteerAngle=0;
    this.airborneCameraPitch=0;
    this.airborneHeight=0;
    this.airborneVelocityY=0;
    this.airborneWorldY=null;
    this.jumpTakeoffPulse=0;
    this.landingPulse=0;
    this.normalForceN=0;
    this.lateralForceN=0;
    this.totalSkiLoadN=0;
    this.outsideSkiLoadN=0;
    this.insideSkiLoadN=0;
    this.outsideLoadShare=0.5;
    this.lateralAcceleration=0;
    if(keepSceneModel)this.showForOverview();
    else this.hideForOverview();
    if(Number.isFinite(this.cameraFovBase)){
      if(Math.abs(this.camera.fov-this.cameraFovBase)>0.01){
        this.camera.fov=this.cameraFovBase;
        this.camera.updateProjectionMatrix();
      }
      this.cameraFovBase=null;
    }
    this.domElement.style.cursor='';
    if(document.pointerLockElement===this.domElement) document.exitPointerLock?.();
    this.terrain=null;
    this.nextGroundSample=null;
    this.cameraGroundSample=null;
  }

  _tryManualJump() {
    if(!this.active||!this.inputEnabled||!this.terrain||this.liftRide)return false;
    if(this.airborneWorldY!==null||this.airborneHeight>0.02||this.jumpCooldown>0)return false;
    // Take-off impulse acts on the skier + equipment mass. Flight is tracked in world height.
    const contact=this._groundAt(this.position.x,this.position.z);
    if(!contact)return false;
    this.position.copy(contact.point);
    this.lastGroundNormal.copy(contact.normal);
    this.airborneWorldY=contact.point.y+0.055;
    this.airborneHeight=0;
    this.airborneVelocityY=this.velocity.y+this.manualJumpImpulseNs/this.massKg;
    this.velocity.y=0;
    this.jumpCooldown=0.68;
    this.jumpTakeoffPulse=1;
    this.avatarPushPulse=Math.max(this.avatarPushPulse,0.35);
    this.lastJumpAt=performance.now();
    return true;
  }

  _tryBumpJump(speed) {
    if(this.airborneWorldY!==null||this.airborneHeight>0.01||this.airborneVelocityY>0.01||this.jumpCooldown>0)return false;
    if(speed<14.5||this.lastLongitudinalAccel<2.8)return false;
    const direction=new THREE.Vector3(this.velocity.x,0,this.velocity.z);
    if(direction.lengthSq()<1e-6)return false;
    direction.normalize();
    const near=this._groundAt(this.position.x+direction.x*2.1,this.position.z+direction.z*2.1);
    const far=this._groundAt(this.position.x+direction.x*4.7,this.position.z+direction.z*4.7);
    if(!near||!far)return false;

    const rise=near.point.y-this.position.y;
    const drop=near.point.y-far.point.y;
    const crestHeight=near.point.y-(this.position.y+far.point.y)*0.5;
    if(rise<0.12||drop<0.10||crestHeight<0.26)return false;

    this.airborneWorldY=this.position.y+0.055;
    this.airborneHeight=0;
    this.airborneVelocityY=this.velocity.y+this.bumpJumpImpulseNs/this.massKg;
    this.velocity.y=0;
    this.jumpCooldown=1.2;
    return true;
  }


  setStaticObstacleBoxes(boxes = []) {
    this.staticObstacleBoxes = Array.isArray(boxes)
      ? boxes.filter(box => box &&
          Number.isFinite(Number(box.minX)) && Number.isFinite(Number(box.maxX)) &&
          Number.isFinite(Number(box.minZ)) && Number.isFinite(Number(box.maxZ)) &&
          Number(box.maxX) > Number(box.minX) && Number(box.maxZ) > Number(box.minZ))
      : [];
  }

  _obstaclePenetration(box, x, z, bodyBaseY = Number(this.position?.y) || 0) {
    const minY = Number(box.minY), maxY = Number(box.maxY);
    if (Number.isFinite(minY) && Number.isFinite(maxY)) {
      const bodyHeight = Math.max(0.5, Number(this.obstacleCollisionHeight) || 1.8);
      const baseY = Number(bodyBaseY);
      if (Number.isFinite(baseY) &&
          (baseY + bodyHeight < minY || baseY > maxY)) return 0;
    }
    const radius = this.obstacleCollisionRadius || 0;
    const minX = Number(box.minX) - radius, maxX = Number(box.maxX) + radius;
    const minZ = Number(box.minZ) - radius, maxZ = Number(box.maxZ) + radius;
    if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) return 0;
    return Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
  }

  _canMoveAlongObstacleAxis(startX, startZ, endX, endZ, axis, bodyBaseY = Number(this.position?.y) || 0) {
    const delta = axis === 'x' ? endX - startX : endZ - startZ;
    if (Math.abs(delta) < 1e-8) return true;
    const steps = Math.max(1, Math.ceil(Math.abs(delta) / 0.3));
    let previousX = startX, previousZ = startZ;
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const nextX = axis === 'x' ? startX + delta * t : startX;
      const nextZ = axis === 'z' ? startZ + delta * t : startZ;
      for (const box of this.staticObstacleBoxes) {
        const previousPenetration = this._obstaclePenetration(box, previousX, previousZ, bodyBaseY);
        const nextPenetration = this._obstaclePenetration(box, nextX, nextZ, bodyBaseY);
        if (nextPenetration > 1e-4 &&
            !(previousPenetration > 1e-4 && nextPenetration < previousPenetration - 1e-4)) return false;
      }
      previousX = nextX; previousZ = nextZ;
    }
    return true;
  }

  _resolveObstacleMotion(targetX, targetZ) {
    let x = this.position.x, z = this.position.z;
    let blockedX = false, blockedZ = false;
    if (!this.staticObstacleBoxes?.length) return { x: targetX, z: targetZ, blockedX, blockedZ };
    const bodyBaseY = this.airborneWorldY !== null && Number.isFinite(Number(this.airborneWorldY))
      ? Number(this.airborneWorldY)
      : Number(this.position.y || 0) + Number(this.airborneHeight || 0);
    if (this._canMoveAlongObstacleAxis(x, z, targetX, z, 'x', bodyBaseY)) x = targetX;
    else blockedX = true;
    if (this._canMoveAlongObstacleAxis(x, z, x, targetZ, 'z', bodyBaseY)) z = targetZ;
    else blockedZ = true;
    return { x, z, blockedX, blockedZ };
  }


  boardLiftChair(pose, metadata = {}) {
    if (!this.active || !this.inputEnabled || this.liftRide || !pose?.seatPosition?.isVector3) return false;
    this.liftRide = {
      routeId: String(metadata.routeId || pose.routeId || ''),
      chairIndex: Math.floor(Number(metadata.chairIndex ?? pose.chairIndex)),
      stationSide: metadata.stationSide === 'upper' || pose.stationSide === 'upper' ? 'upper' : 'lower',
      lastPose: pose
    };
    this.keys.clear();
    this.velocity.set(0, 0, 0);
    this.airborneWorldY = null;
    this.airborneHeight = 0;
    this.airborneVelocityY = 0;
    this.lastGroundContact = false;
    if (this.skiRig) this.skiRig.visible = false;
    if (this.skierAvatar) this.skierAvatar.visible = false;
    this.updateLiftRide(pose);
    return true;
  }

  _getLiftViewDirection(tangent) {
    const viewDirection = tangent.clone().normalize()
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lookYaw);
    viewDirection.y += Math.sin(THREE.MathUtils.clamp(this.lookPitch, -0.58, 0.45));
    if (viewDirection.lengthSq() < 1e-8) viewDirection.set(0, 0, -1);
    return viewDirection.normalize();
  }

  updateLiftRide(pose) {
    if (!this.liftRide || !pose?.seatPosition?.isVector3 || !pose?.tangent?.isVector3) return false;
    this.liftRide.lastPose = pose;
    this.position.copy(pose.seatPosition);
    this.headingYaw = Math.atan2(-pose.tangent.x, -pose.tangent.z);
    const cameraPosition = pose.seatPosition.clone().add(new THREE.Vector3(0, 1.22, 0));
    // Keep chair mouse yaw consistent with the normal skier camera.
    const viewDirection = this._getLiftViewDirection(pose.tangent);
    this.camera.position.copy(cameraPosition);
    this.camera.lookAt(cameraPosition.clone().addScaledVector(viewDirection, 12));
    this.camera.rotation.order = 'YXZ';
    this.camera.updateMatrixWorld(true);
    const speed = Math.max(0, Number(pose.speedMps) || 0);
    this.onHud({
      speed, slope: 0, grounded: true, acceleration: 0,
      snowMu: this.snowMu, tuck: false, massKg: this.massKg,
      liftRide: true, cameraView:this.cameraPresentation==='isometric'?'isometric':'first'
    });
    return true;
  }

  disembarkFromLiftChair(pose = this.liftRide?.lastPose) {
    if (!this.liftRide || !this.terrain || !pose?.seatPosition?.isVector3) return false;
    const hit = this._groundAt(pose.seatPosition.x, pose.seatPosition.z);
    if (!hit) return false;
    const forward = pose.tangent?.clone?.().projectOnPlane(hit.normal) || new THREE.Vector3();
    if (forward.lengthSq() < 1e-8) {
      forward.copy(this._gravityAlongSurface(hit.normal));
      forward.y = 0;
    }
    if (forward.lengthSq() > 1e-8) forward.normalize();
    this.liftRide = null;
    this.keys.clear();
    this.position.copy(hit.point);
    this.lastGroundNormal.copy(hit.normal);
    this.slopeDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.normal.y, -1, 1)));
    if (forward.lengthSq() > 1e-8) this.headingYaw = Math.atan2(-forward.x, -forward.z);
    this.velocity.set(0, 0, 0);
    this.airborneWorldY = null;
    this.airborneHeight = 0;
    this.airborneVelocityY = 0;
    this.nextGroundSample = null;
    this.cameraGroundSample = null;
    this.lastGroundContact = true;
    this.autoSpeedAssistPending=true;
    this.autoSpeedAssistCooldown=0;
    this.inputEnabled = true;
    if (this.skiRig) this.skiRig.visible = true;
    this._syncCamera(0);
    this._updateSkiRig();
    this._updateSkierAvatar();
    this.lastSpawnInfo = {
      terrainName: this.terrain?.name || this.terrain?.type || 'terrain',
      position: hit.point.toArray().map(value => Number(value.toFixed(2))),
      slopeDeg: Number(this.slopeDeg.toFixed(2)),
      spawnType: 'ski-lift-disembark'
    };
    this.onHud({
      speed: 0, slope: this.slopeDeg, grounded: true, acceleration: 0,
      snowMu: this.snowMu, tuck: false, massKg: this.massKg,
      liftRide: false, cameraView:this.cameraPresentation==='isometric'?'isometric':(this.viewBlendTarget>0.5?'third':'first')
    });
    return hit;
  }

  update(dt) {
    if (this.liftRide || !this.active || !this.inputEnabled || !this.terrain) return;
    dt=THREE.MathUtils.clamp(dt,0,0.04);

    this.lastUpdateAt=performance.now();
    const cachedGround=this.nextGroundSample;
    const groundedReferenceY=this.airborneWorldY===null?this.position.y:null;
    const maxGroundSnap=Math.max(7,Math.min(14,this.velocity.length()*dt*1.25+5));
    let currentHit=null;
    if(cachedGround&&Math.abs(cachedGround.x-this.position.x)<0.002&&Math.abs(cachedGround.z-this.position.z)<0.002){
      currentHit=cachedGround.hit;
    }else{
      currentHit=this._groundAt(
        this.position.x,this.position.z,groundedReferenceY,
        groundedReferenceY===null?Infinity:maxGroundSnap
      );
    }
    this.nextGroundSample=null;
    this.lastGroundContact=!!currentHit;
    if(currentHit){
      this.position.copy(currentHit.point);
      this._smoothGroundNormal(currentHit.normal,dt);
    }else if(this.airborneWorldY===null){
      // Leaving a piste mesh is not a stop condition. Keep horizontal momentum
      // and begin a short, gravity-driven drop until the combined terrain finds ground.
      this.airborneWorldY=this.position.y+this.airborneHeight+0.055;
      this.airborneVelocityY=Math.min(this.velocity.y,-0.35);
      this.airborneHeight=0;
    }
    const normal=this.lastGroundNormal;
    const airborneAtStart=this.airborneWorldY!==null;
    if(!airborneAtStart)this.velocity.addScaledVector(normal,-this.velocity.dot(normal));

    const mouseRouteControl=this.isMouseRoutePresentationActive();
    const left=!mouseRouteControl&&(this.keys.has('a')||this.keys.has('arrowleft'));
    const right=!mouseRouteControl&&(this.keys.has('d')||this.keys.has('arrowright'));
    const tuck=!mouseRouteControl&&(this.keys.has('w')||this.keys.has('arrowup'));
    const brake=!mouseRouteControl&&(this.keys.has('s')||this.keys.has('arrowdown'));
    const push=!mouseRouteControl&&this.keys.has('shift');
    const now=performance.now();
    const mouseIdleSeconds=mouseRouteControl&&!this.mouseSteeringPaused
      ?Math.max(0,(now-(Number(this.lastMouseSteeringActivityAt)||now))/1000)
      :0;
    const idleRamp=THREE.MathUtils.clamp((mouseIdleSeconds-3)/7,0,1);
    const idleReturnBlend=idleRamp*idleRamp*(3-2*idleRamp);
    // After 3 seconds without mouse response, fade the held steering command
    // and increase piste-centering pressure continuously until the 10-second cap.
    const effectiveMouseSteer=this.mouseSteerTarget*(1-idleReturnBlend);
    const routeCenteringMultiplier=1+3*idleReturnBlend;
    const inputSteer=mouseRouteControl
      ?(this.mouseSteeringPaused?0:effectiveMouseSteer)
      :(right?1:0)-(left?1:0);
    const routeAssistFrame=!airborneAtStart&&this.routeAssist
      ?this._getRouteAssistFrame(inputSteer,normal,routeCenteringMultiplier)
      :null;
    const steer=routeAssistFrame?routeAssistFrame.steer:inputSteer;
    const mobileSteerScale=this.touchMode?0.68:1;
    const steerResponse=this.touchMode?9:13;
    this.skiSteerAngle+=(steer*0.46*mobileSteerScale-this.skiSteerAngle)*(1-Math.exp(-dt*steerResponse));

    const gravityTangent=this._gravityAlongSurface(normal);
    const normalAcceleration=Math.max(0.05,-this.gravity.dot(normal));
    const normalForceN=airborneAtStart?0:this.massKg*normalAcceleration;
    const speedBefore=this.velocity.length();
    const cda=tuck?this.cdaTuck:this.cdaUpright;
    let acceleration=new THREE.Vector3(0,0,0);
    let lateralAcceleration=0;

    let autoStartPush=false;
    if(airborneAtStart) {
      // Flight uses true 3D velocity; slope-tangent vertical speed is folded in at take-off.
      const flightVelocity=new THREE.Vector3(this.velocity.x,this.airborneVelocityY,this.velocity.z);
      const airRelative=flightVelocity.clone().sub(this.windVelocity);
      const relativeAirSpeed=airRelative.length();
      const dragCoefficient=0.5*this.airDensity*cda/this.massKg;
      acceleration.copy(airRelative).multiplyScalar(-dragCoefficient*relativeAirSpeed);
      const flightSpeed=flightVelocity.length();
      if(flightSpeed>0.06)this.lastLongitudinalAccel=acceleration.dot(flightVelocity.divideScalar(flightSpeed));
      else this.lastLongitudinalAccel=0;
      this.velocity.x+=acceleration.x*dt;
      this.velocity.z+=acceleration.z*dt;
      this.airborneVelocityY+=acceleration.y*dt;
      this.normalForceN=0;this.lateralForceN=0;this.totalSkiLoadN=0;
      this.outsideSkiLoadN=0;this.insideSkiLoadN=0;
      this.outsideLoadShare=0.5;this.lateralAcceleration=0;
    } else {
      const muEffective=this.snowMu+(brake?this.brakeMu:0)+(Math.abs(steer)>0?this.turnScrubMu*Math.abs(steer):0);
      if(speedBefore>0.06) {
        const travelDirection=this.velocity.clone().divideScalar(speedBefore);
        const airRelative=this.velocity.clone().sub(this.windVelocity);
        const relativeAirSpeed=airRelative.length();
        const dragCoefficient=0.5*this.airDensity*cda/this.massKg;
        const snowFrictionForceN=muEffective*normalForceN;
        acceleration.copy(gravityTangent)
          .addScaledVector(airRelative,-dragCoefficient*relativeAirSpeed)
          .addScaledVector(travelDirection,-snowFrictionForceN/this.massKg);
        const longitudinalAcceleration=acceleration.dot(travelDirection);
        this.lastLongitudinalAccel=longitudinalAcceleration;
        if(longitudinalAcceleration<0&&speedBefore+longitudinalAcceleration*dt<=0)this.velocity.set(0,0,0);
        else this.velocity.addScaledVector(acceleration,dt);
      } else {
        const gravityAlong=gravityTangent.length();
        const staticResistanceN=(this.staticMu+(brake?this.brakeMu:0))*normalForceN;
        if(this.massKg*gravityAlong<=staticResistanceN) {
          this.velocity.set(0,0,0);this.lastLongitudinalAccel=0;
        } else {
          const downhillDirection=gravityTangent.clone().normalize();
          acceleration.copy(gravityTangent).addScaledVector(downhillDirection,-muEffective*normalForceN/this.massKg);
          this.velocity.addScaledVector(acceleration,dt);
          this.lastLongitudinalAccel=acceleration.length();
        }
      }

      // Poles are impulses in N·s, so acceleration response scales with mass.
      this.pushCooldown=Math.max(0,this.pushCooldown-dt);
      if(push&&this.pushCooldown<=0) {
        const yaw=this.headingYaw;
        const pushDirection=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)).projectOnPlane(normal);
        if(pushDirection.lengthSq()>1e-5) {
          pushDirection.normalize();
          const pushDeltaV=this.pushImpulseNs/this.massKg;
          this.velocity.addScaledVector(pushDirection,pushDeltaV);
          this.lastLongitudinalAccel=pushDeltaV/this.pushInterval;
          this.pushCooldown=this.pushInterval;
          this.avatarPushPulse=1;
          this.lastPushAt=performance.now();
        }
      }

      this.velocity.projectOnPlane(normal);
      autoStartPush=this._applyAutomaticSpeedAssist(normal,dt);
      const speedBeforeTurn=this.velocity.length();
      let maxLateralForceN=0;
      if(steer!==0&&speedBeforeTurn>0.20) {
        maxLateralForceN=this.maxEdgeG*normalForceN;
        const maxLateralAcceleration=maxLateralForceN/this.massKg;
        const turnRate=Math.min(this.maxTurnRate,maxLateralAcceleration/speedBeforeTurn)*steer;
        lateralAcceleration=speedBeforeTurn*Math.abs(turnRate);
        const speedToPreserve=speedBeforeTurn;
        this.velocity.applyAxisAngle(normal,-turnRate*dt);
        const afterTurnSpeed=this.velocity.length();
        if(afterTurnSpeed>1e-9)this.velocity.multiplyScalar(speedToPreserve/afterTurnSpeed);
      }

      if(routeAssistFrame&&this.routeAssistSide.lengthSq()>1e-8){
        this.velocity.addScaledVector(this.routeAssistSide,routeAssistFrame.lateralAcceleration*dt);
        this.velocity.projectOnPlane(normal);
        lateralAcceleration=Math.max(lateralAcceleration,Math.abs(routeAssistFrame.lateralAcceleration));
      }

      // Ground reaction combines support normal force and lateral edge reaction.
      this.normalForceN=normalForceN;
      this.lateralForceN=this.massKg*lateralAcceleration;
      this.totalSkiLoadN=Math.hypot(this.normalForceN,this.lateralForceN);
      const edgeDemand=maxLateralForceN>0?THREE.MathUtils.clamp(this.lateralForceN/maxLateralForceN,0,1):0;
      this.outsideLoadShare=steer!==0?0.5+0.1*edgeDemand:0.5;
      this.outsideSkiLoadN=this.totalSkiLoadN*this.outsideLoadShare;
      this.insideSkiLoadN=this.totalSkiLoadN-this.outsideSkiLoadN;
      this.lateralAcceleration=lateralAcceleration;
    }

    this.jumpCooldown=Math.max(0,this.jumpCooldown-dt);
    if(!airborneAtStart)this._tryBumpJump(this.velocity.length());

    const inFlight=this.airborneWorldY!==null;
    const currentSpeed=inFlight?Math.hypot(this.velocity.x,this.velocity.z,this.airborneVelocityY):this.velocity.length();
    if(currentSpeed>this.maxSafeSpeed) {
      const speedScale=this.maxSafeSpeed/currentSpeed;
      this.velocity.x*=speedScale;this.velocity.z*=speedScale;
      if(inFlight)this.airborneVelocityY*=speedScale;
      else this.velocity.y*=speedScale;
    }
    if(inFlight) {
      this.airborneVelocityY-=9.81*dt;
      this.airborneWorldY+=this.airborneVelocityY*dt;
    }

    const proposedNextX=this.position.x+this.velocity.x*dt;
    const proposedNextZ=this.position.z+this.velocity.z*dt;
    const obstacleMotion=this._resolveObstacleMotion(proposedNextX,proposedNextZ);
    let nextX=obstacleMotion.x;
    let nextZ=obstacleMotion.z;
    if(routeAssistFrame?.networkPiste&&!inFlight){
      let nearestNextPiste=null;
      try{nearestNextPiste=this.getNearestPiste({x:nextX,z:nextZ},100);}
      catch(error){console.warn('Не удалось проверить расстояние до ближайшего склона:',error);}
      const constrained=constrainToNearestPiste({x:nextX,z:nextZ},nearestNextPiste,20);
      if(constrained.clamped){
        nextX=constrained.position.x;nextZ=constrained.position.z;
        const dx=nextX-nearestNextPiste.pointX,dz=nextZ-nearestNextPiste.pointZ;
        const length=Math.hypot(dx,dz)||1;
        const outwardX=dx/length,outwardZ=dz/length;
        const outwardSpeed=this.velocity.x*outwardX+this.velocity.z*outwardZ;
        if(outwardSpeed>0){
          this.velocity.x-=outwardX*outwardSpeed;
          this.velocity.z-=outwardZ*outwardSpeed;
        }
      }
    }else if(routeAssistFrame&&this.routeAssist&&!inFlight){
      const constrained=constrainRouteAssistPosition(
        this.routeAssist,{x:nextX,z:nextZ},routeAssistFrame.segmentIndex,
        this.routeAssist.corridorHalfWidthMeters
      );
      if(constrained.clamped&&constrained.projection){
        nextX=constrained.position.x;nextZ=constrained.position.z;
        const projection=constrained.projection;
        const outwardSpeed=this.velocity.x*projection.rightX+this.velocity.z*projection.rightZ;
        if(outwardSpeed*projection.signedOffsetMeters>0){
          this.velocity.x-=projection.rightX*outwardSpeed;
          this.velocity.z-=projection.rightZ*outwardSpeed;
        }
        this.routeAssist.lastSegmentIndex=projection.segmentIndex;
      }
    }
    if(obstacleMotion.blockedX)this.velocity.x=0;
    if(obstacleMotion.blockedZ)this.velocity.z=0;
    const expectedNextGroundY=inFlight?null:(this.position.y+this.velocity.y*dt);
    const nextMaxVerticalDelta=inFlight
      ?Infinity
      :Math.max(7,Math.min(14,this.velocity.length()*dt*1.25+5));
    const nextHit=this._groundAt(nextX,nextZ,expectedNextGroundY,nextMaxVerticalDelta);
    this.nextGroundSample=nextHit?{x:nextX,z:nextZ,hit:nextHit}:null;
    if(nextHit) {
      this.position.copy(nextHit.point);
      this._smoothGroundNormal(nextHit.normal,dt);
      const nextNormal=this.lastGroundNormal;
      if(inFlight) {
        const clearance=this.airborneWorldY-nextHit.point.y-0.055;
        if(clearance<=0&&this.airborneVelocityY<=0) {
          const impactSpeed=Math.abs(this.airborneVelocityY);
          this.airborneWorldY=null;
          this.airborneHeight=0;
          this.airborneVelocityY=0;
          this.landingPulse=THREE.MathUtils.clamp(impactSpeed/3.5,0,1);
          this.velocity.addScaledVector(nextNormal,-this.velocity.dot(nextNormal));
        } else this.airborneHeight=Math.max(0,clearance);
      } else {
        this.airborneHeight=0;this.airborneVelocityY=0;
        this.velocity.addScaledVector(nextNormal,-this.velocity.dot(nextNormal));
      }
      this.slopeDeg=THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(nextNormal.y,-1,1)));
    } else {
      this.position.x=nextX;
      this.position.z=nextZ;
      if(!inFlight){
        this.airborneWorldY=this.position.y+this.airborneHeight+0.055;
        this.airborneVelocityY=Math.min(this.velocity.y,-0.5);
        this.airborneHeight=0;
      }else{
        this.airborneHeight=Math.max(0,this.airborneWorldY-this.position.y-0.055);
      }
      this.normalForceN=0;this.lateralForceN=0;this.totalSkiLoadN=0;
      this.outsideSkiLoadN=0;this.insideSkiLoadN=0;
    }

    const airborne=this.airborneWorldY!==null;
    const grounded=!!nextHit&&!airborne;
    this._syncCamera(steer,dt);
    this._updateSkiRig();
    this._updateSkierAvatar(false,dt,{
      steer:this.skiSteerAngle/0.46,tuck,brake,airborne,
      lateralG:normalAcceleration>0?this.lateralAcceleration/normalAcceleration:0,
      outsideLoadShare:this.outsideLoadShare
    },true);
    const hudSpeed=airborne?Math.hypot(this.velocity.x,this.velocity.z,this.airborneVelocityY):this.velocity.length();
    this.onHud({
      speed:hudSpeed,slope:this.slopeDeg,grounded,acceleration:this.lastLongitudinalAccel,
      snowMu:this.snowMu,pushing:(push||autoStartPush)&&!airborne,airborne,tuck,massKg:this.massKg,
      normalForceN:this.normalForceN,lateralForceN:this.lateralForceN,totalSkiLoadN:this.totalSkiLoadN,
      outsideSkiLoadN:this.outsideSkiLoadN,insideSkiLoadN:this.insideSkiLoadN,
      outsideLoadShare:this.outsideLoadShare,lateralAcceleration:this.lateralAcceleration,
      cameraView:this.cameraPresentation==='isometric'?'isometric':(this.viewBlendTarget>0.5?'third':'first')
    });
  }

  diagnostics() {
    return {
      active:this.active,inputEnabled:this.inputEnabled,heldKeys:[...this.keys],
      position:this.position.toArray(),velocity:this.velocity.toArray(),
      speedMps:Number(this.velocity.length().toFixed(3)),
      airborne:this.airborneWorldY!==null,airborneHeight:Number(this.airborneHeight.toFixed(3)),
      groundContact:this.lastGroundContact,
      staticObstacleBoxCount:this.staticObstacleBoxes?.length || 0,
      liftRide:this.liftRide ? {
        routeId:this.liftRide.routeId,chairIndex:this.liftRide.chairIndex,
        stationSide:this.liftRide.stationSide
      } : null,
      staticObstacleCount:this.staticObstacleBoxes?.length || 0,
      lastInput:this.lastInput,
      lastPushAt:this.lastPushAt,lastJumpAt:this.lastJumpAt,lastUpdateAt:this.lastUpdateAt
    };
  }

  dispose() {
    this.stop();
    window.removeEventListener('keydown',this._onKeyDown,true);
    window.removeEventListener('keyup',this._onKeyUp,true);
    window.removeEventListener('blur',this._onBlur);
    document.removeEventListener('mousemove',this._onMouseMove);
    document.removeEventListener('pointerlockchange',this._onPointerLock);
    this.domElement.removeEventListener('pointerdown',this._onPointerDown);
    window.removeEventListener('pointermove',this._onPointerMove,true);
    window.removeEventListener('pointerup',this._onPointerUp,true);
    window.removeEventListener('pointercancel',this._onPointerCancel,true);
    this.domElement.removeEventListener('lostpointercapture',this._onLostPointerCapture);
    this.domElement.removeEventListener('click',this._onCanvasClick);
    this.domElement.removeEventListener('mouseleave',this._onMouseLeave);
    if(this.scene&&this.skiRig)this.scene.remove(this.skiRig);
    if(this.scene&&this.skierAvatar)this.scene.remove(this.skierAvatar);
    const geometries=new Set(),materials=new Set();
    const disposeRoots=[this.skiRig,this.skierAvatar];
    disposeRoots.forEach(root=>root?.traverse(object=>{
      if(object.geometry)geometries.add(object.geometry);
      if(object.material)(Array.isArray(object.material)?object.material:[object.material]).forEach(m=>materials.add(m));
    }));
    geometries.forEach(g=>g.dispose());
    materials.forEach(m=>m.dispose());
  }
}
