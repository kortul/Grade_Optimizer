/**
 * Low-cost terrain occlusion for CSS2D slope-angle labels.
 *
 * CSS2DRenderer overlays DOM labels after the 3D scene, so its elements do not
 * participate in the renderer's depth test. This helper samples an existing
 * height-field index along the camera-to-label segment instead of raycasting
 * the complete scene for every label.
 */
export function isSlopeLabelTerrainOccluded(camera, label, sampleHeightAt, options = {}) {
  if (!camera || !label || typeof sampleHeightAt !== 'function') return false;

  const cameraX = Number(camera.x);
  const cameraY = Number(camera.y);
  const cameraZ = Number(camera.z);
  const labelX = Number(label.x);
  const labelY = Number(label.y);
  const labelZ = Number(label.z);
  if (![cameraX, cameraY, cameraZ, labelX, labelY, labelZ].every(Number.isFinite)) {
    return false;
  }

  const dx = labelX - cameraX;
  const dy = labelY - cameraY;
  const dz = labelZ - cameraZ;
  const horizontalDistance = Math.hypot(dx, dz);

  const minHorizontalDistance = Math.max(
    0,
    Number(options.minHorizontalDistanceMeters) || 12
  );
  if (horizontalDistance <= minHorizontalDistance) return false;

  const requestedSampleSpacing = Math.max(
    2,
    Number(options.sampleSpacingMeters) || 12
  );
  // Keep nearby labels precise while avoiding dense 4m sampling across the
  // entire resort. At close range this targets roughly eight samples; farther
  // away it uses the coarser configured spacing.
  const sampleSpacing = Math.max(
    2,
    Math.min(requestedSampleSpacing, horizontalDistance / 8)
  );
  const maxSamples = Math.max(1, Math.floor(Number(options.maxSamples) || 96));
  const startInset = Math.min(
    Math.max(0, Number(options.startInsetMeters) || 6),
    horizontalDistance * 0.25
  );
  const endInset = Math.min(
    Math.max(0, Number(options.endInsetMeters) || 5),
    horizontalDistance * 0.25
  );
  const usableDistance = horizontalDistance - startInset - endInset;
  if (usableDistance <= 0) return false;

  const sampleCount = Math.max(
    1,
    Math.min(maxSamples, Math.ceil(usableDistance / sampleSpacing))
  );
  const clearance = Number.isFinite(Number(options.clearanceMeters))
    ? Math.max(0, Number(options.clearanceMeters))
    : 0.65;

  for (let index = 0; index < sampleCount; index++) {
    // Midpoint sampling avoids probing the camera itself or the label's own
    // small lift above the piste surface.
    const along = startInset + ((index + 0.5) / sampleCount) * usableDistance;
    const t = along / horizontalDistance;
    const x = cameraX + dx * t;
    const z = cameraZ + dz * t;
    const rayY = cameraY + dy * t;
    const terrainY = sampleHeightAt(x, z);

    if (Number.isFinite(terrainY) && terrainY > rayY + clearance) {
      return true;
    }
  }

  return false;
}
