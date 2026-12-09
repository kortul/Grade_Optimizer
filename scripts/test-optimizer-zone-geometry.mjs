import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitTriangleByScalarBands } from '../optimizer-zone-geometry.v1.js';

const triangle = [[0, 0, 0], [2, 0, 0], [0, 2, 0]];
const polygonArea = points => {
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twiceArea += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(twiceArea) * 0.5;
};

test('splits a triangle into cut, neutral and fill polygons at interpolated boundaries', () => {
  const regions = splitTriangleByScalarBands(triangle, [-1, 1, 1]);
  assert.deepEqual(regions.map(region => region.zone), ['cut', 'neutral', 'fill']);
  for (const region of regions) {
    assert.equal(region.points.length, region.values.length);
    assert.ok(region.points.every(point => point.length === 3));
  }
  assert.ok(regions[0].values.some(value => Math.abs(value + 0.02) < 1e-10),
    'cut boundary vertices must be interpolated exactly at -2 cm');
  assert.ok(regions[2].values.some(value => Math.abs(value - 0.02) < 1e-10),
    'fill boundary vertices must be interpolated exactly at +2 cm');
});

test('polygon regions conserve the complete source triangle area without gaps', () => {
  const regions = splitTriangleByScalarBands(triangle, [-1, 1, 1]);
  const splitArea = regions.reduce((sum, region) => sum + polygonArea(region.points), 0);
  assert.ok(Math.abs(splitArea - polygonArea(triangle)) < 1e-9,
    'the cut / neutral / fill polygons must cover the original triangle exactly');
});

test('uniform values produce one complete polygon in the correct zone', () => {
  assert.deepEqual(splitTriangleByScalarBands(triangle, [-1, -0.5, -0.2]).map(r => r.zone), ['cut']);
  assert.deepEqual(splitTriangleByScalarBands(triangle, [0, 0, 0]).map(r => r.zone), ['neutral']);
  assert.deepEqual(splitTriangleByScalarBands(triangle, [0.2, 0.5, 1]).map(r => r.zone), ['fill']);
});

test('crossing edges are straight interpolated segments at the requested thresholds', () => {
  const regions = splitTriangleByScalarBands(triangle, [-1, 1, 1], [-0.1, 0.1]);
  const cut = regions.find(region => region.zone === 'cut');
  const neutral = regions.find(region => region.zone === 'neutral');
  const fill = regions.find(region => region.zone === 'fill');
  assert.ok(cut.values.every(value => value <= -0.1 + 1e-10));
  assert.ok(neutral.values.every(value => value >= -0.1 - 1e-10 && value <= 0.1 + 1e-10));
  assert.ok(fill.values.every(value => value >= 0.1 - 1e-10));
  const cutBoundary = cut.points.filter((point, i) => Math.abs(cut.values[i] + 0.1) < 1e-10)
    .map(point => point.slice(0, 2))
    .sort((a, b) => a[0] - b[0]);
  assert.equal(cutBoundary.length, 2);
  assert.ok(Math.abs(cutBoundary[0][0]) < 1e-10 && Math.abs(cutBoundary[0][1] - 0.9) < 1e-10);
  assert.ok(Math.abs(cutBoundary[1][0] - 0.9) < 1e-10 && Math.abs(cutBoundary[1][1]) < 1e-10);
});

test('invalid input is rejected without emitting malformed geometry', () => {
  assert.deepEqual(splitTriangleByScalarBands([], []), []);
  assert.deepEqual(splitTriangleByScalarBands(triangle, [0, NaN, 1]), []);
  assert.deepEqual(splitTriangleByScalarBands(triangle, [0, 1, 2], [1, 1]), []);
});

test('active optimizer renders core and outer-skirt colors from interpolated triangle regions', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const moduleMatch=html.match(/<script\\s+type=["']module["']\\s+id=["']gradeOptimizerAppModuleBootstrap["']\\s+data-module-url=["']([^"']+)["']/i);
  assert.ok(moduleMatch,'index must declare the active WebGPU app module');
  const modulePath=moduleMatch[1].replace(/^\\.\\//,'').split('?')[0];
  const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
  assert.match(app, /splitTriangleByScalarBands/);
  assert.match(app, /neutral:\[1\.0,0\.86,0\.0\]/, 'neutral geometry must render in bright yellow');
  assert.match(app, /function addClassifiedTri\(a,b,c,da,db,dc\)/);
  assert.match(app, /addClassifiedQuad\(a,b,c,e,da,db,dc,de\)/);
  assert.match(app, /a\[1\]-za/);
  assert.match(app, /b\[1\]-zb/);
  assert.match(app, /c\[1\]-zc2/);
  assert.match(app, /e\[1\]-ze2/);
  assert.doesNotMatch(app, /const zoneOf=dz=>/);
});
