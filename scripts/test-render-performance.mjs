import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRenderVolumetricClouds, VOLUMETRIC_CLOUD_MIN_COVERAGE, WeatherSystem, calculateSnowfallVisualIntensity, calculateSnowParticleCount, calculateSnowStreakFactor } from '../weather-system.v12.js';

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

import { resolveRendererPixelRatio, resolveMaxResolutionPixelRatio, calculateRollingFps } from '../render-performance.v1.js';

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
