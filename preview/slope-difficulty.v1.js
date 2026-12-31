// Shared piste-difficulty scale. Values are absolute inclination angles in degrees.
export const SLOPE_DIFFICULTY_THRESHOLDS_DEGREES = Object.freeze({
  green: 8.5,
  blue: 14.0,
  red: 21.8
});

export const SLOPE_DIFFICULTY_ROUTE_UPGRADE_LIMIT_PERCENT = 20.0;

const SLOPE_DIFFICULTY_CATEGORIES = Object.freeze(['green','blue','red','black']);

export function classifySlopeDifficulty(angleDegrees){
  const value=Number(angleDegrees);
  if(!Number.isFinite(value))return 'black';
  const angle=Math.abs(value);
  if(angle<=SLOPE_DIFFICULTY_THRESHOLDS_DEGREES.green)return 'green';
  if(angle<=SLOPE_DIFFICULTY_THRESHOLDS_DEGREES.blue)return 'blue';
  if(angle<=SLOPE_DIFFICULTY_THRESHOLDS_DEGREES.red)return 'red';
  return 'black';
}

export function slopePercentToAngleDegrees(slopePercent){
  const value=Number(slopePercent);
  if(!Number.isFinite(value))return Number.NaN;
  return Math.atan(Math.abs(value)/100)*180/Math.PI;
}

export function classifySlopeDifficultyFromGradePercent(slopePercent){
  return classifySlopeDifficulty(slopePercentToAngleDegrees(slopePercent));
}

// Preserve the route-level rule: a route may retain the easier category when
// no more than 20% of its length belongs to harder categories. The mean grade
// is independently classified with the same angle thresholds as local labels.
export function classifySlopeRouteDifficulty(shares, averageDifficulty='green'){
  let distributionDifficulty='black';
  for(let index=0;index<SLOPE_DIFFICULTY_CATEGORIES.length-1;index++){
    const harder=SLOPE_DIFFICULTY_CATEGORIES.slice(index+1);
    const harderShare=harder.reduce(
      (total,category)=>total+Math.max(0,Number(shares?.[category])||0),
      0
    );
    if(harderShare<=SLOPE_DIFFICULTY_ROUTE_UPGRADE_LIMIT_PERCENT+1e-9){
      distributionDifficulty=SLOPE_DIFFICULTY_CATEGORIES[index];
      break;
    }
  }
  const distributionIndex=SLOPE_DIFFICULTY_CATEGORIES.indexOf(distributionDifficulty);
  const averageIndex=Math.max(0,SLOPE_DIFFICULTY_CATEGORIES.indexOf(averageDifficulty));
  return SLOPE_DIFFICULTY_CATEGORIES[Math.max(distributionIndex,averageIndex)];
}
