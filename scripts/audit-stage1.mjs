import { Vector3, Triangle, REVISION } from 'three';
import { read, surface } from './queue2-surfaces.mjs';
import { shared } from './queue2-geometry.mjs';
import { sampleStageOneSurfaceHeight as sample } from '../safety-fences.v9.js';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const vec = (a) => new Vector3(...a);
const physical = ([x, y, z]) => [x, y - 0.1, z];
const plan = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
async function load(native, directory) {
  const { root, byKind } = await surface('slopes_stage1', { native, directory });
  const source = new Map();
  root.traverseVisible((m) => {
    if (!m.isMesh) return;
    const g = m.geometry;
    for (let i = 0; i < (g.index?.count ?? g.attributes.position.count); i += 3) {
      const v = [i, i + 1, i + 2].map((j) =>
        new Vector3()
          .fromBufferAttribute(g.attributes.position, g.index ? g.index.getX(j) : j)
          .applyMatrix4(m.matrixWorld)
          .toArray(),
      );
      const key = hash(v);
      if (!source.has(key)) source.set(key, []);
      source.get(key).push({ mesh: m.name, face: i / 3 });
    }
  });
  const faces = [];
  for (const [kind, s] of Object.entries(byKind)) {
    for (const t of new Set([...s.cells.values()].flat().concat(s.large))) {
      const raw = ['a', 'b', 'c'].map((k) => [t[k + 'x'], t[k + 'y'], t[k + 'z']]);
      const id = hash(raw),
        v = raw.map(physical);
      assert(source.get(id)?.length);
      const normal = new Triangle(...v.map(vec)).getNormal(new Vector3()).toArray();
      const face = {
        id,
        ...source.get(id).shift(),
        kind,
        v,
        normal,
        degrees: (Math.acos(Math.abs(normal[1])) * 180) / Math.PI,
      };
      faces.push(face);
      t.face = face;
    }
  }
  function hits(x, z) {
    const result = [];
    for (const s of Object.values(byKind)) {
      const bucket = s.cells.get(Math.floor(x / s.cellSize) + ',' + Math.floor(z / s.cellSize)) || [];
      for (const t of [...bucket, ...s.large]) {
        const y = sample({ cells: { get: () => [t] }, cellSize: 1 }, x, z);
        if (y === null) continue;
        const a = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / t.den;
        const b = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / t.den;
        result.push({
          id: t.face.id,
          kind: t.face.kind,
          mesh: t.face.mesh,
          y: y - 0.1,
          weights: [a, b, 1 - a - b],
        });
      }
    }
    return result.sort((a, b) => b.y - a.y);
  }
  return { faces, hits, root, slopes: byKind.slopes };
}
function nearest(p, faces) {
  let best = { distance: Infinity },
    space = { distance: Infinity };
  for (const { v, id, mesh } of faces) {
    const q = new Triangle(...v.map(vec)).closestPointToPoint(vec(p), new Vector3());
    const d = q.distanceTo(vec(p));
    if (d < space.distance) space = { distance: d, id, mesh, q: q.toArray() };
    v.forEach((a, i) => {
      const b = v[(i + 1) % 3],
        dx = b[0] - a[0],
        dz = b[2] - a[2];
      const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / (dx * dx + dz * dz)));
      const q = vec(a).lerp(vec(b), u).toArray(),
        distance = plan(p, q);
      if (distance < best.distance) best = { distance, id, mesh, q };
    });
  }
  return { plan: best, space };
}
assert.equal(REVISION, '187');
const historical = process.argv[2] + '/';
const old = await load(false, historical),
  base = await load(false),
  live = await load(true);
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  buildPisteCenterlineOwnershipIndex,
  findCenterlineSlopeBoundariesByOwnership,
  buildStageOneSlopeSurfaceLookup,
  findCenterlineSlopeBoundaries,
} from '../safety-fences.v10.js';
const originalCurves = JSON.parse(readFileSync(historical + 'scene.json')).slopeCurves.curves;
const records = JSON.parse(readFileSync(historical + 'slope-optimization.json')).slopes;
const rows = [],
  curves = read('data/slope-curves.json').curves;
