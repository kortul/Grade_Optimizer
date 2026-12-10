import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRenderVolumetricClouds, VOLUMETRIC_CLOUD_MIN_COVERAGE, WeatherSystem, calculateSnowfallVisualIntensity, calculateSnowParticleCount, calculateSnowStreakFactor } from '../weather-system.webgpu.v5.js';

test('light and partly cloudy presets retain volumetric clouds', () => {
  assert.equal(VOLUMETRIC_CLOUD_MIN_COVERAGE, 0.015);
  assert.equal(shouldRenderVolumetricClouds(0.00, true), false);
  assert.equal(shouldRenderVolumetricClouds(0.015, true), false);
  assert.equal(shouldRenderVolumetricClouds(0.18, true), true);
  assert.equal(shouldRenderVolumetricClouds(0.34, true), true);
});

test('medium and heavy cloud coverage also use volumetric rendering', () => {
  assert.equal(shouldRenderVolumetricClouds(0.016, true), true);
  assert.equal(shouldRenderVolumetricClouds(0.38, true), true);
  assert.equal(shouldRenderVolumetricClouds(0.66, true), true);
  assert.equal(shouldRenderVolumetricClouds(0.96, true), true);
});

test('explicitly disabled volumetrics and invalid coverage never activate the cloud volume', () => {
  assert.equal(shouldRenderVolumetricClouds(0.96, false), false);
  assert.equal(shouldRenderVolumetricClouds(Number.NaN, true), false);
  assert.equal(shouldRenderVolumetricClouds(undefined, true), false);
});

import { selectStageOneEmbankmentShadowGroups, extractStageOneEmbankmentShadowGeometry } from '../stage-one-shadow-proxies.v2.js';
import { resolveRendererPixelRatio, resolveMaxResolutionPixelRatio, calculateRollingFps, resolveRendererFrameStats } from '../render-performance.v1.js';

test('viewport resizes preserve the active skier resolution cap', () => {
  assert.equal(resolveRendererPixelRatio(2), 2);
  assert.equal(resolveRendererPixelRatio(2, { performanceProfileActive: true }), 0.9);
  assert.equal(resolveRendererPixelRatio(1.25, { performanceProfileActive: true }), 0.9);
  assert.equal(resolveRendererPixelRatio(0.75, { performanceProfileActive: true }), 0.75);
  assert.equal(resolveRendererPixelRatio(3, { maxPixelRatio: 1.5 }), 1.5);
});

test('rolling FPS uses real animation-frame intervals rather than a stale completed window', () => {
  assert.equal(calculateRollingFps([16.6667,16.6667,16.6667,16.6667]), 0);
  assert.ok(Math.abs(calculateRollingFps([16.6667,16.6667,16.6667,16.6667,16.6667])-60)<0.01);
  assert.equal(calculateRollingFps([20,20,20,20,20]), 50);
  assert.equal(calculateRollingFps([200,200,200,200,200]), 5);
  assert.equal(calculateRollingFps([0,NaN,-1,1000,16,16,16,16,16]), 62.5);
});

test('WebGPU renderer diagnostics separate frame draw calls from lifetime render calls', () => {
  assert.deepEqual(
    resolveRendererFrameStats({ calls: 89011, frameCalls: 3, drawCalls: 147 }),
    { drawCalls: 147, renderCallsThisFrame: 3, renderCallsTotal: 89011 }
  );
  assert.deepEqual(
    resolveRendererFrameStats({ calls: 12, frameCalls: 1, drawCalls: 0 }),
    { drawCalls: 0, renderCallsThisFrame: 1, renderCallsTotal: 12 }
  );
  assert.deepEqual(
    resolveRendererFrameStats({}),
    { drawCalls: 0, renderCallsThisFrame: 0, renderCallsTotal: 0 }
  );
});

test('main and post-processing render targets never exceed 1920x1080', () => {
  assert.equal(resolveMaxResolutionPixelRatio(2, 1920, 1080), 1);
  assert.equal(resolveMaxResolutionPixelRatio(2, 3840, 2160), 0.5);
  assert.equal(resolveMaxResolutionPixelRatio(2, 1440, 810), 4/3);
  assert.equal(resolveMaxResolutionPixelRatio(1, 3840, 2160), 0.5);
  assert.equal(resolveMaxResolutionPixelRatio(2, 1440, 810, { performanceProfileActive: true }), 0.9);
});


test('weather exposes exactly the four requested presets', () => {
  assert.deepEqual(Object.keys(WeatherSystem.PRESETS), ['clear', 'light', 'snow', 'blizzard']);
  assert.equal(WeatherSystem.PRESETS.clear.clouds, 0);
  assert.equal(WeatherSystem.PRESETS.light.clouds, 0.18);
  assert.equal(WeatherSystem.PRESETS.snow.snowfall, 0.68);
  assert.equal(WeatherSystem.PRESETS.blizzard.snowfall, 1);
  assert.ok(WeatherSystem.PRESETS.blizzard.wind > WeatherSystem.PRESETS.snow.wind);
  assert.ok(WeatherSystem.PRESETS.blizzard.visibility < WeatherSystem.PRESETS.snow.visibility);
});

