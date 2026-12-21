import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { compactStageOneMaterialGroups } from '../stage-one-material-groups.v1.js';
import { shareStageOneMaterialsByKind } from '../stage-one-materials.v1.js';
import {
  buildStageOneSlopeSurfaceLookup,
  buildPisteCenterlineOwnershipIndex,
  findCenterlineSlopeBoundaries,
  findCenterlineSlopeBoundariesByOwnership
} from '../safety-fences.v10.js';

const projectId = 'alpine-resort';
const manifestPath = 'clients/' + projectId + '/scene.json';
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const slopeCurvesFile = manifest.dataFiles?.slopeCurves;
const slopeCurvesManifest = manifest.slopeCurves || (
  typeof slopeCurvesFile === 'string'
    ? JSON.parse(readFileSync('clients/' + projectId + '/' + slopeCurvesFile.replace(/^[/\\]+/, ''), 'utf8'))
    : null
);
const slopeCurves = Array.isArray(slopeCurvesManifest?.curves) ? slopeCurvesManifest.curves : [];
if (!slopeCurves.length) {
  throw new Error('No piste centerlines were found in scene.json or its slope-curves sidecar.');
}
const sidecarPath = 'clients/' + projectId + '/slope-optimization.json';
const existingSidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'));
const stageOne = (manifest.assets || []).find(item => item.id === 'slopes_stage1' ||
  /slopes[_ -]*stage[_ -]*1/i.test(String(item.name || '')));
if (!stageOne) throw new Error('scene.json does not contain the Slopes_Stage1 asset.');
if (stageOne.visible === false) throw new Error('Slopes_Stage1 is hidden in the published client manifest.');
if (!stageOne.mayaExport) throw new Error('Slopes_Stage1 has no Maya export metadata.');

function normalizeStageOneMayaHierarchy(root) {
  const sketchfabGroup = root.getObjectByName('ToSketchfab');
  if (!sketchfabGroup) return null;
  const removedOffset = sketchfabGroup.position.toArray();
  let normalizedScaleNodes = 0;
  root.traverse(node => {
    if (node === root) return;
    if (node.scale.toArray().some(value => Math.abs(value - 1) > 1e-4)) {
      node.scale.set(1, 1, 1);
      normalizedScaleNodes++;
    }
  });
  sketchfabGroup.position.set(0, 0, 0);
  root.updateMatrixWorld(true, true);
  return { removedOffset, normalizedScaleNodes };
}

function applyStageOneSurfaceMaterials(root) {
  const classify = value => String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_')
    .replace(/_/g, '').includes('angled') ? 'angled' :
    /slopes?/.test(String(value || '').replace(/[^a-z0-9]/gi, '').toLowerCase()) ? 'slopes' : '';
  const visit = (object, inheritedKind = '') => {
    const objectKind = classify(object.name) || inheritedKind;
    if (object.isMesh && object.material) {
      const current = Array.isArray(object.material) ? object.material : [object.material];
      const next = current.map(material => {
        if (!material) return material;
        const kind = classify(material.userData?.gradeOptimizerStageOneSurfaceKind) ||
          classify(material.userData?.gradeOptimizerFbxSourceMaterialName) ||
          classify(material.name) || objectKind ||
          (/openpbr/i.test(material.name || '') ? 'slopes' : '');
        if (!kind) return material;
        material.userData = {
          ...(material.userData || {}),
          gradeOptimizerStageOneSurfaceKind: kind
        };
        return material;
      });
      object.material = Array.isArray(object.material) ? next : next[0];
    }
    object.children?.forEach(child => visit(child, objectKind));
  };
  visit(root);
  return shareStageOneMaterialsByKind(root, { defaultKind: 'slopes' });
}

