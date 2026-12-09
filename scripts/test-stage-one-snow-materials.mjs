import { readFileSync as readSource } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three';
import { applyStageOneSnowCorduroy } from '../stage-one-snow-materials.v1.js';
import { shareStageOneMaterialsByKind } from '../stage-one-materials.v1.js';

function triangleGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,
    100, 0, 0,
    0, 0, 100
  ], 3));
  geometry.computeVertexNormals();
  return geometry;
}

test('corduroy is applied only to the Slopes material, never to AngledSlopes', () => {
  const root = new THREE.Group();
  root.scale.setScalar(0.01);

  const slopesGeometry = triangleGeometry();
  const slopesMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff });
  slopesMaterial.name = 'Slopes';
  slopesMaterial.userData.gradeOptimizerStageOneSurfaceKind = 'slopes';
  const slopesMesh = new THREE.Mesh(slopesGeometry, slopesMaterial);
  slopesMesh.position.set(100, 0, 200);
  root.add(slopesMesh);

  const angledGeometry = triangleGeometry();
  const angledMaterial = new THREE.MeshStandardMaterial({ color: 0x383838 });
  angledMaterial.name = 'AngledSlopes';
  angledMaterial.userData.gradeOptimizerStageOneSurfaceKind = 'angled';
  const angledMesh = new THREE.Mesh(angledGeometry, angledMaterial);
  angledMesh.position.set(300, 0, 400);
  root.add(angledMesh);

  const albedo = new THREE.Texture();
  const bump = new THREE.Texture();
  const report = applyStageOneSnowCorduroy(THREE, root, {
    map: albedo,
    bumpMap: bump,
    bumpScale: 0.05,
    tileMeters: 120
  });

  assert.deepEqual(report, { meshCount: 1, materialCount: 1, uvVertexCount: 3 });
  assert.notEqual(slopesMesh.geometry, slopesGeometry, 'Slopes gets isolated world-space UV geometry');
  const uv = slopesMesh.geometry.getAttribute('uv');
  assert.ok(uv);
  assert.ok(Math.abs(uv.getX(0) - 1 / 120) < 1e-7);
  assert.ok(Math.abs(uv.getY(0) - 2 / 120) < 1e-7);
  assert.ok(Math.abs(uv.getX(1) - 2 / 120) < 1e-7);
  assert.equal(slopesMaterial.map, albedo);
  assert.equal(slopesMaterial.bumpMap, bump);
  assert.equal(slopesMaterial.bumpScale, 0.05);
  assert.equal(slopesMaterial.userData.gradeOptimizerSnowSurface, 'corduroy');

  assert.equal(angledMesh.geometry, angledGeometry, 'AngledSlopes geometry remains untouched');
  assert.equal(angledMesh.geometry.getAttribute('uv'), undefined);
  assert.equal(angledMaterial.map, null);
  assert.equal(angledMaterial.bumpMap, null);
  assert.equal(angledMaterial.userData.gradeOptimizerSnowSurface, undefined);
});

test('corduroy ribs follow the local downhill direction instead of global axes',()=>{
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([
    0,0,0,
    100,0,0,
    0,100,100
  ],3));
  geometry.computeVertexNormals();
  const material=new THREE.MeshStandardMaterial();
  material.name='Slopes';
  const mesh=new THREE.Mesh(geometry,material);
  const root=new THREE.Group();
  root.add(mesh);
  applyStageOneSnowCorduroy(THREE,root,{bumpMap:new THREE.Texture(),tileMeters:120});

  const uv=mesh.geometry.getAttribute('uv');
  assert.ok(uv);
  // On this plane the fall line points toward -Z; ribs therefore run along -Z
  // and the repeating groove phase changes across X.
  assert.ok(Math.abs(uv.getY(1)-100/120)<1e-5,'across-slope UV must follow the X axis');
  assert.ok(Math.abs(uv.getX(2)+Math.SQRT2*100/120)<1e-5,'downhill UV must follow the projected gravity vector');
  const frame=mesh.geometry.userData.gradeOptimizerCorduroyFrame;
  assert.equal(frame.alignment,'local-slope-fall-line');
  assert.ok(frame.downhillWorld[1]<0&&frame.downhillWorld[2]<0);
  assert.ok(Math.abs(frame.downhillWorld[0])<1e-5);
});

