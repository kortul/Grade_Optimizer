import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SkiSnowTrailSystem } from '../ski-snow-trails.v4.js';

function createSkier() {
  return {
    active: true,
    terrain: {},
    lastSpawnInfo: { terrainName: 'Stage1', position: [0, 0, 0], spawnType: 'default' },
    liftRide: null,
    lastGroundContact: true,
    airborneWorldY: null,
    position: new THREE.Vector3(0, 0, 0),
    velocity: new THREE.Vector3(0, 0, -8),
    lastGroundNormal: new THREE.Vector3(0, 1, 0)
  };
}

test('creates two ski grooves as independent non-indexed quads with a one-metre lead', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, {
    sampleSpacingMeters: 0.25,
    maxLengthMeters: 4,
    fadeStartMeters: 2,
    leadMeters: 1
  });
  const skier = createSkier();

  trails.update(skier);
  assert.equal(trails.getStats().vertices, 0, 'a single point must not emit an orphan triangle');

  skier.position.z = -0.76;
  trails.update(skier);

  const stats = trails.getStats();
  assert.equal(stats.sampleCount, 4);
  assert.equal(stats.segmentCount, 3);
  assert.equal(stats.vertices, 72);
  assert.equal(stats.indices, 0, 'trail geometry must not rely on an index buffer that can bridge gaps');
  assert.equal(trails.geometry.index, null);
  assert.equal(trails.geometry.getAttribute('uv'), undefined);
  assert.equal(trails.material.vertexColors, true);
  assert.ok(trails.material.isMeshBasicMaterial);
  assert.ok(trails.mesh.renderOrder >= 4);
  assert.ok(Math.abs(stats.maxTrailLengthMeters - 4) < 1e-6);
  assert.equal(scene.children.includes(trails.group), true);

  const positions = trails.geometry.getAttribute('position');
  assert.ok(Math.abs(positions.getZ(0) + 1) < 1e-4,
    'the first strip must start one metre ahead of the ski contact point');
  trails.dispose();
});

test('airborne and lift gaps never create a segment between old and new snow contact', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, {
    sampleSpacingMeters: 0.25,
    maxLengthMeters: 8,
    fadeStartMeters: 4,
    leadMeters: 0
  });
  const skier = createSkier();

  trails.update(skier);
  skier.position.z = -0.5;
  trails.update(skier);
  const beforeGap = trails.getStats();

  skier.lastGroundContact = false;
  skier.airborneWorldY = 2;
  skier.position.z = -5;
  trails.update(skier);

  skier.lastGroundContact = true;
  skier.airborneWorldY = null;
  skier.position.z = -5.2;
  trails.update(skier);

  let afterLanding = trails.getStats();
  assert.equal(afterLanding.segmentCount, beforeGap.segmentCount,
    'landing point must not be joined to the last pre-jump sample');
  assert.equal(afterLanding.disconnectedSegments, 1);

  skier.position.z = -5.5;
  trails.update(skier);
  const afterMovement = trails.getStats();
  assert.equal(afterMovement.segmentCount, beforeGap.segmentCount + 1,
    'the new grounded path should resume after the break');

  skier.liftRide = { liftId: 'chair-1' };
  skier.position.z = -20;
  const beforeLiftUpdate = trails.getStats();
  trails.update(skier);
  assert.equal(trails.getStats().sampleCount, beforeLiftUpdate.sampleCount);
  trails.dispose();
});

test('uses a bounded sliding path and fades the oldest end to transparent', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, {
    sampleSpacingMeters: 0.25,
    maxLengthMeters: 1,
    fadeStartMeters: 0.5,
    leadMeters: 0
  });
  const skier = createSkier();

  trails.update(skier);
  for (let index = 1; index <= 30; index++) {
    skier.position.z = -index * 0.25;
    trails.update(skier);
  }

  const stats = trails.getStats();
  assert.equal(stats.sampleCount, 5);
  assert.equal(stats.capacity, 5);
  assert.ok(stats.trailLengthMeters <= 1.000001);
  assert.equal(stats.vertices, stats.segmentCount * 24);

  const colors = trails.geometry.getAttribute('color');
  assert.equal(colors.itemSize, 4);
  assert.ok(colors.array[3] < 0.01, 'the oldest end must be fully transparent at max trail length');
  const newestAlphaOffset = (stats.vertices - 1) * 4 + 3;
  assert.ok(colors.array[newestAlphaOffset] > 0.99, 'the newest end must remain fully visible');

  trails.clear();
  assert.equal(trails.getStats().sampleCount, 0);
  assert.equal(trails.getStats().vertices, 0);
  assert.equal(trails.geometry.drawRange.count, 0);
  trails.dispose();
});

