import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.webgpu.v3.js';

const readJson=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
function loadFbx(path,unitScale){
  const bytes=readFileSync(new URL(path,import.meta.url));
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const root=new FBXLoader().parse(buffer,'../clients/alpine-resort/models/');
  root.scale.setScalar(unitScale);
  root.updateWorldMatrix(true,true);
  return root;
}
function terrainHit(terrain,x,z){
  const bounds=new THREE.Box3().setFromObject(terrain);
  const raycaster=new THREE.Raycaster(
    new THREE.Vector3(x,bounds.max.y+100,z),new THREE.Vector3(0,-1,0),
    0,bounds.max.y-bounds.min.y+200
  );
  return raycaster.intersectObject(terrain,true)[0]||null;
}
function findNode(root,nodeName){
  let match=null;
  root.traverse(node=>{if(!match&&node.name.split(':').pop()===nodeName)match=node;});
  return match;
}

test('published WebGPU lift stations and regular support Bases are grounded to Original Terrain',()=>{
  const manifest=readJson('../clients/alpine-resort/data/ski-lifts.json');
  const terrainMeta=readJson('../assets/real-terrain.json');
  const terrain=loadFbx('../assets/real-terrain.fbx',terrainMeta.mayaExport.metersPerUnit);
  const station=loadFbx('../clients/alpine-resort/models/lift_station.fbx',
    manifest.templates.station.assetUnitScaleToMeters||0.01);
  const support=loadFbx('../clients/alpine-resort/models/lift_support.fbx',
    manifest.templates.support.assetUnitScaleToMeters||0.01);
  const chair=loadFbx('../clients/alpine-resort/models/lift_chair.fbx',
    manifest.templates.chair.assetUnitScaleToMeters||0.01);
  const system=new SkiLiftSystem({scene:new THREE.Scene()});
  system.load(manifest,{terrain,assets:[
    {id:'lift_station',root:station},
    {id:'lift_support',root:support},
    {id:'lift_chair',root:chair}
  ]});
  assert.equal(system.routeRecords.length,manifest.routes.length);
  const stationBase=manifest.templates.station.anchors.base.localPositionMeters||[0,0,0];
  const supportBase=manifest.templates.support.anchors.base.localPositionMeters||[0,0,0];
  let stationCount=0,supportCount=0;
  for(const record of system.routeRecords){
    assert.ok(Number.isFinite(record.verticalDatumCorrectionMeters),record.data.name+' must report a finite legacy route correction');
    assert.ok(record.groundingDiagnostics.supportSamples.length>=3,record.data.name);
    const regularCorrections=record.supportVerticalCorrections.regular||[];
    assert.equal(regularCorrections.length,(record.data.supports.regular||[]).length,record.data.name);
    assert.ok(regularCorrections.some(value=>Math.abs(value)>10),
      record.data.name+' must correct its locally displaced upper support rather than shifting the whole line');
    assert.ok(record.cableVerticalCorrectionProfile.length>=4,
      record.data.name+' cable/chair vertical correction profile must include station and support anchors');
    assert.ok(record.stationPlacements>=2,record.data.name+' must instantiate both stations');

    for(const side of ['LOWER','UPPER']){
      let wrapper=null;
      record.group.traverse(node=>{if(node.name==='Lift_'+side+'_Placement')wrapper=node;});
      assert.ok(wrapper,record.data.name+' '+side+' station placement should exist');
      wrapper.updateWorldMatrix(true,true);
      const placedStation=findNode(wrapper,manifest.templates.station.rootNodeName);
      assert.ok(placedStation,record.data.name+' '+side+' station template root should exist');
      const anchor=new THREE.Vector3(...stationBase).applyMatrix4(placedStation.matrixWorld);
      const ground=terrainHit(terrain,anchor.x,anchor.z);
      assert.ok(ground,record.data.name+' '+side+' station anchor must hit Original Terrain');
      assert.ok(Math.abs(anchor.y-ground.point.y-0.05)<0.35,
        record.data.name+' '+side+' station Base must sit 5 cm above terrain; delta='+(anchor.y-ground.point.y));

      const houseNodes=[];
      placedStation.traverse(node=>{
        if(node.name.split(':').pop().toLowerCase()==='house')houseNodes.push(node);
      });
      assert.ok(houseNodes.length>0,record.data.name+' '+side+' house node must be present in the station template');
      for(const house of houseNodes){
        house.updateWorldMatrix(true,false);
        const houseAnchor=new THREE.Vector3().setFromMatrixPosition(house.matrixWorld);
        const houseGround=terrainHit(terrain,houseAnchor.x,houseAnchor.z);
        assert.ok(houseGround,record.data.name+' '+side+' House anchor must hit Original Terrain');
        assert.ok(Math.abs(houseAnchor.y-houseGround.point.y-0.05)<0.5,
          record.data.name+' '+side+' House must be grounded above terrain; delta='+(houseAnchor.y-houseGround.point.y));
      }
      stationCount++;
    }

    const regular=record.data.supports.regular||[];
    const details=record.supportPlacementDetails||[];
    assert.equal(details.length,regular.length+(record.data.supports.stationLead||[]).length,record.data.name);
    for(let i=0;i<regular.length;i++){
      const detail=details[i];
      const base=new THREE.Vector3(...detail.baseAnchorWorldMeters);
      const ground=terrainHit(terrain,base.x,base.z);
      assert.ok(ground,record.data.name+' regular support #'+(i+1)+' must hit Original Terrain');
      assert.ok(Math.abs(base.y-ground.point.y-0.05)<0.35,
        record.data.name+' regular support #'+(i+1)+' Base must sit 5 cm above terrain; delta='+(base.y-ground.point.y));
      supportCount++;
    }
  }
  assert.equal(stationCount,manifest.routes.length*2);
  assert.ok(supportCount>=20);
});
