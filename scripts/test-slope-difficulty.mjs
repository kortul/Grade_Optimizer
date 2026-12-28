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

// Exercise the active browser calculations without starting the WebGPU scene.
// Remove this extraction when the two pure entry points become importable.
const interval = app.match(/^const SLOPE_ANALYSIS_INTERVAL_METERS = .*?;/m);
const calculations = app.match(/function slopePointAtDistance\([\s\S]*?function reclassifyPrecomputedSlopeCurve\([\s\S]*?^}/m);
assert.ok(interval && calculations, 'locate the active slope analysis functions');
const { analyze, fallback } = new Function(
  'classifySlopeDifficulty', 'classifySlopeDifficultyFromGradePercent', 'classifySlopeRouteDifficulty',
  `"use strict";
   ${interval[0]}
   ${calculations[0]}
   return { analyze: analyzeSlopeCenterline, fallback: reclassifyPrecomputedSlopeCurve };`
)(classifySlopeDifficulty, classifySlopeDifficultyFromGradePercent, classifySlopeRouteDifficulty);

function section(startMeters, endMeters, angleDegrees) {
  return { startMeters, endMeters, angleDegrees };
}

test('combined harder lengths advance each class only beyond the production tolerance', () => {
  for (const [base, next, harder] of [
    ['green', 'blue', {blue: 9, red: 6, black: 5}],
    ['blue', 'red', {red: 11, black: 9}],
    ['red', 'black', {black: 20}]
  ]) {
    for (const delta of [0, 5e-10, 1e-6]) {
      const shares = {...harder, [base]: 80 - delta, black: harder.black + delta};
      assert.equal(classifySlopeRouteDifficulty(shares), delta > 1e-9 ? next : base);
    }
  }
});

test('fallback weights metres at inclusive cutoffs and applies a separate mean grade floor', () => {
  const result = fallback({sections: [
    section(0, 80, 8.5), section(80, 89, 14), section(89, 95, 21.8), section(95, 100, 25)
  ]});
  assert.deepEqual(result.difficultyShares, {green: 80, blue: 9, red: 6, black: 5});
  assert.equal(classifySlopeRouteDifficulty(result.difficultyShares), 'green');
  assert.equal(result.averageDifficulty, 'blue');
  assert.equal(result.routeDifficulty, 'blue');
});

test('a folded plan path uses horizontal arc length and absolute elevation difference', () => {
  const points = [[0, 0, 0], [5, 1, 0], [5, 2, 5]];
  for (const path of [points, points.toReversed()]) {
    const result = analyze({points: path});
    assert.ok(Math.abs(result.averageSlopePercent - 20) < 1e-9);
    assert.equal(result.routeDifficulty, 'blue');
  }
});

test('a 5 m tail counts by skiing distance and reversal shifts the 20 m window', () => {
  const points = [[0, 0, 0], [20, 0, 0], [24, -3, 0]];
  const forward = analyze({points});
  assert.equal(forward.totalLengthMeters, 25);
  assert.equal(forward.difficultyShares.black, 20);
  assert.equal(forward.routeDifficulty, 'blue'); // 15% mean grade exceeds 8.5 degrees.
  points[2] = [20 + Math.sqrt(25 - 2.9 ** 2), -2.9, 0];
  assert.equal(analyze({points}).routeDifficulty, 'green');
  const reversed = analyze({points: points.toReversed()});
  assert.equal(reversed.difficultyShares.blue, 80);
  assert.equal(reversed.routeDifficulty, 'blue');
});

test('legacy partial inputs can produce full shares without proving coverage', () => {
  const invalid = [NaN, 0, 0];
  assert.equal(analyze({points: [invalid, [0, 0, 0]]}), null);
  const bridged = analyze({points: [[0, 0, 0], invalid, [40, 0, 0]]});
  assert.equal(bridged.totalLengthMeters, 40);
  const partial = fallback({totalLengthMeters: 100, sections: [
    section(0, 10, 11), section(10, 100, undefined)
  ]});
  assert.equal(partial.totalLengthMeters, 100);
  assert.equal(partial.difficultyShares.blue, 100);
  assert.equal(fallback({sections: []}).difficultyShares, undefined);
});
