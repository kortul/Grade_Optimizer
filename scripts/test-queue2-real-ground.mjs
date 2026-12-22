import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { read, surface, restoreCadBridgeWorkingCoordinates } from './queue2-surfaces.mjs';
import { sampleStageOneSurfaceHeight as sample } from '../safety-fences.v9.js';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';
import { existingHeight, optimizerWorkingGroundHeight } from '../optimizer-queue2.v2.js';
import {
  activeEarthworkFraction,
  normalizeStageOneHeightForEarthwork,
  sampleStageOneLookupHeight,
} from '../optimizer-existing-fill-mask.v1.js';

test('Queue 2 boundaries use both stages, while optimizer ground is Original Terrain and only Stage 1 can mask prior work', async () => {
  const one = await surface('slopes_stage1'),
    two = await surface('stage_2');
  const records = read('slope-optimization.json').slopes.filter((r) => r.queue === 'queue2');
  assert.equal(records.length, 27);
  const boundaryHeight = (x, z) => existingHeight(one, two, x, z, sample);
  const stageOneMaskHeight = (x, z) =>
    normalizeStageOneHeightForEarthwork(sampleStageOneLookupHeight(one, x, z, sample));

  // The committed corridor-edge elevations still come from the measured
  // composite surface. This affects geometry only, not the optimizer ground.
  for (const r of records) {
    for (const [x, y, z] of [...r.left.points, ...r.right.points]) {
      assert(
        sample(one.byKind.slopes, x, z) !== null || sample(two.byKind.slopes, x, z) !== null,
        r.name + ' missing piste boundary source',
      );
      const physical = boundaryHeight(x, z);
      assert(Number.isFinite(physical) && Math.abs(physical - y) < 1e-6, r.name + ' inconsistent boundary height');
    }
    if (['B1', 'B2'].includes(r.name)) {
      const d = r.boundaryGeneration.diagnostics;
      assert.equal(d.stageTwoStations, 0);
      assert.equal(d.stageOneStations, r.name === 'B1' ? 152 : 189);
    }
  }

  const { mayaExport } = JSON.parse(readFileSync('assets/real-terrain.json'));
  const root = new FBXLoader().parse(Uint8Array.from(readFileSync('assets/real-terrain.fbx')).buffer, '');
  restoreCadBridgeWorkingCoordinates(root, mayaExport);
  root.scale.multiplyScalar(mayaExport.metersPerUnit);
  root.updateMatrixWorld(true);
  const terrain = await buildTerrainHeightLookup(THREE, root, { cellSize: 12, yieldControl: async () => {} });
  const e = records.find((r) => r.name === 'E');
  assert.equal(e.boundaryGeneration.diagnostics.stageTwoStations, 70);

  const grid = e.left.points.map((a, i) =>
    Array.from({ length: 9 }, (_, j) => {
      const b = e.right.points[i], t = j / 8;
      const [x, , z] = a.map((v, k) => v + (b[k] - v) * t);
      const originalHeight = sampleTerrainHeight(terrain, x, z);
      const rawStageOneHeight = sampleStageOneLookupHeight(one, x, z, sample);
      const stageOneHeight = normalizeStageOneHeightForEarthwork(rawStageOneHeight);
      const stageTwoHeight = sampleStageOneLookupHeight(two, x, z, sample);
      assert(Number.isFinite(originalHeight));
      assert(Number.isFinite(stageTwoHeight), 'E must be covered by Stage 2 at every core sample');
      const workingGround = optimizerWorkingGroundHeight('queue2', originalHeight, stageOneHeight);
      assert.equal(workingGround, originalHeight,
        'Queue 2 profile and ray ground must remain Original Terrain, regardless of raised Stage 1 / Stage 2');
      return { x, z, originalHeight, stageOneHeight, stageTwoHeight, workingGround };
    }),
  );

  const flat = grid.flat();
  assert.equal(flat.length, 630);
  const stageTwoCovered = flat.filter(p => Number.isFinite(p.stageTwoHeight)).length;
  const stageOneCovered = flat.filter(p => Number.isFinite(p.stageOneHeight)).length;
  assert.equal(stageTwoCovered, 630);
  assert.equal(stageOneCovered, 25);

  let maskedByCompositeStages = 0, maskedByStageOneOnly = 0;
  for (let i = 1; i < grid.length; i++) {
    for (let j = 1; j < 9; j++) {
      const quad = [grid[i - 1][j - 1], grid[i - 1][j], grid[i][j], grid[i][j - 1]];
      const mean = (key) => quad.reduce((v, p) => v + p[key] / 4, 0);
      const x = mean('x'), z = mean('z');
      const probes = [
        ...quad,
        { x, z, originalHeight: sampleTerrainHeight(terrain, x, z),
          stageOneHeight: stageOneMaskHeight(x, z),
          stageTwoHeight: sampleStageOneLookupHeight(two, x, z, sample) },
      ];
      const originalHeights = probes.map(p => p.originalHeight);
      const stageOneHeights = probes.map(p => p.stageOneHeight);
      const compositeHeights = probes.map(p => existingHeight(one, two, p.x, p.z, sample));
      if (activeEarthworkFraction(compositeHeights, originalHeights) === 0) maskedByCompositeStages++;
      if (activeEarthworkFraction(stageOneHeights, originalHeights) === 0) maskedByStageOneOnly++;
    }
  }
  console.log({ stageTwoCovered, stageOneCovered, maskedByCompositeStages, maskedByStageOneOnly });
  assert.equal(maskedByCompositeStages, 552,
    'the fixture must reproduce the old bug: Stage 1 + Stage 2 masked every Queue 2 core cell');
  assert(maskedByStageOneOnly < maskedByCompositeStages,
    'Stage 2 must no longer hide Queue 2 earthwork from the natural-terrain calculation');
});
