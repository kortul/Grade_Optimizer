export const EXISTING_FILL_TOLERANCE_METERS = 0.05;

// Stage 1 is intentionally lifted by 10 cm in the web scene to prevent
// z-fighting. This is a presentation-only offset and must be removed before
// comparing Stage 1 with Original Terrain for earthwork accounting.
export const STAGE_ONE_WEB_RENDER_LIFT_METERS = 0.10;

export function normalizeStageOneHeightForEarthwork(
  stageOneWorldHeight,
  renderLiftMeters = STAGE_ONE_WEB_RENDER_LIFT_METERS
) {
  if (!Number.isFinite(stageOneWorldHeight)) return null;
  const safeLift = Number.isFinite(Number(renderLiftMeters))
    ? Number(renderLiftMeters)
    : STAGE_ONE_WEB_RENDER_LIFT_METERS;
  return stageOneWorldHeight - safeLift;
}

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


/**
 * Resolve the surface the optimizer should treat as the current ground.
 * Where Stage 1 is materially above Original Terrain, the Stage 1 surface is
 * the real ground for profile design and outer-slope ray sampling. The caller
 * must pass Stage 1 height after removing the web-only render lift.
 */
export function resolveOptimizerGroundHeight(
  originalTerrainHeight,
  normalizedStageOneHeight,
  tolerance = EXISTING_FILL_TOLERANCE_METERS
) {
  if (!Number.isFinite(originalTerrainHeight)) return null;
  const safeTolerance = Number.isFinite(Number(tolerance))
    ? Math.max(0, Number(tolerance))
    : EXISTING_FILL_TOLERANCE_METERS;
  if (Number.isFinite(normalizedStageOneHeight) &&
      normalizedStageOneHeight > originalTerrainHeight + safeTolerance) {
    return normalizedStageOneHeight;
  }
  return originalTerrainHeight;
}


/**
 * Find the first persistent station where existing Stage 1 fill occupies a
 * meaningful part of the optimizer cross-section. Fractions are measured
 * across left / quarter / centre / quarter / right probes. Requiring two
 * consecutive stations rejects isolated triangle-edge and sampling noise.
 */
export function findFirstExistingFillStation(
  raisedFractions,
  { minimumRaisedFraction = 0.2, consecutiveStations = 2 } = {}
) {
  const values = Array.isArray(raisedFractions) ? raisedFractions : [];
  const minimum = Number.isFinite(Number(minimumRaisedFraction))
    ? Math.max(0, Math.min(1, Number(minimumRaisedFraction)))
    : 0.2;
  const runLength = Math.max(1, Math.floor(Number(consecutiveStations) || 2));
  let runStart = -1;
  let run = 0;
  for (let index = 0; index < values.length; index++) {
    const raised = Number.isFinite(values[index]) && values[index] + 1e-9 >= minimum;
    if (!raised) {
      runStart = -1;
      run = 0;
      continue;
    }
    if (run === 0) runStart = index;
    run++;
    if (run >= runLength) return runStart;
  }
  return null;
}


/**
 * Compare both possible scan directions and select the one with the longest
 * uninterrupted unbuilt corridor before existing Stage 1 fill. A null fill
 * station means the complete sampled route remains available.
 */
export function resolveExistingFillScanDirection(raisedFractions, options = {}) {
  const values = Array.isArray(raisedFractions) ? raisedFractions : [];
  if (!values.length) {
    return {
      reverse: false,
      firstFillStation: null,
      forwardFirstFillStation: null,
      reverseFirstFillStation: null,
      forwardClearStations: 0,
      reverseClearStations: 0
    };
  }
  const forwardFirstFillStation = findFirstExistingFillStation(values, options);
  const reverseFirstFillStation = findFirstExistingFillStation(values.slice().reverse(), options);
  const forwardClearStations = forwardFirstFillStation === null
    ? values.length
    : forwardFirstFillStation;
  const reverseClearStations = reverseFirstFillStation === null
    ? values.length
    : reverseFirstFillStation;
  const reverse = reverseClearStations > forwardClearStations;
  return {
    reverse,
    firstFillStation: reverse ? reverseFirstFillStation : forwardFirstFillStation,
    forwardFirstFillStation,
    reverseFirstFillStation,
    forwardClearStations,
    reverseClearStations
  };
}


/**
 * Sample the complete result returned by buildStageOneSlopeSurfaceLookup().
 * That builder returns { byKind: { slopes, angled }, stats }, while the low-level
 * triangle sampler expects one individual spatial index ({ cells, large }).
 * Sample both semantic surfaces and use the highest world-space height.
 * A bare low-level index is also accepted for backwards compatibility.
 */
export function sampleStageOneLookupHeight(
  lookup,
  x,
  z,
  sampleSurfaceHeight
) {
  if (!lookup || typeof sampleSurfaceHeight !== 'function') return null;
  const surfaces = lookup.byKind
    ? [lookup.byKind.slopes, lookup.byKind.angled]
    : [lookup];
  let highest = null;
  for (const surface of surfaces) {
    if (!surface?.cells) continue;
    const height = sampleSurfaceHeight(surface, x, z);
    if (Number.isFinite(height) && (highest === null || height > highest)) {
      highest = height;
    }
  }
  return highest;
}
