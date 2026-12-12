import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { shareStageOneMaterialsByKind, enforceStageOneAngledBlackMaterial } from '../stage-one-materials.v1.js';
import { compactStageOneMaterialGroups } from '../stage-one-material-groups.v1.js';
import { prioritizeStageOneAngledOverlappingSlopes, enforceStageOneSurfaceRenderPriority } from '../stage-one-surface-priority.v1.js';

function material(name, color) {
  const result = new THREE.MeshBasicMaterial({ color, side: THREE.FrontSide });
  result.name = name;
  result.userData.gradeOptimizerStageOneSurfaceKind =
    name === 'AngledSlopes' ? 'angled' : 'slopes';
  return result;
}

function triangleMesh(name, y, points, surfaceMaterial) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(
    points.flatMap(([x, z]) => [x, y, z]), 3
  ));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, surfaceMaterial);
  mesh.name = name;
  return mesh;
}

function makeFixture({ angledY = 0.05, angledPoints, slopeY = 0, slopePoints } = {}) {
  const root = new THREE.Group();
  root.add(triangleMesh(
    'WhiteSlope',
    slopeY,
    slopePoints || [[0, 0], [4, 0], [0, 4]],
    material('Slopes', 0xffffff)
  ));
  root.add(triangleMesh(
    'BlackAngled',
    angledY,
    angledPoints || [[0, 0], [4, 0], [0, 4]],
    material('AngledSlopes', 0x000000)
  ));
  root.updateMatrixWorld(true);
  return root;
}

function projectedAreaForMaterial(mesh, materialIndex) {
  const geometry = mesh.geometry;
  const group = geometry.groups.find(item => item.materialIndex === materialIndex);
  if (!group) return 0;
  const positions = geometry.attributes.position;
  let area = 0;
  for (let offset = group.start; offset + 2 < group.start + group.count; offset += 3) {
    const ax = positions.getX(offset), az = positions.getZ(offset);
    const bx = positions.getX(offset + 1), bz = positions.getZ(offset + 1);
    const cx = positions.getX(offset + 2), cz = positions.getZ(offset + 2);
    area += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) * 0.5;
  }
  return area;
}

test('fully overlapping white Slopes face is assigned the black Angled material', () => {
  const root = makeFixture();
  const slope = root.children[0];
  const result = prioritizeStageOneAngledOverlappingSlopes(THREE, root);
  assert.equal(result.changedMeshes, 1);
  assert.equal(result.recoloredSourceSlopesTriangles, 1);
  assert.ok(result.recoloredProjectedAreaM2 > 7.99);
  assert.equal(slope.geometry.groups.length, 1);
  assert.equal(slope.geometry.groups[0].materialIndex, 1);
  assert.equal(slope.geometry.groups[0].count, 3);
  assert.equal(slope.material[1].color.getHex(), 0x000000);
  assert.ok(slope.geometry.attributes.position.count >= 3);
  assert.ok(Math.abs(projectedAreaForMaterial(slope, 1) - 8) < 1e-4);
});

test('partial overlap preserves the unaffected white portion of the source triangle', () => {
  const root = makeFixture({
    angledPoints: [[0, 0], [2, 0], [0, 2]]
  });
  const slope = root.children[0];
  const result = prioritizeStageOneAngledOverlappingSlopes(THREE, root);
  assert.equal(result.changedMeshes, 1);
  assert.equal(slope.geometry.groups.length, 2);
  const whiteArea = projectedAreaForMaterial(slope, 0);
  const blackArea = projectedAreaForMaterial(slope, 1);
  assert.ok(whiteArea > 0.1, 'uncovered part must remain white');
  assert.ok(blackArea > 1.9, 'overlap patch must become black');
  assert.ok(Math.abs(whiteArea + blackArea - 8) < 1e-4,
    'splitting must preserve the source projected area');
});


