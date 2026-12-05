import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SkiSnowTrailSystem } from '../ski-snow-trails.v1.js';

function createSkier() {
  return {
    active: true,
    liftRide: null,
    lastGroundContact: true,
    airborneWorldY: null,
    position: new THREE.Vector3(0, 0, 0),
    velocity: new THREE.Vector3(0, 0, -8),
    lastGroundNormal: new THREE.Vector3(0, 1, 0)
  };
}

test('creates two UV-free ski grooves and interpolates samples along movement', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters: 0.25, initialCapacity: 16 });
  const skier = createSkier();

  trails.update(skier);
  skier.position.z = -0.76;
  trails.update(skier);

  const stats = trails.getStats();
  assert.equal(stats.sampleCount, 4);
  assert.equal(stats.segmentCount, 3);
  assert.equal(stats.vertices, 24);
  assert.equal(stats.indices, 72);
  assert.equal(trails.geometry.getAttribute('uv'), undefined);
  assert.ok(trails.material.opacity >= 0.85, 'the ski groove overlay must remain clearly visible');
  assert.equal(trails.material.vertexColors, true);
  assert.ok(trails.material.isMeshBasicMaterial, 'ski grooves must not become black under low scene lighting');
  const grooveColor = trails.geometry.getAttribute('color');
  assert.ok(grooveColor.getX(1) > 0.3, 'the groove centre must use a light snow-grey rather than a dark blue');
  assert.ok(trails.mesh.renderOrder >= 4);

  const positions = trails.geometry.getAttribute('position').array;
  const leftSkiCenterX = positions[3];
  const rightSkiCenterX = positions[12];
  assert.ok(Math.abs((rightSkiCenterX - leftSkiCenterX) - 0.36) < 1e-5);
  assert.equal(scene.children.includes(trails.group), true);
  trails.dispose();
});

test('breaks the trail across jumps and lift rides instead of drawing a connecting segment', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters: 0.25, initialCapacity: 16 });
  const skier = createSkier();

  trails.update(skier);
  skier.position.z = -0.5;
  trails.update(skier);
  const beforeBreak = trails.getStats().sampleCount;

  skier.lastGroundContact = false;
  skier.airborneWorldY = 2;
  skier.position.z = -5;
  trails.update(skier);

  skier.lastGroundContact = true;
  skier.airborneWorldY = null;
  skier.position.z = -5.2;
  trails.update(skier);
  assert.equal(trails.getStats().sampleCount, beforeBreak + 1);
  assert.equal(trails.getStats().disconnectedSegments, 1);
  const indices = trails.geometry.getIndex().array;
  const breakOffset = (beforeBreak - 1) * 24;
  assert.ok(indices.slice(breakOffset, breakOffset + 24).every(index => index === indices[breakOffset]));

  const afterLanding = trails.getStats().sampleCount;
  skier.liftRide = { liftId: 'chair-1' };
  skier.position.z = -20;
  trails.update(skier);
  assert.equal(trails.getStats().sampleCount, afterLanding);
  trails.dispose();
});

test('grows its dynamic buffers when a long descent exceeds initial capacity', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters: 0.25, initialCapacity: 16 });
  const skier = createSkier();

  trails.update(skier);
  for (let index = 1; index <= 30; index++) {
    skier.position.z = -index * 0.25;
    trails.update(skier);
  }

  const stats = trails.getStats();
  assert.equal(stats.sampleCount, 31);
  assert.ok(stats.capacity >= 32);
  assert.equal(trails.geometry.getAttribute('position').count, stats.capacity * 6);
  trails.clear();
  assert.equal(trails.getStats().sampleCount, 0);
  assert.equal(trails.getStats().disconnectedSegments, 0);
  trails.dispose();
});
