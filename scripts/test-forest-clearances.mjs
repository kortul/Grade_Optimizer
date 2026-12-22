import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildLiftTreeExclusionLookup, isTreePointInLiftClearance, isStageTwoForestAsset } from '../forest-clearance.v1.js';

const root = new URL('../', import.meta.url);
const [index, sceneText, liftsText] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../clients/alpine-resort/scene.json', import.meta.url), 'utf8'),
  readFile(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8')
]);
const activeAppMatch = index.match(/data-module-url=["']\.\/([^?"']+\.js)\?v=\d+["']/i);
assert.ok(activeAppMatch, 'production HTML must declare an active, cache-busted WebGPU module');
const app = await readFile(new URL('../' + activeAppMatch[1], import.meta.url), 'utf8');
const scene = JSON.parse(sceneText);
const lifts = JSON.parse(liftsText);

test('the active WebGPU app uses the Stage 2 and ski-lift forest exclusions', () => {
  assert.match(index, /data-module-url=["']\.\/app\.webgpu\.v\d+\.js\?v=\d+["']/);
  assert.match(app, /from '\.\/forest-clearance\.v1\.js\?v=2'/);

  const stageTwo = scene.assets.find(asset => asset.id === 'stage_2');
  assert.ok(stageTwo, 'the alpine-resort manifest must contain Stage 2');
  assert.equal(stageTwo.category, 'slope');
  assert.equal(stageTwo.phase, 'stage_2');

  assert.match(app, /function getStageTwoForestAssets\(\)/);
  assert.match(app, /asset\?\.root\?\.isObject3D&&isStageTwoForestAsset\(asset\)/);
  assert.match(app, /buildSlopeFootprintLookup\(bounds,stageTwoForestAssets,\{includeHiddenRootAssets:true\}\)/);
  assert.match(app, /if\(includeHiddenRootAssets\)asset\.root\.traverse\(visit\)/);
  assert.match(app, /isTreePointOnSlope\(candidate\.x,candidate\.z,stageTwoForestFootprint\)/);
});


test('Stage 2 is found by stable ID or name even when old browser metadata has stale queue/category fields', () => {
  assert.equal(isStageTwoForestAsset({ id: 'stage_2', meta: { category: 'prop', phase: 'always' } }), true);
  assert.equal(isStageTwoForestAsset({ name: 'STAGE_2', meta: { category: 'slope', phase: 'stage_1' } }), true);
  assert.equal(isStageTwoForestAsset({ meta: { phase: 'stage_2' } }), true);
  assert.equal(isStageTwoForestAsset({ id: 'skicenter', name: 'Ski Center', meta: { phase: 'always' } }), false);
  assert.match(app, /meshBoundsFallback:includeHiddenRootAssets\?meshBounds:\[\]/);
  assert.match(app, /lookup\.meshBoundsFallback\?\.some\(bounds=>/);
  assert.match(app, /stageTwoFootprintFallbackMeshCount/);
});

test('both background and piste-edge placements are filtered against every lift corridor', () => {
  assert.match(app, /isTreePointInLiftClearance\(candidate\.x,candidate\.z,liftTreeExclusionLookup\)/);
  assert.match(app, /const rawEdgeCandidates=buildSlopeEdgeCandidates[\s\S]*?edgeCandidates=rawEdgeCandidates\.filter/);
  assert.match(app, /forestClearanceKey=stageTwoForestKey\+/);
  assert.match(app, /clearanceKey:forestClearanceKey/);
});

test('all published cable routes and station pads create tree-free clearances', () => {
  assert.equal(lifts.routes.length, 4, 'expected all four published lift routes');
  const lookup = buildLiftTreeExclusionLookup(lifts, { minX: -500, minZ: -4000 });
  assert.ok(lookup, 'lift clearances should be built from ski-lifts.json');
  assert.equal(lookup.routeCount, 4);
  assert.ok(lookup.segmentCount > 6000, 'every sampled cable segment should contribute to the clearing');
  assert.equal(lookup.stationCount, 8, 'both station pads on all four routes should be excluded');
  assert.ok(lookup.supportCount > 0, 'support bases should also be protected from tree placement');
  assert.ok(lookup.corridorClearanceMeters >= 12);
  assert.equal(lookup.stationClearanceMeters, 28);

  for (const route of lifts.routes) {
    const points = route.cable.pointsMeters;
    assert.ok(isTreePointInLiftClearance(points[0][0], points[0][2], lookup),
      route.name + ' cable start must be clear of trees');
    const station = route.stations.lower.worldMatrixMeters;
    assert.ok(isTreePointInLiftClearance(station[12], station[14], lookup),
      route.name + ' lower station must be clear of trees');
  }
  assert.equal(isTreePointInLiftClearance(-5000, 5000, lookup), false);
});

test('lift clearances remain active when individual lift routes are hidden', () => {
  const hidden = structuredClone(lifts);
  hidden.routes.forEach(route => { route.visible = false; });
  const lookup = buildLiftTreeExclusionLookup(hidden, { minX: -500, minZ: -4000 });
  assert.equal(lookup.routeCount, lifts.routes.length);
  for (const route of hidden.routes) {
    const point = route.cable.pointsMeters[Math.floor(route.cable.pointsMeters.length / 2)];
    assert.ok(isTreePointInLiftClearance(point[0], point[2], lookup));
  }
});

console.log('Forest clearances: hidden Stage 2 mesh bounds fallback, all lift cable corridors, stations and supports are covered.');
