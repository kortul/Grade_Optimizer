import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleStageOneSurfaceHeight as sample } from '../safety-fences.v9.js';
import {
  activeEarthworkFraction,
  normalizeStageOneHeightForEarthwork as physical,
} from '../optimizer-existing-fill-mask.v1.js';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';
import { restoreCadBridgeWorkingCoordinates } from './queue2-surfaces.mjs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

const bytes = readFileSync(process.argv[2]);
assert(bytes.equals(readFileSync(process.argv[3])), 'Repeat report changed');
const { rows, faces } = JSON.parse(bytes);
const shared = rows.filter((p) => p.shared);
assert.equal(rows.length, 7678);
assert.equal(shared.length, 5540);
assert.equal(new Set(shared.map((r) => r.id)).size, 17);
assert.equal(new Set(rows.map((r) => r.id)).size, 22);
assert.deepEqual(
  rows.filter((r) => !r.hits.length).map((r) => [r.id, r.side, r.i]),
  [['a2', 'right', 32], ['a2', 'right', 34], ...[56, 57, 58].map((i) => ['b3', 'left', i])],
);
const h = rows.find((p) => p.id === 'h3' && p.i === 44 && p.side === 'right');
assert.deepEqual(
  h.hits.map((t) => t.id),
  ['576998f482d4560a', '08961c3ab3f93940'],
);
assert.equal(h.ref.y, h.hits[1].y);
assert(Math.abs(h.delta - 2.266431038) < 1e-9);
for (const p of rows.filter((r) => r.gap)) {
  assert.equal(p.baseline.length, 0);
  assert(p.ref.weights.every((w) => w > 0));
  if (p.id === 'b3')
    assert(Math.abs(p.gap.plan.distance - [0.00266012, 1.13408943, 2.21669629][p.i - 56]) < 1e-8);
}
const changed = rows.filter((p) => Math.abs(p.drift) >= 1e-6);
assert.equal(changed.length, 21);
assert.equal(changed.filter((p) => p.shared).length, 15);
assert(changed.every((p) => p.baseline[0].id !== p.hits[0].id));
const peak = changed.filter((p) => p.shared).sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift))[0];
assert.deepEqual([peak.id, peak.side, peak.i], ['h2', 'left', 15]);
assert(Math.abs(peak.drift - 0.014092807) < 1e-9);
const [a, b] = faces.find((f) => f.id === h.hits[0].id).v;
// Real edge, both endpoints and midpoint. Build an independent horizontal test triangle.
const edge = {
  ax: 0,
  az: 0,
  bx: 1,
  bz: 0,
  cx: 0,
  cz: 1,
  ay: a[1],
  by: b[1],
  cy: 0,
  minX: 0,
  maxX: 1,
  minZ: 0,
  maxZ: 1,
  den: 1,
};
const index = { cellSize: 1, cells: { get: () => [edge] } };
for (const x of [0, 0.5, 1]) assert.equal(sample(index, x, 0), a[1] * (1 - x) + b[1] * x);
assert.equal(sample(index, 0.5, -0.001), null);
const { mayaExport } = JSON.parse(readFileSync('assets/real-terrain.json'));
const root = new FBXLoader().parse(Uint8Array.from(readFileSync('assets/real-terrain.fbx')).buffer, '');
restoreCadBridgeWorkingCoordinates(root, mayaExport);
root.scale.multiplyScalar(mayaExport.metersPerUnit);
root.updateMatrixWorld(true);
const terrain = await buildTerrainHeightLookup(THREE, root, { cellSize: 12, yieldControl: async () => {} });
let historicalChanges = 0;
for (const r of rows) {
  assert.equal(physical(r.raw[1]), r.p[1]);
  assert.equal(r.sourceError, 0);
  assert.equal(r.hits.length === 0, r.baseline.length === 0);
  const ground = sampleTerrainHeight(terrain, r.p[0], r.p[2]);
  assert(Number.isFinite(ground));
  const active = (y) => activeEarthworkFraction([y], [ground]);
  assert.equal(active(r.top), active(r.baseline[0]?.y));
  if (active(r.top) !== active(r.ref.y)) historicalChanges++;
}
console.log(
  'Verified all Stage 1 stations. Counterfactual mask flips using source edge Y:',
  historicalChanges,
);
