// Spatial exclusion masks for the automatically generated forest.
// Coordinates are world-space metres on the X/Z plane.
export const DEFAULT_LIFT_TREE_CLEARANCE_METERS = 12;
export const LIFT_STATION_TREE_CLEARANCE_METERS = 28;

function finitePoint(point) {
  return Array.isArray(point) && point.length >= 3 &&
    Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[2]));
}

function matrixPosition(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 16) return null;
  const x = Number(matrix[12]), z = Number(matrix[14]);
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Build a spatial hash of capsule clearances around every cable route,
 * its station pads, and its support bases. Route visibility is intentionally
 * ignored: hidden lift lines remain permanently tree-free.
 */
export function buildLiftTreeExclusionLookup(manifest, bounds) {
  const routes = Array.isArray(manifest?.routes) ? manifest.routes : [];
  const originX = Number(bounds?.minX ?? bounds?.min?.x);
  const originZ = Number(bounds?.minZ ?? bounds?.min?.z);
  if (!routes.length || !Number.isFinite(originX) || !Number.isFinite(originZ)) return null;

  const cellSize = 32;
  const cells = new Map();
  const large = [];
  let routeCount = 0, segmentCount = 0, stationCount = 0, supportCount = 0;
  let maxCorridorClearanceMeters = 0;
  let signatureHash = 2166136261;
  const mix = value => {
    const n = Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : 0;
    signatureHash ^= n;
    signatureHash = Math.imul(signatureHash, 16777619);
  };
  const mixText = value => {
    for (const char of String(value || "")) {
      signatureHash ^= char.charCodeAt(0);
      signatureHash = Math.imul(signatureHash, 16777619);
    }
  };

  const addCapsule = (ax, az, bx, bz, radius) => {
    if (![ax, az, bx, bz, radius].every(Number.isFinite) || radius <= 0) return false;
    const capsule = { ax, az, bx, bz, radiusSq: radius * radius };
    const ix0 = Math.floor((Math.min(ax, bx) - radius - originX) / cellSize);
    const ix1 = Math.floor((Math.max(ax, bx) + radius - originX) / cellSize);
    const iz0 = Math.floor((Math.min(az, bz) - radius - originZ) / cellSize);
    const iz1 = Math.floor((Math.max(az, bz) + radius - originZ) / cellSize);
    const cellCount = (ix1 - ix0 + 1) * (iz1 - iz0 + 1);
    if (cellCount > 512) {
      large.push(capsule);
    } else {
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const key = ix + ":" + iz;
          let bucket = cells.get(key);
          if (!bucket) { bucket = []; cells.set(key, bucket); }
          bucket.push(capsule);
        }
      }
    }
    return true;
  };

  for (const route of routes) {
    const points = route?.cable?.pointsMeters;
    const validPoints = Array.isArray(points) ? points.filter(finitePoint) : [];
    const fallbackWidth = manifest?.settings?.terrainCorridorDefaults?.width_20_m ?? 20;
    const rawWidth = Number(route?.terrainCorridor?.width20Meters ?? fallbackWidth);
    const corridorRadius = Number.isFinite(rawWidth)
      ? clamp(rawWidth * 0.5 + 2, DEFAULT_LIFT_TREE_CLEARANCE_METERS, 24)
      : DEFAULT_LIFT_TREE_CLEARANCE_METERS;
    maxCorridorClearanceMeters = Math.max(maxCorridorClearanceMeters, corridorRadius);

    if (validPoints.length >= 2) {
      routeCount++;
      mixText(route.id || route.name || "lift");
      mix(validPoints.length);
      mix(corridorRadius);
      for (const point of validPoints) { mix(point[0]); mix(point[2]); }
      for (let i = 0; i + 1 < validPoints.length; i++) {
        const a = validPoints[i], b = validPoints[i + 1];
        if (addCapsule(Number(a[0]), Number(a[2]), Number(b[0]), Number(b[2]), corridorRadius)) {
          segmentCount++;
        }
      }
      const first = validPoints[0], last = validPoints[validPoints.length - 1];
      if (route?.cable?.closed === true &&
          Math.hypot(Number(first[0]) - Number(last[0]), Number(first[2]) - Number(last[2])) > 0.05) {
        if (addCapsule(Number(last[0]), Number(last[2]), Number(first[0]), Number(first[2]), corridorRadius)) {
          segmentCount++;
        }
      }
    }

    for (const side of ["lower", "upper"]) {
      const station = matrixPosition(route?.stations?.[side]?.worldMatrixMeters);
      if (!station) continue;
      mix(station.x); mix(station.z);
      if (addCapsule(station.x, station.z, station.x, station.z, LIFT_STATION_TREE_CLEARANCE_METERS)) {
        stationCount++;
      }
    }

    for (const entries of Object.values(route?.supports || {})) {
      if (!Array.isArray(entries)) continue;
      for (const support of entries) {
        const point = matrixPosition(support?.worldMatrixMeters);
        if (!point) continue;
        mix(point.x); mix(point.z);
        if (addCapsule(point.x, point.z, point.x, point.z, corridorRadius)) supportCount++;
      }
    }
  }

  if (!segmentCount && !stationCount && !supportCount) return null;
  return {
    originX, originZ, cellSize, cells, large,
    routeCount, segmentCount, stationCount, supportCount,
    corridorClearanceMeters: maxCorridorClearanceMeters,
    stationClearanceMeters: LIFT_STATION_TREE_CLEARANCE_METERS,
    signature: routeCount + ":" + segmentCount + ":" + stationCount + ":" +
      (signatureHash >>> 0).toString(16)
  };
}

export function isTreePointInLiftClearance(x, z, lookup) {
  if (!lookup || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  const ix = Math.floor((x - lookup.originX) / lookup.cellSize);
  const iz = Math.floor((z - lookup.originZ) / lookup.cellSize);
  const bucket = lookup.cells.get(ix + ":" + iz);
  const isInside = capsule => {
    const dx = capsule.bx - capsule.ax, dz = capsule.bz - capsule.az;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 1e-10
      ? clamp(((x - capsule.ax) * dx + (z - capsule.az) * dz) / lengthSq, 0, 1)
      : 0;
    const px = capsule.ax + dx * t, pz = capsule.az + dz * t;
    const ex = x - px, ez = z - pz;
    return ex * ex + ez * ez <= capsule.radiusSq;
  };
  if (bucket && bucket.some(isInside)) return true;
  return lookup.large.some(isInside);
}


// Queue ownership can be stale in an older browser draft. The stable published
// Stage 2 ID/name is also authoritative for forest exclusion.
export function isStageTwoForestAsset(asset) {
  const normalize = value => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const phase = String(asset?.meta?.phase || asset?.root?.userData?.resortAsset?.phase || "")
    .trim().toLowerCase().replace(/[\s-]+/g, "_");
  const ids = [asset?.id, asset?.meta?.id].map(normalize);
  const names = [asset?.name, asset?.meta?.name, asset?.root?.name].map(normalize);
  return phase === "stage_2" || ids.includes("stage2") || names.includes("stage2");
}
