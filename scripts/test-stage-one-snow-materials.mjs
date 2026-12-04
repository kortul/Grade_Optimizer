import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { applyStageOneSnowCorduroy } from '../stage-one-snow-materials.v1.js';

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