function restoreCadBridgeWorkingCoordinates(root, mayaExport) {
  const bridge = mayaExport?.cadBridge;
  if (bridge?.inverseApplied !== true) return null;
  const record = (bridge.workingGroups || []).find(item =>
    Array.isArray(item?.originalOffset) && item.originalOffset.length === 3 &&
    Number.isFinite(Number(item?.originalScale)) && Number(item.originalScale) > 0
  );
  if (!record) throw new Error('CAD Bridge inverseApplied=true but original offset / scale are missing.');
  const offset = record.originalOffset.map(Number);
  const factor = Number(record.originalScale);
  const seen = new Set();
  let meshCount = 0, vertexCount = 0;
  root.traverse(object => {
    if (!object.isMesh || !object.geometry || seen.has(object.geometry)) return;
    const geometry = object.geometry;
    const positions = geometry.attributes?.position;
    if (!positions || positions.count < 3) return;
    seen.add(geometry);
    const transform = (attribute, relative = false) => {
      for (let i = 0; i < attribute.count; i++) {
        const x = attribute.getX(i), y = attribute.getY(i), z = attribute.getZ(i);
        attribute.setXYZ(i,
          relative ? x * factor : (x - offset[0]) * factor,
          relative ? y * factor : (y - offset[1]) * factor,
          relative ? z * factor : (z - offset[2]) * factor
        );
      }
      attribute.needsUpdate = true;
      vertexCount += attribute.count;
    };
    transform(positions);
    for (const morph of geometry.morphAttributes?.position || []) {
      transform(morph, geometry.morphTargetsRelative === true);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshCount++;
  });
  if (!meshCount) throw new Error('CAD Bridge restoration found no Stage1 polygon meshes.');
  root.updateMatrixWorld(true, true);
  return { offset, scale: factor, meshCount, vertexCount };
}

function applyNodeVisibility(root, records) {
  let applied = 0;
  for (const record of records || []) {
    if (!Array.isArray(record.path)) continue;
    let node = root;
    for (const index of record.path) {
      if (!Number.isInteger(index) || !node.children?.[index]) { node = null; break; }
      node = node.children[index];
    }
    if (!node) continue;
    node.visible = record.visible !== false;
    applied++;
  }
  return applied;
}

function applyAssetTransform(root, transform = {}) {
  if (Array.isArray(transform.position) && transform.position.length === 3) root.position.fromArray(transform.position);
  if (Array.isArray(transform.rotation) && transform.rotation.length === 3) root.rotation.set(...transform.rotation);
  if (Array.isArray(transform.scale) && transform.scale.length === 3) root.scale.fromArray(transform.scale);
  root.updateMatrixWorld(true, true);
}

function pisteIdentity(curve) {
  const values = [curve?.name, curve?.centerlineName, curve?.id, curve?.sourcePath].filter(Boolean);
  for (const value of values) {
    const match = String(value).toUpperCase().match(/(?:^|[^A-Z0-9])([ABCGUTH])\s*[-_\s]?\s*0*(\d{1,2})(?=$|[^A-Z0-9])/);
    if (match) return match[1] + String(Number(match[2]));
  }
  return '';
}

function targetIdentity(curve) {
  const name = String(curve?.name || curve?.centerlineName || '').trim().toUpperCase();
  // C has no number and is exported twice: Queue 1 C plus a distinct S2_C.
  if (name === 'C') return 'C';
  return pisteIdentity(curve);
}

function centerlineFor(target) {
  const curves = slopeCurves;
  const matches = curves.filter(curve => {
    if (!Array.isArray(curve?.points) || curve.points.length < 2) return false;
    if (target === 'C') {
      const name = String(curve?.name || curve?.displayName || '').trim().toUpperCase();
      const queue = String(curve?.queue || 'queue1').trim().toLowerCase();
      return name === 'C' && queue !== 'queue2' && !String(curve?.id || '').toLowerCase().startsWith('s2_');
    }
    return pisteIdentity(curve) === target;
  });
  if (matches.length !== 1) {
    throw new Error(target + ': expected one shared centreline, found ' + matches.length +
      '. Available candidates: ' + curves.map(curve => ({
        id: curve.id || '', name: curve.name || '', identity: pisteIdentity(curve),
        points: curve.points?.length || 0
      })).filter(item => item.identity === target || /A1|B1/i.test(item.name + ' ' + item.id)).map(item => JSON.stringify(item)).join('; '));
  }
  return matches[0];
}

function existingRecord(curve) {
  // Prefer the complete published sidecar so an H-only precompute preserves
  // every existing A/B range and boundary instead of falling back to an
  // older scene.json optimizer snapshot.
  const records = [
    ...(Array.isArray(existingSidecar?.slopes) ? existingSidecar.slopes : []),
    ...(Array.isArray(manifest.slopeOptimization?.slopes) ? manifest.slopeOptimization.slopes : [])
  ];
  return records.filter(record => record.queue !== 'queue2').find(record =>
    String(record.centerlineId || record.id || '') === String(curve.id || '') ||
    String(record.centerlineName || record.name || '').toLowerCase() === String(curve.name || '').toLowerCase()
  ) || null;
}

console.log('[Precompute] Parse canonical Stage1 FBX with Three.js ' + THREE.REVISION);
const fbxBytes = readFileSync('clients/' + projectId + '/models/slopes_stage1.fbx');
const arrayBuffer = fbxBytes.buffer.slice(fbxBytes.byteOffset, fbxBytes.byteOffset + fbxBytes.byteLength);
const root = new FBXLoader().parse(arrayBuffer, '');
if (!root) throw new Error('FBXLoader returned no Stage1 scene.');
const hierarchy = normalizeStageOneMayaHierarchy(root);
const materialAudit = applyStageOneSurfaceMaterials(root);
let compactedMeshes = 0;
root.traverse(object => {
  if (!object.isMesh || !object.geometry) return;
  const result = compactStageOneMaterialGroups(THREE, object);
  if (result.changed) compactedMeshes++;
});
const cadBridge = restoreCadBridgeWorkingCoordinates(root, stageOne.mayaExport);
const visibilityCount = applyNodeVisibility(root, stageOne.nodeVisibility);
root.name = stageOne.name || root.name || 'Slopes_Stage1';
applyAssetTransform(root, stageOne.transform || {});
if (stageOne.visible === false) root.visible = false;
if (!root.visible) throw new Error('Stage1 root is hidden after applying client manifest visibility.');

const meshAudit = { meshes: 0, visibleMeshes: 0, triangles: 0 };
root.traverse(object => {
  if (!object.isMesh || !object.geometry?.attributes?.position) return;
  meshAudit.meshes++;
  let visible = true;
  for (let node = object; node; node = node.parent) if (node.visible === false) visible = false;
  if (visible) meshAudit.visibleMeshes++;
  const geometry = object.geometry;
  const count = geometry.index?.count ?? geometry.attributes.position.count;
  let materialTriangles = 0;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  for (const group of geometry.groups || [{ start: 0, count, materialIndex: 0 }]) {
    const material = materials[group.materialIndex ?? 0];
    const kind = material?.userData?.gradeOptimizerStageOneSurfaceKind || '';
    if (kind) materialTriangles += Math.floor(group.count / 3);
  }
  meshAudit.triangles += materialTriangles;
});
console.log('[Precompute] Stage1 model:', JSON.stringify({
  bytes: fbxBytes.length, hierarchy, cadBridge, visibilityCount,
  materialAudit, compactedMeshes, meshAudit
}));

console.log('[Precompute] Build spatial index over real Stage1 triangles…');
const surfaceData = await buildStageOneSlopeSurfaceLookup(THREE, root, {
  cellSize: 3, yieldEveryTriangles: 10000
});
if (!surfaceData) throw new Error('Stage1 triangle spatial index could not be built.');
console.log('[Precompute] Surface index:', JSON.stringify(surfaceData.stats));

const ownershipIndex = buildPisteCenterlineOwnershipIndex(
  slopeCurves, { cellSize: 20, segmentSpacing: 3 }
);
console.log('[Precompute] Piste centreline ownership index:', JSON.stringify({
  segmentCount: ownershipIndex.segmentCount,
  curves: ownershipIndex.curves
}));

const outputRecords = [];
const summaries = [];
const requestedTargets = String(process.env.GO_PRECOMPUTE_TARGETS || 'G')
  .split(',')
  .map(value => value.trim().toUpperCase())
  .filter(Boolean);
const targetSlopes = [...new Set(requestedTargets)].sort((a, b) =>
  a.localeCompare(b, undefined, { numeric: true })
);
const availableTargets = new Set(slopeCurves.map(targetIdentity).filter(Boolean));
const missingTargets = targetSlopes.filter(target => !availableTargets.has(target));
if (missingTargets.length) {
  throw new Error('Requested piste centerlines are missing: ' + missingTargets.join(', ') +
    '. Available identities: ' + [...availableTargets].sort().join(', '));
}
for (const target of targetSlopes) {
  const curve = centerlineFor(target);
  const previous = existingRecord(curve);
  const range = previous?.centerlineRange || {};
  const startFraction = Number.isFinite(Number(range.startFraction)) ? Number(range.startFraction) : 0;
  const endFraction = Number.isFinite(Number(range.endFraction)) ? Number(range.endFraction) : 1;
  if (!(endFraction > startFraction)) throw new Error(target + ': previous centerline range is invalid.');
  const points = curve.points.map(point => point.map(Number));
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i - 1] + Math.hypot(
      points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]
    ));
  }
  const totalLength = distances[distances.length - 1];
  const sampleAt = fraction => {
    const distance = Math.max(0, Math.min(1, fraction)) * totalLength;
    let lo = 1, hi = distances.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (distances[mid] < distance) lo = mid + 1; else hi = mid;
    }
    const index = Math.max(1, lo);
    const a = points[index - 1], b = points[index];
    const span = distances[index] - distances[index - 1];
    const t = span > 1e-9 ? (distance - distances[index - 1]) / span : 0;
    return a.map((value, axis) => value + (b[axis] - value) * t);
  };
  const workingPoints = [sampleAt(startFraction)];
  for (let i = 1; i < points.length - 1; i++) {
    if (distances[i] > startFraction * totalLength && distances[i] < endFraction * totalLength) workingPoints.push(points[i]);
  }
  workingPoints.push(sampleAt(endFraction));
  const activeCurve = { ...curve, points: workingPoints };

  const centerlineBounds = {
    minX: Math.min(...points.map(point => point[0])),
    maxX: Math.max(...points.map(point => point[0])),
    minZ: Math.min(...points.map(point => point[2])),
    maxZ: Math.max(...points.map(point => point[2]))
  };
  console.log('[Precompute] ' + target + ' centreline:', JSON.stringify({
    name: curve.name, id: curve.id, pointCount: curve.points.length,
    totalLengthMeters: totalLength, bounds: centerlineBounds,
    start: points[0], middle: points[Math.floor(points.length / 2)], end: points[points.length - 1]
  }));

  const primarySurface = surfaceData.byKind.slopes;
  const ownershipResult = await findCenterlineSlopeBoundariesByOwnership(
    activeCurve, primarySurface, ownershipIndex, {
      stationSpacing: 3,
      maxHalfWidth: 64,
      crossSectionStep: 0.5,
      maximumCenterOffset: 12,
      minimumPisteWidthMeters: 8,
      maximumPisteWidthMeters: 85,
      tangentWindowMeters: 4.5,
      maximumWidthJumpMeters: 35,
      yieldEveryStations: 18
    }
  );

  // Some Stage1 mesh components represent a single piste more cleanly than
  // the complete merged surface. Prefer a well-centred component only when
  // its measured width stays within 45 m; wider candidates can be adjacent
  // Stage2/other-piste geometry and must not override the ownership surface.
  const componentMeshes = [];
  root.traverseVisible(object => {
    if (object.isMesh && object.geometry?.attributes?.position?.count >= 3) componentMeshes.push(object);
  });
  const componentCandidates = [];
  for (const mesh of componentMeshes) {
    const componentData = await buildStageOneSlopeSurfaceLookup(THREE, mesh, {
      cellSize: 3, yieldEveryTriangles: 10000
    });
    const componentSurface = componentData?.byKind?.slopes;
    if (!componentSurface || (!componentSurface.triangleCount && !(componentSurface.large || []).length)) continue;
    const result = await findCenterlineSlopeBoundaries(activeCurve, componentSurface, {
      stationSpacing: 3,
      maxHalfWidth: 64,
      crossSectionStep: 0.5,
      maximumCenterOffset: 18,
      minimumPisteWidthMeters: 8,
      maximumPisteWidthMeters: 45,
      tangentWindowMeters: 4.5,
      maximumWidthJumpMeters: 1000,
      yieldEveryStations: 18
    });
    const d = result.diagnostics;
    if ((d.surfaceHitRatio || 0) < 0.25 ||
        !Number.isFinite(d.meanMeasuredWidthMeters) ||
        d.meanMeasuredWidthMeters > 55 ||
        !Number.isFinite(d.maximumMeasuredWidthMeters) ||
        d.maximumMeasuredWidthMeters > 45) continue;
    componentCandidates.push({ mesh, result });
  }
  componentCandidates.sort((a,b) =>
    (b.result.diagnostics.surfaceHitRatio || 0) - (a.result.diagnostics.surfaceHitRatio || 0) ||
    (a.result.diagnostics.meanCenterOffsetMeters ?? Infinity) - (b.result.diagnostics.meanCenterOffsetMeters ?? Infinity)
  );
  // H5's only high-coverage single-mesh candidate is labelled Stage2 and
  // introduces an abrupt width transition. Keep H5 on the Stage1 ownership
  // surface until that candidate can be reconciled with the Stage1 corridor.
  const preferredComponent = target === 'H5' ? null : (componentCandidates[0] || null);
  const rawOwnershipWidths = (ownershipResult.diagnostics.stationSamples || [])
    .filter(sample => sample?.accepted && Number.isFinite(sample.widthMeters))
    .map(sample => sample.widthMeters);
  let rawOwnershipWidthJumps = 0;
  for (let i = 1; i < rawOwnershipWidths.length; i++) {
    if (Math.abs(rawOwnershipWidths[i] - rawOwnershipWidths[i - 1]) >
        Math.max(35, rawOwnershipWidths[i - 1] * 0.55)) rawOwnershipWidthJumps++;
  }
  console.log('[Precompute] ' + target + ' raw ownership width diagnostics:', JSON.stringify({
    validStations: rawOwnershipWidths.length,
    minimumWidth: rawOwnershipWidths.length ? Math.min(...rawOwnershipWidths) : null,
    meanWidth: rawOwnershipWidths.length ? rawOwnershipWidths.reduce((sum,value)=>sum+value,0)/rawOwnershipWidths.length : null,
    maximumWidth: rawOwnershipWidths.length ? Math.max(...rawOwnershipWidths) : null,
    widthJumps: rawOwnershipWidthJumps
  }));
  if (preferredComponent) {
    const d = preferredComponent.result.diagnostics;
    console.log('[Precompute] ' + target + ' preferred Stage1 mesh:', JSON.stringify({
      mesh: preferredComponent.mesh.name,
      coverage: d.surfaceHitRatio,
      validStations: d.validStations,
      widthMin: d.minimumMeasuredWidthMeters,
      widthMean: d.meanMeasuredWidthMeters,
      widthMax: d.maximumMeasuredWidthMeters,
      centerOffsetMean: d.meanCenterOffsetMeters
    }));
  }

  const baseSamples = ownershipResult.diagnostics.stationSamples || [];
  const mergedSamples = baseSamples.map(sample => ({ ...sample, source: 'centreline-ownership' }));
  if (preferredComponent) {
    const component = preferredComponent.result;
    const componentDiagnostics = component.diagnostics;
    const validIndices = componentDiagnostics.validStationIndices || [];
    for (let pointIndex = 0; pointIndex < validIndices.length; pointIndex++) {
      const stationIndex = validIndices[pointIndex];
      const base = mergedSamples[stationIndex];
      if (!base) continue;
      const left = component.leftPoints[pointIndex];
      const right = component.rightPoints[pointIndex];
      const station = componentDiagnostics.stationSamples?.[stationIndex];
      if (!left || !right || !station?.accepted) continue;
      baseSamples[stationIndex] = baseSamples[stationIndex] || {};
      mergedSamples[stationIndex] = {
        index: stationIndex,
        distanceMeters: station.distanceMeters,
        widthMeters: station.widthMeters,
        accepted: true,
        leftPoint: { x: left[0], y: left[1], z: left[2] },
        rightPoint: { x: right[0], y: right[1], z: right[2] },
        source: preferredComponent.mesh.name || 'stage1-component'
      };
    }
  }

  const firstValidIndex = mergedSamples.findIndex(sample =>
    sample?.accepted && sample.leftPoint && sample.rightPoint &&
    Number.isFinite(sample.widthMeters) && sample.widthMeters >= 8 && sample.widthMeters <= 85
  );
  let lastValidIndex = -1;
  for (let i = mergedSamples.length - 1; i >= 0; i--) {
    const sample = mergedSamples[i];
    if (sample?.accepted && sample.leftPoint && sample.rightPoint &&
        Number.isFinite(sample.widthMeters) && sample.widthMeters >= 8 && sample.widthMeters <= 85) {
      lastValidIndex = i;
      break;
    }
  }
  const interiorMissing = mergedSamples.slice(firstValidIndex, lastValidIndex + 1)
    .filter(sample => !sample?.accepted || !sample.leftPoint || !sample.rightPoint ||
      !Number.isFinite(sample.widthMeters) || sample.widthMeters < 8 || sample.widthMeters > 85);
  const finalSamples = firstValidIndex >= 0 && lastValidIndex >= firstValidIndex
    ? mergedSamples.slice(firstValidIndex, lastValidIndex + 1) : [];
  const widths = finalSamples.map(sample => sample.widthMeters);
  let widthJumps = 0;
  for (let i = 1; i < widths.length; i++) {
    if (Math.abs(widths[i] - widths[i - 1]) > Math.max(35, widths[i - 1] * 0.55)) widthJumps++;
  }
  const allComplete = finalSamples.length >= 2 && interiorMissing.length === 0 && widthJumps === 0;
  const best = allComplete ? {
    complete: true,
    leftPoints: finalSamples.map(sample => [
      sample.leftPoint.x, sample.leftPoint.y, sample.leftPoint.z
    ]),
    rightPoints: finalSamples.map(sample => [
      sample.rightPoint.x, sample.rightPoint.y, sample.rightPoint.z
    ]),
    diagnostics: {
      method: 'stage1-centreline-ownership-with-component-override',
      materialKind: 'slopes',
      sampledStations: mergedSamples.length,
      validStations: finalSamples.length,
      surfaceHitRatio: finalSamples.length / Math.max(1, mergedSamples.length),
      startStationIndex: firstValidIndex,
      endStationIndex: lastValidIndex,
      startDistanceMeters: finalSamples[0].distanceMeters,
      endDistanceMeters: finalSamples[finalSamples.length - 1].distanceMeters,
      preferredComponentMesh: preferredComponent?.mesh.name || null,
      componentOverrideStations: finalSamples.filter(sample => sample.source !== 'centreline-ownership').length,
      minimumMeasuredWidthMeters: Math.min(...widths),
      meanMeasuredWidthMeters: widths.reduce((sum,value)=>sum+value,0)/widths.length,
      maximumMeasuredWidthMeters: Math.max(...widths),
      widthJumps,
      ownershipStops: ownershipResult.diagnostics.ownershipStops,
      surfaceStops: ownershipResult.diagnostics.surfaceStops
    }
  } : null;
  console.log('[Precompute] ' + target + ' final boundary diagnostics:', JSON.stringify({
    complete: !!best,
    preferredComponent: preferredComponent?.mesh.name || null,
    componentCoverage: preferredComponent?.result.diagnostics.surfaceHitRatio || 0,
    rawOwnershipCoverage: ownershipResult.diagnostics.surfaceHitRatio,
    rawOwnershipMissing: ownershipResult.diagnostics.invalidStations,
    startStation: firstValidIndex,
    endStation: lastValidIndex,
    internalMissing: interiorMissing.length,
    widthJumps,
    widthMin: widths.length ? Math.min(...widths) : null,
    widthMean: widths.length ? widths.reduce((sum,value)=>sum+value,0)/widths.length : null,
    widthMax: widths.length ? Math.max(...widths) : null
  }));
  if (!best?.complete) {
    console.error('[Precompute] ' + target + ': merged mesh / centreline ownership samples still contain an internal gap or implausible width transition.');
    continue;
  }
  const record = {
    ...(previous || {}),
    id: String(previous?.id || curve.id || target),
    name: String(previous?.name || curve.name || target),
    centerlineId: String(curve.id || curve.name || target),
    centerlineName: String(curve.name || target),
    centerlineRange: {
      ...range,
      startFraction: startFraction + best.diagnostics.startDistanceMeters / totalLength,
      endFraction: startFraction + best.diagnostics.endDistanceMeters / totalLength,
      startDistanceMeters: startFraction * totalLength + best.diagnostics.startDistanceMeters,
      endDistanceMeters: startFraction * totalLength + best.diagnostics.endDistanceMeters
    },
    left: { ...(previous?.left || {}), points: best.leftPoints },
    right: { ...(previous?.right || {}), points: best.rightPoints },
    boundaryGeneration: {
      method: 'precomputed-stage1-centreline-ownership-with-component-override',
      stageOneSource: 'clients/alpine-resort/models/slopes_stage1.fbx',
      materialKind: best.diagnostics.materialKind,
      generatedAt: new Date().toISOString(),
      diagnostics: best.diagnostics
    }
  };
  outputRecords.push(record);
  summaries.push({
    slope: target, materialKind: best.diagnostics.materialKind,
    centerlinePoints: curve.points.length,
    boundaryPointsPerSide: best.leftPoints.length,
    coveragePercent: Math.round(best.diagnostics.surfaceHitRatio * 100),
    widthMinMeters: best.diagnostics.minimumMeasuredWidthMeters,
    widthMeanMeters: best.diagnostics.meanMeasuredWidthMeters,
    widthMaxMeters: best.diagnostics.maximumMeasuredWidthMeters,
    centerOffsetMeanMeters: best.diagnostics.meanCenterOffsetMeters
  });
  console.log('[Precompute] ' + target + ': ' + JSON.stringify(summaries[summaries.length - 1]));
}

