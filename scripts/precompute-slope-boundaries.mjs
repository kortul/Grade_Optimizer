import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { compactStageOneMaterialGroups } from '../stage-one-material-groups.v1.js';
import { shareStageOneMaterialsByKind } from '../stage-one-materials.v1.js';
import {
  buildStageOneSlopeSurfaceLookup,
  findCenterlineSlopeBoundaries
} from '../safety-fences.v10.js';

const projectId = 'alpine-resort';
const manifestPath = 'clients/' + projectId + '/scene.json';
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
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
  const values = [curve?.name, curve?.id, curve?.sourcePath].filter(Boolean);
  for (const value of values) {
    const match = String(value).toUpperCase().match(/(?:^|[^A-Z0-9])([ABCGUTH])\s*[-_\s]?\s*0*(\d{1,2})(?=$|[^A-Z0-9])/);
    if (match) return match[1] + String(Number(match[2]));
  }
  return '';
}

function centerlineFor(target) {
  const curves = Array.isArray(manifest.slopeCurves?.curves) ? manifest.slopeCurves.curves : [];
  const matches = curves.filter(curve =>
    Array.isArray(curve?.points) && curve.points.length >= 2 && pisteIdentity(curve) === target
  );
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
  const records = Array.isArray(manifest.slopeOptimization?.slopes)
    ? manifest.slopeOptimization.slopes : [];
  const matches = records.filter(record =>
    String(record.centerlineId || record.id || '') === String(curve.id || '') ||
    String(record.centerlineName || record.name || '').toLowerCase() === String(curve.name || '').toLowerCase()
  );
  if (matches.length > 1) throw new Error('Multiple previous optimizer boundary records match ' + curve.name);
  return matches[0] || null;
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

const outputRecords = [];
const summaries = [];
for (const target of ['A1', 'B1']) {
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

  const componentDiagnostics = [];
  const componentMeshes = [];
  root.traverseVisible(object => {
    if (object.isMesh && object.geometry?.attributes?.position?.count >= 3) componentMeshes.push(object);
  });
  for (const mesh of componentMeshes) {
    const componentData = await buildStageOneSlopeSurfaceLookup(THREE, mesh, {
      cellSize: 3, yieldEveryTriangles: 10000
    });
    if (!componentData) continue;
    for (const kind of ['slopes', 'angled']) {
      const componentSurface = componentData.byKind[kind];
      if (!componentSurface || (!componentSurface.triangleCount && !(componentSurface.large || []).length)) continue;
      for (const widthLimit of [55, 75, 95, 120]) {
        const componentResult = await findCenterlineSlopeBoundaries(activeCurve, componentSurface, {
          stationSpacing: 3,
          maxHalfWidth: 64,
          crossSectionStep: 0.5,
          maximumCenterOffset: 18,
          minimumPisteWidthMeters: 4,
          maximumPisteWidthMeters: widthLimit,
          tangentWindowMeters: 4.5,
          yieldEveryStations: 18
        });
        componentDiagnostics.push({
          mesh: mesh.name || '(unnamed)',
          materialKind: kind,
          maximumWidthLimitMeters: widthLimit,
          complete: componentResult.complete,
          coverage: componentResult.diagnostics.surfaceHitRatio,
          invalid: componentResult.diagnostics.invalidStations,
          wide: componentResult.diagnostics.rejectedWideCrossSections,
          widthJumps: componentResult.diagnostics.suspiciousWidthJumps,
          widthMean: componentResult.diagnostics.meanMeasuredWidthMeters,
          widthMin: componentResult.diagnostics.minimumMeasuredWidthMeters,
          widthMax: componentResult.diagnostics.maximumMeasuredWidthMeters,
          centerOffsetMean: componentResult.diagnostics.meanCenterOffsetMeters,
          validStationIndices: componentResult.diagnostics.validStationIndices || []
        });
      }
    }
  }
  componentDiagnostics.sort((a, b) =>
    Number(b.complete) - Number(a.complete) ||
    (b.coverage || 0) - (a.coverage || 0) ||
    (a.widthMean ?? Infinity) - (b.widthMean ?? Infinity)
  );
  const stationRanges = indices => {
    const sorted = [...indices].sort((a,b)=>a-b);
    const ranges = [];
    for (const index of sorted) {
      const previous = ranges[ranges.length - 1];
      if (previous && index === previous[1] + 1) previous[1] = index;
      else ranges.push([index,index]);
    }
    return ranges.map(([start,end]) => [start,end]);
  };
  console.log('[Precompute] ' + target + ' component mesh candidates:', JSON.stringify(
    componentDiagnostics.slice(0, 12).map(item => ({
      ...item,
      validRuns: stationRanges(item.validStationIndices),
      validStationIndices: undefined
    }))
  ));

  const candidates = [];
  const diagnostics = [];
  for (const kind of ['slopes', 'angled']) {
    const surface = surfaceData.byKind[kind];
    if (!surface || (!surface.triangleCount && !(surface.large || []).length)) continue;
    for (const widthLimit of [55, 75, 95, 120]) {
      const result = await findCenterlineSlopeBoundaries(activeCurve, surface, {
        stationSpacing: 3,
        maxHalfWidth: 64,
        crossSectionStep: 0.5,
        maximumCenterOffset: 18,
        minimumPisteWidthMeters: 4,
        maximumPisteWidthMeters: widthLimit,
        tangentWindowMeters: 4.5,
        yieldEveryStations: 18
      });
      result.diagnostics.materialKind = kind;
      result.diagnostics.maximumWidthLimitMeters = widthLimit;
      diagnostics.push(result.diagnostics);
      if (result.complete) candidates.push(result);
    }
  }
  console.log('[Precompute] ' + target + ' width diagnostics:', JSON.stringify(diagnostics));
  candidates.sort((a, b) =>
    (a.diagnostics.maximumWidthLimitMeters || Infinity) - (b.diagnostics.maximumWidthLimitMeters || Infinity) ||
    (a.diagnostics.meanCenterOffsetMeters ?? Infinity) - (b.diagnostics.meanCenterOffsetMeters ?? Infinity)
  );
  const best = candidates[0];
  if (!best?.complete) {
    const details = diagnostics.map(d =>
      (d.materialKind || 'unknown') + '≤' + d.maximumWidthLimitMeters + 'm: ' +
      Math.round((d.surfaceHitRatio || 0) * 100) + '% coverage, missing ' + (d.invalidStations || 0) +
      ', wide ' + (d.rejectedWideCrossSections || 0) + ', width jumps ' + (d.suspiciousWidthJumps || 0) +
      ', mean width ' + (d.meanMeasuredWidthMeters ?? 'n/a')
    ).join('; ');
    throw new Error(target + ': no complete cross-section set on Stage1. ' + details);
  }
  const record = {
    ...(previous || {}),
    id: String(previous?.id || curve.id || target),
    name: String(previous?.name || curve.name || target),
    centerlineId: String(curve.id || curve.name || target),
    centerlineName: String(curve.name || target),
    centerlineRange: {
      ...range, startFraction, endFraction,
      startDistanceMeters: startFraction * totalLength,
      endDistanceMeters: endFraction * totalLength
    },
    left: { ...(previous?.left || {}), points: best.leftPoints },
    right: { ...(previous?.right || {}), points: best.rightPoints },
    boundaryGeneration: {
      method: 'precomputed-stage1-cross-section',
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

const output = {
  schemaVersion: '1.0',
  clientId: projectId,
  units: 'meters',
  coordinateFrame: 'project-world',
  source: {
    stageOneModel: 'models/slopes_stage1.fbx',
    centerlines: 'scene.json#slopeCurves',
    generator: 'findCenterlineSlopeBoundaries',
    threeRevision: THREE.REVISION
  },
  updatedAt: new Date().toISOString(),
  slopes: outputRecords
};
const outputPath = 'clients/' + projectId + '/slope-optimization.json';
writeFileSync(outputPath, JSON.stringify(output));
console.log('[Precompute] Wrote ' + outputPath + ' (' + Buffer.byteLength(JSON.stringify(output)) + ' bytes).');
console.log('PRECOMPUTED_BOUNDARIES_JSON=' + JSON.stringify(output));
console.log('PRECOMPUTE_SUMMARY=' + JSON.stringify(summaries));
