import { liftFinishes } from './lift-finishes.mjs';
import * as THREE from 'three';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import {
  SKI_LIFT_LOD_DISTANCES,
  buildSkiLiftGeometryLods,
  canBuildSkiLiftGeometryLods,
  installSkiLiftMeshLod,
  writeSkiLiftInstancedLods
} from './ski-lift-lod.v2.js';

const DEFAULT_SETTINGS = {
  visible: true, speedKmh: 18, distributionMode: 'spacing',
  spacingMeters: 45, countPerBranch: 24, endOffsetMeters: 15, phaseMeters: 0
};
const CHAIR_LOW_POLY_TRIANGLE_BUDGET = 2800;
const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const cloneJson = value => value == null ? value : JSON.parse(JSON.stringify(value));

function matrixFromMeters(values) {
  if (!Array.isArray(values) || values.length !== 16 || values.some(v => !Number.isFinite(Number(v)))) return new THREE.Matrix4();
  return new THREE.Matrix4().fromArray(values.map(Number));
}
function meshNodes(root) {
  root.updateWorldMatrix(true, true);
  const result = [];
  root.traverse(node => { if (node.isMesh && node.geometry?.attributes?.position) result.push(node); });
  return result;
}
function geometryTriangleCount(geometry) {
  if (!geometry?.attributes?.position) return 0;
  return geometry.index
    ? Math.floor(geometry.index.count / 3)
    : Math.floor(geometry.attributes.position.count / 3);
}
function polylineData(points) {
  const vectors = (points || []).map(point => new THREE.Vector3(Number(point[0]), Number(point[1]), Number(point[2])));
  const cumulative = [0];
  for (let i = 1; i < vectors.length; i++) cumulative.push(cumulative[i - 1] + vectors[i - 1].distanceTo(vectors[i]));
  return { points: vectors, cumulative, length: cumulative[cumulative.length - 1] || 0 };
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}
function estimateSupportFrameOffset(route, cableData) {
  const offsets = [];
  for (const item of route.supports?.regular || []) {
    const distance = Number(item?.distanceMeters);
    const transform = item?.worldMatrixMeters || item?.transform?.worldMatrixMeters;
    if (!Number.isFinite(distance) || distance < 0 || distance > cableData.length ||
        !Array.isArray(transform) || transform.length !== 16) continue;
    const point = samplePolyline(cableData, distance).position;
    const matrix = matrixFromMeters(transform);
    offsets.push({
      x: point.x - matrix.elements[12],
      z: point.z - matrix.elements[14]
    });
  }
  if (!offsets.length) return { x: 0, z: 0, sampleCount: 0, maxResidual: 0 };
  const x = median(offsets.map(value => value.x));
  const z = median(offsets.map(value => value.z));
  const maxResidual = Math.max(...offsets.map(value => Math.hypot(value.x - x, value.z - z)));
  return { x, z, sampleCount: offsets.length, maxResidual };
}
function nearestGeometryPoint(mesh, targetWorld) {
  const geometry = mesh.geometry;
  const position = geometry?.attributes?.position;
  if (!position || position.count < 3) return null;
  // FBX export can triangulate or weld Maya vertices, so an exported vertex
  // need not remain at the exact source vertex. Resolve the closest point on
  // the actual triangle surface instead of snapping to its nearest vertex.
  const index = geometry.index;
  const triangleCount = index ? Math.floor(index.count / 3) : Math.floor(position.count / 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const candidate = new THREE.Triangle();
  const inverseWorld = mesh.matrixWorld.clone().invert();
  let bestDistanceSquared = Infinity;
  let bestWorld = null;
  for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex++) {
    const ia = index ? index.getX(triangleIndex * 3) : triangleIndex * 3;
    const ib = index ? index.getX(triangleIndex * 3 + 1) : triangleIndex * 3 + 1;
    const ic = index ? index.getX(triangleIndex * 3 + 2) : triangleIndex * 3 + 2;
    a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
    candidate.set(a, b, c);
    candidate.closestPointToPoint(targetWorld, closest);
    const distanceSquared = closest.distanceToSquared(targetWorld);
    if (distanceSquared < bestDistanceSquared) {
      bestDistanceSquared = distanceSquared;
      bestWorld = closest.clone();
    }
  }
  if (!bestWorld) return null;
  return {
    localPoint: bestWorld.clone().applyMatrix4(inverseWorld),
    worldPoint: bestWorld,
    residualMeters: Math.sqrt(bestDistanceSquared)
  };
}
function geometryBoundsCenterInLocalSpace(object) {
  object.updateWorldMatrix(true, true);
  const inverseObjectWorld = object.matrixWorld.clone().invert();
  const bounds = new THREE.Box3();
  const corner = new THREE.Vector3();
  let found = false;
  object.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position) return;
    const geometry = node.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) return;
    const nodeToObject = inverseObjectWorld.clone().multiply(node.matrixWorld);
    for (let x = 0; x < 2; x++) {
      for (let y = 0; y < 2; y++) {
        for (let z = 0; z < 2; z++) {
          corner.set(
            x ? geometry.boundingBox.max.x : geometry.boundingBox.min.x,
            y ? geometry.boundingBox.max.y : geometry.boundingBox.min.y,
            z ? geometry.boundingBox.max.z : geometry.boundingBox.min.z
          ).applyMatrix4(nodeToObject);
          bounds.expandByPoint(corner);
          found = true;
        }
      }
    }
  });
  return found ? bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3();
}
function mirrorObjectAroundLocalPivot(object, pivot) {
  object.updateMatrix();
  const mirror = new THREE.Matrix4()
    .makeTranslation(pivot.x, pivot.y, pivot.z)
    .multiply(new THREE.Matrix4().makeScale(-1, 1, 1))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  object.matrix.multiply(mirror);
  object.matrix.decompose(object.position, object.quaternion, object.scale);
  object.matrixWorldNeedsUpdate = true;
}
function sampleTerrainHeight(terrain, x, z) {
  if (!terrain) return null;
  terrain.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(terrain);
  if (bounds.isEmpty() || x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z) return null;
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(x, bounds.max.y + 100, z),
    new THREE.Vector3(0, -1, 0),
    0,
    bounds.max.y - bounds.min.y + 200
  );
  const hit = raycaster.intersectObject(terrain, true)[0];
  return hit ? hit.point.y : null;
}
function samplePolyline(data, distance) {
  const points = data.points, cumulative = data.cumulative, count = points.length;
  if (count < 2) return { position: new THREE.Vector3(), tangent: new THREE.Vector3(0, 0, 1) };
  const target = THREE.MathUtils.clamp(distance, 0, data.length);
  let lo = 0, hi = cumulative.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < target) lo = mid; else hi = mid;
  }
  let index = Math.min(lo, count - 2);
  while (index < count - 2 && cumulative[index + 1] - cumulative[index] < 1e-8) index++;
  const span = cumulative[index + 1] - cumulative[index];
  const t = span > 1e-8 ? THREE.MathUtils.clamp((target - cumulative[index]) / span, 0, 1) : 0;
  const position = points[index].clone().lerp(points[index + 1], t);
  const tangent = points[index + 1].clone().sub(points[index]).normalize();
  return { position, tangent };
}
function buildTerrainHeightSampler(root, requestedCellSize = 0) {
  if (!root) return null;
  root.updateWorldMatrix(true, true);
  const meshes = [];
  root.traverseVisible(node => {
    if (node.isMesh && node.geometry?.attributes?.position) meshes.push(node);
  });
  if (!meshes.length) return null;

  const point = new THREE.Vector3();
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  let vertexCount = 0;
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      if (Number.isFinite(point.x) && Number.isFinite(point.z)) {
        minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
        minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
      }
      vertexCount++;
    }
  }
  if (![minX, minZ, maxX, maxZ].every(Number.isFinite)) return null;

  const spanX = Math.max(1e-4, maxX - minX);
  const spanZ = Math.max(1e-4, maxZ - minZ);
  const cellSize = Number.isFinite(requestedCellSize) && requestedCellSize > 0
    ? requestedCellSize
    : Math.max(8, Math.min(24, Math.max(spanX, spanZ) / 400));
  const cols = Math.max(1, Math.ceil(spanX / cellSize) + 1);
  const rows = Math.max(1, Math.ceil(spanZ / cellSize) + 1);
  const cells = new Map(), large = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  let triangleCount = 0;

  const insertTriangle = triangle => {
    const ix0 = Math.max(0, Math.floor((Math.min(triangle.ax, triangle.bx, triangle.cx) - minX) / cellSize));
    const ix1 = Math.min(cols - 1, Math.floor((Math.max(triangle.ax, triangle.bx, triangle.cx) - minX) / cellSize));
    const iz0 = Math.max(0, Math.floor((Math.min(triangle.az, triangle.bz, triangle.cz) - minZ) / cellSize));
    const iz1 = Math.min(rows - 1, Math.floor((Math.max(triangle.az, triangle.bz, triangle.cz) - minZ) / cellSize));
    if (ix1 < ix0 || iz1 < iz0) return;
    if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > 256) {
      large.push(triangle);
      return;
    }
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const key = iz * cols + ix;
        let bucket = cells.get(key);
        if (!bucket) { bucket = []; cells.set(key, bucket); }
        bucket.push(triangle);
      }
    }
  };

  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry;
    const positions = geometry.attributes.position;
    const index = geometry.index;
    const count = index ? index.count : positions.count;
    const start = Math.max(0, geometry.drawRange?.start || 0);
    const end = Math.min(count, Number.isFinite(geometry.drawRange?.count)
      ? start + geometry.drawRange.count : count);
    for (let offset = start; offset + 2 < end; offset += 3) {
      const ia = index ? index.getX(offset) : offset;
      const ib = index ? index.getX(offset + 1) : offset + 1;
      const ic = index ? index.getX(offset + 2) : offset + 2;
      a.fromBufferAttribute(positions, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(positions, ib).applyMatrix4(mesh.matrixWorld);
      d.fromBufferAttribute(positions, ic).applyMatrix4(mesh.matrixWorld);
      const den = (b.z - d.z) * (a.x - d.x) + (d.x - b.x) * (a.z - d.z);
      if (Math.abs(den) < 1e-10) continue;
      insertTriangle({
        ax: a.x, az: a.z, ay: a.y,
        bx: b.x, bz: b.z, by: b.y,
        cx: d.x, cz: d.z, cy: d.y, den
      });
      triangleCount++;
    }
  }

  const sample = (x, z) => {
    const ix = Math.floor((x - minX) / cellSize);
    const iz = Math.floor((z - minZ) / cellSize);
    if (ix < 0 || iz < 0 || ix >= cols || iz >= rows) return null;
    const bucket = cells.get(iz * cols + ix) || [];
    let best = null;
    const test = triangle => {
      const wa = ((triangle.bz - triangle.cz) * (x - triangle.cx) +
        (triangle.cx - triangle.bx) * (z - triangle.cz)) / triangle.den;
      const wb = ((triangle.cz - triangle.az) * (x - triangle.cx) +
        (triangle.ax - triangle.cx) * (z - triangle.cz)) / triangle.den;
      const wc = 1 - wa - wb;
      if (wa < -1e-5 || wb < -1e-5 || wc < -1e-5) return;
      const y = wa * triangle.ay + wb * triangle.by + wc * triangle.cy;
      if (Number.isFinite(y) && (best === null || y > best)) best = y;
    };
    for (const triangle of bucket) test(triangle);
    for (const triangle of large) test(triangle);
    return best;
  };
  return { sample, cellSize, cols, rows, meshCount: meshes.length, vertexCount, triangleCount };
}

