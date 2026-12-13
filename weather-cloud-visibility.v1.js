export const CLOUD_SPRITE_MIN_COVERAGE = 0.015;

// AI atlas sprites supply light / medium clouds. Blend them out as the dense
// volumetric cloud slab takes over, avoiding a sudden change at the threshold.
export function calculateCloudSpriteCount(coverage, volumetricActive = false, spriteCount = 48) {
  const value=Number(coverage),count=Number(spriteCount);
  if(!Number.isFinite(value)||!Number.isFinite(count)||count<=0||
     value<=CLOUD_SPRITE_MIN_COVERAGE)return 0;
  const normalized=Math.max(0,Math.min(1,value/0.52));
  const density=Math.pow(normalized,0.78);
  const handoffT=Math.max(0,Math.min(1,(value-0.40)/(0.66-0.40)));
  const handoffSmooth=handoffT*handoffT*(3-2*handoffT);
  const spriteBlend=volumetricActive?1-handoffSmooth:1;
  return Math.max(0,Math.min(Math.round(count),Math.round(count*density*spriteBlend)));
}
