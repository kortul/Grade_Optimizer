import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [baseline, production] = process.argv.slice(2).map((path) => JSON.parse(readFileSync(path)));
assert.equal(baseline.three, '160');
assert.equal(production.three, '187');
assert.deepEqual(production.sha256, baseline.sha256);
assert.equal(baseline.own.total.failed, 0);
assert.equal(production.points.length, baseline.points.length);

const drift = [],
  sharedDrift = [];
for (const [i, p] of production.points.entries()) {
  const b = baseline.points[i];
  const key = [p.id, p.side, p.index, p.x, p.stored, p.z];
  assert.deepEqual(key, [b.id, b.side, b.index, b.x, b.stored, b.z]);
  assert(Number.isFinite(p.ground) && p.ground === b.ground, 'Original terrain changed at ' + key);
  assert.equal(p.active, b.active, 'Mask changed at ' + key);
  if (!p.own) {
    assert.equal(p.y === null, b.y === null);
    if (Math.abs(p.y - b.y) >= 1e-6) sharedDrift.push(p.route);
    continue;
  }
  assert(p.triangles.length && b.triangles.length);
  assert.equal(p.source, b.source);
  if (p.abs >= 1e-6) {
    assert.equal(p.source, '1/slopes');
    assert.equal(p.second, null);
    assert(p.triangles[0].weights.some((w) => w > 0 && w < 0.0002));
    drift.push([...key, p.y, b.triangles[0].id, p.triangles[0].id]);
  }
}
assert.deepEqual(drift, [
  [
    'stage2_a2_queue1',
    'left',
    175,
    649.3931994752967,
    73.50063212649695,
    -1067.4450540809955,
    73.5005939104424,
    'df6dfb25ace6e104',
    '66d2fcd9fe3f1a5b',
  ],
  [
    'stage2_a2_queue1',
    'left',
    176,
    648.4919696240742,
    73.61840377575295,
    -1065.5401909339785,
    73.61836570772695,
    'df6dfb25ace6e104',
    '66d2fcd9fe3f1a5b',
  ],
  [
    'stage2_a2_queue1',
    'left',
    177,
    647.4807846907022,
    73.57734532654736,
    -1064.0926602511338,
    73.57741337045549,
    'b51aab52491fc895',
    'c8f420763951fb35',
  ],
]);
assert.equal(sharedDrift.length, 15);
assert.deepEqual([...new Set(sharedDrift)].sort(), ['G3', 'H1', 'H2']);
for (const report of [baseline, production]) {
  assert.equal(Object.keys(report.own.routes).length, 27);
  assert.equal(Object.keys(report.legacy.routes).length, 17);
  assert.equal(report.own.total.n, 8182);
  assert.equal(report.legacy.total.n, 5540);
  assert.deepEqual(
    report.points.filter((p) => p.y === null).map((p) => [p.route, p.side, p.index]),
    [56, 57, 58].map((i) => ['B3', 'left', i]),
  );
  const overlap = report.points.filter((p) => p.own && p.first !== null && p.second !== null);
  assert.equal(overlap.length, 963);
  for (const p of overlap) assert.equal(p.y, Math.max(p.first, p.second));
}
console.log('Verified native triangulation differences and unchanged ground and mask samples.');