function chairPlacementMatrix(point, tangent, anchors, invertFront = false) {
  const attach = new THREE.Vector3(...anchors.attach);
  const front = new THREE.Vector3(...anchors.front);
  const rear = anchors.rear ? new THREE.Vector3(...anchors.rear) : attach.clone();
  const localForward = front.sub(rear); localForward.y = 0;
  if (localForward.lengthSq() < 1e-10) localForward.set(0, 0, 1);
  localForward.normalize();
  const worldForward = tangent.clone(); worldForward.y = 0;
  if (worldForward.lengthSq() < 1e-10) worldForward.set(0, 0, 1);
  worldForward.normalize();
  if (invertFront) worldForward.multiplyScalar(-1);
  const up = new THREE.Vector3(0, 1, 0);
  const localRight = new THREE.Vector3().crossVectors(up, localForward).normalize();
  const localUp = new THREE.Vector3().crossVectors(localForward, localRight).normalize();
  const worldRight = new THREE.Vector3().crossVectors(up, worldForward).normalize();
  const worldUp = new THREE.Vector3().crossVectors(worldForward, worldRight).normalize();
  const localBasis = new THREE.Matrix4().makeBasis(localRight, localUp, localForward);
  const worldBasis = new THREE.Matrix4().makeBasis(worldRight, worldUp, worldForward);
  const rotation = worldBasis.multiply(localBasis.invert());
  rotation.setPosition(point.clone().sub(attach.applyMatrix4(rotation)));
  return rotation;
}
function effectiveChairInvertFront(distribution) {
  const settings = distribution || {};
  const legacyFrontFlip = !!settings.invert_front;
  const counterClockwise = settings.direction === 'counterclockwise';
  return legacyFrontFlip !== counterClockwise;
}
function normalizedSettings(input) {
  const value = { ...DEFAULT_SETTINGS, ...(input || {}) };
  value.visible = value.visible !== false;
  value.speedKmh = clamp(value.speedKmh, 0, 60, DEFAULT_SETTINGS.speedKmh);
  value.distributionMode = value.distributionMode === 'count' ? 'count' : 'spacing';
  value.spacingMeters = clamp(value.spacingMeters, 3, 250, DEFAULT_SETTINGS.spacingMeters);
  value.countPerBranch = Math.round(clamp(value.countPerBranch, 1, 500, DEFAULT_SETTINGS.countPerBranch));
  value.endOffsetMeters = clamp(value.endOffsetMeters, 0, 250, DEFAULT_SETTINGS.endOffsetMeters);
  value.phaseMeters = clamp(value.phaseMeters, 0, 250, DEFAULT_SETTINGS.phaseMeters);
  return value;
}
function chairCountsForBranches(totalCount, usableLengths) {
  const lengths = (usableLengths || []).map(value => Math.max(0, Number(value) || 0));
  const counts = lengths.map(() => 0);
  const active = lengths.map((value,index) => value > 1e-8 ? index : -1).filter(index => index >= 0);
  const count = Math.round(clamp(totalCount, 1, 500, 40));
  if (!active.length) return counts;
  if (count < active.length) {
    active.slice().sort((a,b) => lengths[b]-lengths[a] || a-b)
      .slice(0,count).forEach(index => { counts[index] = 1; });
    return counts;
  }
  active.forEach(index => { counts[index] = 1; });
  const remaining = count - active.length;
  const totalLength = active.reduce((sum,index) => sum + lengths[index], 0);
  const exact = new Map(active.map(index => [index, remaining * lengths[index] / totalLength]));
  const floors = new Map(active.map(index => [index, Math.floor(exact.get(index))]));
  active.forEach(index => { counts[index] += floors.get(index); });
  const left = remaining - active.reduce((sum,index) => sum + floors.get(index), 0);
  active.slice().sort((a,b) =>
    (exact.get(b)-floors.get(b))-(exact.get(a)-floors.get(a)) ||
    lengths[b]-lengths[a] || a-b
  ).slice(0,left).forEach(index => { counts[index]++; });
  return counts;
}
function placementsForRoute(route, settings, useRouteDefaults = false) {
  const placements = [];
  const saved = useRouteDefaults && route?.chairDistributionAtExport &&
    typeof route.chairDistributionAtExport === 'object'
    ? route.chairDistributionAtExport : null;
  const routeSettings = saved ? normalizedSettings({
    ...settings,
    distributionMode: saved.mode === 'count' ? 'count' : 'spacing',
    countPerBranch: saved.count,
    spacingMeters: saved.spacing_m,
    endOffsetMeters: saved.end_offset_m,
    phaseMeters: saved.phase_m
  }) : settings;
  const branches = route.cable?.branchRanges || [];
  const totalCountMode = !!saved && routeSettings.distributionMode === 'count';
  const branchUsableLengths = branches.map(branch => {
    const start = Number(branch.startDistanceMeters), end = Number(branch.endDistanceMeters);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
    return Math.max(0, Math.abs(end-start) -
      (2 * routeSettings.endOffsetMeters + routeSettings.phaseMeters));
  });
  const totalCounts = totalCountMode
    ? chairCountsForBranches(routeSettings.countPerBranch, branchUsableLengths)
    : null;
  for (let branchIndex = 0; branchIndex < branches.length; branchIndex++) {
    const branch = branches[branchIndex];
    const startValue = Number(branch.startDistanceMeters), endValue = Number(branch.endDistanceMeters);
    if (!Number.isFinite(startValue) || !Number.isFinite(endValue)) continue;
    const low = Math.min(startValue,endValue), high = Math.max(startValue,endValue);
    const direction = Number(branch.direction) === -1 ? -1 : 1;
    const physicalStart = direction > 0 ? low : high;
    const physicalEnd = direction > 0 ? high : low;
    const first = physicalStart + direction *
      (routeSettings.endOffsetMeters + routeSettings.phaseMeters);
    const last = physicalEnd - direction * routeSettings.endOffsetMeters;
    if (direction > 0 ? last < first - 1e-6 : last > first + 1e-6) continue;
    if (routeSettings.distributionMode === 'count') {
      const count = totalCountMode ? totalCounts[branchIndex] : routeSettings.countPerBranch;
      if (count <= 0) continue;
      if (count === 1) placements.push(0.5 * (first + last));
      else {
        const step = (last - first) / (count - 1);
        for (let i = 0; i < count; i++) placements.push(first + i * step);
      }
    } else {
      const spacing = routeSettings.spacingMeters;
      for (let distance = first, guard = 0;
           (direction > 0 ? distance <= last + 1e-6 : distance >= last - 1e-6) && guard < 500;
           distance += direction * spacing, guard++) {
        placements.push(distance);
      }
    }
  }
  return placements;
}

