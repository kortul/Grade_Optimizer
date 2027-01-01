import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkierController } from '../skier-controller.v123.js';

test('freeride body transfers weight, keeps boots on skis and preserves multiplayer joints',()=>{
  const rider=Object.assign(Object.create(SkierController.prototype),{
    velocity:new THREE.Vector3(0,0,-22),stanceCameraBlend:0,skiSlots:[],avatarPose:{},maxEdgeG:2
  });
  rider.skiRig=new THREE.Group();
  for(const side of [-1,1]){
    const group=new THREE.Group();
    group.position.x=.18*side;
    rider.skiRig.add(group);
    rider.skiSlots.push({group});
  }
  rider.skierAvatar=rider._createSkierAvatar();
  const pose=motion=>{
    for(let i=0;i<80;i++)rider._updateSkierAvatar(true,1/60,{steer:0,...motion});
    rider.skierAvatar.updateMatrixWorld(true);
    rider.skierAvatar.traverse(node=>assert.ok(node.matrixWorld.elements.every(Number.isFinite)));
    rider.avatarLegs.forEach(({boot,hip,knee},i)=>{
      const ski=rider.skiSlots[i].group;
      assert.ok(boot.position.equals(ski.position));
      assert.ok(boot.quaternion.equals(ski.quaternion));
      assert.ok(Math.abs(hip.position.distanceTo(knee.position)-.44)<.001);
    });
  };
  for(const s of ['Left','Right'])for(const joint of ['Skier_Leg','Skier_Knee','Skier_Arm','Skier_Elbow','Ski_Pole'])
    assert.ok(rider.skierAvatar.getObjectByName(joint+'_'+s));
  pose({});
  const upright=rider.avatarTorso.position.y;
  pose({tuck:true});
  assert.ok(rider.avatarTorso.position.y<upright-.1);
  for(const steer of [-1,1]){
    pose({steer,lateralG:1.6});
    assert.ok(steer*rider.avatarPelvis.position.x>.25);
  }
  pose({airborne:true});
  pose({brake:true});
  rider._updateSkierAvatar();
  assert.equal(rider.skierAvatar.visible,false);
});
