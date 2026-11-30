export const EXISTING_FILL_TOLERANCE_METERS = 0.05;

/**
 * Return the fraction of a sampled earthwork area that still requires work.
 * A Stage 1 point higher than Original Terrain is existing fill and contributes
 * no cut/fill volume. Missing Stage 1 samples remain eligible for calculation.
 */
export function activeEarthworkFraction(stageOneHeights, originalTerrainHeights, tolerance = EXISTING_FILL_TOLERANCE_METERS) {
  const stage = Array.isArray(stageOneHeights) ? stageOneHeights : [];
  const original = Array.isArray(originalTerrainHeights) ? originalTerrainHeights : [];
  const sampleCount = Math.max(stage.length, original.length);
  if (!sampleCount) return 1;

  const safeTolerance = Number.isFinite(Number(tolerance))
    ? Math.max(0, Number(tolerance))
    : EXISTING_FILL_TOLERANCE_METERS;
  let activeSamples = 0;

  for (let index = 0; index < sampleCount; index++) {
    const stageHeight = Number.isFinite(stage[index]) ? stage[index] : null;
    const originalHeight = Number.isFinite(original[index]) ? original[index] : null;
    const isExistingFill = stageHeight !== null &&
      originalHeight !== null &&
      stageHeight > originalHeight + safeTolerance;
    if (!isExistingFill) activeSamples++;
  }

  return activeSamples / sampleCount;
}
