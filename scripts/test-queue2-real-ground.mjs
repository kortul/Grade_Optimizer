import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { read, surface, restoreCadBridgeWorkingCoordinates } from './queue2-surfaces.mjs';
import { sampleStageOneSurfaceHeight as sample } from '../safety-fences.v9.js';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';
import { existingHeight } from '../optimizer-queue2.v2.js';
import { activeEarthworkFraction } from '../optimizer-existing-fill-mask.v1.js';
import { integrateEarthworkQuad } from '../optimizer-earthwork-volumes.v2.js';

test('physical elevations of both edges match runtime on all 27 routes and E masks real raised ground', async () => {
  const one = await surface('slopes_stage1'),
    two = await surface('stage_2');
  const records = read('slope-optimization.json').slopes.filter((r) => r.queue === 'queue2');
  assert.equal(records.length, 27);
  const height = (x, z) => existingHeight(one, two, x, z, sample);
  for (const r of records) {
    for (const [x, y, z] of [...r.left.points, ...r.right.points]) {
      assert(
        sample(one.byKind.slopes, x, z) !== null || sample(two.byKind.slopes, x, z) !== null,
        r.name + ' missing piste',
      );
      const physical = height(x, z);
      assert(Number.isFinite(physical) && Math.abs(physical - y) < 1e-6, r.name + ' inconsistent height');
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
      const b = e.right.points[i],
        t = j / 8;
      const [x, designHeight, z] = a.map((v, k) => v + (b[k] - v) * t);
      const originalHeight = sampleTerrainHeight(terrain, x, z);
      assert(Number.isFinite(originalHeight));
      assert(
        Number.isFinite(sample(two.byKind.slopes, x, z)) || Number.isFinite(sample(one.byKind.slopes, x, z)),
      );
      assert(Number.isFinite(existingHeight(null, two, x, z, sample)));
      return { x, z, originalHeight, stageOneHeight: height(x, z), designHeight };
    }),
  );
  const offsets = grid.flat().map((p) => p.stageOneHeight - p.originalHeight);
  assert.equal(offsets.length, 630);
  let masked = 0,
    unmaskedFill = 0;
  for (let i = 1; i < grid.length; i++)
    for (let j = 1; j < 9; j++) {
      const quad = [grid[i - 1][j - 1], grid[i - 1][j], grid[i][j], grid[i][j - 1]];
      const mean = (k) => quad.reduce((v, p) => v + p[k] / 4, 0);
      const x = mean('x'),
        z = mean('z');
      const probes = [
        ...quad,
        { stageOneHeight: height(x, z), originalHeight: sampleTerrainHeight(terrain, x, z) },
      ];
      if (
        activeEarthworkFraction(
          probes.map((p) => p.stageOneHeight),
          probes.map((p) => p.originalHeight),
        ) === 0
      )
        masked++;
      assert.deepEqual(integrateEarthworkQuad(quad), { cut: 0, fill: 0 });
      // Control: the same FBX design samples have positive volume without a mask.
      unmaskedFill += integrateEarthworkQuad(quad.map((p) => ({ ...p, stageOneHeight: null }))).fill;
    }
  console.log({ masked, min: Math.min(...offsets), max: Math.max(...offsets), unmaskedFill });
  assert.equal(masked, 552);
  assert(unmaskedFill > 0);
});
