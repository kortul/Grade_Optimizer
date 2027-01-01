import * as THREE from 'three';

export class DroneController {
  constructor({camera,domElement,prepareHeight,sampleHeight,terrainProvider=()=>null,onPointerLock=()=>{},onHud=()=>{}}){
    this.camera=camera;
    this.domElement=domElement;
    this.onPointerLock=onPointerLock;
    this.onHud=onHud;
    this.terrainProvider=terrainProvider;
    this.prepareHeight=prepareHeight;
    this.sampleHeight=sampleHeight;
    this.heightRevision=0;
    this.terrain=null;
    this.terrainBounds=new THREE.Box3();
    this.raycaster=new THREE.Raycaster();
    this.rayOrigin=new THREE.Vector3();
    this.groundDown=new THREE.Vector3(0,-1,0);
    this.minimumTerrainClearance=2.5;
    this.terrainBoundsMargin=100;
    // Double the previous 100 m ceiling above the highest terrain point.
    this.maximumAltitudeAboveTerrain=200;
    this.active=false;
    this.inputEnabled=true;
    this.touchMode=false;
    this.keys=new Set();
    this.velocity=new THREE.Vector3();
    this.yaw=0;
    this.pitch=0;
    this.speed=17;
    this.boostSpeed=200/3.6;
    this.lookSensitivityX=0.00105;
    this.lookSensitivityY=0.00085;
    this.lookEase=15;
    this.accelerationEase=3.4;

    // Use physical key positions so W/S also work with a Russian keyboard layout.
    this.key=e=>{
      const byCode={
        KeyW:'w',KeyA:'a',KeyS:'s',KeyD:'d',
        ArrowUp:'arrowup',ArrowDown:'arrowdown',
        ArrowLeft:'arrowleft',ArrowRight:'arrowright',
        Space:' ',ShiftLeft:'shift',ShiftRight:'shift',
        ControlLeft:'control',ControlRight:'control'
      };
      return byCode[e.code]||(e.key||'').toLowerCase();
    };
    this.down=e=>{
      if(!this.active||!this.inputEnabled)return;
      const k=this.key(e);
      if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' ','shift','control'].includes(k)){
        e.preventDefault();
        this.destination=null;
        this.keys.add(k);
      }
    };
    this.up=e=>this.keys.delete(this.key(e));
    this.blur=()=>this.brake();
    this.mouse=e=>{
      if(!this.active||!this.inputEnabled||document.pointerLockElement!==this.domElement)return;
      this.yaw-=e.movementX*this.lookSensitivityX;
      this.pitch=THREE.MathUtils.clamp(this.pitch-e.movementY*this.lookSensitivityY,-1.25,1.25);
      this.camera.rotation.set(this.pitch,this.yaw,0,'YXZ');
    };
    this.lock=()=>this.onPointerLock(document.pointerLockElement===this.domElement);
    this.click=()=>{
      if(this.active&&!this.presentation&&!this.touchMode&&document.pointerLockElement!==this.domElement){
        const r=this.domElement.requestPointerLock?.();
        if(r&&typeof r.catch==='function')r.catch(()=>{});
      }
    };

    this.endDrag=e=>{
      if(!this.drag||(e&&e.pointerId!==this.drag.id))return;
      const {id}=this.drag;
      this.drag=null;
      if(this.domElement.hasPointerCapture?.(id))this.domElement.releasePointerCapture(id);
    };
    this.flightEvents={
      pointerdown:e=>{
        if(!this.presentation||!this.inputEnabled||this.drag||e.pointerType!=='mouse'||![0,2].includes(e.button))return;
        this.destination=null;
        this.drag={vertical:e.button===2,id:e.pointerId,x:e.clientX,y:e.clientY,turn:0,thrust:0};
        this.domElement.setPointerCapture?.(e.pointerId);
      },
      pointermove:e=>{
        if(!this.drag||e.pointerId!==this.drag.id)return;
        const axis=px=>Math.abs(px)<4?0:THREE.MathUtils.clamp(px/100,-1,1);
        this.drag.turn=this.drag.vertical?0:axis(e.clientX-this.drag.x);
        this.drag.thrust=axis(this.drag.y-e.clientY);
      },
      dblclick:e=>{
        if(!this.presentation||!this.inputEnabled||!this.terrain||e.button!==0)return;
        const {left,top,width,height}=this.domElement.getBoundingClientRect();
        const point=new THREE.Vector2(2*(e.clientX-left)/width-1,1-2*(e.clientY-top)/height);
        this.camera.updateMatrixWorld();
        const ray=new THREE.Raycaster();
        ray.setFromCamera(point,this.camera);
        const hit=ray.intersectObject(this.terrain,true).find(h=>h.object.isMesh);
        if(!hit)return;
        this.brake();
        this.destination=hit.point.clone();
        this.destination.y+=10;
      },
      contextmenu:e=>{if(this.presentation)e.preventDefault();},
      wheel:e=>{
        if(!this.presentation||!this.inputEnabled||e.ctrlKey)return;
        e.preventDefault();
        this.flightSpeed=THREE.MathUtils.clamp(this.flightSpeed*1.2**(-Math.sign(e.deltaY)),2,this.boostSpeed);
      },
      pointerup:this.endDrag,pointercancel:this.endDrag,lostpointercapture:this.endDrag
    };
    for(const [type,handler] of Object.entries(this.flightEvents)){
      this.domElement.addEventListener(type,handler,{passive:false});
    }

    window.addEventListener('keydown',this.down,{passive:false,capture:true});
    window.addEventListener('keyup',this.up,true);
    window.addEventListener('blur',this.blur);
    document.addEventListener('mousemove',this.mouse);
    document.addEventListener('pointerlockchange',this.lock);
    this.domElement.addEventListener('click',this.click);
  }

  setTerrain(terrain){
    if(this.terrain===terrain)return;
    this.destination=null;
    this.terrain=terrain||null;
    this.heightLookup=null;
    this.heightRevision++;
    this.terrainBounds.makeEmpty();
    if(this.terrain){
      this.terrain.updateMatrixWorld(true);
      this.terrainBounds.setFromObject(this.terrain);
    }
  }

  refreshTerrain(){
    let terrain=null;
    try{terrain=this.terrainProvider?.()||null;}catch(e){}
    this.setTerrain(terrain);
  }

  async prepareGround(){
    const root=this.terrain,revision=++this.heightRevision;
    this.heightLookup=null;
    if(!root||!this.prepareHeight||!this.sampleHeight)return;
    try{
      const lookup=await this.prepareHeight(root);
      if(this.terrain===root&&revision===this.heightRevision)this.heightLookup=lookup;
    }catch(error){console.warn('Drone terrain index unavailable',error);}
  }

  getTerrainHeight(x,z){
    if(!this.terrain||this.terrainBounds.isEmpty())return null;
    if(this.heightLookup){
      const y=this.sampleHeight(this.heightLookup,x,z);
      if(Number.isFinite(y))return y;
    }
    const size=this.terrainBounds.getSize(new THREE.Vector3());
    const originY=Math.max(this.terrainBounds.max.y+Math.max(10,size.y*0.02),this.camera.position.y+10);
    this.rayOrigin.set(x,originY,z);
    this.raycaster.set(this.rayOrigin,this.groundDown);
    this.raycaster.near=0;
    this.raycaster.far=Math.max(10000,originY-this.terrainBounds.min.y+100);
    const hits=this.raycaster.intersectObject(this.terrain,true);
    for(const hit of hits){
      if(hit.object?.isMesh&&Number.isFinite(hit.point?.y))return hit.point.y;
    }
    return null;
  }

  enforceTerrainClearance(position){
    if(!this.terrainBounds.isEmpty()&&position.y>=this.terrainBounds.max.y+this.minimumTerrainClearance)return false;
    const groundY=this.getTerrainHeight(position.x,position.z);
    if(groundY===null)return false;
    const safeY=groundY+this.minimumTerrainClearance;
    if(position.y<safeY){
      position.y=safeY;
      if(this.velocity.y<0)this.velocity.y=0;
      return true;
    }
    return false;
  }

  clampToTerrainBounds(position){
    if(!this.terrain||this.terrainBounds.isEmpty())return false;
    const margin=this.terrainBoundsMargin;
    let changed=false;
    for(const axis of ['x','y','z']){
      const min=this.terrainBounds.min[axis]-margin;
      const max=this.terrainBounds.max[axis]+(axis==='y'?this.maximumAltitudeAboveTerrain:margin);
      const value=position[axis];
      if(value<min||value>max){
        position[axis]=THREE.MathUtils.clamp(value,min,max);
        if((value<min&&this.velocity[axis]<0)||(value>max&&this.velocity[axis]>0)){
          this.velocity[axis]=0;
        }
        changed=true;
      }
    }
    return changed;
  }

  start({deferInput=false,presentation=false}={}){
    if(this.active)return true;
    this.active=true;
    this.presentation=presentation;
    this.flightSpeed=this.speed;
    this.roll=0;
    this.inputEnabled=!deferInput;
    this.keys.clear();
    this.velocity.set(0,0,0);
    this.camera.rotation.order='YXZ';
    this.yaw=this.camera.rotation.y;
    this.pitch=this.camera.rotation.x;
    this.camera.rotation.set(this.pitch,this.yaw,0,'YXZ');
    this.refreshTerrain();
    this.prepareGround();
    // Snap an overview camera that starts far outside the terrain to the nearest safe boundary.
    this.clampToTerrainBounds(this.camera.position);
    this.enforceTerrainClearance(this.camera.position);
    this.clampToTerrainBounds(this.camera.position);
    this.domElement.style.cursor=this.touchMode?'':'crosshair';
    if(!this.touchMode&&!this.presentation){
      try{
        const r=this.domElement.requestPointerLock?.();
        if(r&&typeof r.catch==='function')r.catch(()=>this.onPointerLock(false));
      }catch(error){
        this.onPointerLock(false);
      }
    }else{
      this.onPointerLock(false);
    }
    this.onHud({speed:0});
    return true;
  }

  enableInput(){
    this.inputEnabled=true;
    this.keys.clear();
  }

  brake(){
    this.endDrag();
    this.destination=null;
    this.keys.clear();
    this.velocity.set(0,0,0);
  }

  stop(){
    this.brake();
    this.presentation=false;
    this.active=false;
    this.inputEnabled=false;
    this.domElement.style.cursor='';
    if(document.pointerLockElement===this.domElement)document.exitPointerLock?.();
  }

  update(dt){
    if(!this.active||!this.inputEnabled)return;
    dt=THREE.MathUtils.clamp(dt,0,0.04);

    const forwardInput=(this.keys.has('w')||this.keys.has('arrowup')?1:0)
      -(this.keys.has('s')||this.keys.has('arrowdown')?1:0);
    const sideInput=(this.keys.has('d')||this.keys.has('arrowright')?1:0)
      -(this.keys.has('a')||this.keys.has('arrowleft')?1:0);
    const verticalInput=(this.keys.has(' ')?1:0)-(this.keys.has('control')?1:0);

    const turn=this.drag?.turn||0;
    this.yaw-=turn*dt*1.35;
    this.roll=THREE.MathUtils.lerp(this.roll,-turn*.10,1-Math.exp(-5*dt));
    const forward=new THREE.Vector3(0,0,-1).applyEuler(
      new THREE.Euler(this.pitch,this.yaw,0,'YXZ')
    );
    const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const desired=new THREE.Vector3()
      .addScaledVector(forward,forwardInput)
      .addScaledVector(right,sideInput);

    if(this.drag?.vertical){
      desired.y+=this.drag.thrust;
    }else if(this.drag){
      desired.x-=Math.sin(this.yaw)*this.drag.thrust;
      desired.z-=Math.cos(this.yaw)*this.drag.thrust;
    }
    if(desired.lengthSq()>1)desired.normalize();
    const maxSpeed=this.keys.has('shift')?this.boostSpeed:this.presentation?this.flightSpeed:this.speed*(this.touchMode?0.72:1);
    desired.multiplyScalar(maxSpeed);
    // Vertical input is independent of horizontal direction and has 2x speed.
    desired.y+=verticalInput*maxSpeed*2;

    if(this.destination){
      const offset=desired.subVectors(this.destination,this.camera.position);
      if(offset.length()<.05){
        this.brake();
        desired.set(0,0,0);
      }else{
        // Ease toward the picked point, slowing down over the last second.
        desired.clampLength(0,maxSpeed);
      }
    }

    // Softer ramp-up and braking prevent the camera from snapping into motion.
    this.velocity.lerp(desired,1-Math.exp(-dt*this.accelerationEase));
    const nextPosition=this.camera.position.clone().addScaledVector(this.velocity,dt);
    // The camera is the drone collision point. Check against the loaded
    // terrain mesh so neither forward flight nor descent can pass through it.
    this.clampToTerrainBounds(nextPosition);
    this.enforceTerrainClearance(nextPosition);
    this.clampToTerrainBounds(nextPosition);
    this.camera.position.copy(nextPosition);
    this.camera.rotation.set(this.pitch,this.yaw,this.roll,'YXZ');
    this.onHud({speed:this.velocity.length()});
  }

  dispose(){
    this.stop();
    for(const [type,handler] of Object.entries(this.flightEvents)){
      this.domElement.removeEventListener(type,handler);
    }
    window.removeEventListener('keydown',this.down,true);
    window.removeEventListener('keyup',this.up,true);
    window.removeEventListener('blur',this.blur);
    document.removeEventListener('mousemove',this.mouse);
    document.removeEventListener('pointerlockchange',this.lock);
    this.domElement.removeEventListener('click',this.click);
  }
}