test('snowfall intensity increases particle count smoothly and safely', () => {
  assert.equal(calculateSnowfallVisualIntensity(0), 0);
  assert.equal(calculateSnowParticleCount(0), 0);
  assert.equal(calculateSnowParticleCount(1), 2600);
  assert.ok(calculateSnowfallVisualIntensity(0.5) > 0.5);
  assert.ok(calculateSnowParticleCount(0.68) > calculateSnowParticleCount(0.62));
  assert.equal(calculateSnowParticleCount(Number.NaN), 0);
});

test('strong wind drives visible snow streaks with a bounded response', () => {
  assert.equal(calculateSnowStreakFactor(10), 0);
  assert.ok(calculateSnowStreakFactor(18) > 0);
  assert.equal(calculateSnowStreakFactor(40), 1);
  assert.equal(calculateSnowStreakFactor(60), 1);
  assert.equal(calculateSnowStreakFactor(Number.NaN), 0);
});


test('Stage1 shadow selection includes only AngledSlopes embankment groups', () => {
  const result = selectStageOneEmbankmentShadowGroups({
    groups: [
      { start: 0, count: 900, materialIndex: 0 },
      { start: 900, count: 180, materialIndex: 1 },
      { start: 1080, count: 60, materialIndex: 0 }
    ],
    materials: [{ name: 'Slopes' }, { name: 'AngledSlopes' }],
    elementCount: 1140
  }, material => material.name === 'AngledSlopes' ? 'angled' : 'slopes');
  assert.deepEqual(result.groups, [{ start: 900, count: 180, materialIndex: 0 }]);
  assert.equal(result.wholeGeometry, false);
  assert.equal(result.triangleCount, 60);
});

test('Stage1 thin Slopes surfaces never become shadow casters', () => {
  const result = selectStageOneEmbankmentShadowGroups({
    groups: [{ start: 0, count: 900, materialIndex: 0 }],
    materials: [{ name: 'Slopes' }],
    elementCount: 900
  }, material => material.name === 'AngledSlopes' ? 'angled' : 'slopes');
  assert.deepEqual(result, { groups: [], wholeGeometry: false, triangleCount: 0 });
});

test('single-material AngledSlopes mesh can cast its complete geometry', () => {
  const result = selectStageOneEmbankmentShadowGroups({
    groups: [], materials: [{ name: 'AngledSlopes' }], elementCount: 300
  }, material => material.name === 'AngledSlopes' ? 'angled' : 'slopes');
  assert.deepEqual(result, { groups: [], wholeGeometry: true, triangleCount: 100 });
});

test('mixed Stage1 material geometry without groups fails closed', () => {
  const result = selectStageOneEmbankmentShadowGroups({
    groups: [], materials: [{ name: 'Slopes' }, { name: 'AngledSlopes' }], elementCount: 1200
  }, material => material.name === 'AngledSlopes' ? 'angled' : 'slopes');
  assert.deepEqual(result, { groups: [], wholeGeometry: false, triangleCount: 0 });
});

test('Stage1 shadow geometry physically contains only selected embankment triangles', () => {
  class FakeBufferAttribute {
    constructor(array, itemSize, normalized = false) {
      this.array = array;
      this.itemSize = itemSize;
      this.normalized = normalized;
      this.count = array.length / itemSize;
      this.name = '';
    }
  }
  class FakeBufferGeometry {
    constructor() {
      this.attributes = {};
      this.drawRange = { start: 0, count: Infinity };
      this.disposed = false;
    }
    setAttribute(name, attribute) { this.attributes[name] = attribute; }
    setDrawRange(start, count) { this.drawRange = { start, count }; }
    computeBoundingBox() {}
    computeBoundingSphere() {}
    computeVertexNormals() {}
    dispose() { this.disposed = true; }
  }
  const THREE = { BufferGeometry: FakeBufferGeometry, BufferAttribute: FakeBufferAttribute };
  const values = new Float32Array(27);
  for (let i = 0; i < values.length; i++) values[i] = i;
  const source = {
    name: 'MixedStage1',
    attributes: { position: new FakeBufferAttribute(values, 3) },
    index: null,
    morphAttributes: {},
    groups: []
  };
  const selection = selectStageOneEmbankmentShadowGroups({
    groups: [
      { start: 0, count: 3, materialIndex: 0 },
      { start: 3, count: 6, materialIndex: 1 }
    ],
    materials: [{ name: 'Slopes' }, { name: 'AngledSlopes' }],
    elementCount: 9
  }, material => material.name === 'AngledSlopes' ? 'angled' : 'slopes');
  const extracted = extractStageOneEmbankmentShadowGeometry(THREE, source, selection);
  assert.ok(extracted);
  assert.equal(extracted.index, undefined);
  assert.equal(extracted.drawRange.count, 6);
  assert.deepEqual(Array.from(extracted.attributes.position.array), [
    9,10,11,12,13,14,15,16,17,
    18,19,20,21,22,23,24,25,26
  ]);
});