test('Stage1 Slopes and Angled materials render from both sides, with black depth priority', () => {
  const root = makeFixture();
  const result = enforceStageOneSurfaceRenderPriority(THREE, root);
  const white = root.children[0].material;
  const black = root.children[1].material;

  assert.equal(result.slopesMaterials, 1);
  assert.equal(result.angledMaterials, 1);
  assert.equal(white.side, THREE.DoubleSide);
  assert.equal(black.side, THREE.DoubleSide);
  assert.equal(white.polygonOffset, true);
  assert.equal(white.polygonOffsetFactor, -1);
  assert.equal(white.polygonOffsetUnits, -1);
  assert.equal(black.polygonOffset, true);
  assert.ok(black.polygonOffsetFactor < white.polygonOffsetFactor);
  assert.ok(black.polygonOffsetUnits < white.polygonOffsetUnits);
  assert.equal(black.depthTest, true);
  assert.equal(black.depthWrite, true);
});

test('surfaces separated by more than the vertical tolerance remain unchanged', () => {
  const root = makeFixture({ angledY: 0.5 });
  const slope = root.children[0];
  const result = prioritizeStageOneAngledOverlappingSlopes(THREE, root);
  assert.equal(result.changedMeshes, 0);
  assert.equal(result.recoloredSourceSlopesTriangles, 0);
  assert.equal(slope.geometry.groups.length, 0);
  assert.equal(slope.geometry.attributes.position.count, 3);
});

test('the published Stage1 FBX contains actionable near-overlap patches', () => {
  const file = 'clients/alpine-resort/models/slopes_stage1.fbx';
  const bytes = readFileSync(file);
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const root = new FBXLoader().parse(arrayBuffer, '');
  const scene = JSON.parse(readFileSync('clients/alpine-resort/scene.json', 'utf8'));
  const asset = scene.assets.find(item => item.id === 'slopes_stage1');
  assert.ok(asset, 'scene.json must contain the Stage1 asset');

  // Mirror parseSceneModel: canonicalize surface identities, enforce black,
  // then compact Maya's thousands of alternating material groups.
  shareStageOneMaterialsByKind(root);
  enforceStageOneAngledBlackMaterial(THREE, root);
  root.traverse(mesh => {
    if (mesh.isMesh) compactStageOneMaterialGroups(THREE, mesh);
  });

  // Mirror the live loader's CAD Bridge restoration and manifest transform.
  const bridge = asset.mayaExport?.cadBridge;
  if (bridge?.inverseApplied === true) {
    const record = bridge.workingGroups.find(item =>
      Array.isArray(item.originalOffset) && item.originalOffset.length === 3 &&
      Number.isFinite(Number(item.originalScale)) && Number(item.originalScale) > 0
    );
    assert.ok(record, 'CAD Bridge restore metadata must be present');
    const [ox, oy, oz] = record.originalOffset.map(Number);
    const scale = Number(record.originalScale);
    const geometries = new Set();
    root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry || geometries.has(mesh.geometry)) return;
      geometries.add(mesh.geometry);
      const position = mesh.geometry.attributes.position;
      if (!position) return;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        position.setXYZ(i, (x - ox) * scale, (y - oy) * scale, (z - oz) * scale);
      }
      position.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    });
  }
  root.position.fromArray(asset.transform?.position || [0, 0, 0]);
  root.rotation.fromArray(asset.transform?.rotation || [0, 0, 0]);
  root.scale.fromArray(asset.transform?.scale || [1, 1, 1]);
  root.updateWorldMatrix(true, true);

  const result = prioritizeStageOneAngledOverlappingSlopes(THREE, root, {
    maxVerticalGapMeters: 0.10
  });
  assert.ok(result.sourceSlopesTriangles > 0);
  assert.ok(result.changedMeshes >= 2, 'both shared Stage1 surfaces should be processed: ' + JSON.stringify(result));
  assert.ok(result.recoloredSourceSlopesTriangles > 0);
  assert.ok(result.recoloredTriangleFragments > 0);
  assert.ok(result.recoloredProjectedAreaM2 > 0);

  const renderPriority = enforceStageOneSurfaceRenderPriority(THREE, root);
  assert.ok(renderPriority.slopesMaterials > 0);
  assert.ok(renderPriority.angledMaterials > 0);

  const rewrittenMeshes = [];
  root.traverse(object => {
    if (object.isMesh && object.userData?.gradeOptimizerAngledPriorityApplied) {
      rewrittenMeshes.push(object);
      assert.equal(object.material.length, 2);
      assert.equal(object.material[1].name, 'AngledSlopes');
      assert.ok(object.geometry.groups.some(group => group.materialIndex === 1));
    }
  });
  assert.ok(rewrittenMeshes.length >= 2);
});