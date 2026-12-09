import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.webgpu.v5.js';

const readJson=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
function loadFbx(path,unitScale){
  const bytes=readFileSync(new URL(path,import.meta.url));
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const root=new FBXLoader().parse(buffer,'../clients/alpine-resort/models/');
  root.scale.setScalar(unitScale);
  root.updateWorldMatrix(true,true);
  return root;
}

function prepareStageOneMayaGround(path, asset) {
  const root=loadFbx(path,1);
  const sketchfabGroup=root.getObjectByName('ToSketchfab');
  root.traverse(node=>{if(node!==root)node.scale.set(1,1,1);});
  if(sketchfabGroup)sketchfabGroup.position.set(0,0,0);
  root.updateWorldMatrix(true,true);
  const bridge=asset.mayaExport?.cadBridge;
  if(bridge?.inverseApplied===true){
    const record=(bridge.workingGroups||[]).find(item=>
      Array.isArray(item?.originalOffset)&&item.originalOffset.length===3&&
      Number.isFinite(Number(item?.originalScale))&&Number(item.originalScale)>0
    );
    assert.ok(record,'Stage 1 CAD Bridge metadata must include its original offset and scale');
    const offset=record.originalOffset.map(Number);
    const scale=Number(record.originalScale);
    assert.ok(offset.every(Number.isFinite),'Stage 1 CAD Bridge offset must be finite');
    const processed=new Set();
    root.traverse(object=>{
      const geometry=object.geometry,position=geometry?.attributes?.position;
      if(!object.isMesh||!position||processed.has(geometry))return;
      processed.add(geometry);
      for(let index=0;index<position.count;index++){
        position.setXYZ(index,
          (position.getX(index)-offset[0])*scale,
          (position.getY(index)-offset[1])*scale,
          (position.getZ(index)-offset[2])*scale
        );
      }
      position.needsUpdate=true;
      geometry.boundingBox=null;geometry.boundingSphere=null;
      geometry.computeBoundingBox();geometry.computeBoundingSphere();
    });
  }
  const transform=asset.transform||{};
  const position=Array.isArray(transform.position)?transform.position:[0,0,0];
  const rotation=Array.isArray(transform.rotation)?transform.rotation:[0,0,0];
  const scale=Array.isArray(transform.scale)?transform.scale:[0.01,0.01,0.01];
  // The scene's +10 cm display separation is not baked into Maya's source datum.
  root.position.set(Number(position[0])||0,0,Number(position[2])||0);
  root.rotation.set(Number(rotation[0])||0,Number(rotation[1])||0,Number(rotation[2])||0);
  root.scale.fromArray(scale.map(Number));
  root.updateWorldMatrix(true,true);
  return root;
}

