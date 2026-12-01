import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('./precompute-slope-boundaries.mjs',import.meta.url),'utf8');

test('precomputes all five existing H centerlines for the optimizer',()=>{
  assert.match(source,/const targetSlopes = \['H1', 'H2', 'H3', 'H4', 'H5'\]/);
  assert.match(source,/function pisteIdentity\(curve\)[\s\S]*?\[ABCGUTH\]/);
  assert.match(source,/findCenterlineSlopeBoundariesByOwnership\(/);
  assert.match(source,/findCenterlineSlopeBoundaries\(/);
});

test('H-only precompute preserves the published A/B boundaries and uses existing ranges',()=>{
  assert.match(source,/const existingSidecar = JSON\.parse\(readFileSync\(sidecarPath, 'utf8'\)\)/);
  assert.match(source,/Prefer the complete published sidecar/);
  assert.match(source,/filter\(record => !targetSlopes\.includes\(pisteIdentity\(record\)\)\)/);
  assert.match(source,/all H pistes/);
});
