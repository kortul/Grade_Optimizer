import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../app.v258.js',import.meta.url),'utf8');
const start=source.indexOf('  prepare(centre,left,right){');
const end=source.indexOf('\n  makeRays(',start);
assert.notEqual(start,-1,'Engine.prepare must exist');
assert.notEqual(end,-1,'Engine.makeRays must follow prepare');
const prepare=source.slice(start,end);

test('optimizer prepare uses the Engine instance column count for core cells',()=>{
  assert.match(prepare,/for\(let j=0;j<this\.m-1;j\+\+\)\s*\{/,
    'cell-area loop must use this.m, not an undeclared m');
  assert.doesNotMatch(prepare,/j\s*<\s*m\s*-\s*1/,
    'prepare must not reference an unscoped m identifier');
});
