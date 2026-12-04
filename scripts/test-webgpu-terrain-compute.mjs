import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';
import { packTerrainHeightLookup, samplePackedTerrainHeight } from '../terrain-height-compute.webgpu.v1.js';
import * as THREE from 'three';

function makeTerrain() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 10, 0,  10, 20, 0,  0, 30, 10,
    10, 20, 0, 10, 40, 10, 0, 30, 10
  ], 3));
  geometry.setIndex([0, 1, 2, 1, 4, 2]);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const root = new THREE.Group();
  root.add(mesh);
  return root;
}

test('GPU terrain pack preserves indexed CPU sampler cell and large-triangle data', async () => {
  const root = makeTerrain();
  const lookup = await buildTerrainHeightLookup(THREE, root, { cellSize: 2 });
  const pack = packTerrainHeightLookup(lookup);

  assert.equal(pack.cols, lookup.cols);
  assert.equal(pack.rows, lookup.rows);
  assert.equal(pack.triangleCount, lookup.triangleCount);
  assert.equal(pack.cellReferenceCount, [...lookup.cells.values()].reduce((sum, bucket) => sum + bucket.length, 0));
  assert.equal(pack.largeTriangleCount, lookup.large.length);

  const queries = [
    { x: 1, z: 1 },
    { x: 6, z: 2 },
    { x: 8, z: 8 },
    { x: -1, z: 1 },
    { x: 20, z: 20 }
  ];
  for (const point of queries) {
    const expected = sampleTerrainHeight(lookup, point.x, point.z);
    const actual = samplePackedTerrainHeight(pack, point.x, point.z);
    if (expected === null) assert.equal(actual, null);
    else assert.ok(Math.abs(actual - expected) < 1e-5, 'packed lookup should match CPU barycentric height');
  }
  root.traverse(node => { node.geometry?.dispose?.(); node.material?.dispose?.(); });
});

test('GPU terrain pack keeps long triangles in the global list and evaluates their height', () => {
  const triangle = { ax: 0, az: 0, ay: 5, bx: 100, bz: 0, by: 10, cx: 0, cz: 100, cy: 15, den: 10000 };
  const lookup = {
    originX: 0, originZ: 0, cellSize: 1, cols: 2, rows: 2,
    cells: new Map(), large: [triangle], triangleCount: 1
  };
  const pack = packTerrainHeightLookup(lookup);
  assert.equal(pack.largeTriangleCount, 1);
  assert.ok(Math.abs(samplePackedTerrainHeight(pack, 25, 25) - 8.75) < 1e-6);
  assert.equal(samplePackedTerrainHeight(pack, 120, 25), null);
});

test('GPU sampler declines small batches so transfer overhead does not slow short queries', async () => {
  const { sampleTerrainHeightsGpu } = await import('../terrain-height-compute.webgpu.v1.js');
  const result = await sampleTerrainHeightsGpu({}, {}, {}, Array.from({ length: 10 }, () => ({ x: 1, z: 1 })));
  assert.equal(result, null);
});

console.log('WebGPU terrain-height compute packing tests passed.');
