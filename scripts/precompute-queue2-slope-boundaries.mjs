import { existingHeight } from '../optimizer-queue2.v2.js';
import { read, surface } from './queue2-surfaces.mjs';
import { sampleStageOneSurfaceHeight as h } from '../safety-fences.v10.js';
const second = await surface('stage_2'),
  first = await surface('slopes_stage1');
const two = second.byKind.slopes,
  one = first.byKind.slopes;
const curves = read('data/slope-curves.json').curves.filter((c) => c.queue !== 'queue1');
function path(c) {
  const p = c.points,
    d = [0];
  for (let i = 1; i < p.length; i++)
    d.push(d.at(-1) + Math.hypot(p[i][0] - p[i - 1][0], p[i][2] - p[i - 1][2]));
  const length = d.at(-1);
  function at(s) {
    if (s <= 0) return p[0];
    if (s >= length) return p.at(-1);
    let i = 0,
      j = d.length - 1;
    while (j - i > 1) {
      let m = (i + j) >> 1;
      if (d[m] < s) i = m;
      else j = m;
    }
    return p[i].map((x, k) => x + ((p[j][k] - x) * (s - d[i])) / (d[j] - d[i]));
  }
  return { ...c, length, at };
}
import { checkCurves, source, span, validate } from './queue2-geometry.mjs';
import { writeFileSync, renameSync, appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';
checkCurves(curves);
const paths = curves.map(path);
const owners = [];
for (const c of paths) for (let i = 0; i <= Math.ceil(c.length); i++) owners.push({ p: c.at(i), id: c.id });
const triangles = [
  ...new Set([one, two].flatMap((index) => [...index.cells.values()].flat().concat(index.large))),
];
function sample(x, z) {
  // Only piste triangles can supply support. Angled faces never widen a piste.
  if (h(one, x, z) === null && h(two, x, z) === null) return null;
  return existingHeight(first, second, x, z, h);
}
function section(c, s) {
  const center = c.at(s),
    [x, y, z] = center,
    l = c.at(s - 12),
    r = c.at(s + 12);
  const len = Math.hypot(r[0] - l[0], r[2] - l[2]);
  const nx = (l[2] - r[2]) / len,
    nz = (r[0] - l[0]) / len;
  const limits = [Infinity, Infinity];
  // Bisectors against other pistes. Treat two station spacings around a
  // common node as a junction, where ownership is not unique.
  for (const { p, id } of owners) {
    if (id === c.id) continue;
    const dx = p[0] - x,
      dz = p[2] - z;
    if (Math.abs(dx) > 180 || Math.abs(dz) > 180) continue;
    const d2 = dx * dx + dz * dz;
    if (d2 < 36) continue;
    const dot = dx * nx + dz * nz;
    const index = dot > 0 ? 0 : 1;
    if (dot) limits[index] = Math.min(limits[index], d2 / (2 * Math.abs(dot)));
  }
  const y0 = sample(x, z);
  assert(y0 !== null && Math.abs(y0 - y) <= 1.5, 'unverified centre ' + s);
  const spans = span(triangles, x, z, nx, nz);
  function point(d) {
    const u = x + nx * d,
      v = z + nz * d;
    return [u, sample(u, v), v];
  }
  const edges = limits.map((limit, k) => {
    const sign = k ? -1 : 1;
    let width = Math.min(limit, spans[k]) - 0.001;
    let stop = limit < spans[k] ? 'owner' : 'surface',
      prev = y0;
    for (let i = 1; i <= Math.ceil(width / 0.125); i++) {
      const w = point(sign * Math.min(i * 0.125, width))[1];
      if (w === null || Math.abs(w - prev) > 1.5) {
        width = (i - 1) * 0.125;
        stop = 'surface';
        break;
      }
      prev = w;
    }
    return { width, stop };
  });
  return { s, center, edges, point };
}
const file = 'clients/alpine-resort/slope-optimization.json';
const sidecar = read('slope-optimization.json');
const legacy = sidecar.slopes.filter((r) => r.queue !== 'queue2');
assert.equal(legacy.length, 22);
const generatedAt = new Date().toISOString();
const baseline = sidecar.slopes.filter((r) => r.queue === 'queue2');
assert.equal(new Set(legacy.map((r) => r.centerlineName)).size, 22);
assert.deepEqual(
  legacy.map((r) => r.centerlineName).sort(),
  read('data/slope-curves.json')
    .curves.filter((c) => c.queue !== 'queue2')
    .map((c) => c.name)
    .sort(),
);
// CAD X is stored near 218700 in float32 (one ULP = 0.15625 m in world).
// Audit raw centre samples at a mesh seam with an actual lateral ray hit
// within one ULP. Never move a centreline or bridge a generated section.
function auditSeam(c, s, p) {
  const a = c.at(s - 12),
    b = c.at(s + 12);
  const normal = Math.atan2(b[0] - a[0], a[2] - b[2]);
  // A triangle seam can run along the normal. Probe a narrow fan.
  for (let i = 1; i <= 32; i++)
    for (const angle of [0, 5, -5])
      for (const sign of [-1, 1]) {
        const nx = Math.cos(normal + (angle * Math.PI) / 180),
          nz = Math.sin(normal + (angle * Math.PI) / 180);
        const offset = (sign * i * 0.15625) / 32;
        const x = p[0] + nx * offset,
          z = p[2] + nz * offset;
        const y = sample(x, z);
        if (y === null || Math.abs(y - p[1]) > 1.5) continue;
        const widths = span(triangles, x, z, nx, nz, true);
        if (widths && widths[0] + widths[1] >= 4) return { s, angle, offset, hit: [x, y, z] };
      }
  throw Error('unsupported centreline at ' + s + ' m');
}
function generate(c) {
  const seamProbes = [];
  // Detect sub-station centreline gaps at the full Maya export resolution.
  let distance = 0,
    previous = c.points[0],
    maxError = 0;
  for (const p of c.points) {
    distance += Math.hypot(p[0] - previous[0], p[2] - previous[2]);
    previous = p;
    let value = sample(p[0], p[2]);
    if (value === null) {
      const probe = auditSeam(c, distance, p);
      seamProbes.push(probe);
      value = probe.hit[1];
    }
    maxError = Math.max(maxError, Math.abs(value - p[1]));
    assert(maxError <= 1.5, 'height mismatch at ' + distance + ' m: ' + maxError);
  }
  const n = Math.ceil(c.length / 3);
  const rows = Array.from({ length: n + 1 }, (_, i) => section(c, (i * c.length) / n));
  // Intersect each measured half-section with a 1:1 longitudinal taper.
  // Only retract edges, and resample Y on the actual mesh after retraction.
  for (const row of rows) {
    const widths = [0, 1].map((k) => Math.min(...rows.map((q) => q.edges[k].width + Math.abs(q.s - row.s))));
    row.left = row.point(widths[0]);
    row.right = row.point(-widths[1]);
    row.w = widths[0] + widths[1];
  }
  validate(rows);
  const widths = rows.map((r) => r.w);
  const stageTwoStations = rows.filter(({ center: [x, , z] }) => h(two, x, z) !== null).length;
  const edges = rows.flatMap((row) => [row.left, row.right]);
  const discrepancies = edges.map(([x, y, z]) => Math.abs(existingHeight(first, second, x, z, h) - y));
  assert(Math.max(...discrepancies) < 1e-8, 'runtime height mismatch');
  const diagnostics = {
    maxCenterElevationErrorMeters: maxError,
    rawSamples: c.points.length,
    seamProbes,
    sampledStations: n + 1,
    validStations: n + 1,
    surfaceHitRatio: 1,
    stageTwoStations,
    stageOneStations: n + 1 - stageTwoStations,
    invalidStations: 0,
    internalMissingStations: 0,
    startStation: 0,
    endStation: c.length,
    minimumMeasuredWidthMeters: Math.min(...widths),
    maximumMeasuredWidthMeters: Math.max(...widths),
    meanMeasuredWidthMeters: widths.reduce((a, b) => a + b) / (n + 1),
    widthJumps: 0,
    maxWidthJumpMeters: Math.max(...widths.slice(1).map((w, i) => Math.abs(w - widths[i]))),
    ownershipStops: rows.flatMap((r) => r.edges).filter((e) => e.stop === 'owner').length,
  };
  diagnostics.surfaceStops = 2 * rows.length - diagnostics.ownershipStops;
  return {
    id: 'stage2_' + c.id,
    queue: 'queue2',
    name: c.name,
    centerlineId: c.id,
    centerlineName: c.name,
    centerlineRange: {
      startFraction: 0,
      endFraction: 1,
      startDistanceMeters: 0,
      endDistanceMeters: c.length,
    },
    left: { points: rows.map((r) => r.left) },
    right: { points: rows.map((r) => r.right) },
    optimizerSettings: { allowExistingFillOverlap: true },
    boundaryGeneration: {
      generatedAt,
      method: 'composite-centreline-ownership',
      materialKind: 'slopes',
      stageTwoSource: source,
      stageOneFallback: 'clients/alpine-resort/models/slopes_stage1.fbx',
      diagnostics,
    },
  };
}
const records = [],
  report = ['|ID|Stage 2|Stage 1|Min width m|Max width m|Result|', '|---|---:|---:|---:|---:|---|'];
for (const c of paths.filter((c) => c.queue === 'queue2')) {
  try {
    const record = generate(c),
      d = record.boundaryGeneration.diagnostics;
    records.push(record);
    report.push(
      '|' +
        [
          c.id,
          d.stageTwoStations,
          d.stageOneStations,
          d.minimumMeasuredWidthMeters.toFixed(2),
          d.maximumMeasuredWidthMeters.toFixed(2),
          'pass',
        ].join('|') +
        '|',
    );
  } catch (e) {
    report.push('|' + c.id + '|||||' + e.message + '|');
  }
}
console.log(report.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.join('\n') + '\n');
assert.equal(records.length, 27, 'incomplete Queue 2');
if (process.argv.includes('--check')) {
  assert.equal(baseline.length, records.length);
  for (const r of records) {
    const existing = baseline.find((old) => old.centerlineId === r.centerlineId);
    assert(existing, r.centerlineId);
    r.boundaryGeneration.generatedAt = existing.boundaryGeneration.generatedAt;
    assert.deepEqual(r, existing, 'stale geometry for ' + r.centerlineName);
  }
}
sidecar.slopes = [...legacy, ...records];
assert.equal(new Set(sidecar.slopes.map((r) => r.id)).size, 49);
sidecar.source.stageTwoModel = 'models/stage_2.fbx';
if (process.argv.includes('--write')) {
  writeFileSync(file + '.tmp', JSON.stringify(sidecar));
  renameSync(file + '.tmp', file);
}
