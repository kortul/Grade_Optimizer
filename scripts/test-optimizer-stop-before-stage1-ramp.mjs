import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findFirstExistingFillStation } from '../optimizer-existing-fill-mask.v1.js';

const app=readFileSync(new URL('../app.v271.js',import.meta.url),'utf8');

test('finds the first station of a sustained Stage 1 fill transition',()=>{
  assert.equal(findFirstExistingFillStation([0,0,0.2,0.4,0.8,1]),2);
});

test('treats one of five filled probes as 20 percent despite floating-point rounding',()=>{
  assert.equal(findFirstExistingFillStation([0.19999999999999996,0.2]),0);
});

test('ignores a single isolated filled cross-section before the real embankment',()=>{
  assert.equal(findFirstExistingFillStation([0,0.4,0,0.2,0.6,0.8]),3);
});

test('returns null when the optimizer corridor never reaches existing Stage 1 fill',()=>{
  assert.equal(findFirstExistingFillStation([0,0,0,0.1,0]),null);
});

test('uses five probes across every station and trims all three corridor curves before the first filled station',()=>{
  assert.match(app,/const crossFractions=\[0,0\.25,0\.5,0\.75,1\]/);
  assert.match(app,/const firstFillStation=findFirstExistingFillStation\(raisedFractions\)/);
  assert.match(app,/centre=centre\.slice\(0,firstFillStation\)/);
  assert.match(app,/left=left\.slice\(0,firstFillStation\)/);
  assert.match(app,/right=right\.slice\(0,firstFillStation\)/);
  assert.match(app,/ГРАНИЦА СУЩЕСТВУЮЩЕЙ НАСЫПИ/);
});

test('the first filled station itself is excluded and the retained corridor ends before the ramp',()=>{
  assert.match(app,/n=centre\.length/);
  assert.match(app,/примерно '\+distanceToFillStart\.toFixed\(1\)\+' м от начала/);
});

test('outer-slope rays are clamped to the last retained cross-section terminal plane',()=>{
  assert.match(app,/const terminalTangent=unit\(/);
  assert.match(app,/ray\.endCapDistance=Math\.max\(0,remaining\/forwardComponent\)/);
  assert.match(app,/rayMaxSteps=Number\.isFinite\(ray\.endCapDistance\)/);
  assert.match(app,/dcl=Math\.min\(dcl,ray\.endCapDistance\)/);
  assert.match(app,/ray\.endCapClamped\?0:1/);
});

test('the normal minimum skirt depth cannot override the no-crossing terminal cap',()=>{
  assert.match(app,/const allowedMinimum=ray\.endCapClamped\?Math\.min\(dmin,ray\.dclamp\):dmin/);
  assert.match(app,/d\[r\]=Math\.min\(allowedMinimum,ray\.dclamp\)/);
});

test('boundary preview uses the same trimmed stations as the calculation',()=>{
  assert.match(app,/this\.previewLeft=left\.map\(point=>point\.slice\(\)\)/);
  assert.match(app,/this\.previewRight=right\.map\(point=>point\.slice\(\)\)/);
  assert.match(app,/this\.previewStopStation=previewStopStation/);
  assert.match(app,/eng\.prepare\(C,L,R\);\s*renderSlopeBoundaryPreview\(state\.slope,eng\.previewLeft,eng\.previewRight\);/);
  const loadStart=app.indexOf('async function loadOptimizerData');
  const loadEnd=app.indexOf('function clearSlopeBoundaryPreview',loadStart);
  assert.ok(loadStart>=0&&loadEnd>loadStart);
  assert.doesNotMatch(app.slice(loadStart,loadEnd),/renderSlopeBoundaryPreview\(/);
});
