import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { existingHeight, optimizerWorkingGroundHeight } from '../optimizer-queue2.v2.js';
import { activeEarthworkFraction, normalizeStageOneHeightForEarthwork } from '../optimizer-existing-fill-mask.v1.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const activeModule = html.match(/data-module-url=["']\.\/(app\.webgpu\.v\d+\.js)\?v=\d+["']/)?.[1];
assert.ok(activeModule, 'production index must point to a versioned WebGPU app');
const app = readFileSync(new URL('../' + activeModule, import.meta.url), 'utf8');

test('Queue 2 uses Original Terrain as working ground while Queue 1 keeps the established Stage 1 ground', () => {
  assert.equal(optimizerWorkingGroundHeight('queue2', 100, 125), 100);
  assert.equal(optimizerWorkingGroundHeight('queue2', 100, null), 100);
  assert.equal(optimizerWorkingGroundHeight('queue2', null, 125), null);
  assert.equal(optimizerWorkingGroundHeight('queue1', 100, 125), 125);
  assert.equal(optimizerWorkingGroundHeight('queue1', 100, null), 100);
});

test('Stage 2 remains available for corridor boundary heights but is not the runtime working ground', () => {
  const sample = (surface) => surface?.y ?? null;
  const composite = existingHeight({ cells: true, y: 105.1 }, { cells: true, y: 112 }, 0, 0, sample);
  assert.equal(composite, 112);
  assert.equal(optimizerWorkingGroundHeight('queue2', 100, 105), 100);
  assert.equal(optimizerWorkingGroundHeight('queue2', 100, null), 100);
});

test('Queue 2 mask uses only previously built Stage 1 and removes its web display lift', () => {
  const stageOne = normalizeStageOneHeightForEarthwork(105.1);
  assert.equal(stageOne, 105);
  assert.equal(activeEarthworkFraction([stageOne], [100]), 0,
    'already-built Queue 1 fill remains excluded from new quantities');
  assert.equal(activeEarthworkFraction([null], [100]), 1,
    'areas outside Stage 1 coverage remain eligible');
});

test('active production Engine does not load or sample Stage 2 as its working ground or existing-fill mask', () => {
  assert.match(app, /optimizerWorkingGroundHeight\(this\.optimizerQueue,original,stageOne\)/);
  assert.match(app, /optimizerQueue:secondQueue\?'queue2':'queue1'/);
  assert.match(app, /const one=secondQueue\?await queueTwoLookup\('slopes_stage1'\):slopeOptimizerStageOneSurfaceLookup/);
  assert.doesNotMatch(app, /stageTwoSurface/);
  assert.doesNotMatch(app, /queueTwoLookup\('stage_2'\)/);
  const sampleMethod = app.slice(app.indexOf('  stageOneHeightAt(x,z){'), app.indexOf('  earthworkFraction(points){'));
  assert.match(sampleMethod, /sampleStageOneLookupHeight\(this\.stageOneSurface,x,z,sampleStageOneSurfaceHeight\)/);
  const executableSampleMethod = sampleMethod.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(executableSampleMethod, /stage_2|stageTwo/i,
    'Stage 2 may be documented in comments but must not be sampled by the runtime method');
  assert.match(app, /secondQueue&&best\.cut===0&&best\.fill===0/,
    'Queue 2 empty-result diagnostic must use the current queue flag');
  assert.doesNotMatch(app, /\btwo\s*&&best\.cut===0/,
    'the removed `two` variable must not remain in the active app');
});
