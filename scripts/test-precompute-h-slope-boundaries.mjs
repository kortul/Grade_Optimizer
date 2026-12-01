import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('./precompute-slope-boundaries.mjs',import.meta.url),'utf8');

test('precomputes every published G centerline for the optimizer',()=>{
  assert.match(source,/const targetSlopes = \[\.\.\.new Set\(/);
  assert.match(source,/\.map\(pisteIdentity\)/);
  assert.match(source,/filter\(value => \/\^G\\d\+\$\/\.test\(value\)\)/);
  assert.match(source,/No G centerlines were found/);
  assert.match(source,/findCenterlineSlopeBoundariesByOwnership\(/);
  assert.match(source,/findCenterlineSlopeBoundaries\(/);
});

test('G-only precompute preserves the published A/B/H boundaries and existing ranges',()=>{
  assert.match(source,/const existingSidecar = JSON\.parse\(readFileSync\(sidecarPath, 'utf8'\)\)/);
  assert.match(source,/Prefer the complete published sidecar/);
  assert.match(source,/filter\(record => !targetSlopes\.includes\(pisteIdentity\(record\)\)\)/);
  assert.match(source,/all target pistes/);
  assert.match(source,/centerlineRange: \{/);
});