export class SkiLiftSystem {
  constructor({ scene, onChange = null, Line2Class = null, Line2NodeMaterialClass = null, annotationMrtNode = null } = {}) {
    this.scene = scene; this.onChange = onChange; this.manifest = null;
    // Rendering classes are injected by the active renderer. This keeps the
    // terrain-placement runtime testable with regular Three.js in Node while
    // the browser preview supplies the r187 WebGPU Line2 / NodeMaterial types.
    this.Line2Class = Line2Class;
    this.Line2NodeMaterialClass = Line2NodeMaterialClass;
    this.annotationMrtNode = annotationMrtNode;
    this.settings = normalizedSettings(null); this.assetRoots = new Map(); this.displayEnabled = true;
    this.root = new THREE.Group(); this.root.name = 'GradeOptimizer_SkiLifts'; this.scene?.add(this.root);
    this.routeRecords = []; this.chairBatches = []; this.panel = null; this.panelStatus = null;
    this.loadWarnings = [];
    this.finishes = liftFinishes();
    this.lodGeometryCache = new Map();
    this.lodBatchRecords = [];
    this.stationLodTargets = [];
    this.stationLodNodes = [];
    this._lodGeneration = 0;
    this._lodPromise = Promise.resolve();
    this._lodCameraPosition = new THREE.Vector3();
    this._hasLodCamera = false;
    this.lodStats = {
      status: 'idle', sourceGeometryCount: 0, generatedGeometryCount: 0,
      skippedGeometryCount: 0, sourceTriangles: 0, mediumTriangles: 0,
      farTriangles: 0, errors: []
    };
    this.routeDistributionOverrides = false;
    this._createPanel();
  }
  clear() {
    this._lodGeneration++;
    const disposedGeometries = new Set();
    const disposedMaterials = new Set();
    this.root.traverse(node => {
      if (!node.userData?.skiLiftOwned) return;
      if (node.geometry && !disposedGeometries.has(node.geometry)) {
        disposedGeometries.add(node.geometry);
        node.geometry.dispose?.();
      }
      if (node.userData?.skiLiftSharedMaterial) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => {
        if (!material || disposedMaterials.has(material)) return;
        disposedMaterials.add(material);
        material.dispose?.();
      });
    });
    for (const variants of this.lodGeometryCache.values()) {
      for (const geometry of [variants?.medium, variants?.far]) {
        if (!geometry || disposedGeometries.has(geometry)) continue;
        disposedGeometries.add(geometry);
        geometry.dispose?.();
      }
    }
    this.finishes.dispose();
    this.root.clear(); this.routeRecords = []; this.chairBatches = [];
    this.lodGeometryCache.clear(); this.lodBatchRecords = [];
    this.stationLodTargets = []; this.stationLodNodes = [];
    this._lodPromise = Promise.resolve();
    this.lodStats = {
      status: 'idle', sourceGeometryCount: 0, generatedGeometryCount: 0,
      skippedGeometryCount: 0, sourceTriangles: 0, mediumTriangles: 0,
      farTriangles: 0, errors: []
    };
    this.assetRoots.clear(); this.manifest = null; this.loadWarnings = [];
    this.terrain = null; this.terrainHeightSampler = null;
    this.routeDistributionOverrides = false;
    if (this.panel) {
      const routes = this.panel.querySelector('[data-role="routes"]');
      routes?.replaceChildren();
      this._syncPanelValues();
      this._setStatus('Подъёмники ещё не загружены.');
    }
  }
  load(manifest, { assets = [], terrain = null } = {}) {
    this.clear();
    if (!manifest || !Array.isArray(manifest.routes) || !manifest.routes.length) {
      this._syncPanelValues();
      this._setStatus('В выбранном проекте нет данных подъёмников.');
      return;
    }
    this.manifest = cloneJson(manifest);
    this.settings = normalizedSettings(manifest.settings);
    this.terrain = terrain || null;
    this.terrainHeightSampler = this.terrain ? buildTerrainHeightSampler(this.terrain) : null;
    this.assetRoots = new Map((assets || []).map(asset => [String(asset.id), asset.root]).filter(item => item[1]));
    this.root.visible = this.settings.visible && this.displayEnabled;
    const templates = manifest.templates || {};
    const stationRoot = this.assetRoots.get(templates.station?.assetId || 'lift_station') || null;
    const supportRoot = this.assetRoots.get(templates.support?.assetId || 'lift_support') || null;
    const chairRoot = this.assetRoots.get(templates.chair?.assetId || 'lift_chair') || null;

    for (const route of manifest.routes) {
      if (!Array.isArray(route.cable?.pointsMeters) || route.cable.pointsMeters.length < 2) continue;
      const record = {
        data: route, visible: route.visible !== false, cableData: polylineData(route.cable.pointsMeters),
        branchPlacements: [], chairPhase: 0,
        travelDirection: Number(route.chairTravelDirection) === -1 ? -1 : 1,
        group: new THREE.Group(),
        cableMesh: null, cableLineWidthPixels: 0, stationPlacements: 0,
        stationLodMeshes: 0,
        supportPlacements: 0, supportBatches: [], supportLodBatchRecords: [], supportCollisionBoxes: [],
        supportOffset: { x: 0, z: 0, sampleCount: 0, maxResidual: 0 },
        supportBaseAnchorPlacementCount: 0, supportScalePreservedCount: 0,
        terrainCorridorMeshes: [], terrainCorridorAxis: null,
        terrainCorridorVerticalCorrectionsMeters: null, terrainCorridorControllerClearanceMeters: null,
        terrainCorridorSkipReason: null,
        supportPlacementDetails: [],
        verticalDatumCorrectionMeters:0,
        stationVerticalCorrections:{lower:0,upper:0},
        entranceVerticalCorrections:{lower:0,upper:0},
        houseVerticalCorrections:{lower:0,upper:0},
        houseGeometryVerticalCorrections:{lower:0,upper:0},
        stationHouseAnchors:{lower:null,upper:null},
        supportVerticalCorrections:{regular:[],stationLead:[]},
        cableVerticalCorrectionProfile:[],
        groundingDiagnostics:{
          source:'not-evaluated',supportSamples:[],stationSamples:[],
          entranceSamples:[],houseSamples:[],houseGeometrySamples:[],
          cableProfileSampleCount:0
        }
      };
      record.group.name = 'Lift_' + (route.name || route.id || route.pairId);
      record.group.visible = record.visible && this.settings.visible && this.displayEnabled;
      this.root.add(record.group); this.routeRecords.push(record);
      this._resolveVerticalDatumCorrection(record,templates.support,templates.station);
      this._buildCable(record);
      this._buildCorridors(record);
      if (stationRoot) this._buildStations(record, stationRoot, templates.station);
      if (supportRoot) this._buildSupports(record, supportRoot, templates.support);
      if (chairRoot) this._buildChairs(record, chairRoot, templates.chair);
      // All meshes owned by the lift system (stations, benches, supports,
      // chairs and any future lift geometry) are excluded from sun shadows.
      record.group.traverse(object => {
        if (object.isMesh) object.castShadow = false;
      });
    }
    this._renderPanel();
    this._startLodPreparation({
      stationRoot, supportRoot, chairRoot, templates
    });
    this._setStatus(this._statusText());
  }
  _startLodPreparation({ stationRoot, supportRoot, chairRoot, templates }) {
    const generation = this._lodGeneration;
    const sourceGeometries = new Map();
    const collect = (assetRoot, template, role) => {
      if (!assetRoot || !template) return;
      const templateRoot = this._findTemplateRoot(assetRoot, template);
      if (!templateRoot) return;
      for (const mesh of meshNodes(templateRoot)) {
        const geometry = mesh.geometry;
        if (!geometry) continue;
        let entry = sourceGeometries.get(geometry.uuid);
        if (!entry) {
          entry = {
            geometry, roles: new Set(), chairUsage: 0,
            optimizable: true, sourceTriangles: geometryTriangleCount(geometry)
          };
          sourceGeometries.set(geometry.uuid, entry);
        }
        entry.roles.add(role);
        if (role === 'chair') entry.chairUsage++;
        if (mesh.isSkinnedMesh || !canBuildSkiLiftGeometryLods(geometry, mesh.material)) {
          entry.optimizable = false;
        }
      }
    };
    this.lodStats = {
      status: 'building', sourceGeometryCount: 0, generatedGeometryCount: 0,
      skippedGeometryCount: 0, sourceTriangles: 0, mediumTriangles: 0,
      farTriangles: 0, errors: [],
      chairSourceTriangles: 0, chairLowPolyTriangles: 0, chairFarTriangles: 0,
      chairTriangleBudget: CHAIR_LOW_POLY_TRIANGLE_BUDGET,
      chairLowPolyOptimizedGeometryCount: 0, chairLowPolyReady: false,
      chairLowPolyMode: 'building', chairLowPolyBatchCount: 0,
      chairSourceMeshesRemoved: 0, chairHighPolyFallbackUsed: false
    };
    collect(stationRoot, templates.station, 'station');
    collect(supportRoot, templates.support, 'support');
    collect(chairRoot, templates.chair, 'chair');
    const entries = [...sourceGeometries.entries()];
    this.lodStats.sourceGeometryCount = entries.length;

    const chairEntries = entries.filter(([, entry]) => entry.roles.has('chair'));
    const chairSourceTriangles = chairEntries.reduce(
      (sum, [, entry]) => sum + entry.sourceTriangles * entry.chairUsage, 0
    );
    this.lodStats.chairSourceTriangles = chairSourceTriangles;

    // Small/unsupported meshes are charged first. The remaining triangle
    // budget is distributed by source complexity across every chair component.
    const chairEligible = chairEntries.filter(([, entry]) =>
      entry.optimizable && entry.sourceTriangles >= 60 && entry.chairUsage > 0
    );
    const chairEligibleIds = new Set(chairEligible.map(([id]) => id));
    const chairFixedTriangles = chairEntries
      .filter(([id]) => !chairEligibleIds.has(id))
      .reduce((sum, [, entry]) => sum + entry.sourceTriangles * entry.chairUsage, 0);
    const minimumEligibleCost = chairEligible.reduce(
      (sum, [, entry]) => sum + Math.min(3, entry.sourceTriangles) * entry.chairUsage, 0
    );
    const eligibleExtraWeight = chairEligible.reduce(
      (sum, [, entry]) => sum +
        Math.max(0, entry.sourceTriangles - Math.min(3, entry.sourceTriangles)) * entry.chairUsage,
      0
    );
    const availableChairBudget = Math.max(
      0, CHAIR_LOW_POLY_TRIANGLE_BUDGET - chairFixedTriangles
    );
    const extraChairBudget = Math.max(0, availableChairBudget - minimumEligibleCost);
    const chairTargets = new Map();
    const minimumBudgetFits =
      chairFixedTriangles + minimumEligibleCost <= CHAIR_LOW_POLY_TRIANGLE_BUDGET;
    if (minimumBudgetFits) {
      for (const [geometryId, entry] of chairEligible) {
        const minimum = Math.min(3, entry.sourceTriangles);
        const extraShare = eligibleExtraWeight > 0
          ? Math.floor(extraChairBudget *
            (entry.sourceTriangles - minimum) / eligibleExtraWeight)
          : 0;
        const lowTarget = Math.min(entry.sourceTriangles, minimum + extraShare);
        chairTargets.set(geometryId, {
          low: lowTarget,
          far: Math.max(1, Math.floor(lowTarget * 0.42))
        });
      }
    }

    this._lodPromise = (async () => {
      for (const [geometryId, entry] of entries) {
        if (generation !== this._lodGeneration) return;
        // Yield between source meshes so the initial scene remains interactive.
        await new Promise(resolve => setTimeout(resolve, 0));
        const geometry = entry.geometry;
        const isChair = entry.roles.has('chair');
        const chairTarget = isChair ? chairTargets.get(geometryId) : null;
        const sourceTriangles = entry.sourceTriangles;
        let variants = null;
        try {
          if (isChair && chairTarget && chairTarget.low < sourceTriangles) {
            variants = await buildSkiLiftGeometryLods(geometry, {
              mediumTriangleTarget: chairTarget.low,
              farTriangleTarget: chairTarget.far,
              mediumMaxError: 0.045,
              farMaxError: 0.09
            });
            // A more permissive silhouette tolerance is a last retry. The hard
            // triangle budget is still checked before the low-poly model is used.
            if (!variants?.medium ||
                geometryTriangleCount(variants.medium) > chairTarget.low) {
              variants?.medium?.dispose?.();
              variants?.far?.dispose?.();
              variants = await buildSkiLiftGeometryLods(geometry, {
                mediumTriangleTarget: chairTarget.low,
                farTriangleTarget: chairTarget.far,
                mediumMaxError: 0.10,
                farMaxError: 0.16
              });
            }
            if (variants?.medium &&
                geometryTriangleCount(variants.medium) > chairTarget.low) {
              variants.medium.dispose?.();
              variants.far?.dispose?.();
              variants = null;
            }
          } else if (!isChair) {
            variants = await buildSkiLiftGeometryLods(geometry);
          }

          if (generation !== this._lodGeneration) {
            variants?.medium?.dispose?.();
            variants?.far?.dispose?.();
            return;
          }
          if (!variants?.medium) {
            this.lodStats.skippedGeometryCount++;
            if (isChair) this.lodStats.chairLowPolyTriangles += sourceTriangles * entry.chairUsage;
            continue;
          }

          this.lodGeometryCache.set(geometryId, variants);
          this.lodStats.generatedGeometryCount++;
          this.lodStats.sourceTriangles += variants.stats.sourceTriangleCount;
          this.lodStats.mediumTriangles += variants.stats.mediumTriangleCount;
          this.lodStats.farTriangles += variants.stats.farTriangleCount || 0;
          if (isChair) {
            this.lodStats.chairLowPolyTriangles +=
              geometryTriangleCount(variants.medium) * entry.chairUsage;
            this.lodStats.chairFarTriangles +=
              geometryTriangleCount(variants.far) * entry.chairUsage;
            this.lodStats.chairLowPolyOptimizedGeometryCount++;
          }
          this._applySkiLiftLodGeometry(geometryId, variants);
        } catch (error) {
          this.lodStats.skippedGeometryCount++;
          this.lodStats.errors.push(String(error?.message || error));
          this.loadWarnings.push('LOD подъёмника пропущен: ' + String(error?.message || error));
          if (isChair) this.lodStats.chairLowPolyTriangles += sourceTriangles * entry.chairUsage;
        }
      }
      if (generation === this._lodGeneration) {
        const budgetSatisfied = minimumBudgetFits &&
          chairSourceTriangles > 0 &&
          this.lodStats.chairLowPolyTriangles <= CHAIR_LOW_POLY_TRIANGLE_BUDGET;
        try {
          if (!budgetSatisfied) {
            throw new Error(
              'лимит ' + CHAIR_LOW_POLY_TRIANGLE_BUDGET +
              ' треугольников не удалось соблюсти (расчёт: ' +
              this.lodStats.chairLowPolyTriangles + ')'
            );
          }
          this._activateLowPolyChairBatches(chairRoot, templates.chair);
          this.lodStats.chairLowPolyReady = true;
          this.lodStats.chairLowPolyMode = 'low-poly-only';
        } catch (error) {
          this.lodStats.chairLowPolyReady = false;
          this.lodStats.chairLowPolyMode = 'disabled-no-high-poly-fallback';
          this.lodStats.errors.push(String(error?.message || error));
          this._disableChairBatches(chairRoot, templates.chair);
          this.loadWarnings.push(
            'Скамейки подъёмника отключены без high-poly fallback: ' +
            String(error?.message || error) + '. Проверь Lift Chair Template в Maya.'
          );
        }
        this.lodStats.chairHighPolyFallbackUsed = false;
        this.lodStats.status = 'ready';
      }
    })();
  }
  _removeChairTemplateSourceMeshes(chairRoot, template) {
    const templateRoot = this._findTemplateRoot(chairRoot, template);
    if (!templateRoot) return 0;
    const sourceMeshes = [];
    templateRoot.traverse(node => {
      if (node.isMesh || node.isSkinnedMesh) sourceMeshes.push(node);
    });
    for (const mesh of sourceMeshes) {
      mesh.parent?.remove(mesh);
    }
    return sourceMeshes.length;
  }
  _activateLowPolyChairBatches(chairRoot, template) {
    const records = this.lodBatchRecords.filter(item => item.role === 'chair');
    if (!records.length) throw new Error('В Lift Chair Template не найдено ни одного batch с геометрией.');
    let activeBatchCount = 0;

    for (const batchRecord of records) {
      const variants = this.lodGeometryCache.get(batchRecord.geometryUuid);
      const geometry = variants?.medium || batchRecord.sourceGeometry;
      if (!geometry?.attributes?.position) {
        throw new Error('Для одного из mesh-компонентов Lift Chair Template не удалось создать геометрию.');
      }
      const triangleCount = geometryTriangleCount(geometry);
      if (triangleCount <= 0 || triangleCount > CHAIR_LOW_POLY_TRIANGLE_BUDGET) {
        throw new Error('Mesh-компонент кресла превышает допустимый полигональный бюджет.');
      }

      const sourceBatch = batchRecord.mesh;
      batchRecord.group.remove(sourceBatch);
      const lowBatch = new THREE.InstancedMesh(
        geometry, batchRecord.material, batchRecord.capacity
      );
      lowBatch.name = sourceBatch.name.replace('SourceHidden', 'LOW_POLY_2800');
      lowBatch.castShadow = false;
      lowBatch.receiveShadow = sourceBatch.receiveShadow;
      lowBatch.frustumCulled = false;
      lowBatch.count = 0;
      lowBatch.userData = {
        skiLiftOwned: true, skiLiftSharedMaterial: true, skiLiftLowPolyChair: true
      };
      batchRecord.group.add(lowBatch);
      batchRecord.mesh = lowBatch;
      batchRecord.meshes = [lowBatch];
      batchRecord.lowPolyReady = true;
      batchRecord.sourceGeometry = null;
      batchRecord.distances = [0, SKI_LIFT_LOD_DISTANCES.chair[2] || 175];

      if (variants?.far) {
        const farBatch = new THREE.InstancedMesh(
          variants.far, batchRecord.material, batchRecord.capacity
        );
        farBatch.name = sourceBatch.name.replace('SourceHidden', 'LOW_POLY_FAR');
        farBatch.castShadow = false;
        farBatch.receiveShadow = sourceBatch.receiveShadow;
        farBatch.frustumCulled = false;
        farBatch.count = 0;
        farBatch.userData = {
          skiLiftOwned: true, skiLiftSharedMaterial: true, skiLiftLowPolyChair: true
        };
        batchRecord.group.add(farBatch);
        batchRecord.meshes.push(farBatch);
      }

      this._writeLodBatchMatrices(batchRecord, batchRecord.matrices || []);
      activeBatchCount++;
    }

    const removedSourceMeshes = this._removeChairTemplateSourceMeshes(chairRoot, template);
    this.lodStats.chairLowPolyBatchCount = activeBatchCount;
    this.lodStats.chairSourceMeshesRemoved = removedSourceMeshes;
    if (!activeBatchCount || !removedSourceMeshes) {
      throw new Error('Низкополигональные кресла не были полностью активированы из Lift Chair Template.');
    }
  }
  _disableChairBatches(chairRoot, template) {
    for (const batchRecord of this.lodBatchRecords) {
      if (batchRecord.role !== 'chair') continue;
      for (const mesh of batchRecord.meshes || []) {
        batchRecord.group.remove(mesh);
        mesh.count = 0;
        mesh.visible = false;
      }
      batchRecord.meshes = [];
      batchRecord.mesh = null;
      batchRecord.sourceGeometry = null;
      batchRecord.lowPolyReady = false;
    }
    this.lodBatchRecords = this.lodBatchRecords.filter(item => item.role !== 'chair');
    for (const record of this.routeRecords) record.chairBatches = [];
    this.chairBatches = this.chairBatches.filter(record => record.chairBatches?.length);
    this._removeChairTemplateSourceMeshes(chairRoot, template);
    this.lodStats.chairLowPolyBatchCount = 0;
  }
  waitForLods() { return this._lodPromise; }
  _applySkiLiftLodGeometry(geometryId, variants) {
    for (const target of this.stationLodTargets) {
      const matchingMeshes = [];
      target.root.traverse(node => {
        if (node.isMesh && node.geometry?.uuid === geometryId && !node.userData?.skiLiftLodInstalled) {
          matchingMeshes.push(node);
        }
      });
      for (const node of matchingMeshes) {
        const lod = installSkiLiftMeshLod(
          node, variants, SKI_LIFT_LOD_DISTANCES.station
        );
        if (lod) {
          target.record.stationLodMeshes++;
          this.stationLodNodes.push(lod);
        }
      }
    }
    for (const batchRecord of this.lodBatchRecords) {
      if (batchRecord.role === 'chair' ||
          batchRecord.geometryUuid !== geometryId || batchRecord.meshes.length > 1) continue;

      for (const [level, geometry] of [
        ['MEDIUM', variants.medium], ['FAR', variants.far]
      ]) {
        if (!geometry) continue;
        const batch = new THREE.InstancedMesh(
          geometry, batchRecord.material, batchRecord.capacity
        );
        batch.name = batchRecord.mesh.name + '__LOD_' + level;
        batch.castShadow = false;
        batch.receiveShadow = batchRecord.mesh.receiveShadow;
        batch.frustumCulled = false;
        batch.count = 0;
        batch.userData = { skiLiftOwned: true, skiLiftSharedMaterial: true };
        batchRecord.group.add(batch);
        batchRecord.meshes.push(batch);
      }
      this._writeLodBatchMatrices(batchRecord, batchRecord.matrices || []);
    }
  }
  _writeLodBatchMatrices(batchRecord, matrices) {
    batchRecord.matrices = matrices;
    if (batchRecord.role === 'chair' && !batchRecord.lowPolyReady) {
      for (const mesh of batchRecord.meshes || []) {
        mesh.count = 0;
        mesh.visible = false;
      }
      return [];
    }
    return writeSkiLiftInstancedLods(
      batchRecord, matrices,
      this._hasLodCamera ? this._lodCameraPosition : null
    );
  }
  _resolveVerticalDatumCorrection(record,supportTemplate,stationTemplate){
    const terrain=this.terrainHeightSampler;
    const supportClearanceSetting=Number(this.manifest?.settings?.supportLayout?.regular_support_lift_m??0);
    const supportClearance=(Number.isFinite(supportClearanceSetting)?supportClearanceSetting:0)+0.05;
    const stationClearance=0.05;
    const supportBaseValues=supportTemplate?.anchors?.base?.localPositionMeters;
    const stationBaseValues=stationTemplate?.anchors?.base?.localPositionMeters;
    const validPoint=value=>Array.isArray(value)&&value.length===3&&
      value.every(item=>Number.isFinite(Number(item)));
    const supportBase=validPoint(supportBaseValues)
      ?new THREE.Vector3(...supportBaseValues.map(Number)):new THREE.Vector3();
    const stationBase=validPoint(stationBaseValues)
      ?new THREE.Vector3(...stationBaseValues.map(Number)):new THREE.Vector3();
    const sampleMatrix=(values,localPoint,clearance,label,minimumCorrection=0.5,preserveAuthoredHeight=false)=>{
      if(!terrain?.sample||!Array.isArray(values)||values.length!==16||
         !values.every(value=>Number.isFinite(Number(value)))){
        return {correction:0,valid:false,label,reason:'missing-matrix-or-terrain'};
      }
      const matrix=matrixFromMeters(values);
      const base=localPoint.clone().applyMatrix4(matrix);
      const terrainY=terrain.sample(base.x,base.z);
      if(!Number.isFinite(terrainY)){
        return {correction:0,valid:false,label,base:base.toArray(),terrainY:null,reason:'terrain-sample-missed'};
      }
      const requested=terrainY+clearance-base.y;
      // Do not make extreme corrections from an out-of-bounds or mismatched
      // terrain sample. A route may legitimately have no terrain below a bridge.
      const safeRange=Math.abs(requested)<=50;
      const correction=!preserveAuthoredHeight&&Math.abs(requested)>=minimumCorrection&&safeRange?requested:0;
      return {
        correction,valid:true,safeRange,label,base:base.toArray(),terrainY,
        requestedCorrectionMeters:requested,
        residualMeters:base.y-(terrainY+clearance),
        appliedCorrectionMeters:correction,
        reason:preserveAuthoredHeight?'maya-authored-height-preserved':
          (correction?'local-ground-clearance-corrected':
          (safeRange?'already-grounded':'outside-safe-correction-range'))
      };
    };

    const stationSamples=[];
    const entranceSamples=[];
    const houseSamples=[];
    for(const side of ['lower','upper']){
      const station=record.data.stations?.[side]||{};
      const stationSample=sampleMatrix(
        station.worldMatrixMeters,stationBase,stationClearance,side+'-station-base'
      );
      const entranceSample=sampleMatrix(
        station.controllerWorldMatrixMeters,new THREE.Vector3(),stationClearance,side+'-entrance-controller',0.1
      );
      // House matrices are absolute Maya transforms, while the FBX is instanced
      // from a reusable station template. Their coordinate frames are not a safe
      // placement contract. Keep House local to the FBX station root; only its
      // per-end mirror flag is authoritative.
      const houseSample={
        valid:true,correction:0,label:side+'-house-template-relative',
        reason:'house-placement-relative-to-station-template'
      };
      const entranceIsUsable=entranceSample.valid&&entranceSample.safeRange;
      const appliedStationSample=entranceIsUsable?entranceSample:stationSample;
      record.entranceVerticalCorrections[side]=entranceIsUsable
        ?entranceSample.correction:0;
      record.stationVerticalCorrections[side]=appliedStationSample.valid
        ?appliedStationSample.correction:0;
      record.houseVerticalCorrections[side]=record.stationVerticalCorrections[side];
      stationSamples.push({...stationSample,appliedForPlacement:!entranceIsUsable});
      entranceSamples.push({...entranceSample,appliedForPlacement:entranceIsUsable});
      houseSamples.push(houseSample);
    }

    const supportSamples=[];
    const supportProfile=[];
    const branchRanges=record.data.cable?.branchRanges||[];
    const forward=branchRanges.find(item=>String(item.id||'').toLowerCase()==='lower_to_upper')||branchRanges[0]||null;
    const reverse=branchRanges.find(item=>String(item.id||'').toLowerCase()==='upper_to_lower')||branchRanges[1]||null;
    const forwardStart=Number(forward?.startDistanceMeters)||0;
    const forwardEnd=Number(forward?.endDistanceMeters)||record.cableData.length;
    const reverseStart=Number(reverse?.startDistanceMeters);
    const reverseEnd=Number(reverse?.endDistanceMeters);
    const forwardLength=forwardEnd-forwardStart;
    const reverseLength=reverseEnd-reverseStart;
    // The return cable branch is ordered UPPER -> LOWER. A support at fraction
    // t on LOWER -> UPPER therefore maps to fraction (1 - t) on the return
    // branch, not to the same offset from reverseStart.
    const returnDistanceForForward=distance=>{
      if(!Number.isFinite(reverseStart)||!(forwardLength>1e-6)||
         !Number.isFinite(reverseLength)||!(reverseLength>1e-6))return null;
      const t=Math.max(0,Math.min(1,(distance-forwardStart)/forwardLength));
      return reverseStart+(1-t)*reverseLength;
    };
    const addProfile=(distance,correction,source)=>{
      const value=Number(distance);
      if(!Number.isFinite(value)||!Number.isFinite(correction))return;
      supportProfile.push({distanceMeters:value,correctionMeters:correction,source});
    };
    addProfile(forwardStart,record.stationVerticalCorrections.lower,'lower-station');
    addProfile(forwardEnd,record.stationVerticalCorrections.upper,'upper-station');
    if(Number.isFinite(reverseStart))addProfile(reverseStart,record.stationVerticalCorrections.upper,'upper-station-return');
    if(Number.isFinite(reverseEnd))addProfile(reverseEnd,record.stationVerticalCorrections.lower,'lower-station-return');

    for(const [kind,items] of [
      ['regular',record.data.supports?.regular||[]],
      ['stationLead',record.data.supports?.stationLead||[]]
    ]){
      const corrections=[];
      for(let index=0;index<items.length;index++){
        const item=items[index];
        const values=item?.worldMatrixMeters||item?.transform?.worldMatrixMeters;
        // Maya intentionally places the two approach / station-lead towers deep
        // below the terrain so their upper geometry reaches the station entrance.
        // Snapping their Base anchors to the surface lifts them by 9–14 m and
        // destroys that authored alignment. Keep their exact Maya vertical datum.
        const preserveAuthoredHeight=kind==='stationLead';
        const sample=sampleMatrix(
          values,supportBase,supportClearance,kind+'-'+(index+1),0.5,preserveAuthoredHeight
        );
        corrections.push(sample.correction);
        supportSamples.push({...sample,kind,index,side:item?.side||null,
          distanceMeters:Number.isFinite(Number(item?.distanceMeters))?Number(item.distanceMeters):null});
        const distance=Number(item?.distanceMeters);
        if(kind==='regular'&&Number.isFinite(distance)){
          const mainDistance=forwardStart+distance;
          addProfile(mainDistance,sample.correction,'regular-support-'+(index+1));
          const returnDistance=returnDistanceForForward(mainDistance);
          if(returnDistance!==null)addProfile(returnDistance,sample.correction,'regular-support-return-'+(index+1));
        }else if(kind==='stationLead'&&Number.isFinite(distance)){
          const side=String(item?.side||'').toLowerCase();
          if(side==='lower'||side==='upper'){
            const mainDistance=side==='lower'
              ?forwardStart+distance
              :forwardEnd-distance;
            addProfile(mainDistance,sample.correction,side+'-station-lead');
            const returnDistance=returnDistanceForForward(mainDistance);
            if(returnDistance!==null)addProfile(
              returnDistance,sample.correction,side+'-station-lead-return'
            );
          }
        }
      }
      record.supportVerticalCorrections[kind]=corrections;
    }

    // Mirror each tower's local correction onto the return cable branch, then
    // interpolate the offsets along the closed cable polyline. Chairs and cables
    // therefore follow the corrected tower/station heights without shifting
    // already-grounded sections of the route.
    supportProfile.sort((a,b)=>a.distanceMeters-b.distanceMeters);
    const profile=[];
    for(const item of supportProfile){
      const previous=profile[profile.length-1];
      if(previous&&Math.abs(previous.distanceMeters-item.distanceMeters)<0.05){
        previous.correctionMeters=(previous.correctionMeters+item.correctionMeters)*0.5;
        previous.sources.push(item.source);
      }else{
        profile.push({
          distanceMeters:item.distanceMeters,
          correctionMeters:item.correctionMeters,
          sources:[item.source]
        });
      }
    }
    const correctionAt=distance=>{
      if(!profile.length)return 0;
      if(distance<=profile[0].distanceMeters)return profile[0].correctionMeters;
      const last=profile[profile.length-1];
      if(distance>=last.distanceMeters)return last.correctionMeters;
      let lo=0,hi=profile.length-1;
      while(lo+1<hi){
        const mid=(lo+hi)>>1;
        if(profile[mid].distanceMeters<distance)lo=mid;else hi=mid;
      }
      const a=profile[lo],b=profile[hi];
      const span=b.distanceMeters-a.distanceMeters;
      const t=span>1e-8?(distance-a.distanceMeters)/span:0;
      return a.correctionMeters+(b.correctionMeters-a.correctionMeters)*t;
    };
    for(let index=0;index<record.cableData.points.length;index++){
      const correction=correctionAt(record.cableData.cumulative[index]||0);
      record.cableData.points[index].y+=correction;
    }
    record.cableVerticalCorrectionProfile=profile;
    record.verticalDatumCorrectionMeters=0;
    record.groundingDiagnostics={
      source:terrain?.sample?'per-anchor-original-terrain-sampling':'terrain-sampler-unavailable',
      expectedSupportClearanceMeters:supportClearance,
      expectedStationClearanceMeters:stationClearance,
      supportSamples,stationSamples,entranceSamples,houseSamples,
      houseGeometrySamples:[],
      cableProfileSampleCount:profile.length,
      cableProfile:profile
    };
    console.info('[Grade Optimizer WebGPU] Lift grounding by anchor:',{
      route:record.data.name||record.data.id,
      supportCorrections:supportSamples.map(item=>({label:item.label,correctionMeters:item.appliedCorrectionMeters,terrainY:item.terrainY})),
      entranceCorrections:entranceSamples.map(item=>({label:item.label,correctionMeters:item.appliedCorrectionMeters,terrainY:item.terrainY})),
      stationBaseSamples:stationSamples.map(item=>({label:item.label,requestedCorrectionMeters:item.requestedCorrectionMeters,appliedForPlacement:item.appliedForPlacement})),
      housePivotCorrections:houseSamples.map(item=>({label:item.label,correctionMeters:item.appliedCorrectionMeters,terrainY:item.terrainY})),
      cableProfile:profile
    });
  }
  _buildCable(record) {
    const pts = record.cableData.points;
    if (pts.length < 2) return;
    if(typeof this.Line2Class!=='function'||typeof this.Line2NodeMaterialClass!=='function'){
      record.cableBuildSkipReason='renderer-line-classes-not-injected';
      this.loadWarnings.push((record.data.name||record.data.id)+
        ' cable mesh skipped because the active renderer did not supply Line2 / Line2NodeMaterial.');
      return;
    }
    const positions=[];
    for(const point of pts)positions.push(point.x,point.y,point.z);
    const geometry=new LineGeometry();
    geometry.setPositions(positions);
    const material=new this.Line2NodeMaterialClass({
      color:0x111f2a,
      linewidth:2.5,
      worldUnits:false,
      transparent:false,
      alphaToCoverage:false,
      depthTest:true,
      depthWrite:true,
      toneMapped:false
    });
    const mesh=new this.Line2Class(geometry,material);
    mesh.computeLineDistances();
    mesh.name='Lift_Cable_'+(record.data.name||record.data.id);
    mesh.frustumCulled=false;
    mesh.userData.skiLiftOwned=true;
    mesh.userData.cableRepresentation='WebGPU Line2NodeMaterial';
    mesh.userData.lineWidthPixels=2.5;
    record.cableMesh=mesh;
    record.cableLineWidthPixels=2.5;
    // A depth-tested pale casing keeps the cable readable against dark banks.
    const borderMaterial=material.clone();
    borderMaterial.color.setHex(0xe4f1fa);
    borderMaterial.linewidth=4.0;
    borderMaterial.depthWrite=false;
    const border=new this.Line2Class(geometry,borderMaterial);
    border.name=mesh.name+'_rim';
    border.userData.skiLiftOwned=true;
    border.frustumCulled=false;
    border.renderOrder=1;
    mesh.renderOrder=2;
    record.group.add(border,mesh);
  }
  _findTemplateRoot(sourceRoot, template) {
    const wanted = String(template?.rootNodeName || '').split(':').pop().trim();
    if (!wanted) return null;
    let match = null;
    sourceRoot.traverse(node => {
      if (match) return;
      const name = String(node.name || '').split(':').pop();
      if (name === wanted) match = node;
    });
    return match;
  }
  _sampleHouseGeometryGrounding(houseRoot,clearance=0.05){
    const terrain=this.terrainHeightSampler;
    if(!terrain?.sample||!houseRoot)return {
      valid:false,correction:0,reason:'terrain-or-house-unavailable',sampleCount:0
    };
    houseRoot.updateWorldMatrix(true,true);
    const vertices=[];
    const worldPoint=new THREE.Vector3();
    const maxVertices=4096;
    let minY=Infinity;
    houseRoot.traverse(node=>{
      if(!node.isMesh||!node.geometry?.attributes?.position||vertices.length>=maxVertices)return;
      node.updateWorldMatrix(true,false);
      const positions=node.geometry.attributes.position;
      const stride=Math.max(1,Math.ceil(positions.count/Math.max(1,maxVertices-vertices.length)));
      for(let index=0;index<positions.count&&vertices.length<maxVertices;index+=stride){
        worldPoint.fromBufferAttribute(positions,index).applyMatrix4(node.matrixWorld);
        if(!Number.isFinite(worldPoint.x)||!Number.isFinite(worldPoint.y)||!Number.isFinite(worldPoint.z))continue;
        const point={x:worldPoint.x,y:worldPoint.y,z:worldPoint.z};
        vertices.push(point);
        minY=Math.min(minY,point.y);
      }
    });
    if(!vertices.length||!Number.isFinite(minY))return {
      valid:false,correction:0,reason:'house-has-no-sampled-mesh-vertices',
      sampleCount:0
    };
    const bottomBandMeters=0.75;
    const candidates=vertices.filter(point=>point.y<=minY+bottomBandMeters);
    const requested=[];
    const terrainPoints=[];
    for(const point of candidates){
      const terrainY=terrain.sample(point.x,point.z);
      if(!Number.isFinite(terrainY))continue;
      terrainPoints.push({x:point.x,y:terrainY,z:point.z});
      const value=terrainY+clearance-point.y;
      if(Number.isFinite(value)&&Math.abs(value)<=50)requested.push(value);
    }
    if(requested.length<3)return {
      valid:false,correction:0,reason:'insufficient-bottom-vertices-over-terrain',
      minWorldY:minY,bottomBandMeters,candidateVertexCount:candidates.length,
      sampleCount:requested.length
    };

    // Fit a least-squares plane to the real terrain samples under the House.
    // The fitted normal lets the terminal cabin follow the local piste pitch;
    // a vertical-only snap cannot close a metre-scale gap across an inclined pad.
    let terrainPlaneNormalWorld=null;
    let terrainPlaneRmsMeters=null;
    let terrainSlopeDegrees=0;
    if(terrainPoints.length>=3){
      const count=terrainPoints.length;
      const meanX=terrainPoints.reduce((sum,p)=>sum+p.x,0)/count;
      const meanY=terrainPoints.reduce((sum,p)=>sum+p.y,0)/count;
      const meanZ=terrainPoints.reduce((sum,p)=>sum+p.z,0)/count;
      let xx=0,xz=0,zz=0,xy=0,zy=0;
      for(const point of terrainPoints){
        const dx=point.x-meanX,dz=point.z-meanZ,dy=point.y-meanY;
        xx+=dx*dx;xz+=dx*dz;zz+=dz*dz;
        xy+=dx*dy;zy+=dz*dy;
      }
      const determinant=xx*zz-xz*xz;
      if(Math.abs(determinant)>1e-8){
        const slopeX=(xy*zz-zy*xz)/determinant;
        const slopeZ=(zy*xx-xy*xz)/determinant;
        const normal=new THREE.Vector3(-slopeX,1,-slopeZ).normalize();
        let squaredResidual=0;
        for(const point of terrainPoints){
          const predicted=meanY+slopeX*(point.x-meanX)+slopeZ*(point.z-meanZ);
          const residual=point.y-predicted;
          squaredResidual+=residual*residual;
        }
        terrainPlaneNormalWorld=normal.toArray();
        terrainPlaneRmsMeters=Math.sqrt(squaredResidual/count);
        terrainSlopeDegrees=Math.atan(Math.hypot(slopeX,slopeZ))*180/Math.PI;
      }
    }

    requested.sort((a,b)=>a-b);
    const middle=Math.floor(requested.length/2);
    const median=requested.length%2
      ?requested[middle]:(requested[middle-1]+requested[middle])*0.5;
    // Adapt to the dominant error direction. When most lower geometry floats
    // (negative required offsets), move down far enough to close the daylight.
    // When most geometry is buried (positive offsets), use a slightly lower
    // percentile to avoid lifting the opposite edge too far above the ground.
    const correctionPercentile=median>=0?0.55:0.90;
    const correctionIndex=Math.floor((requested.length-1)*(1-correctionPercentile));
    const requestedCorrection=requested[correctionIndex];
    const maxCorrectionMeters=4;
    const correction=Math.abs(requestedCorrection)>=0.04&&
      Math.abs(requestedCorrection)<=maxCorrectionMeters?requestedCorrection:0;
    return {
      valid:true,correction,requestedCorrectionMeters:requestedCorrection,
      medianRequestedCorrectionMeters:median,
      correctionPercentile,targetClearanceMeters:clearance,
      minWorldY:minY,bottomBandMeters,candidateVertexCount:candidates.length,
      sampleCount:requested.length,
      correctionSpreadMeters:requested[requested.length-1]-requested[0],
      maxCorrectionMeters,
      terrainPlaneNormalWorld,terrainPlaneRmsMeters,terrainSlopeDegrees,
      terrainPlaneSampleCount:terrainPoints.length,
      reason:correction?'house-bottom-geometry-grounded':'house-bottom-geometry-already-grounded'
    };
  }
  _buildStations(record, sourceRoot, template) {
    sourceRoot.updateWorldMatrix(true, true);
    const sourceTemplateRoot = this._findTemplateRoot(sourceRoot, template);
    if (!sourceTemplateRoot) {
      this.loadWarnings.push('Не найден узел Station template: ' + String(template?.rootNodeName || '(имя не экспортировано)'));
      return;
    }
    sourceTemplateRoot.updateWorldMatrix(true, false);
    // The station template subtree is sufficient. Cancel its local root transform
    // in the placement wrapper so every child mesh keeps exactly the same world pose
    // as when the whole FBX asset root was cloned.
    const inverseSourceTemplateLocal = sourceTemplateRoot.matrix.clone().invert();
    const unitScale = clamp(template?.assetUnitScaleToMeters, 0.000001, 1000, 0.01);
    const localUnitsToMeters = new THREE.Matrix4().makeScale(unitScale, unitScale, unitScale);
    for (const side of ['lower', 'upper']) {
      const item = record.data.stations?.[side];
      if (!item?.worldMatrixMeters) continue;
      const clone = sourceTemplateRoot.clone(true);
      clone.name = 'Lift_' + side.toUpperCase() + '_Station';
      clone.traverse(node => {
        node.visible = true;
        if (node.isMesh) { node.material = this.finishes.apply(node); node.castShadow = false; node.receiveShadow = true; }
      });
      // The exported FBX keeps the Maya hierarchy. Match its actual imported template
      // root, convert the template's local scene units to metres, then apply the
      // per-station world matrix. This preserves the Station root's scale and pivot.
      const stationWorld=matrixFromMeters(item.worldMatrixMeters);
      stationWorld.elements[13]+=record.stationVerticalCorrections?.[side]||0;
      const placement = stationWorld
        .multiply(localUnitsToMeters)
        .multiply(inverseSourceTemplateLocal);
      const wrapper = new THREE.Group();
      wrapper.name = 'Lift_' + side.toUpperCase() + '_Placement';
      wrapper.matrixAutoUpdate = false; wrapper.matrix.copy(placement); wrapper.matrixWorldNeedsUpdate = true; wrapper.add(clone);
      record.group.add(wrapper);
      record.stationPlacements++;
      this.stationLodTargets.push({ root: clone, record });
      clone.updateWorldMatrix(true, true);
      const templateHouseScaleX = Number(template?.houseScaleX ?? 1) || 1;
      let houseFound = false;
      clone.traverse(node => {
        if (String(node.name || '').split(':').pop().toLowerCase() !== 'house') return;
        houseFound = true;

        // New Maya exports carry both the station root and House world matrices.
        // Convert them to the placed FBX station's local frame before applying:
        // the relative matrix preserves the per-instance side offset and mirror
        // without importing absolute resort-world coordinates into the clone.
        const houseWorldValues = item.houseWorldMatrixMeters;
        const hasStationRelativeHouseMatrix =
          item.houseMirrored === true &&
          Array.isArray(item.worldMatrixMeters) && item.worldMatrixMeters.length === 16 &&
          item.worldMatrixMeters.every(value => Number.isFinite(Number(value))) &&
          Array.isArray(houseWorldValues) && houseWorldValues.length === 16 &&
          houseWorldValues.every(value => Number.isFinite(Number(value))) &&
          !!node.parent;

        let housePlacementSource = 'station-fbx-template-relative';
        if (hasStationRelativeHouseMatrix) {
          clone.updateWorldMatrix(true, true);
          node.parent.updateWorldMatrix(true, false);

          const targetHouseWorld = matrixFromMeters(houseWorldValues).multiply(localUnitsToMeters);
          targetHouseWorld.elements[13] += record.stationVerticalCorrections?.[side] || 0;

          // The Maya House matrix already contains the full authored world pose.
          // Detach House from the imported FBX hierarchy and make it a direct child
          // of the placed station root. This avoids applying an extra inherited
          // FBX parent/CAD scale when the mirrored station is moved to the opposite side.
          // House world matrices are already expressed in the resort's Maya
          // working-world frame. Keep mirrored Houses as siblings of the station
          // wrapper and express them relative to the route group, not the FBX root.
          // This bypasses inherited FBX template pivots and unit-scale ancestors.
          const houseParent = record.group;
          houseParent.updateWorldMatrix(true, false);
          const targetHouseLocal = houseParent.matrixWorld.clone().invert().multiply(targetHouseWorld);
          if (node.parent !== houseParent) {
            node.parent?.remove(node);
            houseParent.add(node);
          }
          node.name = 'Lift_' + side.toUpperCase() + '_House';

          node.matrixAutoUpdate = false;
          node.matrix.copy(targetHouseLocal);
          node.matrix.decompose(node.position, node.quaternion, node.scale);
          node.matrixAutoUpdate = false;
          node.matrixWorldNeedsUpdate = true;
          node.updateWorldMatrix(false, true);
          housePlacementSource = 'maya-station-relative-house-matrix';
        } else {
          // Legacy lift manifests may not include a per-instance House matrix.
          // Preserve their previous template-relative mirror behavior.
          const targetScaleSign = item.houseMirrored
            ? -Math.sign(templateHouseScaleX)
            : Math.sign(templateHouseScaleX);
          if (Math.sign(node.scale.x || 1) !== targetScaleSign) {
            const center = geometryBoundsCenterInLocalSpace(node);
            mirrorObjectAroundLocalPivot(node, center);
          }
          node.updateWorldMatrix(true, true);
        }

        let geometrySample=this._sampleHouseGeometryGrounding(node,0.05);
        let appliedTerrainTiltDegrees=0;
        const maxTerrainTiltDegrees=30;
        if(geometrySample.valid&&geometrySample.terrainPlaneNormalWorld&&
           Number.isFinite(geometrySample.terrainPlaneRmsMeters)&&
           geometrySample.terrainPlaneRmsMeters<=0.35&&
           geometrySample.terrainSlopeDegrees>=1&&
           geometrySample.terrainSlopeDegrees<=maxTerrainTiltDegrees&&node.parent){
          node.parent.updateWorldMatrix(true,false);
          node.updateWorldMatrix(true,false);
          const targetUp=new THREE.Vector3(...geometrySample.terrainPlaneNormalWorld).normalize();
          const currentUp=new THREE.Vector3(0,1,0).transformDirection(node.matrixWorld).normalize();
          const tiltQuaternion=new THREE.Quaternion().setFromUnitVectors(currentUp,targetUp);
          const pivot=new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
          const tiltAroundPivot=new THREE.Matrix4().makeTranslation(pivot.x,pivot.y,pivot.z)
            .multiply(new THREE.Matrix4().makeRotationFromQuaternion(tiltQuaternion))
            .multiply(new THREE.Matrix4().makeTranslation(-pivot.x,-pivot.y,-pivot.z));
          const tiltedWorld=tiltAroundPivot.multiply(node.matrixWorld.clone());
          const tiltedLocal=node.parent.matrixWorld.clone().invert().multiply(tiltedWorld);
          node.matrixAutoUpdate=false;
          node.matrix.copy(tiltedLocal);
          node.matrixWorldNeedsUpdate=true;
          node.updateWorldMatrix(false,true);
          appliedTerrainTiltDegrees=geometrySample.terrainSlopeDegrees;
          // Re-sample after tilting so the final vertical correction uses the
          // newly conformed footprint, not the original horizontal base.
          geometrySample=this._sampleHouseGeometryGrounding(node,0.05);
        }
        const geometryCorrection=geometrySample.valid?geometrySample.correction:0;
        record.houseGeometryVerticalCorrections[side]=geometryCorrection;
        if(geometryCorrection&&node.parent){
          node.parent.updateWorldMatrix(true,false);
          node.updateWorldMatrix(true,false);
          const correctedWorld=node.matrixWorld.clone();
          correctedWorld.elements[13]+=geometryCorrection;
          const correctedLocal=node.parent.matrixWorld.clone().invert().multiply(correctedWorld);
          node.matrixAutoUpdate=false;
          node.matrix.copy(correctedLocal);
          node.matrixWorldNeedsUpdate=true;
          node.updateWorldMatrix(false,true);
          record.houseVerticalCorrections[side]=(record.houseVerticalCorrections[side]||0)+geometryCorrection;
        }

        const houseBounds=new THREE.Box3().setFromObject(node);
        if(!houseBounds.isEmpty()){
          record.stationHouseAnchors[side]=houseBounds.getCenter(new THREE.Vector3()).toArray();
        }
        record.groundingDiagnostics.houseGeometrySamples.push({
          side,...geometrySample,appliedCorrectionMeters:geometryCorrection,
          placementSource:housePlacementSource,
          appliedTerrainTiltDegrees,
          maxTerrainTiltDegrees
        });
      });
      if (!houseFound) {
        this.loadWarnings.push('House node is missing from the ' + side + ' station FBX template.');
      }
    }
  }
  _buildInstancedTemplate(record, sourceRoot, template, placements, label) {
    if (!placements.length) return [];
    sourceRoot.updateWorldMatrix(true, true);
    // The Maya Base anchor is authoritative. Keep its exact X/Z even when it
    // lies inside a footprint or between the support feet: snapping to the nearest
    // triangle surface shifts the whole tower sideways by the anchor-to-foot gap.
    const values = template?.anchors?.base?.localPositionMeters;
    const validAnchor = Array.isArray(values) && values.length === 3 &&
      values.every(value => Number.isFinite(Number(value)));
    const target = validAnchor
      ? new THREE.Vector3(Number(values[0]), Number(values[1]), Number(values[2]))
        .applyMatrix4(matrixFromMeters(template?.transform?.worldMatrixMeters))
      : null;
    if (!validAnchor) this.loadWarnings.push(label + ' template has no valid base anchor; placements use the template origin.');
    const templateRoot = this._findTemplateRoot(sourceRoot, template);
    if (!templateRoot) {
      this.loadWarnings.push('Не найден узел ' + label + ' template: ' + String(template?.rootNodeName || '(имя не экспортировано)'));
      return [];
    }
    const result = [], templates = meshNodes(templateRoot);
    if (!templates.length) {
      this.loadWarnings.push(label + ' template contains no mesh geometry.');
      return result;
    }
    record.supportAnchorResidualMeters = null;
    record.supportAnchorPointMeters = target?.toArray() || null;
    for (const sourceMesh of templates) {
      const meshWorld = sourceMesh.matrixWorld.clone();
      // Keep the triangle-surface distance as a diagnostic only. It must never
      // replace the captured centreline anchor used to place the tower.
      const surfaceHit = target ? nearestGeometryPoint(sourceMesh, target) : null;
      if (surfaceHit) {
        record.supportAnchorResidualMeters = Math.min(
          record.supportAnchorResidualMeters ?? Infinity,
          surfaceHit.residualMeters
        );
        if (surfaceHit.residualMeters > 2) {
          this.loadWarnings.push(
            label + ' Maya base anchor is ' + surfaceHit.residualMeters.toFixed(2) +
            ' m from the nearest loaded FBX surface; the exact anchor is retained.'
          );
        }
      }
      const anchorWorld = target || new THREE.Vector3();
      const anchorToOrigin = new THREE.Matrix4().makeTranslation(-anchorWorld.x, -anchorWorld.y, -anchorWorld.z);
      const batch = new THREE.InstancedMesh(sourceMesh.geometry, this.finishes.apply(sourceMesh), placements.length);
      batch.name = 'Lift_' + label;
      batch.castShadow = false;
      batch.receiveShadow = true;
      batch.frustumCulled = false;
      const instanceMatrices = [];
      for (let i = 0; i < placements.length; i++) {
        const instanceMatrix = placements[i].clone().multiply(anchorToOrigin).multiply(meshWorld);
        instanceMatrices.push(instanceMatrix);
        batch.setMatrixAt(i, instanceMatrix);
      }
      batch.instanceMatrix.needsUpdate = true;
      sourceMesh.geometry.computeBoundingBox?.();
      sourceMesh.geometry.computeBoundingSphere?.();
      batch.computeBoundingBox();
      batch.computeBoundingSphere();
      record.group.add(batch);
      const batchRecord = {
        mesh: batch, meshes: [batch], matrices: instanceMatrices,
        geometryUuid: sourceMesh.geometry.uuid, material: batch.material,
        capacity: placements.length, group: record.group, record, role: 'support',
        distances: SKI_LIFT_LOD_DISTANCES.support,
        lodCenter: sourceMesh.geometry.boundingSphere?.center?.clone() || new THREE.Vector3()
      };
      record.supportLodBatchRecords.push(batchRecord);
      this.lodBatchRecords.push(batchRecord);
      result.push(batch);
    }
    return result;
  }
  _buildCorridors(record) {
    const terrain = this.terrain;
    if (!terrain) return;
    const route = record.data || {};
    // Terrain Stage in Maya is generated from the LOWER / UPPER controller
    // transforms, not from the child station-geometry roots. Their pivots can be
    // tens of metres apart, so never substitute station.worldMatrixMeters here.
    const lowerValues = route.stations?.lower?.controllerWorldMatrixMeters;
    const upperValues = route.stations?.upper?.controllerWorldMatrixMeters;
    const validWorldMatrix = values => Array.isArray(values) && values.length === 16 &&
      values.every(value => Number.isFinite(Number(value)));
    if (!validWorldMatrix(lowerValues) || !validWorldMatrix(upperValues)) {
      const reason = 'missing finite LOWER / UPPER controllerWorldMatrixMeters; ' +
        're-run GO DIAGNOSTICS with Lift Station Builder 1.5.40 and re-export ski-lifts.json';
      record.terrainCorridorSkipReason = reason;
      this.loadWarnings.push((route.name || route.id || 'Lift') +
        ' terrain corridors skipped: ' + reason + '. Station geometry transforms are not valid substitutes.');
      return;
    }
    const lowerMatrix = matrixFromMeters(lowerValues);
    const upperMatrix = matrixFromMeters(upperValues);
    const start = new THREE.Vector3().setFromMatrixPosition(lowerMatrix);
    const finish = new THREE.Vector3().setFromMatrixPosition(upperMatrix);
    const dx = finish.x - start.x, dz = finish.z - start.z;
    const horizontalLength = Math.hypot(dx, dz);
    if (!(horizontalLength > 1e-5)) {
      this.loadWarnings.push((route.name || route.id || 'Lift') +
        ' has coincident station X/Z positions; terrain corridors were skipped.');
      return;
    }

    const fallback = this.manifest?.settings?.terrainCorridorDefaults || {};
    const corridor = route.terrainCorridor || {};
    const width5 = clamp(corridor.width5Meters ?? fallback.width_5_m, 0.1, 10000, 5);
    const width20 = clamp(corridor.width20Meters ?? fallback.width_20_m, 0.1, 10000, 20);
    const alongStep = clamp(corridor.alongStepMeters ?? fallback.along_step_m, 0.5, 100, 5);
    const acrossStep = clamp(corridor.acrossStepMeters ?? fallback.across_step_m, 0.25, 10, 0.5);
    if (!this.terrainHeightSampler) {
      this.loadWarnings.push((route.name || route.id || 'Lift') +
        ' has no usable terrain height index; terrain corridors were skipped.');
      return;
    }
    const sampleHeight = (x, z) => this.terrainHeightSampler.sample(x, z);

    const lowerTerrainY = sampleHeight(start.x, start.z);
    const upperTerrainY = sampleHeight(finish.x, finish.z);
    if (!Number.isFinite(lowerTerrainY) || !Number.isFinite(upperTerrainY)) {
      this.loadWarnings.push((route.name || route.id || 'Lift') +
        ' terrain does not cover both station controller endpoints; terrain corridors were skipped.');
      return;
    }

    const sampleCount = Math.max(2, Math.ceil(horizontalLength / alongStep));
    const perpendicularX = -dz / horizontalLength;
    const perpendicularZ = dx / horizontalLength;
    const surfaceLift = 0.075;
    // Station-controller Y is not a terrain elevation: it may be many metres
    // above the ground (for example, a station platform or an authored locator).
    // Controllers define only the corridor's horizontal X/Z axis. Every corridor
    // vertex must conform directly to the sampled terrain surface.
    record.terrainCorridorAxis = {
      source: 'mayaStationControllers',
      lowerControllerMeters: start.toArray(),
      upperControllerMeters: finish.toArray()
    };
    record.terrainCorridorVerticalCorrectionsMeters = [0, 0];
    record.terrainCorridorControllerClearanceMeters = [
      start.y+(record.stationVerticalCorrections?.lower||0) - lowerTerrainY,
      finish.y+(record.stationVerticalCorrections?.upper||0) - upperTerrainY
    ];
    const zones = [
      { key: 'clearing20m', name: '20m_CLEARING_ZONE', width: width20,
        color: 0x2e9ef3, opacity: 0.30, renderOrder: 20 },
      { key: 'support5m', name: '5m_SUPPORT_ZONE', width: width5,
        color: 0xff941f, opacity: 0.48, renderOrder: 21 }
    ];

    for (const zone of zones) {
      const acrossCount = Math.max(1, Math.ceil(zone.width / acrossStep));
      const columns = acrossCount + 1;
      const positions = [];
      const valid = [];
      const indices = [];
      for (let row = 0; row <= sampleCount; row++) {
        const t = row / sampleCount;
        const centerX = start.x + dx * t;
        const centerZ = start.z + dz * t;
        for (let column = 0; column <= acrossCount; column++) {
          const offset = -0.5 * zone.width + zone.width * column / acrossCount;
          const x = centerX + perpendicularX * offset;
          const z = centerZ + perpendicularZ * offset;
          const terrainY = sampleHeight(x, z);
          const isValid = Number.isFinite(terrainY);
          valid.push(isValid);
          positions.push(x, isValid ? terrainY + surfaceLift : 0, z);
        }
      }
      for (let row = 0; row < sampleCount; row++) {
        for (let column = 0; column < acrossCount; column++) {
          const a = row * columns + column;
          const b = (row + 1) * columns + column;
          const c = a + 1;
          const d = b + 1;
          if (!valid[a] || !valid[b] || !valid[c] || !valid[d]) continue;
          indices.push(a, b, c, c, b, d);
        }
      }
      if (!indices.length) {
        this.loadWarnings.push((route.name || route.id || 'Lift') +
          ' has no covered terrain samples for ' + zone.name + '.');
        continue;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const material = new THREE.MeshBasicMaterial({
        color: zone.color, transparent: true, opacity: zone.opacity,
        side: THREE.DoubleSide, depthWrite: false, polygonOffset: true,
        polygonOffsetFactor: -1, polygonOffsetUnits: -1
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'Lift_' + zone.name + '_' + (route.name || route.id || route.pairId);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = zone.renderOrder;
      mesh.userData.skiLiftOwned = true;
      mesh.userData.skiLiftCorridorType = zone.key;
      mesh.userData.fullWidthMeters = zone.width;
      record.group.add(mesh);
      record.terrainCorridorMeshes.push(mesh);
    }
    record.terrainCorridorSettings = {
      width5Meters: width5, width20Meters: width20,
      alongStepMeters: alongStep, acrossStepMeters: acrossStep,
      source: corridor.source || 'default'
    };
  }
  _buildSupports(record, sourceRoot, template) {
    const data = record.data.supports || {};
    sourceRoot.updateWorldMatrix(true, true);
    const anchorValues = template?.anchors?.base?.localPositionMeters;
    const validAnchor = Array.isArray(anchorValues) && anchorValues.length === 3 &&
      anchorValues.every(value => Number.isFinite(Number(value)));
    const baseAnchorLocal = validAnchor
      ? new THREE.Vector3(Number(anchorValues[0]), Number(anchorValues[1]), Number(anchorValues[2]))
      : new THREE.Vector3();
    if (!validAnchor) {
      this.loadWarnings.push((record.data.name || record.data.id) +
        ' support template has no valid Maya Base anchor; the root origin will be used as a fallback.');
    }

    const placements = [], details = [];
    const regular = data.regular || [];
    const stationLead = data.stationLead || [];
    record.supportGroundSnapCount = 0;
    record.supportGroundMissCount = 0;
    record.supportHeightScaleCount = 0;
    record.supportCenterlineSnapCount = 0;
    record.supportBaseAnchorPlacementCount = 0;
    record.supportScalePreservedCount = 0;
    record.stationLeadBaseHeightPreservedCount = 0;
    record.stationLeadScalePreservedCount = 0;

    for (const [kind, items] of [['regular', regular], ['stationLead', stationLead]]) {
      for (let itemIndex=0;itemIndex<items.length;itemIndex++) {
        const item=items[itemIndex];
        const transform = item.worldMatrixMeters || item.transform?.worldMatrixMeters;
        if (!Array.isArray(transform) || transform.length !== 16 ||
            transform.some(value => !Number.isFinite(Number(value)))) {
          this.loadWarnings.push((record.data.name || record.data.id) +
            ' has a ' + kind + ' support without a valid Maya world matrix.');
          continue;
        }

        // Maya's transform is the support ROOT transform, not the physical Base.
        // Transform the actual saved Base anchor through that full matrix. Rebase
        // the instanced FBX at this point while preserving every authored linear
        // matrix element (rotation, non-uniform scale and shear).
        const sourceMatrix = matrixFromMeters(transform);
        const itemCorrection=record.supportVerticalCorrections?.[kind]?.[itemIndex]||0;
        sourceMatrix.elements[13]+=itemCorrection;
        const baseWorld = validAnchor
          ? baseAnchorLocal.clone().applyMatrix4(sourceMatrix)
          : new THREE.Vector3().setFromMatrixPosition(sourceMatrix);
        const placement = sourceMatrix.clone();
        placement.setPosition(baseWorld);
        placements.push(placement);

        const sourceScale = [
          Math.hypot(sourceMatrix.elements[0], sourceMatrix.elements[1], sourceMatrix.elements[2]),
          Math.hypot(sourceMatrix.elements[4], sourceMatrix.elements[5], sourceMatrix.elements[6]),
          Math.hypot(sourceMatrix.elements[8], sourceMatrix.elements[9], sourceMatrix.elements[10])
        ];
        details.push({
          kind,
          side: item.side || null,
          distanceMeters: Number.isFinite(Number(item.distanceMeters))
            ? Number(item.distanceMeters) : null,
          sourceRootOriginMeters: [
            sourceMatrix.elements[12], sourceMatrix.elements[13], sourceMatrix.elements[14]
          ],
          baseAnchorLocalMeters: baseAnchorLocal.toArray(),
          baseAnchorWorldMeters: baseWorld.toArray(),
          placedBaseMeters: baseWorld.toArray(),
          verticalGroundCorrectionMeters:itemCorrection,
          sourceScale,
          placementMatrixElements: placement.toArray(),
          sourceMatrixElements: sourceMatrix.toArray(),
          heightScaleY: 1,
          verticalBaseHeightPreserved: Math.abs(itemCorrection)<0.001,
          verticalScalePreserved: true,
          scalePreserved: true
        });
        record.supportBaseAnchorPlacementCount++;
        record.supportScalePreservedCount++;
        if (kind === 'stationLead') {
          record.stationLeadBaseHeightPreservedCount++;
          record.stationLeadScalePreservedCount++;
        }
      }
    }

    record.supportPlacementDetails = details;
    record.supportPlacements = placements.length;
    record.supportBatches = this._buildInstancedTemplate(record, sourceRoot, template, placements, 'Support');

    // Invisible 3 m collision cubes centred on the authored support Base anchors.
    const cubeSizeMeters = clamp(template?.collisionCubeSizeMeters, 1, 6, 3);
    const halfCube = cubeSizeMeters * 0.5;
    record.supportCollisionBoxes = details.map(detail => {
      const [x, y, z] = detail.baseAnchorWorldMeters;
      return {
        minX: x - halfCube, maxX: x + halfCube,
        minZ: z - halfCube, maxZ: z + halfCube,
        minY: y - halfCube, maxY: y + halfCube,
        center: [x, y, z],
        sizeMeters: cubeSizeMeters,
        routeId: String(record.data.id),
        supportKind: detail.kind
      };
    });
  }
  _buildChairs(record, sourceRoot, template) {
    const anchors = template?.anchors || {};
    const attach = anchors.attach?.localPositionMeters, front = anchors.front?.localPositionMeters, rear = anchors.rear?.localPositionMeters;
    if (!Array.isArray(attach) || !Array.isArray(front)) return;
    record.chairAnchors = { attach, front, rear: Array.isArray(rear) ? rear : null };
    record.chairSeatDropMeters = clamp(template?.passengerSeatDropMeters, 1, 4, 2.1);
    record.branchPlacements = placementsForRoute(record.data, this.settings, true);
    record.chairBatches = [];
    sourceRoot.updateWorldMatrix(true, true);
    const sourceTemplateRoot = this._findTemplateRoot(sourceRoot, template);
    if (!sourceTemplateRoot) {
      this.loadWarnings.push('Не найден узел Chair template: ' + String(template?.rootNodeName || '(имя не экспортировано)'));
      return;
    }
    const inverseTemplate = matrixFromMeters(template?.transform?.worldMatrixMeters).invert();
    for (const sourceMesh of meshNodes(sourceTemplateRoot)) {
      const batch = new THREE.InstancedMesh(sourceMesh.geometry, this.finishes.apply(sourceMesh), 1000);
      batch.name = 'Lift_Chairs_SourceHidden_' + (record.data.name || record.data.id);
      batch.castShadow = false; batch.receiveShadow = true;
      batch.visible = false;
      batch.count = 0;
      batch.userData = { skiLiftOwned: true, skiLiftSharedMaterial: true, skiLiftChairSourceStaging: true };
      const batchRecord = {
        mesh: batch, meshes: [batch], matrices: [], geometryUuid: sourceMesh.geometry.uuid,
        sourceGeometry: sourceMesh.geometry,
        material: batch.material, capacity: 1000, group: record.group, record,
        role: 'chair', lowPolyReady: false, distances: SKI_LIFT_LOD_DISTANCES.chair,
        lodCenter: sourceMesh.geometry.boundingSphere?.center?.clone() || new THREE.Vector3(),
        inverseTemplate, sourceMeshWorld: sourceMesh.matrixWorld.clone()
      };
      record.chairBatches.push(batchRecord);
      this.lodBatchRecords.push(batchRecord);
      record.group.add(batch);
    }
    this._updateRouteChairs(record, 0);
    this.chairBatches.push(record);
  }
  _updateRouteChairs(record, travelDistance) {
    if (!record.chairBatches?.length || !record.chairAnchors) return;
    const length = record.cableData.length;
    if (length <= 0) return;
    const positions = record.branchPlacements || [];
    for (const batchRecord of record.chairBatches) {
      const count = Math.min(positions.length, batchRecord.capacity);
      const matrices = [];
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const distance = ((positions[i] + travelDistance) % length + length) % length;
        const sample = samplePolyline(record.cableData, distance);
        matrix.copy(chairPlacementMatrix(
          sample.position, sample.tangent, record.chairAnchors,
          effectiveChairInvertFront(record.data.chairDistributionAtExport)
        ))
          .multiply(batchRecord.inverseTemplate).multiply(batchRecord.sourceMeshWorld);
        matrices.push(matrix.clone());
      }
      this._writeLodBatchMatrices(batchRecord, matrices);
    }
  }
  _rebuildAllChairs() {
    for (const record of this.routeRecords) {
      if (!record.chairBatches?.length) continue;
      record.branchPlacements = placementsForRoute(
        record.data, this.settings, !this.routeDistributionOverrides
      );
      if (record.branchPlacements.length > 1000) throw new Error('На одном подъёмнике допустимо не более 500 кресел на каждую ветвь.');
      record.chairBatches.forEach(item => { item.mesh.count = record.branchPlacements.length; });
      this._updateRouteChairs(record, record.chairPhase);
    }
  }
  getSupportCollisionBoxes() {
    if (!this.root.visible) return [];
    const boxes = [];
    for (const record of this.routeRecords) {
      if (!record.visible || !record.group.visible || !record.supportCollisionBoxes?.length) continue;
      boxes.push(...record.supportCollisionBoxes);
    }
    return boxes;
  }
  getPassengerPose(ride) {
    if (!this.lodStats.chairLowPolyReady) return null;
    const routeId = String(ride?.routeId || '');
    const chairIndex = Math.floor(Number(ride?.chairIndex));
    const record = this.routeRecords.find(item => String(item.data.id) === routeId);
    if (!record || !record.chairBatches?.length || !record.chairAnchors ||
        !Number.isInteger(chairIndex) || chairIndex < 0 ||
        chairIndex >= record.branchPlacements.length || !(record.cableData.length > 0)) return null;
    const distance = ((record.branchPlacements[chairIndex] + record.chairPhase) % record.cableData.length +
      record.cableData.length) % record.cableData.length;
    const sample = samplePolyline(record.cableData, distance);
    const chairMatrix = chairPlacementMatrix(
      sample.position, sample.tangent, record.chairAnchors,
      effectiveChairInvertFront(record.data.chairDistributionAtExport)
    );
    const attach = new THREE.Vector3(...record.chairAnchors.attach);
    const seatLocal = attach.clone();
    seatLocal.y -= Number(record.chairSeatDropMeters) || 2.1;
    const seatPosition = seatLocal.applyMatrix4(chairMatrix);
    return {
      routeId,
      routeName: record.data.name || record.data.id,
      chairIndex,
      stationSide: ride?.stationSide === 'upper' ? 'upper' : 'lower',
      cableDistanceMeters: distance,
      cablePosition: sample.position.clone(),
      seatPosition,
      tangent: sample.tangent.clone().multiplyScalar(record.travelDirection).normalize(),
      quaternion: new THREE.Quaternion().setFromRotationMatrix(chairMatrix),
      speedMps: this.settings.speedKmh / 3.6
    };
  }
  findStationBoardingCandidate(worldPosition, {
    stationRadiusMeters = 10,
    maxChairDistanceMeters = 70
  } = {}) {
    if (!this.lodStats.chairLowPolyReady || !this.root.visible || !worldPosition?.isVector3) return null;
    const candidates = [];
    for (const record of this.routeRecords) {
      if (!record.visible || !record.group.visible || !record.chairBatches?.length ||
          !record.chairAnchors || !record.branchPlacements.length) continue;
      for (const side of ['lower', 'upper']) {
        const station = record.data.stations?.[side] || {};
        const anchorSources = [
          ['controller', station.controllerWorldMatrixMeters],
          ['house', record.stationHouseAnchors?.[side]],
          ['stationRoot', station.worldMatrixMeters]
        ];
        const anchors = [];
        for (const [kind, values] of anchorSources) {
          const isHousePoint=kind==='house'&&Array.isArray(values)&&values.length===3&&
            values.every(value=>Number.isFinite(Number(value)));
          const isWorldMatrix=kind!=='house'&&Array.isArray(values)&&values.length===16&&
            values.every(value=>Number.isFinite(Number(value)));
          if(!isHousePoint&&!isWorldMatrix)continue;
          const position=isHousePoint
            ?new THREE.Vector3(...values.map(Number))
            :new THREE.Vector3(Number(values[12]),Number(values[13]),Number(values[14]));
          if(kind!=='house')position.y+=record.stationVerticalCorrections?.[side]||0;
          if(anchors.some(anchor=>anchor.position.distanceToSquared(position)<0.01))continue;
          anchors.push({kind,position});
        }
        let bestAnchorCandidate = null;
        for (const anchor of anchors) {
          const stationDistanceMeters = Math.hypot(
            worldPosition.x - anchor.position.x, worldPosition.z - anchor.position.z
          );
          if (stationDistanceMeters > stationRadiusMeters) continue;
          let nearestChair = null;
          for (let chairIndex = 0; chairIndex < record.branchPlacements.length; chairIndex++) {
            const pose = this.getPassengerPose({
              routeId: record.data.id, chairIndex, stationSide: side
            });
            if (!pose) continue;
            const chairDistanceMeters = pose.cablePosition.distanceTo(anchor.position);
            if (chairDistanceMeters > maxChairDistanceMeters) continue;
            if (!nearestChair || chairDistanceMeters < nearestChair.chairDistanceMeters) {
              nearestChair = { chairIndex, chairDistanceMeters };
            }
          }
          if (!nearestChair) continue;
          if (!bestAnchorCandidate ||
              stationDistanceMeters < bestAnchorCandidate.stationDistanceMeters ||
              (stationDistanceMeters === bestAnchorCandidate.stationDistanceMeters &&
               nearestChair.chairDistanceMeters < bestAnchorCandidate.chairDistanceMeters)) {
            bestAnchorCandidate = {
              routeId: String(record.data.id),
              routeName: record.data.name || record.data.id,
              stationSide: side,
              stationAnchorKind: anchor.kind,
              stationAnchorPositionMeters: anchor.position.toArray(),
              stationDistanceMeters,
              chairDistanceMeters: nearestChair.chairDistanceMeters,
              chairIndex: nearestChair.chairIndex
            };
          }
        }
        if (bestAnchorCandidate) candidates.push(bestAnchorCandidate);
      }
    }
    candidates.sort((a, b) =>
      a.stationDistanceMeters - b.stationDistanceMeters ||
      a.chairDistanceMeters - b.chairDistanceMeters
    );
    return candidates[0] || null;
  }
  update(dt, camera = null) {
    if (!this.root.visible || !this.routeRecords.length) return;
    if (camera?.isCamera) {
      camera.updateWorldMatrix(true, false);
      camera.getWorldPosition(this._lodCameraPosition);
      this._hasLodCamera = true;
      for (const lod of this.stationLodNodes) {
        if (lod.parent) lod.update(camera);
      }
      // Only omit the previous pose when _updateRouteChairs will write
      // this exact batch below. Paused and incomplete routes still need LOD.
      const moving = new Set();
      if (dt > 0 && this.settings.speedKmh / 3.6 > 0) {
        for (const route of this.chairBatches) {
          if (!route.chairAnchors || !(route.cableData.length > 0)) continue;
          for (const batch of route.chairBatches || []) moving.add(batch);
        }
      }
      for (const batchRecord of this.lodBatchRecords) {
        if (moving.has(batchRecord)) continue;
        this._writeLodBatchMatrices(batchRecord, batchRecord.matrices || []);
      }
    }
    const speed = this.settings.speedKmh / 3.6;
    if (speed <= 0 || !(dt > 0)) return;
    for (const record of this.chairBatches) {
      const length = Math.max(record.cableData.length, 1e-6);
      record.chairPhase = (
        (record.chairPhase + speed * Math.min(dt, 0.1) * record.travelDirection) % length
        + length
      ) % length;
      this._updateRouteChairs(record, record.chairPhase);
    }
  }
  setDisplayEnabled(enabled) {
    this.displayEnabled = !!enabled;
    const effectiveVisible = this.settings.visible && this.displayEnabled;
    this.root.visible = effectiveVisible;
    for (const record of this.routeRecords) {
      record.group.visible = effectiveVisible && record.visible;
    }
  }
  setSettings(patch, { persist = true } = {}) {
    const rebuildKeys = ['distributionMode', 'spacingMeters', 'countPerBranch', 'endOffsetMeters', 'phaseMeters'];
    const shouldRebuild = rebuildKeys.some(key => Object.prototype.hasOwnProperty.call(patch, key));
    if (shouldRebuild) this.routeDistributionOverrides = true;
    this.settings = normalizedSettings({ ...this.settings, ...patch });
    const effectiveVisible = this.settings.visible && this.displayEnabled;
    this.root.visible = effectiveVisible;
    for (const record of this.routeRecords) {
      record.group.visible = effectiveVisible && record.visible;
    }
    if (shouldRebuild) this._rebuildAllChairs();
    this._syncPanelValues();
    this._setStatus(this._statusText());
    if (persist) this._notifyChange();
  }
  setRouteVisible(routeId, visible) {
    const record = this.routeRecords.find(item => String(item.data.id) === String(routeId));
    if (!record) return;
    record.visible = !!visible;
    record.group.visible = record.visible && this.settings.visible && this.displayEnabled;
    record.data.visible = record.visible;
    this._notifyChange();
  }
  toManifest() {
    if (!this.manifest) return null;
    const result = cloneJson(this.manifest); result.settings = { ...this.settings };
    for (const route of result.routes || []) {
      const live = this.routeRecords.find(item => String(item.data.id) === String(route.id));
      if (live) route.visible = live.visible;
    }
    return result;
  }
  diagnostics() {
    return {
      routeCount: this.routeRecords.length, settings: { ...this.settings },
      displayEnabled: this.displayEnabled, effectiveVisible: this.root.visible,
      lod: {
        ...this.lodStats,
        stationMeshCount: this.stationLodNodes.length,
        instancedBatchCount: this.lodBatchRecords.length,
        instancedVariantMeshCount: this.lodBatchRecords.reduce(
          (sum, batch) => sum + Math.max(0, batch.meshes.length - 1), 0
        )
      },
      warnings: [...this.loadWarnings],
      routes: this.routeRecords.map(record => ({
        id: record.data.id, name: record.data.name, visible: record.visible,
        cableVisible: !!record.cableMesh,
        cablePointCount: record.cableData.points.length,
        cableLineWidthPixels: record.cableLineWidthPixels,
        cableLengthMeters: record.cableData.length,
        stationPlacements: record.stationPlacements,
        stationLodMeshes: record.stationLodMeshes || 0,
        supportPlacements: record.supportPlacements,
        supportLodBatches: record.supportLodBatchRecords?.filter(batch => batch.meshes.length > 1).length || 0,
        supportCollisionBoxCount: record.supportCollisionBoxes?.length || 0,
        supportGroundSnapCount: record.supportGroundSnapCount || 0,
        supportGroundMissCount: record.supportGroundMissCount || 0,
        supportHeightScaleCount: record.supportHeightScaleCount || 0,
        supportCenterlineSnapCount: record.supportCenterlineSnapCount || 0,
        supportBaseAnchorPlacementCount: record.supportBaseAnchorPlacementCount || 0,
        supportScalePreservedCount: record.supportScalePreservedCount || 0,
        stationLeadBaseHeightPreservedCount: record.stationLeadBaseHeightPreservedCount || 0,
        stationLeadScalePreservedCount: record.stationLeadScalePreservedCount || 0,
        verticalDatumCorrectionMeters:record.verticalDatumCorrectionMeters||0,
        stationVerticalCorrections:record.stationVerticalCorrections||null,
        entranceVerticalCorrections:record.entranceVerticalCorrections||null,
        houseVerticalCorrections:record.houseVerticalCorrections||null,
        houseGeometryVerticalCorrections:record.houseGeometryVerticalCorrections||null,
        supportVerticalCorrections:record.supportVerticalCorrections||null,
        groundingDiagnostics:record.groundingDiagnostics||null,
        terrainCorridorMeshCount: record.terrainCorridorMeshes?.length || 0,
        terrainCorridorSettings: record.terrainCorridorSettings || null,
        terrainCorridorAxis: record.terrainCorridorAxis || null,
        terrainCorridorVerticalCorrectionsMeters: record.terrainCorridorVerticalCorrectionsMeters || null,
        terrainCorridorControllerClearanceMeters: record.terrainCorridorControllerClearanceMeters || null,
        terrainCorridorSkipReason: record.terrainCorridorSkipReason || null,
        supportOffsetMeters: [record.supportOffset.x, 0, record.supportOffset.z],
        supportOffsetSampleCount: record.supportOffset.sampleCount,
        supportOffsetMaxResidualMeters: record.supportOffset.maxResidual,
        supportAnchorPointMeters: record.supportAnchorPointMeters,
        supportAnchorResidualMeters: record.supportAnchorResidualMeters,
        supportBatches: record.supportBatches?.length || 0,
        chairCount: record.branchPlacements.length,
        chairBatches: record.chairBatches?.length || 0,
        chairLodBatches: record.chairBatches?.filter(batch => batch.meshes.length > 1).length || 0,
        chairSeatDropMeters: record.chairSeatDropMeters ?? null
      }))
    };
  }
  _notifyChange() { if (typeof this.onChange === 'function') this.onChange(this.toManifest()); }
  _statusText() {
    const missing = ['lift_station', 'lift_support', 'lift_chair'].filter(id => !this.assetRoots.has(id));
    const totalChairs = this.routeRecords.reduce((sum, route) => sum + (route.branchPlacements?.length || 0), 0);
    const summary = missing.length
      ? this.routeRecords.length + ' маршрута · ' + totalChairs + ' кресел. Не найдены шаблоны: ' + missing.join(', ') + '.'
      : this.routeRecords.length + ' маршрута · ' + totalChairs + ' кресел · модели и анимация загружены.';
    return this.loadWarnings.length ? summary + ' ' + this.loadWarnings.join(' ') : summary;
  }
  _createPanel() {
    // The controls are declared in index.html inside Inspector > Ski Lifts.
    // The Scene Editor tab owns visibility and layout; no floating panel is made.
    if (typeof document === 'undefined') return;
    this.panel = document.getElementById('skiLiftPanel');
    if (!this.panel) return;
    this.panelStatus = this.panel.querySelector('[data-role="status"]');
    this.panel.querySelector('#liftVisible').addEventListener('change', event => this.setSettings({ visible: event.target.checked }));
    this.panel.querySelector('#liftSpeed').addEventListener('input', event => this.setSettings({ speedKmh: Number(event.target.value) }, { persist: false }));
    this.panel.querySelector('#liftSpeed').addEventListener('change', () => this._notifyChange());
    this.panel.querySelector('#liftDistributionMode').addEventListener('change', event => this.setSettings({ distributionMode: event.target.value }));
    for (const [id, key] of [['liftSpacing','spacingMeters'],['liftCountPerBranch','countPerBranch'],['liftEndOffset','endOffsetMeters'],['liftPhase','phaseMeters']]) {
      const input = this.panel.querySelector('#' + id);
      input.addEventListener('change', () => this.setSettings({ [key]: Number(input.value) }));
    }
    this._syncPanelValues();
  }
  _renderPanel() {
    if (!this.panel) return;
    const routes = this.panel.querySelector('[data-role="routes"]'); routes.replaceChildren();
    for (const record of this.routeRecords) {
      const label = document.createElement('label'), checkbox = document.createElement('input'), name = document.createElement('span');
      checkbox.type = 'checkbox'; checkbox.checked = record.visible;
      checkbox.addEventListener('change', () => this.setRouteVisible(record.data.id, checkbox.checked));
      name.textContent = record.data.name || ('Подъёмник ' + record.data.pairId);
      label.append(checkbox, name); routes.appendChild(label);
    }
    this._syncPanelValues();
  }
  _syncPanelValues() {
    if (!this.panel) return;
    const set = (id, value) => { const input = this.panel.querySelector('#' + id); if (input && document.activeElement !== input) input.value = String(value); };
    set('liftVisible', this.settings.visible); set('liftSpeed', this.settings.speedKmh);
    set('liftDistributionMode', this.settings.distributionMode); set('liftSpacing', this.settings.spacingMeters);
    set('liftCountPerBranch', this.settings.countPerBranch); set('liftEndOffset', this.settings.endOffsetMeters); set('liftPhase', this.settings.phaseMeters);
    this.panel.querySelectorAll('[data-mode]').forEach(row => { row.hidden = row.dataset.mode !== this.settings.distributionMode; });
    this.panel.querySelector('#liftSpeedValue').textContent = this.settings.speedKmh + ' км/ч';
  }
  _setStatus(message) { if (this.panelStatus) this.panelStatus.textContent = message || ''; }
}
