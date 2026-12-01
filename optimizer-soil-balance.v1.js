export const AUTO_MIN_RETAINED_EARTHWORK_FRACTION = 0.7;
export const AUTO_EARTHWORK_PENALTY_SCALE = 0.01;
export const AUTO_FORCED_RAY_PENALTY = 200;

function finiteNonNegative(value) {
  const number=Number(value);
  return Number.isFinite(number)?Math.max(0,number):0;
}

export function getMinimumRetainedEarthwork(referenceTotalEarthwork,
  retainedFraction=AUTO_MIN_RETAINED_EARTHWORK_FRACTION) {
  const reference=finiteNonNegative(referenceTotalEarthwork);
  const fraction=Number(retainedFraction);
  if(reference<=1||!Number.isFinite(fraction))return 0;
  return reference*Math.max(0,Math.min(1,fraction));
}

export function isEarthworkCandidateEligible(totalEarthwork,minimumTotalEarthwork) {
  const total=finiteNonNegative(totalEarthwork);
  const minimum=finiteNonNegative(minimumTotalEarthwork);
  const tolerance=Math.max(0.01,minimum*1e-9);
  return total+tolerance>=minimum;
}

export function evaluateSoilBalanceCandidate(candidate,options={}) {
  const cut=finiteNonNegative(candidate?.cut);
  const fill=finiteNonNegative(candidate?.fill);
  const balance=Number(candidate?.balance);
  const forcedRays=finiteNonNegative(candidate?.forcedRays);
  const maxFillPenalty=finiteNonNegative(candidate?.maxFillPenalty);
  const weight=finiteNonNegative(options.earthworkWeight??0.03);
  const totalEarthwork=cut+fill;
  if(!Number.isFinite(balance))return {totalEarthwork,score:Number.POSITIVE_INFINITY};
  // Balance is the primary objective. Work volume is only a weak tie-breaker:
  // with the default weight, saving 3,333 m³ is worth about 1 m³ of imbalance.
  const score=Math.abs(balance)+weight*AUTO_EARTHWORK_PENALTY_SCALE*totalEarthwork+
    forcedRays*AUTO_FORCED_RAY_PENALTY+maxFillPenalty;
  return {totalEarthwork,score};
}
