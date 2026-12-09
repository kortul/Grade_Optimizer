import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  classifySlopeDifficulty,
  classifySlopeDifficultyFromGradePercent,
  classifySlopeRouteDifficulty,
  SLOPE_DIFFICULTY_THRESHOLDS_DEGREES
} from '../slope-difficulty.v1.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');

test('local angle categories use the requested inclusive degree limits', () => {
  assert.deepEqual(SLOPE_DIFFICULTY_THRESHOLDS_DEGREES, {green:8.5,blue:14,red:21.8});
  assert.equal(classifySlopeDifficulty(8.5), 'green');
  assert.equal(classifySlopeDifficulty(8.500001), 'blue');
  assert.equal(classifySlopeDifficulty(14), 'blue');
  assert.equal(classifySlopeDifficulty(14.000001), 'red');
  assert.equal(classifySlopeDifficulty(21.8), 'red');
  assert.equal(classifySlopeDifficulty(21.800001), 'black');
  assert.equal(classifySlopeDifficulty(-14), 'blue');
  assert.equal(classifySlopeDifficulty(Number.POSITIVE_INFINITY), 'black');
});

test('mean grade percentages are converted to degrees before classification', () => {
  const gradeAtAngle = angle => Math.tan(angle * Math.PI / 180) * 100;
  assert.equal(classifySlopeDifficultyFromGradePercent(gradeAtAngle(8.49)), 'green');
  assert.equal(classifySlopeDifficultyFromGradePercent(gradeAtAngle(8.51)), 'blue');
  assert.equal(classifySlopeDifficultyFromGradePercent(gradeAtAngle(13.99)), 'blue');
  assert.equal(classifySlopeDifficultyFromGradePercent(gradeAtAngle(14.01)), 'red');
  assert.equal(classifySlopeDifficultyFromGradePercent(gradeAtAngle(21.79)), 'red');
  assert.equal(classifySlopeDifficultyFromGradePercent(gradeAtAngle(21.81)), 'black');
});

test('overall piste color preserves the harder-section share rule and mean-grade floor', () => {
  assert.equal(classifySlopeRouteDifficulty({green:80,blue:20,red:0,black:0}, 'green'), 'green');
  assert.equal(classifySlopeRouteDifficulty({green:79.99,blue:20.01,red:0,black:0}, 'green'), 'blue');
  assert.equal(classifySlopeRouteDifficulty({green:70,blue:0,red:30,black:0}, 'green'), 'red');
  assert.equal(classifySlopeRouteDifficulty({green:100,blue:0,red:0,black:0}, 'red'), 'red');
  assert.equal(classifySlopeRouteDifficulty({green:0,blue:0,red:0,black:100}, 'green'), 'black');
});

test('browser slope labels and route centerline use the shared difficulty classifier', () => {
  assert.match(app, /from '\.\/slope-difficulty\.v1\.js'/);
  assert.match(app, /function classifySlopeAnalysisAngle\(angle\)\s*\{\s*return classifySlopeDifficulty\(angle\);\s*\}/);
  assert.match(app, /function classifySlopeAnalysisAverageSlope\(slopePercent\)\s*\{\s*return classifySlopeDifficultyFromGradePercent\(slopePercent\);\s*\}/);
  assert.match(app, /function classifySlopeAnalysisRoute\(shares,averageDifficulty='green'\)\s*\{\s*return classifySlopeRouteDifficulty\(shares,averageDifficulty\);\s*\}/);
  assert.match(app, /const routeColor=new THREE\.Color\(SLOPE_ANALYSIS_PALETTE\[routeDifficulty\]/);
  assert.ok(app.includes("SLOPE_ANALYSIS_CACHE_VERSION = 'curve-analysis-v5'"));
  assert.ok(!app.includes('SLOPE_ANALYSIS_AVERAGE_SLOPE_LIMITS_PERCENT'));
  assert.ok(/^app\.webgpu\.v\d+\.js$/.test(modulePath)&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(moduleMatch[1])&&!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'), 'index.html must activate the native WebGPU app through its cache-busted module bootstrap');
});

console.log('Unified ski-slope difficulty thresholds and route colors passed.');
