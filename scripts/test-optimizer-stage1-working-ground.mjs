import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeStageOneHeightForEarthwork,
  resolveOptimizerGroundHeight
} from '../optimizer-existing-fill-mask.v1.js';

const app=readFileSync(new URL('../app.v261.js',import.meta.url),'utf8');

test('optimizer working ground follows the normalized Stage 1 surface above existing terrain',()=>{
  const original=100;
  const displayedStageOne=108.10;
  const normalized=normalizeStageOneHeightForEarthwork(displayedStageOne);
  assert.equal(normalized,108);
  assert.equal(resolveOptimizerGroundHeight(original,normalized),108);
});

test('missing or non-raised Stage 1 samples leave Original Terrain unchanged',()=>{
  assert.equal(resolveOptimizerGroundHeight(100,null),100);
  assert.equal(resolveOptimizerGroundHeight(100,98),100);
  assert.equal(resolveOptimizerGroundHeight(100,100.04),100);
});

test('Engine keeps separate Original Terrain and composite working-ground samplers',()=>{
  assert.match(app,/this\.originalS=\(x,z\)=>/);
  assert.match(app,/this\.S=\(x,z\)=>/);
  assert.match(app,/v=resolveOptimizerGroundHeight\(original,stageOne\)/);
  assert.match(app,/this\.stageOneHeightAt\(x,z\)/);
});

test('the centreline, corridor grid and outer rays all use the composite working surface',()=>{
  assert.match(app,/const v=this\.S\(this\.C\[i\]\[0\],this\.C\[i\]\[1\]\)/);
  assert.match(app,/let z=this\.S\(q\[0\],q\[1\]\)/);
  assert.match(app,/const h=this\.S\(x,z\)/);
});

test('earthwork eligibility still compares Stage 1 against Original Terrain, not the composite surface',()=>{
  assert.match(app,/points\.map\(point=>this\.originalS\(point\.x,point\.z\)\)/);
  assert.match(app,/points\.map\(point=>this\.stageOneHeightAt\(point\.x,point\.z\)\)/);
  assert.match(app,/Для проверки существующей насыпи кубатура по-прежнему сравнивается с Original Terrain/);
});
