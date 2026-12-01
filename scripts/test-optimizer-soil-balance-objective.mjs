import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_MIN_RETAINED_EARTHWORK_FRACTION,
  AUTO_EARTHWORK_PENALTY_SCALE,
  evaluateSoilBalanceCandidate,
  getMinimumRetainedEarthwork,
  isEarthworkCandidateEligible
} from '../optimizer-soil-balance.v1.js';

test('auto-pick retains at least 70% of the manual earthwork volume',()=>{
  const manualTotal=14941+13449;
  const floor=getMinimumRetainedEarthwork(manualTotal);
  assert.equal(AUTO_MIN_RETAINED_EARTHWORK_FRACTION,0.7);
  assert.equal(floor,manualTotal*0.7);
  assert.equal(isEarthworkCandidateEligible(0,floor),false);
  assert.equal(isEarthworkCandidateEligible(10000,floor),false);
  assert.equal(isEarthworkCandidateEligible(floor,floor),true);
  assert.equal(isEarthworkCandidateEligible(manualTotal,floor),true);
});

test('a genuinely zero-work manual baseline is not artificially forced to excavate',()=>{
  assert.equal(getMinimumRetainedEarthwork(0),0);
  assert.equal(getMinimumRetainedEarthwork(0.5),0);
  assert.equal(isEarthworkCandidateEligible(0,0),true);
});

test('soil balance is primary and earthwork minimization is only a weak tie-breaker',()=>{
  const balanced=evaluateSoilBalanceCandidate({
    cut:14941,fill:13449,balance:0,forcedRays:0
  },{earthworkWeight:0.03});
  const oneCubicMetreWorse=evaluateSoilBalanceCandidate({
    cut:13941,fill:12449,balance:1,forcedRays:0
  },{earthworkWeight:0.03});
  assert.ok(balanced.score<oneCubicMetreWorse.score,
    'a 1 m³ balance improvement must outweigh saving 2,000 m³ of earthworks');
  assert.equal(AUTO_EARTHWORK_PENALTY_SCALE,0.01);
});

test('forced rays and maximum-fill limit penalties remain active',()=>{
  const ordinary=evaluateSoilBalanceCandidate({
    cut:1000,fill:900,balance:0,forcedRays:0,maxFillPenalty:0
  });
  const forced=evaluateSoilBalanceCandidate({
    cut:1000,fill:900,balance:0,forcedRays:1,maxFillPenalty:0
  });
  const overLimit=evaluateSoilBalanceCandidate({
    cut:1000,fill:900,balance:0,forcedRays:0,maxFillPenalty:500
  });
  assert.equal(forced.score-ordinary.score,200);
  assert.equal(overLimit.score-ordinary.score,500);
});

test('invalid balance cannot win the search',()=>{
  const result=evaluateSoilBalanceCandidate({cut:0,fill:0,balance:NaN});
  assert.equal(result.score,Number.POSITIVE_INFINITY);
});
