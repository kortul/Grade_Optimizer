import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.webgpu.v8.js';

function triangleCount(geometry) {
  return geometry?.index
    ? Math.floor(geometry.index.count / 3)
    : Math.floor((geometry?.attributes?.position?.count || 0) / 3);
}

test('published lift_chair.fbx is converted to a low-poly chair within 2,800 triangles', async () => {
  const manifest = JSON.parse(readFileSync(
    new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'
  ));
  const template = manifest.templates?.chair;
  assert.ok(template?.rootNodeName, 'published lift manifest must declare the chair template root');

  const sourceBytes = readFileSync(new URL('../clients/alpine-resort/models/lift_chair.fbx', import.meta.url));
  const arrayBuffer = sourceBytes.buffer.slice(
    sourceBytes.byteOffset, sourceBytes.byteOffset + sourceBytes.byteLength
  );
  const chairRoot = new FBXLoader().parse(
    arrayBuffer, '../clients/alpine-resort/models/'
  );
  chairRoot.scale.setScalar(Number(template.assetUnitScaleToMeters) || 0.01);
  chairRoot.updateWorldMatrix(true, true);

  const templateRoot = chairRoot.getObjectByName(template.rootNodeName);
  assert.ok(templateRoot, 'the source FBX must contain its exported chair template root');
  const sourceMeshes = [];
  templateRoot.traverse(node => {
    if (node.isMesh && node.geometry?.attributes?.position) {
      sourceMeshes.push({ geometry: node.geometry, triangles: triangleCount(node.geometry) });
    }
  });
  assert.ok(sourceMeshes.length > 0, 'the published chair FBX must contain renderable geometry');
  const originalTriangleCount = sourceMeshes.reduce((sum, item) => sum + item.triangles, 0);
  assert.ok(originalTriangleCount > 2800,
    'the source chair must exceed the low-poly budget for this test to be meaningful');

  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_chair', root: chairRoot }] });
  const sourceStaging = system.routeRecords[0].chairBatches[0].mesh;
  assert.equal(sourceStaging.visible, false,
    'the imported high-poly FBX must never render while the low-poly variant is prepared');
  await system.waitForLods();

  const lod = system.diagnostics().lod;
  assert.equal(lod.chairHighPolyFallbackUsed, false);
  assert.equal(lod.chairLowPolyMode, 'low-poly-only');
  assert.equal(lod.chairLowPolyReady, true,
    'the published chair must successfully activate its low-poly representation');
  assert.equal(lod.chairSourceTriangles, originalTriangleCount,
    'diagnostics must report the original chair template triangle count');
  assert.ok(lod.chairLowPolyTriangles <= 2800,
    'the complete active chair template must not exceed 2,800 triangles');
  assert.ok(lod.chairLowPolyTriangles < originalTriangleCount,
    'the active chair must be lighter than the original FBX');
  assert.equal(lod.chairLowPolyOptimizedGeometryCount, sourceMeshes.length,
    'all meshes in the published chair template must be optimized');

  for (const record of system.routeRecords) {
    for (const batchRecord of record.chairBatches) {
      assert.equal(batchRecord.legacyMesh, undefined,
        'the old/high-poly instancing batch must not be retained');
      assert.equal(batchRecord.sourceGeometry, null,
        'the source FBX geometry must not remain as a runtime fallback');
      assert.ok(batchRecord.mesh.userData.skiLiftLowPolyChair);
      assert.ok(batchRecord.mesh.name.includes('LOW_POLY_2800'),
        'the active chair batch must use the generated low-poly geometry');
      assert.equal(batchRecord.mesh.count, record.branchPlacements.length);
    }
  }

  let remainingSourceMeshesInAsset = 0;
  chairRoot.traverse(node => { if (node.isMesh || node.isSkinnedMesh) remainingSourceMeshesInAsset++; });
  assert.equal(remainingSourceMeshesInAsset, 0,
    'all imported/high-poly mesh nodes must be detached from the asset before runtime rendering');
  for (const record of system.routeRecords) {
    for (const batchRecord of record.chairBatches) {
      assert.ok(batchRecord.meshes.every(mesh => mesh.userData?.skiLiftLowPolyChair),
        'only verified low-poly batches may remain for moving chairs');
    }
    const names = [];
    record.group.traverse(node => names.push(node.name));
    assert.ok(!names.some(name => name.includes('SourceHidden')),
      'the lift route must not retain hidden source/high-poly chair batches');
  }

  sourceMeshes.forEach((item, index) => {
    assert.equal(triangleCount(item.geometry), item.triangles,
      'source FBX geometry ' + index + ' must not be modified by low-poly generation');
  });
});