test('world-space ski samples remain aligned under a translated, rotated and scaled Origin parent', () => {
  const scene = new THREE.Scene();
  const origin = new THREE.Group();
  origin.name = 'Origin';
  origin.position.set(120, 14, -75);
  origin.rotation.set(0.11, 0.34, -0.07);
  origin.scale.set(1.7, 1.2, 0.65);
  scene.add(origin);

  const trails = new SkiSnowTrailSystem(origin, { leadMeters: 1 });
  const skier = createSkier();
  skier.position.set(128, 18, -70);
  const firstSkierPosition = skier.position.clone();
  trails.update(skier);
  skier.position.z -= 0.4;
  trails.update(skier);

  trails.mesh.updateWorldMatrix(true, false);
  const positions = trails.geometry.getAttribute('position');
  const leftCenter = new THREE.Vector3().fromBufferAttribute(positions, 2).applyMatrix4(trails.mesh.matrixWorld);
  const rightCenter = new THREE.Vector3().fromBufferAttribute(positions, 14).applyMatrix4(trails.mesh.matrixWorld);
  const worldCenter = leftCenter.add(rightCenter).multiplyScalar(0.5);
  const expected = firstSkierPosition
    .add(new THREE.Vector3(0, 0, -1))
    .add(new THREE.Vector3(0, 0.004, 0));

  assert.ok(worldCenter.distanceTo(expected) < 1e-4,
    'the generated tracks must return to the same world location after the Origin transform');
  assert.equal(trails.getStats().coordinateSpace, 'world-input-to-scene-local');
  trails.dispose();
});

test('a changed spawn or an impossible per-frame movement cannot draw a beam to the new skier position', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, {
    sampleSpacingMeters: 0.25,
    maxLengthMeters: 30,
    leadMeters: 0
  });
  const skier = createSkier();

  trails.update(skier);
  skier.position.z = -0.5;
  trails.update(skier);
  const beforeRespawn = trails.getStats().segmentCount;

  skier.position.x = 2;
  skier.lastSpawnInfo = {
    terrainName: 'Stage1',
    position: [2, 0, -0.5],
    spawnType: 'scene-editor'
  };
  trails.update(skier);
  assert.equal(trails.getStats().sampleCount, 1,
    'a new spawn must clear the previous run rather than keep its old origin');
  assert.equal(trails.getStats().segmentCount, 0);
  assert.ok(beforeRespawn > 0);

  skier.position.x = 12;
  trails.update(skier);
  assert.equal(trails.getStats().segmentCount, 0,
    'a one-frame jump beyond the physically possible step must not create a long quad');
  skier.position.x = 12.3;
  trails.update(skier);
  assert.equal(trails.getStats().segmentCount, 1,
    'normal movement must draw a fresh segment after a discontinuity');
  trails.dispose();
});

test('a new controller session clears the previous session trail', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters: 0.25, leadMeters: 0 });
  const skier = createSkier();

  trails.update(skier);
  skier.position.z = -0.5;
  trails.update(skier);
  assert.ok(trails.getStats().segmentCount > 0);

  skier.active = false;
  trails.update(skier);
  skier.active = true;
  skier.position.set(4, 0, 4);
  trails.update(skier);

  assert.equal(trails.getStats().sampleCount, 1,
    're-entering the skier controller must not keep the previous run path');
  assert.equal(trails.getStats().segmentCount, 0);
  trails.dispose();
});


test('keeps every interpolated sample evenly spaced when a fast frame emits multiple segments', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, {
    sampleSpacingMeters: 0.30,
    maxLengthMeters: 5,
    fadeStartMeters: 3,
    leadMeters: 0
  });
  const skier = createSkier();
  skier.velocity.set(0, 0, -30);

  trails.update(skier, { dt: 0.04 });
  skier.position.z = -1.2;
  trails.update(skier, { dt: 0.04 });

  const stats = trails.getStats();
  const positions = trails.geometry.getAttribute('position');
  assert.equal(stats.sampleCount, 5);
  assert.equal(stats.segmentCount, 4);
  assert.equal(stats.vertices, 4 * 24);
  console.log('multi-frame sample Z diagnostics', stats.sampleCount, stats.segmentCount, [0,24,48,72].map(index => positions.getZ(index)));
  assert.ok(Math.abs(positions.getZ(0) - 0) < 1e-5);
  assert.ok(Math.abs(positions.getZ(24) + 0.3) < 1e-5,
    'second segment must begin exactly one sample spacing after the first');
  assert.ok(Math.abs(positions.getZ(48) + 0.6) < 1e-5,
    'third segment must not inherit the previous append position as its lerp origin; actual='+positions.getZ(48));
  assert.ok(Math.abs(positions.getZ(72) + 0.9) < 1e-5,
    'fourth segment must remain evenly spaced');
  trails.dispose();
});