function terrainHit(terrain,x,z,bounds=new THREE.Box3().setFromObject(terrain)){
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
function median(values){
  const sorted=values.slice().sort((a,b)=>a-b);
  if(!sorted.length)return null;
  const middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])*0.5;
}
function clearanceRange(values){
  if(!values.length)return {minClearance:null,p10Clearance:null,p90Clearance:null,maxClearance:null,clearanceSpread:null};
  const sorted=values.slice().sort((a,b)=>a-b);
  const at=p=>sorted[Math.max(0,Math.min(sorted.length-1,Math.round((sorted.length-1)*p)))];
  return {
    minClearance:sorted[0],p10Clearance:at(0.10),p90Clearance:at(0.90),
    maxClearance:sorted[sorted.length-1],clearanceSpread:sorted[sorted.length-1]-sorted[0]
  };
}
function stationBodyBottomClearance(terrainSampler,stationRoot){
  stationRoot.updateWorldMatrix(true,true);
  const vertices=[],meshDiagnostics=[];
  const point=new THREE.Vector3();
  let minY=Infinity;
  const maxVertices=8192;
  stationRoot.traverse(node=>{
    if(!node.isMesh||!node.geometry?.attributes?.position||vertices.length>=maxVertices)return;
    let ancestor=node,insideHouse=false;
    while(ancestor&&ancestor!==stationRoot.parent){
      if(String(ancestor.name||'').split(':').pop().toLowerCase()==='house'){
        insideHouse=true;break;
      }
      if(ancestor===stationRoot)break;
      ancestor=ancestor.parent;
    }
    if(insideHouse)return;
    node.updateWorldMatrix(true,false);
    const position=node.geometry.attributes.position;
    const stride=Math.max(1,Math.ceil(position.count/Math.max(1,maxVertices-vertices.length)));
    const meshVertices=[];
    let meshMinY=Infinity,meshMaxY=-Infinity;
    for(let i=0;i<position.count&&vertices.length<maxVertices;i+=stride){
      point.fromBufferAttribute(position,i).applyMatrix4(node.matrixWorld);
      if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||!Number.isFinite(point.z))continue;
      const vertex={x:point.x,y:point.y,z:point.z};
      vertices.push(vertex);meshVertices.push(vertex);
      minY=Math.min(minY,point.y);
      meshMinY=Math.min(meshMinY,point.y);
      meshMaxY=Math.max(meshMaxY,point.y);
    }
    if(!meshVertices.length)return;
    const bottomBand=meshVertices.filter(vertex=>vertex.y<=meshMinY+0.25);
    const bottomClearances=[];
    for(const vertex of bottomBand){
      const groundY=terrainSampler?.sample(vertex.x,vertex.z);
      if(Number.isFinite(groundY))bottomClearances.push(vertex.y-groundY);
    }
    if(bottomClearances.length){
      const size=new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3());
      meshDiagnostics.push({
        name:node.name||'(unnamed mesh)',
        sizeXMeters:size.x,sizeYMeters:size.y,sizeZMeters:size.z,
        minWorldYMeters:meshMinY,maxWorldYMeters:meshMaxY,
        ...clearanceRange(bottomClearances),
        medianClearanceMeters:median(bottomClearances),
        bottomSampleCount:bottomClearances.length
      });
    }
  });
  const bottomVertices=vertices.filter(vertex=>vertex.y<=minY+0.75);
  const stride=Math.max(1,Math.ceil(bottomVertices.length/64));
  const clearances=[];
  for(let i=0;i<bottomVertices.length;i+=stride){
    const vertex=bottomVertices[i];
    const groundY=terrainSampler?.sample(vertex.x,vertex.z);
    if(Number.isFinite(groundY))clearances.push(vertex.y-groundY);
  }
  return {
    median:median(clearances),...clearanceRange(clearances),count:clearances.length,
    candidateVertexCount:bottomVertices.length,
    minWorldY:minY,clearances,meshDiagnostics
  };
}

function houseBottomClearance(terrain,houseRoot){
  houseRoot.updateWorldMatrix(true,true);
  const vertices=[];
  const meshDiagnostics=[];
  const bounds=new THREE.Box3().setFromObject(terrain);
  const point=new THREE.Vector3();
  let minY=Infinity;
  const maxVertices=4096;
  houseRoot.traverse(node=>{
    if(!node.isMesh||!node.geometry?.attributes?.position||vertices.length>=maxVertices)return;
    node.updateWorldMatrix(true,false);
    const position=node.geometry.attributes.position;
    const remaining=Math.max(1,maxVertices-vertices.length);
    const stride=Math.max(1,Math.ceil(position.count/remaining));
    const meshVertices=[];
    let meshMinY=Infinity,meshMaxY=-Infinity;
    for(let i=0;i<position.count&&vertices.length<maxVertices;i+=stride){
      point.fromBufferAttribute(position,i).applyMatrix4(node.matrixWorld);
      if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||!Number.isFinite(point.z))continue;
      const vertex={x:point.x,y:point.y,z:point.z};
      vertices.push(vertex);meshVertices.push(vertex);
      minY=Math.min(minY,point.y);
      meshMinY=Math.min(meshMinY,point.y);
      meshMaxY=Math.max(meshMaxY,point.y);
    }
    if(!meshVertices.length)return;
    const meshBottom=[];
    for(const vertex of meshVertices){
      if(vertex.y>meshMinY+0.25)continue;
      const ground=terrainHit(terrain,vertex.x,vertex.z,bounds);
      if(ground)meshBottom.push(vertex.y-ground.point.y);
    }
    if(meshBottom.length){
      const size=new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3());
      meshDiagnostics.push({
        name:node.name||'(unnamed mesh)',
        sizeMeters:{x:size.x,y:size.y,z:size.z},
        minWorldYMeters:meshMinY,maxWorldYMeters:meshMaxY,
        ...clearanceRange(meshBottom),
        medianClearanceMeters:median(meshBottom),
        bottomSampleCount:meshBottom.length
      });
    }
  });
  const clearances=[];
  for(const vertex of vertices){
    if(vertex.y>minY+0.75)continue;
    const ground=terrainHit(terrain,vertex.x,vertex.z,bounds);
    if(ground)clearances.push(vertex.y-ground.point.y);
  }
  return {
    median:median(clearances),...clearanceRange(clearances),count:clearances.length,
    min:minY,clearances,meshDiagnostics
  };
}

