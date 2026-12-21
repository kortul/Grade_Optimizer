import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkierResolution } from '../skier-resolution.v1.js';
import { writeSkiLiftInstancedLods } from '../ski-lift-lod.v2.js';

const adaptive = new SkierResolution();
const frames = (count, ms) => {
  for (let i = 0; i < count; i++) adaptive.sample(ms);
  return adaptive.scale;
};
const initial = adaptive.scale;
assert.equal(frames(60, 500), initial);
assert.equal(frames(200, 20), initial);
assert.equal(frames(300, 50), 0.58);
assert.equal(frames(120, 16.7), 0.58);
assert.equal(frames(2000, 16.7), 1);
adaptive.reset('cinematic');
assert.equal(frames(300, 50), 1);
adaptive.reset('balanced', 400);
assert.equal(frames(300, 50), 1);

// In view, behind, to the side, straddling the frame and distant.
const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 500);
camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
camera.updateProjectionMatrix();
const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix, camera.coordinateSystem);
const matrices = [[0,-10],[0,15],[80,-10],[11,-10],[0,-200]]
  .map(([x,z]) => new THREE.Matrix4().makeTranslation(x, 0, z));
const geometry = new THREE.BoxGeometry();
const meshes = [0,1].map(() => new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 10));
const batch = { meshes, distances:[0,90] };
assert.deepEqual(writeSkiLiftInstancedLods(batch, matrices, camera.position, frustum), [2,1]);
assert.deepEqual(meshes[0].instanceMatrix.updateRanges,[{start:0,count:32}]);
assert.deepEqual(writeSkiLiftInstancedLods(batch, matrices, camera.position), [4,1]);
assert.deepEqual(writeSkiLiftInstancedLods(batch, [], camera.position), [0,0]);
assert.ok(meshes.every(m => !m.visible));
