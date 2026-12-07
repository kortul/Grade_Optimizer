export const SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS = 0.5;

/**
 * Resamples a dense 3D slope-analysis polyline at a fixed world-space interval.
 * Original route endpoints are preserved and intermediate samples are linearly
 * interpolated along the source polyline.
 */
export function resampleSlopeAnalysisLinePositions(
  positions,
  spacingMeters = SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS
) {
  if (!positions || typeof positions.length !== 'number' || positions.length < 6) {
    return Array.from(positions || []);
  }

  const spacing = Number.isFinite(Number(spacingMeters)) && Number(spacingMeters) > 0
    ? Number(spacingMeters)
    : SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS;
  const validLength = positions.length - (positions.length % 3);
  if (validLength < 6) return Array.from(positions).slice(0, validLength);

  const firstX = Number(positions[0]);
  const firstY = Number(positions[1]);
  const firstZ = Number(positions[2]);
  if (!Number.isFinite(firstX) || !Number.isFinite(firstY) || !Number.isFinite(firstZ)) {
    return [];
  }

  const output = [firstX, firstY, firstZ];
  let distanceSinceSample = 0;

  for (let offset = 3; offset < validLength; offset += 3) {
    const x0 = Number(positions[offset - 3]);
    const y0 = Number(positions[offset - 2]);
    const z0 = Number(positions[offset - 1]);
    const x1 = Number(positions[offset]);
    const y1 = Number(positions[offset + 1]);
    const z1 = Number(positions[offset + 2]);
    if (
      !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(z0) ||
      !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(z1)
    ) {
      continue;
    }

    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const segmentLength = Math.hypot(dx, dy, dz);
    if (segmentLength <= 1e-8) continue;

    let distanceAlongSegment = 0;
    while (distanceSinceSample + (segmentLength - distanceAlongSegment) >= spacing) {
      const needed = spacing - distanceSinceSample;
      distanceAlongSegment += needed;
      const t = Math.min(1, distanceAlongSegment / segmentLength);
      output.push(
        x0 + dx * t,
        y0 + dy * t,
        z0 + dz * t
      );
      distanceSinceSample = 0;
    }
    distanceSinceSample += segmentLength - distanceAlongSegment;
  }

  const lastX = Number(positions[validLength - 3]);
  const lastY = Number(positions[validLength - 2]);
  const lastZ = Number(positions[validLength - 1]);
  if (Number.isFinite(lastX) && Number.isFinite(lastY) && Number.isFinite(lastZ)) {
    const end = output.length - 3;
    const dx = lastX - output[end];
    const dy = lastY - output[end + 1];
    const dz = lastZ - output[end + 2];
    if (Math.hypot(dx, dy, dz) > 1e-5) output.push(lastX, lastY, lastZ);
  }

  return output;
}
