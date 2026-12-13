export const CLOUD_SPRITE_MIN_COVERAGE = 0.015;

// Keep the original atlas layer as a subtle companion to the volumetric field.
// Its population scales linearly with weather coverage (18% = 9 of 48 sprites).
export function calculateCloudSpriteCount(coverage, _volumetricActive = false, spriteCount = 48) {
  const value=Number(coverage),count=Number(spriteCount);
  if(!Number.isFinite(value)||!Number.isFinite(count)||count<=0||
     value<=CLOUD_SPRITE_MIN_COVERAGE)return 0;
  return Math.max(0,Math.min(Math.round(count),Math.round(count*Math.min(1,value))));
}