if (outputRecords.length !== targetSlopes.length) throw new Error('Precompute requires all target pistes (' + targetSlopes.join(', ') + ') to pass geometry validation; generated ' + outputRecords.map(item=>item.centerlineName).join(', ')+'.');

const output = {
  schemaVersion: '1.0',
  clientId: projectId,
  units: 'meters',
  coordinateFrame: 'project-world',
  source: {
    ...existingSidecar.source,
    stageOneModel: 'models/slopes_stage1.fbx',
    centerlines: 'scene.json#slopeCurves',
    generator: 'findCenterlineSlopeBoundariesByOwnership+findCenterlineSlopeBoundaries',
    threeRevision: THREE.REVISION
  },
  updatedAt: new Date().toISOString(),
  slopes: [
    ...(Array.isArray(existingSidecar?.slopes) ? existingSidecar.slopes : [])
      .filter(record => record.queue==='queue2' || !targetSlopes.includes(targetIdentity(record))),
    ...outputRecords
  ]
};
const outputPath = 'clients/' + projectId + '/slope-optimization.json';
writeFileSync(outputPath, JSON.stringify(output));
console.log('[Precompute] Wrote ' + outputPath + ' (' + Buffer.byteLength(JSON.stringify(output)) + ' bytes).');
if (process.env.GO_PRECOMPUTE_EMIT_JSON !== '0') console.log('PRECOMPUTED_BOUNDARIES_JSON=' + JSON.stringify(output));
console.log('PRECOMPUTE_SUMMARY=' + JSON.stringify(summaries));
