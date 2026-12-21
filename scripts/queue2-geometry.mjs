import assert from 'node:assert/strict';
export const ids =
  'a1_queue1 a2_queue1 b0 b1_queue1 b2 c_queue1 d e e1 e2 e3 e4 e5 e6 f f1 f2 f3 f4 f5 f6 k l n1 n2 s1 s2'.split(
    ' ',
  );
export const shared = 'A3 A4 A5 A6 B3 G1 G2 G3 G4 H1 H2 H3 H4 H5 T1 U1 U2'.split(' ');
export const source = 'clients/alpine-resort/models/stage_2.fbx';
export function checkCurves(curves) {
  const targets = curves.filter((c) => c.queue === 'queue2');
  assert.deepEqual(targets.map((c) => c.id).sort(), [...ids].sort());
  assert.deepEqual(
    curves
      .filter((c) => c.queue === 'shared')
      .map((c) => c.name)
      .sort(),
    [...shared].sort(),
  );
  for (const c of targets) {
    assert.equal(c.name, c.id.split('_')[0].toUpperCase());
    assert(
      c.sourcePath.includes('|Queue_2|') && c.sourcePath.endsWith('|S2_' + (c.name === 'B0' ? 'B' : c.name)),
    );
  }
}
const cross = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
function intersects(a, b, c, d) {
  return (
    [0, 2].every(
      (k) =>
        Math.max(Math.min(a[k], b[k]), Math.min(c[k], d[k])) <=
        Math.min(Math.max(a[k], b[k]), Math.max(c[k], d[k])),
    ) &&
    cross(a, b, c) * cross(a, b, d) <= 0 &&
    cross(c, d, a) * cross(c, d, b) <= 0
  );
}
export function validate(rows) {
  assert(rows.length > 1);
  const segments = [];
  for (const [i, { s, left: l, right: r, w, center: m }] of rows.entries()) {
    assert([s, ...l, ...r, ...m, w].every(Number.isFinite), 'invalid station ' + s);
    assert(w >= 4 && w <= 85, 'width ' + w + ' at ' + s);
    assert(
      Math.abs(cross(l, r, m)) < 1e-5 &&
        [0, 2].reduce((sum, k) => sum + (m[k] - l[k]) * (m[k] - r[k]), 0) < 0,
      'centre outside section ' + s,
    );
    segments.push([l, r]);
    if (!i) continue;
    const { left: a, right: b, s: t, w: v } = rows[i - 1];
    assert(s > t && s - t <= 3.00001, 'station gap ' + s);
    assert(Math.abs(w - v) <= 10, 'width jump ' + s);
    assert(
      Math.min(cross(a, b, l), cross(a, b, r), cross(l, a, r), cross(r, l, b)) > 1e-6,
      'fold or reversed sides ' + s,
    );
    segments.push([a, l], [b, r]);
  }
  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i];
    for (let j = 0; j < i; j++) {
      const [c, d] = segments[j];
      if (a !== c && a !== d && b !== c && b !== d)
        assert(!intersects(a, b, c, d), 'crossed edges ' + i + ' ' + j);
    }
  }
}
// Project each triangle onto the section line and merge only touching intervals.
// A narrow hole must not slip between two height probes.
export function span(triangles, x, z, nx, nz, probe = false) {
  const intervals = [];
  for (const t of triangles) {
    if (t.maxX < x - 90 || t.minX > x + 90 || t.maxZ < z - 90 || t.minZ > z + 90) continue;
    const ax = t.ax - x,
      az = t.az - z,
      bx = t.bx - x,
      bz = t.bz - z,
      cx = t.cx - x,
      cz = t.cz - z;
    const a = ax * nz - az * nx,
      b = bx * nz - bz * nx,
      c = cx * nz - cz * nx;
    if (Math.min(a, b, c) > 0 || Math.max(a, b, c) < 0) continue;
    const u = ax * nx + az * nz,
      v = bx * nx + bz * nz,
      w = cx * nx + cz * nz;
    const hits = [];
    for (const [p, q, y, h] of [
      [a, b, u, v],
      [b, c, v, w],
      [c, a, w, u],
    ]) {
      if (p === 0) hits.push(y);
      if (p * q < 0) hits.push(y + ((h - y) * p) / (p - q));
    }
    if (hits.length) intervals.push([Math.min(...hits), Math.max(...hits)]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  let lo = Infinity,
    hi = -Infinity;
  for (const [a, b] of intervals) {
    if (a > hi + 1e-6) {
      if (lo <= 0 && hi >= 0) break;
      lo = a;
    }
    hi = Math.max(hi, b);
  }
  if (probe && !(lo <= 0 && hi >= 0)) return null;
  assert(lo <= 0 && hi >= 0, 'no continuous surface at ' + [x, z]);
  return [hi, -lo];
}
