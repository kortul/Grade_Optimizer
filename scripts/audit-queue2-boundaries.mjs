import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';

import { read, surface, restoreCadBridgeWorkingCoordinates } from './queue2-surfaces.mjs';
import { shared } from './queue2-geometry.mjs';
import { sampleStageOneSurfaceHeight as sample } from '../safety-fences.v9.js';
import { existingHeight } from '../optimizer-queue2.v2.js';
import {
  activeEarthworkFraction,
  normalizeStageOneHeightForEarthwork as physical,
  sampleStageOneLookupHeight as height,
} from '../optimizer-existing-fill-mask.v1.js';

const dir = 'clients/alpine-resort/';
const files = [
  'scene.json',
  'slope-optimization.json',
  'data/slope-curves.json',
  'models/slopes_stage1.fbx',
  'models/stage_2.fbx',
]
  .map((f) => dir + f)
  .concat('assets/real-terrain.json', 'assets/real-terrain.fbx');
const sha256 = Object.fromEntries(
  files.map((f) => [f, createHash('sha256').update(readFileSync(f)).digest('hex')]),
);
const one = await surface('slopes_stage1', { native: true }),
  two = await surface('stage_2', { native: true });

// Identify triangles by ordered world coordinates, independent of buffer offsets.
function hits(index, x, z, y) {
  const bucket = (cells, size) => cells?.get(Math.floor(x / size) + ',' + Math.floor(z / size)) || [];
  const candidates = [
    ...bucket(index.cells, index.cellSize),
    ...bucket(index.largeCells, index.largeCellSize),
    ...(index.largeCells ? index.largeGlobal || [] : index.large || []),
  ];
  return candidates
    .filter((t) => sample({ cellSize: 1, cells: { get: () => [t] } }, x, z) === y)
    .map((t) => {
      const a = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / t.den;
      const b = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / t.den;
      const vertices = ['a', 'b', 'c'].map((k) => [t[k + 'x'], t[k + 'y'], t[k + 'z']]);
      return {
        id: createHash('sha256').update(JSON.stringify(vertices)).digest('hex').slice(0, 16),
        vertices,
        weights: [a, b, 1 - a - b],
      };
    });
}

const { mayaExport } = JSON.parse(readFileSync('assets/real-terrain.json'));
const root = new FBXLoader().parse(Uint8Array.from(readFileSync('assets/real-terrain.fbx')).buffer, '');
restoreCadBridgeWorkingCoordinates(root, mayaExport);
root.scale.multiplyScalar(mayaExport.metersPerUnit);
root.updateMatrixWorld(true);
const terrain = await buildTerrainHeightLookup(THREE, root, { cellSize: 12, yieldControl: async () => {} });
const points = [];
for (const r of read('slope-optimization.json').slopes) {
  const own = r.queue === 'queue2';
  if (!own && !shared.includes(r.name)) continue;
  for (const side of ['left', 'right']) {
    for (const [index, [x, stored, z]] of r[side].points.entries()) {
      const first = height(one, x, z, sample),
        second = own ? height(two, x, z, sample) : null;
      const y = own ? existingHeight(one, two, x, z, sample) : physical(first);
      const stage2 = second !== null && y === second;
      const stage = stage2 ? two : one;
      const raw = stage2 ? second : first;
      const kind = sample(stage.byKind.slopes, x, z) === raw ? 'slopes' : 'angled';
      const source = y === null ? 'none' : (stage2 ? '2/' : '1/') + kind;
      const ground = sampleTerrainHeight(terrain, x, z);
      const active = activeEarthworkFraction([physical(first)], [ground]);
      // Legacy sidecar points retain the Stage 1 display lift.
      const reference = own ? stored : physical(stored);
      const delta = y === null ? null : y - reference;
      points.push({
        route: r.name,
        id: r.id,
        own,
        side,
        index,
        x,
        stored,
        reference,
        z,
        y,
        ground,
        active,
        first: physical(first),
        second,
        source,
        delta,
        abs: delta === null ? null : Math.abs(delta),
        mm: delta === null ? null : delta * 1000,
        triangles: y === null ? [] : hits(stage.byKind[kind], x, z, raw),
      });
    }
  }
}

function stats(rows) {
  const e = rows
    .map((p) => p.abs)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const percentile = (q) => e[Math.ceil(e.length * q) - 1] ?? null;
  return {
    n: rows.length,
    missing: rows.length - e.length,
    failed: e.filter((v) => v >= 1e-6).length,
    max: percentile(1),
    mean: e.length ? e.reduce((a, b) => a + b, 0) / e.length : null,
    median: e.length ? (e[(e.length - 1) >> 1] + e[e.length >> 1]) / 2 : null,
    p95: percentile(0.95),
    p99: percentile(0.99),
  };
}
function summary(rows) {
  const group = (key) =>
    Object.fromEntries(Object.entries(Object.groupBy(rows, (p) => p[key])).map(([k, v]) => [k, stats(v)]));
  return { total: stats(rows), routes: group('route'), sources: group('source') };
}
const own = summary(points.filter((p) => p.own)),
  legacy = summary(points.filter((p) => !p.own));
console.log(THREE.REVISION, own.total, legacy.total);
writeFileSync(
  process.argv[2] || 'boundary-audit.json',
  JSON.stringify({
    node: process.version,
    three: THREE.REVISION,
    sha256,
    own,
    legacy,
    points,
  }),
);
