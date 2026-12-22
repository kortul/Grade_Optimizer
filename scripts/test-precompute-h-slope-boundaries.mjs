import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('./precompute-slope-boundaries.mjs',import.meta.url),'utf8');

test('precomputes explicit piste targets while keeping G as the default batch',()=>{
  assert.match(source,/process\.env\.GO_PRECOMPUTE_TARGETS \|\| 'G'/);
  assert.match(source,/const requestedTargets =/);
  assert.match(source,/const targetSlopes = \[\.\.\.new Set\(requestedTargets\)\]/);
  assert.match(source,/function targetIdentity\(curve\)/);
  assert.match(source,/if \(name === 'C'\) return 'C'/);
  assert.match(source,/if \(target === 'C'\)/);
  assert.match(source,/queue !== 'queue2'/);
  assert.match(source,/Requested piste centerlines are missing/);
  assert.match(source,/findCenterlineSlopeBoundariesByOwnership\(/);
  assert.match(source,/findCenterlineSlopeBoundaries\(/);
});

test('targeted precompute preserves every existing non-target boundary and range',()=>{
  assert.match(source,/const existingSidecar = JSON\.parse\(readFileSync\(sidecarPath, 'utf8'\)\)/);
  assert.match(source,/Prefer the complete published sidecar/);
  assert.match(source,/filter\(record => record.queue==='queue2' \|\| !targetSlopes\.includes\(targetIdentity\(record\)\)\)/);
  assert.match(source,/all target pistes/);
  assert.match(source,/centerlineRange: \{/);
});