for (const r of read('slope-optimization.json').slopes.filter((r) => r.queue !== 'queue2')) {
  const curve = curves.find((c) => c.id === r.centerlineId);
  assert.equal(curve.queue === 'shared', shared.includes(r.name));
  const previous = records.find((c) => c.id === r.id);
  const diag = r.boundaryGeneration.diagnostics;
  const generation = previous ? old : base;
  const author = previous ? originalCurves.find((c) => c.id === r.centerlineId) : curve;
  const ownership = buildPisteCenterlineOwnershipIndex(
    previous ? originalCurves.filter((c) => c.id !== 'c') : curves,
    { cellSize: 20, segmentSpacing: 3 },
  );
  const scan = await findCenterlineSlopeBoundariesByOwnership(author, generation.slopes, ownership, {
    stationSpacing: 3,
    maxHalfWidth: 64,
    crossSectionStep: 0.5,
    maximumCenterOffset: 12,
    minimumPisteWidthMeters: 8,
    maximumPisteWidthMeters: 85,
    tangentWindowMeters: 4.5,
    maximumWidthJumpMeters: 35,
    yieldControl: async () => {},
  });
  const overrides = new Map();

  if (diag.preferredComponentMesh) {
    const mesh = generation.root.getObjectByName(diag.preferredComponentMesh);
    assert(mesh, r.id);
    const lookup = await buildStageOneSlopeSurfaceLookup(THREE, mesh, {
      cellSize: 3,
      yieldControl: async () => {},
    });
    const trace = await findCenterlineSlopeBoundaries(author, lookup.byKind.slopes, {
      stationSpacing: 3,
      maxHalfWidth: 64,
      crossSectionStep: 0.5,
      maximumCenterOffset: 18,
      minimumPisteWidthMeters: 8,
      maximumPisteWidthMeters: 45,
      tangentWindowMeters: 4.5,
      maximumWidthJumpMeters: 1000,
      yieldControl: async () => {},
    });
    for (const [j, station] of trace.diagnostics.validStationIndices.entries())
      overrides.set(station - diag.startStationIndex, {
        left: trace.leftPoints[j],
        right: trace.rightPoints[j],
      });
    assert.equal(overrides.size, diag.componentOverrideStations, r.id);
  }
  for (const side of ['left', 'right']) {
    if (previous) assert.deepEqual(previous[side].points, r[side].points);
    let last;
    for (const [i, raw] of r[side].points.entries()) {
      const station = i + diag.startStationIndex;
      const point = scan.diagnostics.stationSamples[station][side + 'Point'];
      const replay = overrides.get(i)?.[side] ?? (point && [point.x, point.y, point.z]);
      assert(
        replay && vec(replay).distanceTo(vec(raw)) < 1e-7,
        r.id + side + i + ' replay ' + replay + ' vs ' + raw,
      );
      const p = physical(raw),
        [x, y, z] = p;
      const hits = live.hits(x, z),
        baseline = base.hits(x, z),
        original = previous ? old.hits(x, z) : baseline;
      const top = hits[0]?.y ?? null;
      const associated = original.find((h) => h.kind === 'slopes' && h.mesh === diag.preferredComponentMesh);
      const slope = original.find((h) => h.kind === 'slopes');
      const override = overrides.has(i),
        ref = override ? associated : slope;
      assert(ref && Math.abs(ref.y - y) < 1e-8, r.id + side + i);
      const delta = top === null ? null : top - y;
      const center = author.points.reduce((a, b) => (plan(p, a) < plan(p, b) ? a : b));
      const row = {
        route: r.name,
        id: r.id,
        shared: curve.queue === 'shared',
        side,
        i,
        p,
        raw,
        center,
        offset: plan(p, center),
        hits,
        baseline,
        original,
        associated,
        override,
        ref,
        sourceError: ref ? ref.y - y : null,
        slopeError: slope ? slope.y - y : null,
        top,
        delta,
        bin: delta === null ? 6 : [0.001, 0.01, 0.1, 0.5, 1, Infinity].findIndex((t) => Math.abs(delta) < t),
        drift: top === null || !baseline.length ? null : top - baseline[0].y,
        nearestY: hits.toSorted((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0] ?? null,
        gap: hits.length ? null : nearest(p, live.faces),
        step: last ? plan(p, last.p) : null,
        dy: last ? y - last.p[1] : null,
        topStep: last?.top != null && top !== null ? top - last.top : null,
      };
      rows.push(row);
      last = row;
    }
  }
}
writeFileSync(
  process.argv[3] || 'stage1.json',
  JSON.stringify({ rows, faces: live.faces, old: old.faces, base: base.faces }),
);