test('material name Slopes is accepted without semantic metadata but unrelated materials are ignored', () => {
  const root = new THREE.Group();
  const slopesMaterial = new THREE.MeshStandardMaterial();
  slopesMaterial.name = 'Slopes';
  const otherMaterial = new THREE.MeshStandardMaterial();
  otherMaterial.name = 'Original Terrain';
  const slopesMesh = new THREE.Mesh(triangleGeometry(), slopesMaterial);
  const otherMesh = new THREE.Mesh(triangleGeometry(), otherMaterial);
  root.add(slopesMesh, otherMesh);

  const bump = new THREE.Texture();
  const report = applyStageOneSnowCorduroy(THREE, root, { bumpMap: bump });

  assert.equal(report.meshCount, 1);
  assert.equal(slopesMaterial.bumpMap, bump);
  assert.equal(otherMaterial.bumpMap, null);
  assert.equal(otherMesh.geometry.getAttribute('uv'), undefined);
});

test('published Stage 1 FBX receives corduroy on Slopes and not AngledSlopes',()=>{
  const bytes=readFileSync(new URL('../clients/alpine-resort/models/slopes_stage1.fbx',import.meta.url));
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const root=new FBXLoader().parse(buffer,'../clients/alpine-resort/models/');
  const materials=shareStageOneMaterialsByKind(root);
  assert.equal(materials.materialCount,2,'published Stage 1 FBX must expose its two semantic snow surfaces');
  assert.ok(materials.materialNames.includes('Slopes'));
  assert.ok(materials.materialNames.includes('AngledSlopes'));

  const bump=new THREE.Texture();
  const report=applyStageOneSnowCorduroy(THREE,root,{bumpMap:bump,bumpScale:0.045,tileMeters:120});
  assert.ok(report.meshCount>0,'published Stage 1 FBX must contain meshes assigned to Slopes');
  assert.ok(report.materialCount>0,'published Stage 1 FBX must contain Slopes material slots');

  const seen={slopes:0,angled:0};
  root.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    const entries=Array.isArray(object.material)?object.material:[object.material];
    for(const material of entries){
      const kind=material?.userData?.gradeOptimizerStageOneSurfaceKind;
      if(kind==='slopes'){
        seen.slopes++;
        assert.equal(material.bumpMap,bump,'Slopes must receive the corduroy bump');
      }else if(kind==='angled'){
        seen.angled++;
        assert.notEqual(material.bumpMap,bump,'AngledSlopes must not receive corduroy');
      }
    }
  });
  assert.ok(seen.slopes>0);
  assert.ok(seen.angled>0);
});

test('WebGPU Stage 1 uses a dedicated visible corduroy albedo and stronger bump, without texturing Original Terrain',()=>{
  const app=readSource(new URL('../app.webgpu.v7.js',import.meta.url),'utf8');
  assert.ok(app.includes('const corduroyCanvas=document.createElement(\'canvas\')'));
  assert.ok(app.includes('const fineRib=Math.cos(2*Math.PI*y/8)*5'));
  assert.ok(app.includes('const broadRib=Math.cos(2*Math.PI*y/32)*4'));
  assert.ok(app.includes('slopesMap.repeat.set(24,24)'));
  assert.ok(app.includes('map:textures.slopesMap'));
  assert.ok(app.includes('bumpScale:0.12'));
  assert.ok(app.includes('snowTextures={map,bump,slopesMap}'));
  assert.ok(app.includes('colorImage.data[i]+4+ribShade'));
  assert.ok(app.includes("from './stage-one-snow-materials.v1.js?v=3'"));
});
