import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkCurves, shared, span, validate, source } from './queue2-geometry.mjs';
import {
  findSlopeOptimizationCenterlineForQueue as resolve,
  existingHeight,
} from '../optimizer-queue2.v2.js';
import { resampleByHorizontalLength } from '../optimizer-boundary-resampling.v1.js';
const read = (p) => JSON.parse(readFileSync('clients/alpine-resort/' + p));
const curves = read('data/slope-curves.json').curves;
const { slopes } = read('slope-optimization.json');
const added = slopes.filter((r) => r.queue === 'queue2');

test('stable IDs, shared ownership and exact Queue 1 / 2 mappings', () => {
  checkCurves(curves);
  assert.equal(added.length, 27);
  assert.equal(slopes.length, 49);
  assert.equal(new Set(slopes.map((r) => r.id)).size, 49);
  for (const queue of ['queue1', 'queue2']) {
    const eligible = curves.filter((c) => [queue, 'shared'].includes(c.queue));
    const list = slopes.map((r) => [r, resolve(r, curves, queue)]).filter(([, c]) => c);
    assert.equal(list.length, queue === 'queue1' ? 22 : 44);
    assert.deepEqual(list.map(([, c]) => c.id).sort(), eligible.map((c) => c.id).sort());
    assert.equal(new Set(list.map(([r]) => r.centerlineName)).size, list.length);
    for (const [r, c] of list) {
      assert.equal(c.name, r.centerlineName);
      if (queue === 'queue2' && !shared.includes(c.name)) assert.equal(c.id, r.centerlineId);
      if (shared.includes(c.name)) assert(r.boundaryGeneration.stageOneSource);
    }
  }
  for (const name of ['A1', 'A2', 'B1', 'B2', 'C']) {
    const own = added.find((r) => r.centerlineName === name);
    assert(!resolve(own, curves, 'queue1'));
    assert(!resolve({ ...own, centerlineId: 'missing' }, curves, 'queue2'));
    assert(!resolve({ ...own, right: { points: [] } }, curves, 'queue2'));
  }
});

test('all generated rows are oriented, station-aligned and continuous', () => {
  for (const r of added) {
    assert.equal(r.boundaryGeneration.stageTwoSource, source);
    const c = curves.find((c) => c.id === r.centerlineId);
    const n = r.left.points.length;
    const centers = resampleByHorizontalLength(c.points, n);
    const rows = centers.map((center, i) => {
      const left = r.left.points[i],
        right = r.right.points[i];
      return {
        center,
        left,
        right,
        s: (i * r.centerlineRange.endDistanceMeters) / (n - 1),
        w: Math.hypot(left[0] - right[0], left[2] - right[2]),
      };
    });
    validate(rows);
    const d = r.boundaryGeneration.diagnostics;
    assert.equal(d.stageOneStations + d.stageTwoStations, n);
    assert.equal(d.validStations, n);
    assert.equal(r.centerlineRange.startFraction, 0);
    assert.equal(r.centerlineRange.endFraction, 1);
  }
});

const strip = (a, b) =>
  [
    { ax: a, az: -1, bx: b, bz: -1, cx: b, cz: 1 },
    { ax: a, az: -1, bx: b, bz: 1, cx: a, cz: 1 },
  ].map((t) => ({ ...t, minX: a, maxX: b, minZ: -1, maxZ: 1 }));
