import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../app.v258.js',import.meta.url),'utf8');

assert.match(source,/function optimizerHasRenderedGeometry\(\)/,
  'optimizer must distinguish loaded boundary data from an actually rendered result mesh');
assert.match(source,/const vertexCount=object\.geometry\.attributes\.position\.count\|\|0/,
  'optimizer geometry readiness must require actual mesh vertices');
assert.match(source,/const indexCount=object\.geometry\.index\?\.count\?\?vertexCount/,
  'optimizer geometry readiness must require actual indexed triangles');
assert.match(source,/if\(state\.curves&&optimizerHasRenderedGeometry\(\)\)return/,
  'optimizer must only skip rebuilding when real result geometry already exists');
assert.match(source,/if\(!state\.curves\)await loadOptimizerData\(state\.slope\)/,
  'optimizer must load boundaries when they are not yet available');
assert.match(source,/rebuild\(\);\s*if\(!optimizerHasRenderedGeometry\(\)\)/,
  'optimizer must verify that a rebuild actually emitted geometry');
assert.match(source,/Проектная геометрия: '\+geo\.getAttribute\('position'\)\.count\+' вершин, '\+idx\.length\/3\+' треугольников\./,
  'optimizer debug output must report generated vertices and triangle count');
console.log('Optimizer missing-geometry recovery checks passed.');
