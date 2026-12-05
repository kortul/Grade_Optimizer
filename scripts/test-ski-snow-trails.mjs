import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SkiSnowTrailSystem } from '../ski-snow-trails.v2.js';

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

test('creates two UV-free ski grooves and advances the visible tip one metre ahead of the ski contact point', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters: 0.25, maxLengthMeters: 4, fadeStartMeters: 2, leadMeters: 1 });
  const skier = createSkier();

  trails.update(skier);
  const initialPositions = trails.geometry.getAttribute('position');
  assert.ok(Math.abs(initialPositions.getZ(0) + 1) < 1e-5, 'the first sample must be one metre ahead in the travel direction');

  skier.position.z = -0.76;
  trails.update(skier);

  const stats = trails.getStats();
  assert.equal(stats.sampleCount, 4);
  assert.equal(stats.segmentCount, 3);
  assert.equal(stats.vertices, 24);
  assert.equal(stats.indices, 72);
  assert.equal(stats.leadMeters, 1);
  assert.equal(trails.geometry.getAttribute('uv'), undefined);
  assert.equal(trails.material.vertexColors, true);
  assert.ok(trails.material.isMeshBasicMaterial, 'ski grooves must not become black under low scene lighting');
  assert.ok(trails.mesh.renderOrder >= 4);
  assert.ok(Math.abs(stats.maxLengthMeters - 4) < 1e-6);
  assert.equal(scene.children.includes(trails.group), true);
  trails.dispose();
});

test('breaks the trail across jumps and lift rides instead of drawing a connecting segment', () => {
  const scene = new THREE.Scene();
  const trails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters: 0.25, maxLengthMeters: 8, fadeStartMeters: 4 });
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

test('uses a fixed rolling buffer and fades old samples instead of growing indefinitely', () => {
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
  assert.equal(stats.maxSamples, 5);
  assert.ok(stats.trailLengthMeters <= 1.000001);
  assert.equal(trails.geometry.getAttribute('position').count, stats.capacity * 6);

  const colors = trails.geometry.getAttribute('color');
  const oldestGroove = 1;
  const newestGroove = (stats.sampleCount - 1) * 6 + 1;
  assert.ok(colors.getX(oldestGroove) > colors.getX(newestGroove), 'the oldest groove should blend further into the snow');
  assert.ok(Math.abs(colors.getX(oldestGroove) - colors.getX(newestGroove)) > 1e-4);

  const oldCapacity = stats.capacity;
  trails.clear();
  assert.equal(trails.getStats().sampleCount, 0);
  assert.equal(trails.getStats().disconnectedSegments, 0);
  assert.equal(trails.getStats().capacity, oldCapacity);
  trails.dispose();
});