function stationBoundsExcludingHouse(stationRoot,houseRoot){
  stationRoot.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3();
  stationRoot.traverse(node=>{
    if(!node.isMesh)return;
    let ancestor=node,insideHouse=false;
    while(ancestor){
      if(ancestor===houseRoot){insideHouse=true;break;}
      ancestor=ancestor.parent;
    }
    if(insideHouse)return;
    bounds.expandByObject(node);
  });
  return bounds;
}

test('published WebGPU lifts ground against Stage 1 piste plus Original Terrain without false 20 m snaps',()=>{
  const manifest=readJson('../clients/alpine-resort/data/ski-lifts.json');
  const terrainMeta=readJson('../assets/real-terrain.json');
  const sceneManifest=readJson('../clients/alpine-resort/scene.json');
  const stageOneAsset=sceneManifest.assets.find(asset=>asset.id==='slopes_stage1');
  assert.ok(stageOneAsset,'published scene must identify the Stage 1 piste surface');
  const originalTerrain=loadFbx('../assets/real-terrain.fbx',terrainMeta.mayaExport.metersPerUnit);
  const stageOneTerrain=prepareStageOneMayaGround('../clients/alpine-resort/models/slopes_stage1.fbx',stageOneAsset);
  const terrain=new THREE.Group();
  terrain.name='GO_LiftGround_SurfaceComposite';
  terrain.add(originalTerrain,stageOneTerrain);
  terrain.updateWorldMatrix(true,true);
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
  const originallyVisible=system.routeRecords.filter(record=>record.visible).length;
  system.setDisplayEnabled(false);
  assert.equal(system.root.visible,false,'disabling the lift layer must hide the lift-system root');
  assert.ok(system.routeRecords.every(record=>record.group.visible===false),
    'disabling the lift layer must also hide every route group, including instanced chairs, supports and station meshes');
  assert.equal(system.diagnostics().effectiveVisible,false,
    'lift diagnostics must report the layer as effectively hidden');
  assert.equal(system.getSupportCollisionBoxes().length,0,
    'hidden lifts must not contribute support collision boxes');
  system.setDisplayEnabled(true);
  assert.equal(system.root.visible,true,'re-enabling the lift layer must restore its root');
  assert.equal(system.routeRecords.filter(record=>record.group.visible).length,originallyVisible,
    're-enabling the lift layer must restore each route according to its own visibility preference');
  const supportBase=manifest.templates.support.anchors.base.localPositionMeters||[0,0,0];
  const regularBaseOffset=Number(manifest.settings?.supportLayout?.regular_support_lift_m??0)+0.05;
  let stationCount=0,supportCount=0,stationLeadCount=0;
  for(const record of system.routeRecords){
    assert.ok(Number.isFinite(record.verticalDatumCorrectionMeters),record.data.name+' must report a finite legacy route correction');
    assert.ok(record.groundingDiagnostics.supportSamples.length>=3,record.data.name);
    const regularCorrections=record.supportVerticalCorrections.regular||[];
    assert.equal(regularCorrections.length,(record.data.supports.regular||[]).length,record.data.name);
    const suspiciousSupportSamples=(record.groundingDiagnostics.supportSamples||[])
      .filter(item=>item.kind==='regular'&&Math.abs(Number(item.appliedCorrectionMeters)||0)>1)
      .map(item=>{
        const base=item.base||[];
        const exact=base.length===3?terrainHit(terrain,base[0],base[2]):null;
        return {
          label:item.label,base:item.base,gridTerrainY:item.terrainY,
          exactTerrainY:exact?.point?.y??null,
          requestedCorrectionMeters:item.requestedCorrectionMeters,
          appliedCorrectionMeters:item.appliedCorrectionMeters
        };
      });
    if(suspiciousSupportSamples.length)console.info('[Grade Optimizer WebGPU] Large regular support correction comparison:',{
      route:record.data.name,samples:suspiciousSupportSamples
    });
    assert.ok(regularCorrections.every(value=>Number.isFinite(value)&&Math.abs(value)<1),
      record.data.name+' regular supports must not be snapped between layered Stage 1 / Original Terrain surfaces');
    if(record.data.name==='Stage1_Center_Left'){
      assert.ok(regularCorrections.length>=4,'Stage1_Center_Left must include the fourth regular support');
      assert.ok(Math.abs(regularCorrections[3])<0.5,
        'Stage1_Center_Left regular support #4 must keep its Maya Stage 1 height; correction='+regularCorrections[3]);
    }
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
      const stationBody=stationBodyBottomClearance(system.terrainHeightSampler,placedStation);
      assert.ok(stationBody.count>=3,
        record.data.name+' '+side+' station body must expose sampled bottom geometry over the visible terrain');
      assert.ok(stationBody.p10Clearance>-0.15&&stationBody.p90Clearance<0.35,
        record.data.name+' '+side+' station body lower geometry must remain close to the visible ground; p10='+
        stationBody.p10Clearance+', p90='+stationBody.p90Clearance);
      console.info('[Grade Optimizer WebGPU] Station body grounding diagnostic:',{
        route:record.data.name||record.data.id,side,
        medianClearanceMeters:stationBody.median,
        minClearanceMeters:stationBody.minClearance,maxClearanceMeters:stationBody.maxClearance,
        p10ClearanceMeters:stationBody.p10Clearance,p90ClearanceMeters:stationBody.p90Clearance,
        spreadClearanceMeters:stationBody.clearanceSpread,
        bottomSampleCount:stationBody.count,
        minimumWorldYMeters:stationBody.minWorldY,
        perMeshBottomDiagnostics:stationBody.meshDiagnostics
      });
      const stationData=record.data.stations[side.toLowerCase()];
      const controller=stationData.controllerWorldMatrixMeters;
      assert.ok(Array.isArray(controller)&&controller.length===16,
        record.data.name+' '+side+' station must export its entrance controller matrix');
      const entrance=new THREE.Vector3(
        controller[12],
        controller[13]+(record.stationVerticalCorrections[side.toLowerCase()]||0),
        controller[14]
      );
      const entranceGround=terrainHit(terrain,entrance.x,entrance.z);
      assert.ok(entranceGround,record.data.name+' '+side+' entrance controller must hit the visible piste / terrain composite');
      assert.ok(Math.abs(entrance.y-entranceGround.point.y-0.05)<0.35,
        record.data.name+' '+side+' entrance level must be 5 cm above the visible piste / terrain; delta='+(entrance.y-entranceGround.point.y));
      const entranceDiagnostic=record.groundingDiagnostics.entranceSamples.find(
        item=>item.label===side.toLowerCase()+'-entrance-controller'
      );
      assert.ok(entranceDiagnostic?.valid,
        record.data.name+' '+side+' entrance controller must be sampled against the visible piste / terrain composite');

      const houseNodes=[];
      placedStation.traverse(node=>{
        if(node.name.split(':').pop().toLowerCase()==='house')houseNodes.push(node);
      });
      assert.ok(houseNodes.length>0,record.data.name+' '+side+' house node must be present in the station template');
      const houseGeometryDiagnostic=record.groundingDiagnostics.houseGeometrySamples.find(
        item=>item.side===side.toLowerCase()
      );
      assert.ok(houseGeometryDiagnostic?.valid,
        record.data.name+' '+side+' House bottom geometry must be independently sampled');
      console.info('[Grade Optimizer WebGPU] House template-relative grounding sample:',{
        route:record.data.name||record.data.id,side,...houseGeometryDiagnostic
      });
      for(const house of houseNodes){
        house.updateWorldMatrix(true,true);
        const houseBounds=new THREE.Box3().setFromObject(house);
        const stationBounds=stationBoundsExcludingHouse(placedStation,house);
        assert.ok(!houseBounds.isEmpty()&&!stationBounds.isEmpty(),
          record.data.name+' '+side+' House and station must both expose world-space bounds');
        const placementMarginMeters=5; // Allow entrance-side trim / canopy to extend slightly beyond the core body.
        assert.ok(
          houseBounds.min.x>=stationBounds.min.x-placementMarginMeters&&
          houseBounds.max.x<=stationBounds.max.x+placementMarginMeters&&
          houseBounds.min.z>=stationBounds.min.z-placementMarginMeters&&
          houseBounds.max.z<=stationBounds.max.z+placementMarginMeters,
          record.data.name+' '+side+' House must remain inside the station FBX footprint; '+
          'house='+houseBounds.min.toArray()+'..'+houseBounds.max.toArray()+
          ', station='+stationBounds.min.toArray()+'..'+stationBounds.max.toArray()
        );
        const houseAnchor=record.stationHouseAnchors?.[side.toLowerCase()];
        assert.ok(Array.isArray(houseAnchor)&&houseAnchor.length===3,
          record.data.name+' '+side+' House must expose its actual placed boarding anchor');
        const houseBoundsCenter=houseBounds.getCenter(new THREE.Vector3());
        assert.ok(houseBoundsCenter.distanceTo(new THREE.Vector3(...houseAnchor))<0.05,
          record.data.name+' '+side+' House boarding anchor must match its rendered FBX bounds');
        const bottom=houseBottomClearance(terrain,house);
        console.info('[Grade Optimizer WebGPU] House bottom grounding diagnostic:',{
          route:record.data.name||record.data.id,side,
          medianClearanceMeters:bottom.median,
          minClearanceMeters:bottom.minClearance,maxClearanceMeters:bottom.maxClearance,
          p10ClearanceMeters:bottom.p10Clearance,p90ClearanceMeters:bottom.p90Clearance,
          spreadClearanceMeters:bottom.clearanceSpread,
          bottomSampleCount:bottom.count,
          minimumWorldYMeters:bottom.min,
          perMeshBottomDiagnostics:bottom.meshDiagnostics
        });
        assert.ok(bottom.count>=3,
          record.data.name+' '+side+' House must expose sampled bottom geometry over Original Terrain');
        assert.ok(Math.abs(bottom.median-0.05)<0.75,
          record.data.name+' '+side+' House bottom geometry must sit near the visible piste / terrain; median clearance='+(bottom.median));
        assert.ok(bottom.minClearance>-1.3&&bottom.maxClearance<0.5,
          record.data.name+' '+side+' House bottom geometry must not be buried over 1.3 m or float over 0.5 m; min='+
          bottom.minClearance+', max='+bottom.maxClearance);
        assert.ok(bottom.p90Clearance<0.20,
          record.data.name+' '+side+' House: 85% of the lower geometry must remain within 20 cm of terrain; p90='+
          bottom.p90Clearance);
      }
      const expectedCorrectionPercentile=houseGeometryDiagnostic.medianRequestedCorrectionMeters>=0?0.55:0.90;
      assert.equal(houseGeometryDiagnostic.correctionPercentile,expectedCorrectionPercentile,
        record.data.name+' '+side+' House must choose a grounding percentile from the dominant burial / floating direction');
      assert.equal(houseGeometryDiagnostic.placementSource,'station-fbx-template-relative',
        record.data.name+' '+side+' House must use its station-template transform, not an absolute cross-frame matrix');
      assert.ok(Math.abs(houseGeometryDiagnostic.appliedCorrectionMeters)<4,
        record.data.name+' '+side+' House grounding must not conceal a large placement error; correction='+
        houseGeometryDiagnostic.appliedCorrectionMeters);
      assert.ok(houseGeometryDiagnostic.appliedTerrainTiltDegrees>=0&&
        houseGeometryDiagnostic.appliedTerrainTiltDegrees<=30,
        record.data.name+' '+side+' House terrain tilt must stay within the 30 degree safety limit');
      if(houseGeometryDiagnostic.terrainSlopeDegrees>=1&&
         houseGeometryDiagnostic.terrainSlopeDegrees<=30&&
         houseGeometryDiagnostic.terrainPlaneRmsMeters<=0.35){
        assert.ok(houseGeometryDiagnostic.appliedTerrainTiltDegrees>0,
          record.data.name+' '+side+' House should conform to a clean fitted terrain plane');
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
      assert.ok(ground,record.data.name+' regular support #'+(i+1)+' must hit the visible piste / terrain composite');
      assert.ok(Math.abs(base.y-ground.point.y-regularBaseOffset)<0.35,
        record.data.name+' regular support #'+(i+1)+' Base must preserve the configured '+regularBaseOffset.toFixed(2)+' m terrain lift; delta='+(base.y-ground.point.y));
      supportCount++;
    }

    const stationLeadItems=record.data.supports.stationLead||[];
    const stationLeadCorrections=record.supportVerticalCorrections.stationLead||[];
    assert.equal(stationLeadCorrections.length,stationLeadItems.length,record.data.name);
    assert.ok(stationLeadCorrections.every(value=>Math.abs(value)<1e-6),
      record.data.name+' station-lead supports must preserve their authored Maya vertical positions');
    const stationLeadDetails=details.filter(detail=>detail.kind==='stationLead');
    assert.equal(stationLeadDetails.length,stationLeadItems.length,record.data.name);
    for(let i=0;i<stationLeadItems.length;i++){
      const detail=stationLeadDetails[i];
      const base=new THREE.Vector3(...detail.baseAnchorWorldMeters);
      const ground=terrainHit(terrain,base.x,base.z);
      assert.ok(ground,record.data.name+' station-lead support #'+(i+1)+' must hit the visible piste / terrain composite');
      const burialDepth=ground.point.y-base.y;
      assert.ok(burialDepth>5&&burialDepth<20,
        record.data.name+' station-lead support #'+(i+1)+' must remain intentionally buried to the station entrance datum; burial='+burialDepth);
      const diagnostic=record.groundingDiagnostics.supportSamples.find(
        item=>item.kind==='stationLead'&&item.index===i
      );
      assert.ok(diagnostic?.valid,record.data.name+' station-lead support #'+(i+1)+' must have a valid terrain diagnostic');
      assert.equal(diagnostic.reason,'maya-authored-height-preserved',
        record.data.name+' station-lead support #'+(i+1)+' must not be lifted onto the terrain surface');
      assert.ok(diagnostic.requestedCorrectionMeters>5,
        record.data.name+' station-lead support #'+(i+1)+' should retain its authored buried offset');
      assert.equal(diagnostic.appliedCorrectionMeters,0,
        record.data.name+' station-lead support #'+(i+1)+' must receive no vertical snap');
      stationLeadCount++;
    }
  }
  assert.equal(stationCount,manifest.routes.length*2);
  assert.ok(supportCount>=20);
  assert.equal(stationLeadCount,manifest.routes.length*2,
    'all eight station-lead supports must retain the Maya-buried station-entrance height');
});