test('triangle sections stop at sub-probe holes and reject an absent centre', () => {
  assert.deepEqual(span(strip(-8, 12), 0, 0, 1, 0), [12, 8]);
  assert.deepEqual(span([...strip(-8, 4), ...strip(4.01, 12)], 0, 0, 1, 0), [4, 8]);
  assert.throws(() => span(strip(1, 12), 0, 0, 1, 0), /continuous/);
});
test('merged surface, jump, reverse and skipped station', () => {
  const row = (s, w) => ({ s, w, left: [-w / 2, 1, s], right: [w / 2, 1, s], center: [0, 1, s] });
  validate([row(0, 20), row(3, 22)]);
  assert.throws(() => validate([row(0, 20), row(3, 120)]), /width/);
  assert.throws(() => validate([row(0, 20), row(3, 50)]), /jump/);
  assert.throws(() => validate([row(0, 20), row(6, 20)]), /gap/);
  const reverse = row(3, 20);
  [reverse.left, reverse.right] = [reverse.right, reverse.left];
  assert.throws(() => validate([row(0, 20), reverse]), /reversed/);
});
test('physical maximum and coverage at a single XY, including the 10 cm display lift', () => {
  const lookup = (y) => (y === null ? null : { cells: true, y });
  for (const [one, two, expected] of [
    [100.1, 105, 105],
    [105.1, 100, 105],
    [100.1, null, 100],
    [null, 105, 105],
    [null, null, null],
    [100.1, 100.05, 100.05],
    [0.1, 0, 0],
  ]) {
    assert.equal(
      existingHeight(lookup(one), lookup(two), 0, 0, (i) => i.y),
      expected,
    );
  }
  const first = { byKind: { slopes: lookup(100.1), angled: lookup(103.1) } };
  assert.equal(
    existingHeight(first, lookup(102), 0, 0, (i) => i.y),
    103,
  );
});
import { boundaryKey } from '../optimizer-queue2.v2.js';
test('the browser manifest merge preserves both queues for all five name collisions', () => {
  const map = new Map();
  for (const r of [...slopes, ...slopes]) map.set(boundaryKey(r), r);
  assert.equal(map.size, 49);
  for (const [q, n] of [
    ['queue1', 22],
    ['queue2', 44],
  ])
    assert.equal([...map.values()].filter((r) => resolve(r, curves, q)).length, n);
});
import { runInNewContext } from 'node:vm';
test('active loadSlopeList and loadOptimizerData exercise all buttons and return to Queue 1', async () => {
  const html = readFileSync('index.html', 'utf8');
  const app = readFileSync(html.match(/data-module-url="([^"?]+)/)[1], 'utf8');
  const part = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
  const state = { slopeCurvesData: { curves }, slopeOptimizationData: { slopes } };
  const names = [];
  const document = {
    createElement: () => ({
      dataset: {},
      setAttribute() {},
      append() {},
      appendChild() {},
      addEventListener(_, fn) {
        names.push(this.dataset.slope);
        this.click = fn;
      },
    }),
    getElementById: () => ({ appendChild() {} }),
  };
  const api = runInNewContext(
    part('function slopeOptimizationNameKey', 'const loadingEl=') +
      part('async function loadOptimizerData', 'function clearSlopeBoundaryPreview') +
      ';({loadSlopeList,loadOptimizerData})',
    {
      state,
      document,
      findSlopeOptimizationCenterlineForQueue: resolve,
      resampleByHorizontalLength,
      clearSlopeBoundaryPreview() {},
      dbg() {},
    },
  );
  for (const sceneLayer of ['queue1', 'queue2', 'queue1']) {
    state.sceneLayer = sceneLayer;
    names.length = 0;
    await api.loadSlopeList();
    assert.equal(names.length, sceneLayer === 'queue1' ? 22 : 44);
    for (const name of names) {
      await api.loadOptimizerData(name);
      const target = curves.find((c) => c.name === name && [sceneLayer, 'shared'].includes(c.queue));
      const record = slopes.find((r) => resolve(r, curves, sceneLayer) === target);
      assert.equal(state.curves.left, record.left.points);
      assert.equal(state.curves.right, record.right.points);
      assert.equal(state.optimizerQueue, sceneLayer);
      if (target.queue === 'queue2') {
        assert.equal(state.curves.centre_stations.length, record.left.points.length);
        assert.deepEqual([...state.curves.centre[0]], target.points[0]);
      }
    }
  }
});

import {
  activeEarthworkFraction,
  normalizeStageOneHeightForEarthwork,
  resolveExistingFillScanDirection,
} from '../optimizer-existing-fill-mask.v1.js';
test('a Stage 2 crossing neither masks Queue 2 work nor shortens the shared H1 corridor', () => {
  const html = readFileSync('index.html', 'utf8');
  const app = readFileSync(html.match(/data-module-url="([^"?]+)/)[1], 'utf8');
  const start = app.indexOf('  prepare(centre,left,right,');
  const end = app.indexOf('    this.previewLeft=', start);
  assert(start >= 0 && end > start);
  const sampleStageOneSurfaceHeight = (surface, x, z) => surface.y(z);
  const engine = runInNewContext('({' + app.slice(start, end) + 'return n;}})', {
    dbg() {},
    p2: (p) => [p[0], p[2]],
    hyp: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    sampleStageOneSurfaceHeight,
    existingHeight,
    activeEarthworkFraction,
    resolveExistingFillScanDirection,
  });
  engine.stageOneSurface = { cells: true, y: (z) => (z < 220 ? 100.1 : 102.1) };
  engine.stageTwoSurface = { cells: true, y: (z) => (z >= 5 && z < 215 ? 105 : null) };
  engine.originalS = () => 100;
  engine.stageOneHeightAt = (x, z) =>
    normalizeStageOneHeightForEarthwork(sampleStageOneSurfaceHeight(engine.stageOneSurface, x, z));
  const line = (x) => Array.from({ length: 230 }, (_, z) => [x, 100, z]);
  assert.equal(activeEarthworkFraction([engine.stageOneHeightAt(0, 6)], [100]), 1,
    'Stage 2 is not an existing-fill mask for Queue 2 work');
  assert.equal(engine.prepare(line(0), line(-5), line(5)), 220,
    'the H1 corridor still ends at the earlier Stage 1 embankment');
  engine.stageTwoSurface = null;
  assert.equal(engine.prepare(line(0), line(-5), line(5)), 220);
});
