import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {DroneController} from '../drone-controller.v79.js';
import {SkiLiftSystem} from '../ski-lifts.webgpu.v15.js';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');

test('wind values stay identical and only the overlay consumes them',()=>{
  const html=read('analysis-integration.html');
  const app=read(html.match(/data-module-url="\.\/([^?]+)/)[1]);
  assert.match(app,/const skiWindFx = document.getElementById\('skiWindFx'\)/);
  const writes=s=>s.split('\n').filter(l=>l.includes('--ski-wind-'));
  assert.deepEqual(writes(app),writes(read('app.webgpu.v78.js')).map(l=>l.replace('appRoot.','skiWindFx?.')));
  const consumers=writes(html);
  assert.equal(consumers.length,2);
  assert.ok(consumers.every(line=>line.split('{')[0].includes('#skiWindFx')));
});

test('moving routes write once and stopped or incomplete routes still refresh LOD',()=>{
  const camera=new T.PerspectiveCamera();
  for(const [dt,speed,anchors,length,moves] of [
    [1/60,18,true,300,true],[0,18,true,300,false],[1/60,0,true,300,false],
    [1/60,18,false,300,false],[1/60,18,true,0,false]
  ]){
    const support={}, chair={}, writes=[];
    const route={chairBatches:[chair],chairAnchors:anchors,cableData:{length},
      travelDirection:1,chairPhase:1,branchPlacements:[]};
    const system=Object.assign(Object.create(SkiLiftSystem.prototype),{
      root:{visible:true},routeRecords:[route],chairBatches:[route],settings:{speedKmh:speed},
      _lodCameraPosition:new T.Vector3(),stationLodNodes:[],lodBatchRecords:[support,chair],
      _writeLodBatchMatrices(b){writes.push([b,route.chairPhase]);}
    });
    system.update(dt,camera);
    assert.deepEqual(writes.map(([b])=>b===chair),[false,true]);
    assert.equal(writes[1][1],moves?route.chairPhase:1);
    if(moves)assert.ok(Math.abs(route.chairPhase-1-5*dt)<1e-10);
  }
});

test('recursive drone clearance survives same-root edits that defeat the static guard',()=>{
  const d=Object.assign(Object.create(DroneController.prototype),{
    camera:new T.PerspectiveCamera(),terrainBounds:new T.Box3(),raycaster:new T.Raycaster(),
    rayOrigin:new T.Vector3(),groundDown:new T.Vector3(0,-1,0),
    velocity:new T.Vector3(),minimumTerrainClearance:2.5
  });
  const root=new T.Group(), parent=new T.Group();
  const mound=new T.Mesh(new T.BoxGeometry(10,2,10),new T.MeshBasicMaterial());
  root.add(parent);parent.add(mound);
  function check(y,expected,x=0){
    const p=new T.Vector3(x,y,0);
    d.camera.position.copy(p);
    d.velocity.y=-50;
    assert.equal(d.enforceTerrainClearance(p),expected!==y);
    assert.equal(p.y,expected);
    assert.equal(d.velocity.y,expected===y?-50:0);
  }
  d.setTerrain(root);
  check(150,150);check(3.5,3.5);check(0,3.5);check(0,0,6);
  parent.position.y=8;root.updateMatrixWorld(true);d.setTerrain(root);
  assert.equal(d.terrainBounds.max.y,1);
  check(10,11.5);
  mound.geometry.translate(0,2,0);
  check(12,13.5);
  d.setTerrain(null);check(0,0);
  d.setTerrain(new T.Group());check(0,0);
  d.setTerrain(root);check(12,13.5);
});
