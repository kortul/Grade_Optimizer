import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch = html.match(/data-module-url=["']\.\/(app\.webgpu\.v\d+\.js)\?v=\d+["']/);
assert.ok(moduleMatch, 'production index must declare the active WebGPU app module');
const app = readFileSync(new URL('../' + moduleMatch[1], import.meta.url), 'utf8');
const optimizer = JSON.parse(readFileSync(new URL('../clients/alpine-resort/slope-optimization.json', import.meta.url), 'utf8'));
const u1 = optimizer.slopes.find(item => item.centerlineName === 'U1');

test('U1 keeps its full optimizer corridor when it overlaps existing Stage 1 fill', () => {
  assert.ok(u1, 'published optimizer sidecar must contain U1');
  assert.equal(u1.optimizerSettings?.allowExistingFillOverlap, true,
    'U1 must opt out of automatic first-existing-fill corridor trimming');
  assert.match(app, /allowExistingFillOverlap:boundaries\.optimizerSettings\?\.allowExistingFillOverlap===true/,
    'the U1 optimizer setting must be carried from the sidecar into the selected curve');
  assert.match(app, /prepare\(centre,left,right,\{allowExistingFillOverlap=false\}=\{\}\)/,
    'Engine.prepare must accept an explicit full-corridor override');
  assert.match(app, /if\(this\.stageOneSurface&&n>=3&&!allowExistingFillOverlap\)/,
    'only the existing-fill stop scan must be bypassed when the selected record opts in');
  assert.match(app, /eng\.prepare\(C,L,R,\{allowExistingFillOverlap:cv\.allowExistingFillOverlap===true\}\)/,
    'the selected curve setting must reach Engine.prepare');
});

test('the U1 full-corridor override does not disable Stage 1 ground sampling or earthwork masking', () => {
  assert.match(app, /v=optimizerWorkingGroundHeight\(this\.optimizerQueue,original,stageOne\)/,
    'the queue-specific working-ground selector must preserve Stage 1 for Queue 1 and natural terrain for Queue 2');
  assert.match(app, /this\.earthworkFraction\(\[/,
    'existing Stage 1 fill must still be excluded from earthwork volumes');
  assert.match(app, /this\.coreEarthworkWeights/,
    'the core earthwork eligibility mask must remain active');
});

test('other Stage 1 slopes keep the normal automatic Stage 1 stop-at-fill behavior', () => {
  const overridden = optimizer.slopes.filter(item => item.queue!=='queue2' && item.optimizerSettings?.allowExistingFillOverlap === true);
  assert.deepEqual(overridden.map(item => item.centerlineName), ['U1'],
    'only U1 in Stage 1 may bypass the existing-fill corridor stop');
  assert.match(app, /firstFillStation=fillScan\.firstFillStation/,
    'all non-overridden pistes must still stop before existing Stage 1 fill');
});
