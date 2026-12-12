import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { Box3, Vector3 } from 'three';
import { shareStageOneMaterialsByKind } from '../../stage-one-materials.v1.js';

const file = 'clients/alpine-resort/models/slopes_stage1.fbx';
const manifestFile = 'clients/alpine-resort/scene.json';
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
const asset = manifest.assets?.find(item => item.id === 'slopes_stage1');
if (!asset) throw new Error('slopes_stage1 entry is missing from scene.json');
const savedEditorAsset = (manifest.editorSettings?.assets || []).find(item =>
  item.id === asset.id ||
  (item.sourceFile && String(item.sourceFile).endsWith('/slopes_stage1.fbx')) ||
  /slopes[_ -]*stage[_ -]*1/i.test(String(item.name || ''))
);
const savedMaterialRows = savedEditorAsset?.materials || [];
const savedMaterialIds = new Set(savedMaterialRows.map(item => item.materialId).filter(Boolean));
const savedMaterialNameCounts = savedMaterialRows.reduce((counts,item) => {
  const name = String(item.materialName || '(unnamed)');
  counts[name] = (counts[name] || 0) + 1;
  return counts;
}, {});
const savedEditorMaterialAudit = {
  settingsPresent: !!manifest.editorSettings,
  savedAssetMatched: !!savedEditorAsset,
  savedAssetId: savedEditorAsset?.id || null,
  savedAssetName: savedEditorAsset?.name || null,
  savedMaterialRows: savedMaterialRows.length,
  uniqueSavedMaterialIds: savedMaterialIds.size,
  savedMaterialNameCounts
};

const bytes = readFileSync(file);
const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const root = new FBXLoader().parse(arrayBuffer, '');
function collectMaterialAudit(rootObject) {
  const records = new Map();
  let slots = 0;
  rootObject.traverse(object => {
    if (!object.isMesh || !object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach(material => {
      if (!material) return;
      slots++;
      const id = material.uuid || material.name || 'material';
      let record = records.get(id);
      if (!record) {
        record = { name: material.name || 'Material', type: material.type || null,
          side: material.side,
          sideLabel: material.side === 2 ? 'DoubleSide' : material.side === 1 ? 'BackSide' : 'FrontSide',
          sourceName: material.userData?.gradeOptimizerFbxSourceMaterialName || null, slots: 0 };
        records.set(id, record);
      }
      record.slots++;
    });
  });
  return { uniqueMaterialCount: records.size, materialSlots: slots,
    materials: [...records.values()].sort((a,b) => a.name.localeCompare(b.name)) };
}
const rawMaterialAudit = collectMaterialAudit(root);
const originalMaterialGroups = [];
root.traverse(object => {
  if (object.isMesh && object.geometry) {
    originalMaterialGroups.push({ geometry: object.geometry,
      groups: JSON.stringify(object.geometry.groups || []) });
  }
});
const stageOneMaterialSharing = shareStageOneMaterialsByKind(root);
const sharedMaterialAudit = collectMaterialAudit(root);
const materialGroupsPreserved = originalMaterialGroups.every(item =>
  JSON.stringify(item.geometry.groups || []) === item.groups
);
console.log(JSON.stringify({
  savedEditorMaterialAudit,
  stageOneMaterialSharingAudit: {
    rawMaterialAudit, stageOneMaterialSharing, sharedMaterialAudit, materialGroupsPreserved
  }
}, null, 2));
if (sharedMaterialAudit.uniqueMaterialCount !== 2) {
  throw new Error('Stage1 FBX must resolve to exactly two shared surface materials; got ' +
    sharedMaterialAudit.uniqueMaterialCount + ': ' +
    sharedMaterialAudit.materials.map(item => item.name).join(', '));
}
if (!materialGroupsPreserved) {
  throw new Error('Stage1 material sharing modified original geometry groups.');
}

function restoreCadBridgeWorkingCoordinates(rootObject, mayaExport) {
  const bridge = mayaExport?.cadBridge;
  if (bridge?.inverseApplied !== true) return null;
  const record = (bridge.workingGroups || []).find(item =>
    Array.isArray(item?.originalOffset) && item.originalOffset.length === 3 &&
    Number.isFinite(Number(item?.originalScale)) && Number(item.originalScale) > 0
  );
  if (!record) throw new Error('Stage1 inverseApplied=true but CAD Bridge offset / scale are missing');
  const offset = record.originalOffset.map(Number);
  const scale = Number(record.originalScale);
  const geometries = new Set();
  let meshCount = 0, vertexCount = 0;
  rootObject.traverse(object => {
    if (!object.isMesh || !object.geometry || geometries.has(object.geometry)) return;
    const geometry = object.geometry;
    const position = geometry.attributes?.position;
    if (!position || position.count < 3) return;
    geometries.add(geometry);
    const transform = (attribute, relative = false) => {
      for (let i = 0; i < attribute.count; i++) {
        const x = attribute.getX(i), y = attribute.getY(i), z = attribute.getZ(i);
        attribute.setXYZ(i,
          relative ? x * scale : (x - offset[0]) * scale,
          relative ? y * scale : (y - offset[1]) * scale,
          relative ? z * scale : (z - offset[2]) * scale
        );
      }
      attribute.needsUpdate = true;
      vertexCount += attribute.count;
    };
    transform(position);
    for (const morphPosition of geometry.morphAttributes?.position || []) {
      transform(morphPosition, geometry.morphTargetsRelative === true);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshCount++;
  });
  if (!meshCount) throw new Error('CAD Bridge restoration found no Stage1 polygon meshes');
  rootObject.updateMatrixWorld(true, true);
  return { offset, scale, meshCount, vertexCount };
}

const previousBytes = execFileSync('git', [
  'show',
  '6851eb9ba3566b9f283dd961d7519ed3623bf9d9:clients/alpine-resort/models/slopes_stage1.fbx'
], { maxBuffer: 20 * 1024 * 1024 });
const previousBuffer = previousBytes.buffer.slice(
  previousBytes.byteOffset,
  previousBytes.byteOffset + previousBytes.byteLength
);
const previousRoot = new FBXLoader().parse(previousBuffer, '');
const previousRootInitial = {
  name: previousRoot.name,
  position: previousRoot.position.toArray(),
  scale: previousRoot.scale.toArray()
};
previousRoot.position.fromArray(asset.transform?.position || [0, 0, 0]);
previousRoot.rotation.fromArray(asset.transform?.rotation || [0, 0, 0]);
previousRoot.scale.fromArray(asset.transform?.scale || [1, 1, 1]);
previousRoot.updateMatrixWorld(true);
const previousBounds = new Box3().setFromObject(previousRoot);
const previousSize = previousBounds.getSize(new Vector3());
let previousMeshCount = 0, previousVertexCount = 0;
previousRoot.traverse(object => {
  if (object.isMesh && object.geometry?.attributes?.position) {
    previousMeshCount++;
    previousVertexCount += object.geometry.attributes.position.count;
  }
});
if (!root) throw new Error('FBXLoader returned no root object');

const exportedBounds = new Box3().setFromObject(root);
const cadBridgeRestoration = restoreCadBridgeWorkingCoordinates(root, asset.mayaExport);
const position = asset.transform?.position;
if (Array.isArray(position) && position.length === 3) root.position.fromArray(position);
const rotation = asset.transform?.rotation;
if (Array.isArray(rotation) && rotation.length === 3) root.rotation.fromArray(rotation);
const scale = asset.transform?.scale;
if (Array.isArray(scale) && scale.length === 3) root.scale.fromArray(scale);
root.updateWorldMatrix(true, true);

function inspectCrossMeshAngledSlopeCoincidence(rootObject) {
  // Centroid-only proximity misses different triangulations of the same surface.
  // Compare exact projected XZ triangle overlap and interpolate each surface's Y
  // over the shared polygon. This catches coplanar / near-coplanar face overlap
  // even when opposite material classes use different triangle tessellations.
  rootObject.updateWorldMatrix(true, true);
  const cellSize = 8;
  const cells = new Map();
  const largeTriangles = [];
  const triangles = [];
  const paired = new Set();
  const verticalDeltas = [];
  const areas = [];
  const examples = [];
  let candidatePairs = 0;
  let sameMeshPairs = 0;
  let crossMeshPairs = 0;
  const meshPairGroups = new Map();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();

  const cellKey = (x, z) => Math.floor(z / cellSize) + ':' + Math.floor(x / cellSize);
  const cross2 = (ax, az, bx, bz, px, pz) =>
    (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const triangleArea2 = points => cross2(
    points[0].x, points[0].z, points[1].x, points[1].z,
    points[2].x, points[2].z
  );
  const clipTriangle = (subject, clip) => {
    const orientation = Math.sign(triangleArea2(clip));
    if (!orientation) return [];
    let polygon = subject.map(point => ({ x: point.x, z: point.z }));
    for (let edge = 0; edge < 3 && polygon.length; edge++) {
      const p = clip[edge], q = clip[(edge + 1) % 3];
      const input = polygon;
      polygon = [];
      const signed = point => orientation * cross2(p.x, p.z, q.x, q.z, point.x, point.z);
      for (let index = 0; index < input.length; index++) {
        const current = input[index];
        const previous = input[(index + input.length - 1) % input.length];
        const dc = signed(current), dp = signed(previous);
        const currentInside = dc >= -1e-8, previousInside = dp >= -1e-8;
        if (currentInside !== previousInside) {
          const denominator = dp - dc;
          const t = Math.abs(denominator) > 1e-12 ? dp / denominator : 0;
          polygon.push({
            x: previous.x + (current.x - previous.x) * t,
            z: previous.z + (current.z - previous.z) * t
          });
        }
        if (currentInside) polygon.push(current);
      }
    }
    return polygon;
  };
  const polygonArea = polygon => {
    let sum = 0;
    for (let index = 0; index < polygon.length; index++) {
      const p = polygon[index], q = polygon[(index + 1) % polygon.length];
      sum += p.x * q.z - q.x * p.z;
    }
    return Math.abs(sum) * 0.5;
  };
  const interpolateY = (triangle, point) => {
    const [p0, p1, p2] = triangle.points;
    const denominator = cross2(p0.x, p0.z, p1.x, p1.z, p2.x, p2.z);
    if (Math.abs(denominator) < 1e-12) return NaN;
    const w1 = cross2(p0.x, p0.z, point.x, point.z, p2.x, p2.z) / denominator;
    const w2 = cross2(p0.x, p0.z, p1.x, p1.z, point.x, point.z) / denominator;
    const w0 = 1 - w1 - w2;
    return w0 * p0.y + w1 * p1.y + w2 * p2.y;
  };
  const groupAt = (groups, offset, fallback) => {
    for (const group of groups) {
      if (offset >= group.start && offset + 3 <= group.start + group.count) {
        return group.materialIndex ?? 0;
      }
    }
    return fallback;
  };
  const boundsOverlap = (left, right) =>
    left.maxX >= right.minX - 1e-7 && right.maxX >= left.minX - 1e-7 &&
    left.maxZ >= right.minZ - 1e-7 && right.maxZ >= left.minZ - 1e-7;

  const compare = (left, right) => {
    if (left.kind === right.kind || !boundsOverlap(left, right)) return;
    const key = left.id < right.id ? left.id + '|' + right.id : right.id + '|' + left.id;
    if (paired.has(key)) return;
    paired.add(key);
    const polygon = clipTriangle(left.points, right.points);
    if (polygon.length < 3) return;
    const area = polygonArea(polygon);
    if (!(area > 1e-5)) return;

    const samples = polygon.slice();
    let centerX = 0, centerZ = 0;
    polygon.forEach(point => { centerX += point.x; centerZ += point.z; });
    samples.push({ x: centerX / polygon.length, z: centerZ / polygon.length });
    const deltas = samples.map(point =>
      Math.abs(interpolateY(left, point) - interpolateY(right, point))
    ).filter(Number.isFinite);
    if (!deltas.length) return;
    const minDelta = Math.min(...deltas);
    const maxDelta = Math.max(...deltas);
    candidatePairs++;
    areas.push(area);
    verticalDeltas.push(minDelta);
    if (left.mesh === right.mesh) sameMeshPairs++;
    else crossMeshPairs++;
    const pairLabel = left.mesh <= right.mesh
      ? left.mesh + ' <> ' + right.mesh
      : right.mesh + ' <> ' + left.mesh;
    let pairGroup = meshPairGroups.get(pairLabel);
    if (!pairGroup) {
      pairGroup = {
        meshes: pairLabel, pairs: 0, sameMesh: left.mesh === right.mesh,
        near1cm: 0, near3cm: 0, near10cm: 0,
        minimumVerticalDeltaMeters: Infinity, totalOverlapAreaM2: 0,
        largestOverlapAreaM2: 0, closestExamples: []
      };
      meshPairGroups.set(pairLabel, pairGroup);
    }
    pairGroup.pairs++;
    if (minDelta <= 0.01) pairGroup.near1cm++;
    if (minDelta <= 0.03) pairGroup.near3cm++;
    if (minDelta <= 0.10) pairGroup.near10cm++;
    pairGroup.minimumVerticalDeltaMeters = Math.min(pairGroup.minimumVerticalDeltaMeters, minDelta);
    pairGroup.totalOverlapAreaM2 += area;
    pairGroup.largestOverlapAreaM2 = Math.max(pairGroup.largestOverlapAreaM2, area);
    const overlapCenter = polygon.reduce((center, point) => ({
      x: center.x + point.x / polygon.length,
      z: center.z + point.z / polygon.length
    }), { x: 0, z: 0 });
    const leftY = interpolateY(left, overlapCenter);
    const rightY = interpolateY(right, overlapCenter);
    const example = {
      angledMesh: left.kind === 'angled' ? left.mesh : right.mesh,
      slopesMesh: left.kind === 'slopes' ? left.mesh : right.mesh,
      sameMesh: left.mesh === right.mesh,
      overlapAreaM2: area,
      verticalDeltaMinMeters: minDelta,
      verticalDeltaMaxMeters: maxDelta,
      overlapCenterXZ: [overlapCenter.x, overlapCenter.z],
      angledYAtCenter: left.kind === 'angled' ? leftY : rightY,
      slopesYAtCenter: left.kind === 'slopes' ? leftY : rightY,
      angledTriangle: left.kind === 'angled' ? left.id : right.id,
      slopesTriangle: left.kind === 'slopes' ? left.id : right.id
    };
    pairGroup.closestExamples.push(example);
    pairGroup.closestExamples.sort((x, y) => x.verticalDeltaMinMeters - y.verticalDeltaMinMeters);
    if (pairGroup.closestExamples.length > 10) pairGroup.closestExamples.length = 10;
    if (examples.length < 40 && minDelta <= 1) {
      examples.push({
        angledMesh: left.kind === 'angled' ? left.mesh : right.mesh,
        slopesMesh: left.kind === 'slopes' ? left.mesh : right.mesh,
        sameMesh: left.mesh === right.mesh,
        overlapAreaM2: area,
        verticalDeltaMinMeters: minDelta,
        verticalDeltaMaxMeters: maxDelta,
        angledTriangle: left.kind === 'angled' ? left.id : right.id,
        slopesTriangle: left.kind === 'slopes' ? left.id : right.id
      });
    }
  };

  const insert = triangle => {
    const minX = Math.floor(triangle.minX / cellSize);
    const maxX = Math.floor(triangle.maxX / cellSize);
    const minZ = Math.floor(triangle.minZ / cellSize);
    const maxZ = Math.floor(triangle.maxZ / cellSize);
    const cellCount = (maxX - minX + 1) * (maxZ - minZ + 1);
    if (cellCount > 2500) {
      triangles.forEach(previous => compare(previous, triangle));
      largeTriangles.push(triangle);
    } else {
      largeTriangles.forEach(previous => compare(previous, triangle));
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const key = cellKey(x * cellSize, z * cellSize);
          const bucket = cells.get(key) || [];
          bucket.forEach(previous => compare(previous, triangle));
          if (!cells.has(key)) cells.set(key, bucket);
          bucket.push(triangle);
        }
      }
    }
    triangles.push(triangle);
  };

  rootObject.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const groups = geometry.groups || [];
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (let offset = 0; offset + 2 < count; offset += 3) {
      const materialIndex = groupAt(groups, offset, 0);
      const material = materials[materialIndex] || materials[0];
      const kind = String(material?.userData?.gradeOptimizerStageOneSurfaceKind || material?.name || '')
        .toLowerCase().includes('angled') ? 'angled'
        : String(material?.userData?.gradeOptimizerStageOneSurfaceKind || material?.name || '')
          .toLowerCase().includes('slope') ? 'slopes' : '';
      if (!kind) continue;

      const ia = index ? index.getX(offset) : offset;
      const ib = index ? index.getX(offset + 1) : offset + 1;
      const ic = index ? index.getX(offset + 2) : offset + 2;
      a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
      const points = [
        { x: a.x, y: a.y, z: a.z },
        { x: b.x, y: b.y, z: b.z },
        { x: c.x, y: c.y, z: c.z }
      ];
      const area2 = Math.abs(triangleArea2(points));
      if (area2 < 1e-8) continue;
      insert({
        id: (mesh.uuid || mesh.name || 'mesh') + ':' + offset,
        mesh: mesh.name || '(unnamed)',
        kind,
        points,
        minX: Math.min(a.x, b.x, c.x),
        maxX: Math.max(a.x, b.x, c.x),
        minZ: Math.min(a.z, b.z, c.z),
        maxZ: Math.max(a.z, b.z, c.z)
      });
    }
  });

  const sorted = verticalDeltas.slice().sort((x,y)=>x-y);
  const sortedAreas = areas.slice().sort((x,y)=>x-y);
  const percentile = (values, p) => values.length
    ? values[Math.min(values.length - 1, Math.floor((values.length - 1) * p))]
    : null;
  return {
    method: 'exact 2D triangle clipping in XZ + interpolated Y; overlap area > 1e-5 m2',
    candidatePairs,
    sameMeshPairs,
    crossMeshPairs,
    overlapAreaM2: {
      min: percentile(sortedAreas, 0),
      median: percentile(sortedAreas, 0.5),
      max: percentile(sortedAreas, 1)
    },
    verticalDeltaAtOverlapMeters: {
      min: percentile(sorted, 0), p05: percentile(sorted, 0.05), median: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95), max: percentile(sorted, 1),
      within1cm: sorted.filter(value => value <= 0.01).length,
      within3cm: sorted.filter(value => value <= 0.03).length,
      within10cm: sorted.filter(value => value <= 0.10).length,
      within25cm: sorted.filter(value => value <= 0.25).length,
      within50cm: sorted.filter(value => value <= 0.50).length,
      within1m: sorted.filter(value => value <= 1).length,
      within2m: sorted.filter(value => value <= 2).length
    },
    meshPairGroups: [...meshPairGroups.values()].map(group => ({
      ...group,
      minimumVerticalDeltaMeters: Number.isFinite(group.minimumVerticalDeltaMeters)
        ? group.minimumVerticalDeltaMeters : null
    })),
    examples
  };
}
const crossMeshAngledSlopeCoincidence = inspectCrossMeshAngledSlopeCoincidence(root);

const meshes = [];
let vertexCount = 0;
let visibleMeshCount = 0;
root.traverse(object => {
  if (!object.isMesh || !object.geometry?.attributes?.position) return;
  const positions = object.geometry.attributes.position;
  if (positions.count < 3) return;
  let visible = true;
  for (let node = object; node; node = node.parent) {
    if (node.visible === false) visible = false;
  }
  if (visible) visibleMeshCount++;
  vertexCount += positions.count;
  const bounds = new Box3().setFromObject(object);
  meshes.push({
    name: object.name || '(unnamed)',
    visible,
    vertices: positions.count,
    triangles: object.geometry.index
      ? Math.floor(object.geometry.index.count / 3)
      : Math.floor(positions.count / 3),
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
    materialCount: Array.isArray(object.material) ? object.material.length : (object.material ? 1 : 0),
    materialNames: (Array.isArray(object.material) ? object.material : [object.material]).map(material => material?.name || '(unnamed)'),
    geometryGroupCount: object.geometry.groups?.length || 0,
    distinctGroupMaterialIndices: [...new Set((object.geometry.groups || []).map(group => group.materialIndex ?? 0))].length,
    groupMaterialIndexCounts: (object.geometry.groups || []).reduce((counts, group) => {
      const index = String(group.materialIndex ?? 0);
      counts[index] = (counts[index] || 0) + 1;
      return counts;
    }, {}),
    groupMaterialElementCounts: (object.geometry.groups || []).reduce((counts, group) => {
      const index = String(group.materialIndex ?? 0);
      counts[index] = (counts[index] || 0) + group.count;
      return counts;
    }, {})
  });
});

const bounds = new Box3().setFromObject(root);
const size = bounds.getSize(new Vector3());

const realTerrainManifest = JSON.parse(readFileSync('assets/real-terrain.json', 'utf8'));
const terrainBytes = readFileSync('assets/real-terrain.fbx');
const terrainBuffer = terrainBytes.buffer.slice(terrainBytes.byteOffset, terrainBytes.byteOffset + terrainBytes.byteLength);
const terrainRoot = new FBXLoader().parse(terrainBuffer, '');
const terrainScale = Number(realTerrainManifest.mayaExport?.metersPerUnit) || 0.01;
terrainRoot.scale.multiplyScalar(terrainScale);
terrainRoot.updateMatrixWorld(true);
const terrainBounds = new Box3().setFromObject(terrainRoot);
const terrainSize = terrainBounds.getSize(new Vector3());
const terrainHeightLookup = buildTerrainHeightLookup(terrainRoot, terrainBounds, 25);
const terrainGeometryDiagnostics = inspectTerrainGeometry(terrainRoot, terrainScale);
const terrainHeightComparison = {
  triangleCount: terrainHeightLookup.triangleCount,
  cellSizeMeters: terrainHeightLookup.cellSize,
  perMesh: [],
  allMeshes: []
};
const allHeightDeltas = [];
root.updateWorldMatrix(true, true);
root.traverseVisible(mesh => {
  if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
  mesh.updateWorldMatrix(true, false);
  const positions = mesh.geometry.attributes.position;
  const step = Math.max(1, Math.floor(positions.count / 1500));
  const deltas = [];
  let tested = 0, outsideTerrain = 0;
  const point = new Vector3();
  for (let index = 0; index < positions.count; index += step) {
    point.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
    tested++;
    const terrainY = sampleTerrainHeight(point.x, point.z, terrainHeightLookup);
    if (terrainY === null) { outsideTerrain++; continue; }
    deltas.push(point.y - terrainY);
  }
  allHeightDeltas.push(...deltas);
  terrainHeightComparison.perMesh.push({
    name: mesh.name || '(unnamed)',
    testedVertices: tested,
    outsideTerrain,
    stageAboveTerrainMeters: summarizeValues(deltas)
  });
});
terrainHeightComparison.allMeshes = {
  testedMeshes: terrainHeightComparison.perMesh.length,
  samples: allHeightDeltas.length,
  stageAboveTerrainMeters: summarizeValues(allHeightDeltas)
};
const horizontalOverlap = terrainBounds.isEmpty() || bounds.isEmpty() ? [0, 0] : [
  Math.max(0, Math.min(bounds.max.x, terrainBounds.max.x) - Math.max(bounds.min.x, terrainBounds.min.x)),
  Math.max(0, Math.min(bounds.max.z, terrainBounds.max.z) - Math.max(bounds.min.z, terrainBounds.min.z))
];
const restoredStageOneSharesTerrainFrame = horizontalOverlap[0] > 0 && horizontalOverlap[1] > 0;

function measure(rootObject) {
  rootObject.updateWorldMatrix(true, true);
  const box = new Box3().setFromObject(rootObject);
  const dimensions = box.getSize(new Vector3());
  return box.isEmpty() ? null : {
    min: box.min.toArray(),
    max: box.max.toArray(),
    size: dimensions.toArray()
  };
}


function inspectTerrainGeometry(rootObject, metersPerUnit) {
  rootObject.updateWorldMatrix(true, true);
  const meshes = [];
  const aggregate = {
    triangles: 0,
    duplicateTriangleGroupsAt1mm: 0,
    duplicateTrianglesAt1mm: 0,
    duplicateTriangleGroupsAt1cm: 0,
    duplicateTrianglesAt1cm: 0,
    degenerateBelow1e8m2: 0,
    tinyBelow1e6m2: 0,
    smallBelow1e4m2: 0,
    repeatedIndexFaces: 0,
    nonManifoldEdges: 0,
    boundaryEdges: 0
  };
  const p = [new Vector3(), new Vector3(), new Vector3()];
  const edgeMap = new Map();
  const q = (value, tolerance) => Math.round(value / tolerance);
  const pointKey = (point, tolerance) =>
    q(point.x, tolerance) + ',' + q(point.y, tolerance) + ',' + q(point.z, tolerance);
  const edgeKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
  const faceKey = keys => keys.slice().sort().join('|');

  rootObject.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const duplicateFaces1mm = new Map();
    const duplicateFaces1cm = new Map();
    let triangles = 0;
    let degenerateBelow1e8m2 = 0, tinyBelow1e6m2 = 0, smallBelow1e4m2 = 0;
    let repeatedIndexFaces = 0;
    let minArea = Infinity, maxArea = 0;
    let sumArea = 0;
    let maxAbsLocal = [0, 0, 0];

    for (let vertex = 0; vertex < position.count; vertex++) {
      maxAbsLocal[0] = Math.max(maxAbsLocal[0], Math.abs(position.getX(vertex)));
      maxAbsLocal[1] = Math.max(maxAbsLocal[1], Math.abs(position.getY(vertex)));
      maxAbsLocal[2] = Math.max(maxAbsLocal[2], Math.abs(position.getZ(vertex)));
    }

    for (let offset = 0; offset + 2 < count; offset += 3) {
      const ids = [
        index ? index.getX(offset) : offset,
        index ? index.getX(offset + 1) : offset + 1,
        index ? index.getX(offset + 2) : offset + 2
      ];
      if (ids[0] === ids[1] || ids[1] === ids[2] || ids[2] === ids[0]) {
        repeatedIndexFaces++;
      }
      for (let corner = 0; corner < 3; corner++) {
        p[corner].fromBufferAttribute(position, ids[corner]).applyMatrix4(mesh.matrixWorld);
      }
      const ab = p[1].clone().sub(p[0]);
      const ac = p[2].clone().sub(p[0]);
      const area = ab.cross(ac).length() * 0.5;
      triangles++;
      minArea = Math.min(minArea, area);
      maxArea = Math.max(maxArea, area);
      sumArea += area;
      if (area < 1e-8) degenerateBelow1e8m2++;
      if (area < 1e-6) tinyBelow1e6m2++;
      if (area < 1e-4) smallBelow1e4m2++;

      const keys1mm = p.map(point => pointKey(point, 0.001));
      const keys1cm = p.map(point => pointKey(point, 0.01));
      const key1mm = faceKey(keys1mm);
      const key1cm = faceKey(keys1cm);
      duplicateFaces1mm.set(key1mm, (duplicateFaces1mm.get(key1mm) || 0) + 1);
      duplicateFaces1cm.set(key1cm, (duplicateFaces1cm.get(key1cm) || 0) + 1);

      const exactEdgeKeys = keys1mm;
      for (let edge = 0; edge < 3; edge++) {
        const key = edgeKey(exactEdgeKeys[edge], exactEdgeKeys[(edge + 1) % 3]);
        edgeMap.set(key, (edgeMap.get(key) || 0) + 1);
      }
    }

    const duplicateGroups1mm = [...duplicateFaces1mm.values()].filter(value => value > 1);
    const duplicateGroups1cm = [...duplicateFaces1cm.values()].filter(value => value > 1);
    const duplicateTriangles1mm = duplicateGroups1mm.reduce((sum, count) => sum + count - 1, 0);
    const duplicateTriangles1cm = duplicateGroups1cm.reduce((sum, count) => sum + count - 1, 0);
    const float32UlpMeters = maxAbsLocal.map(value => {
      if (!value) return 0;
      return Math.pow(2, Math.floor(Math.log2(value)) - 23) * metersPerUnit;
    });
    const bounds = new Box3().setFromObject(mesh);
    const geometryInfo = {
      name: mesh.name || '(unnamed)',
      indexed: !!index,
      vertices: position.count,
      triangles,
      groups: geometry.groups?.length || 0,
      attributes: Object.keys(geometry.attributes || {}),
      localBounds: geometry.boundingBox ? {
        min: geometry.boundingBox.min.toArray(),
        max: geometry.boundingBox.max.toArray()
      } : null,
      worldBounds: bounds.isEmpty() ? null : {
        min: bounds.min.toArray(),
        max: bounds.max.toArray()
      },
      sourceFloat32MaxAbs: maxAbsLocal,
      estimatedFloat32UlpMeters: float32UlpMeters,
      triangleAreaM2: {
        min: Number.isFinite(minArea) ? minArea : null,
        mean: triangles ? sumArea / triangles : null,
        max: maxArea || null
      },
      repeatedIndexFaces,
      degenerateBelow1e8m2,
      tinyBelow1e6m2,
      smallBelow1e4m2,
      duplicateTriangleGroupsAt1mm: duplicateGroups1mm.length,
      duplicateTrianglesAt1mm: duplicateTriangles1mm,
      duplicateTriangleGroupsAt1cm: duplicateGroups1cm.length,
      duplicateTrianglesAt1cm: duplicateTriangles1cm
    };
    meshes.push(geometryInfo);
    aggregate.triangles += triangles;
    aggregate.duplicateTriangleGroupsAt1mm += duplicateGroups1mm.length;
    aggregate.duplicateTrianglesAt1mm += duplicateTriangles1mm;
    aggregate.duplicateTriangleGroupsAt1cm += duplicateGroups1cm.length;
    aggregate.duplicateTrianglesAt1cm += duplicateTriangles1cm;
    aggregate.degenerateBelow1e8m2 += degenerateBelow1e8m2;
    aggregate.tinyBelow1e6m2 += tinyBelow1e6m2;
    aggregate.smallBelow1e4m2 += smallBelow1e4m2;
    aggregate.repeatedIndexFaces += repeatedIndexFaces;
  });

  for (const adjacentFaces of edgeMap.values()) {
    if (adjacentFaces === 1) aggregate.boundaryEdges++;
    else if (adjacentFaces > 2) aggregate.nonManifoldEdges++;
  }
  return {
    coordinateScaleToMeters: metersPerUnit,
    meshCount: meshes.length,
    meshes,
    aggregate: { ...aggregate, uniquePositionEdges: edgeMap.size }
  };
}

function buildTerrainHeightLookup(terrainRoot, bounds, cellSize = 25) {
  const size = bounds.getSize(new Vector3());
  const cols = Math.max(1, Math.ceil(size.x / cellSize));
  const rows = Math.max(1, Math.ceil(size.z / cellSize));
  const cells = new Map();
  const large = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let triangleCount = 0;

  const insert = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(denominator) < 1e-10) return;
    const triangle = {ax, ay, az, bx, by, bz, cx, cy, cz, denominator};
    const ix0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - bounds.min.x) / cellSize));
    const ix1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx, cx) - bounds.min.x) / cellSize));
    const iz0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - bounds.min.z) / cellSize));
    const iz1 = Math.min(rows - 1, Math.floor((Math.max(az, bz, cz) - bounds.min.z) / cellSize));
    if (ix1 < ix0 || iz1 < iz0) return;
    const cellCount = (ix1 - ix0 + 1) * (iz1 - iz0 + 1);
    if (cellCount > 256) {
      large.push(triangle);
    } else {
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const key = iz * cols + ix;
          let bucket = cells.get(key);
          if (!bucket) { bucket = []; cells.set(key, bucket); }
          bucket.push(triangle);
        }
      }
    }
    triangleCount++;
  };

  terrainRoot.updateWorldMatrix(true, true);
  terrainRoot.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry;
    const positions = geometry.attributes.position;
    const index = geometry.index;
    const count = index ? index.count : positions.count;
    for (let offset = 0; offset + 2 < count; offset += 3) {
      const ia = index ? index.getX(offset) : offset;
      const ib = index ? index.getX(offset + 1) : offset + 1;
      const ic = index ? index.getX(offset + 2) : offset + 2;
      a.fromBufferAttribute(positions, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(positions, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(positions, ic).applyMatrix4(mesh.matrixWorld);
      insert(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
    }
  });
  return {originX:bounds.min.x,originZ:bounds.min.z,cellSize,cols,rows,cells,large,triangleCount};
}

function sampleTerrainHeight(x, z, lookup) {
  const ix = Math.floor((x - lookup.originX) / lookup.cellSize);
  const iz = Math.floor((z - lookup.originZ) / lookup.cellSize);
  if (ix < 0 || iz < 0 || ix >= lookup.cols || iz >= lookup.rows) return null;
  const candidates = [
    ...(lookup.cells.get(iz * lookup.cols + ix) || []),
    ...lookup.large
  ];
  for (const t of candidates) {
    const wa = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / t.denominator;
    const wb = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / t.denominator;
    const wc = 1 - wa - wb;
    if (wa >= -1e-5 && wb >= -1e-5 && wc >= -1e-5) {
      return wa * t.ay + wb * t.by + wc * t.cy;
    }
  }
  return null;
}

function summarizeValues(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a,b)=>a-b);
  const percentile = p => sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*p))];
  const mean = values.reduce((sum,value)=>sum+value,0)/values.length;
  return {
    samples: values.length,
    min: sorted[0],
    p05: percentile(0.05),
    median: percentile(0.5),
    mean,
    p95: percentile(0.95),
    max: sorted[sorted.length-1],
    within0_5m: values.filter(value=>Math.abs(value)<=0.5).length,
    within2m: values.filter(value=>Math.abs(value)<=2).length,
    within5m: values.filter(value=>Math.abs(value)<=5).length
  };
}

const rebaseTest = root.clone(true);
const allDescendantScalesReset = root.clone(true);
allDescendantScalesReset.position.fromArray(asset.transform?.position || [0, 0, 0]);
allDescendantScalesReset.rotation.fromArray(asset.transform?.rotation || [0, 0, 0]);
allDescendantScalesReset.scale.fromArray(scale || [1, 1, 1]);
allDescendantScalesReset.traverse(node => {
  if (node !== allDescendantScalesReset) node.scale.set(1, 1, 1);
});
const allScalesResetBounds = measure(allDescendantScalesReset);
const allDescendantGroupsReset = root.clone(true);
allDescendantGroupsReset.position.fromArray(asset.transform?.position || [0, 0, 0]);
allDescendantGroupsReset.rotation.fromArray(asset.transform?.rotation || [0, 0, 0]);
allDescendantGroupsReset.scale.fromArray(scale || [1, 1, 1]);
const scaledNodes = [];
allDescendantGroupsReset.traverse(node => {
  if (node === allDescendantGroupsReset) return;
  const current = node.scale.toArray();
  if (current.some(v => Math.abs(v - 1) > 1e-4)) {
    scaledNodes.push({name: node.name, oldScale: current});
    node.scale.set(1, 1, 1);
  }
});
const groupsResetBounds = measure(allDescendantGroupsReset);
const normalizedHierarchy = root.clone(true);
normalizedHierarchy.position.fromArray(asset.transform?.position || [0, 0, 0]);
normalizedHierarchy.rotation.fromArray(asset.transform?.rotation || [0, 0, 0]);
normalizedHierarchy.scale.fromArray(scale || [1, 1, 1]);
let sketchfabGroupInfo = null;
normalizedHierarchy.traverse(node => {
  if (node !== normalizedHierarchy) node.scale.set(1, 1, 1);
  if (node.name === 'ToSketchfab') {
    sketchfabGroupInfo = { originalPosition: node.position.toArray(), originalRotation: [node.rotation.x, node.rotation.y, node.rotation.z] };
    node.position.set(0, 0, 0);
  }
});
const normalizedHierarchyBounds = measure(normalizedHierarchy);
const sceneRootNode = rebaseTest.getObjectByName('MAYA_WORKING_SCENE_001');
const rebaseBefore = measure(rebaseTest);
let sceneRootTransform = null;
let boundsAfterRootOffsetRemoved = null;
if (sceneRootNode) {
  sceneRootTransform = {
    name: sceneRootNode.name,
    position: sceneRootNode.position.toArray(),
    scale: sceneRootNode.scale.toArray(),
    matrixAutoUpdate: sceneRootNode.matrixAutoUpdate
  };
  sceneRootNode.position.set(0, 0, 0);
  boundsAfterRootOffsetRemoved = measure(rebaseTest);
}
const rootTransform = {
  name: root.name || '(unnamed)',
  position: root.position.toArray(),
  scale: root.scale.toArray(),
  matrixAutoUpdate: root.matrixAutoUpdate,
  matrix: root.matrix.toArray()
};

const hierarchy = [];
for (let node = meshes.length ? root.getObjectByName(meshes.find(item => item.name === 'G1Slope_Mesh_30m')?.name) : null; node; node = node.parent) {
  hierarchy.push({
    name: node.name || '(unnamed)',
    position: node.position.toArray(),
    rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
    scale: node.scale.toArray()
  });
}


const stageTwoAsset = manifest.assets?.find(item => item.id === 'stage_2');
if (!stageTwoAsset) throw new Error('Queue 2 FBX asset stage_2 is missing from scene.json');
const stageTwoFile = 'clients/alpine-resort/' + stageTwoAsset.file;
const stageTwoBytes = readFileSync(stageTwoFile);
const stageTwoBuffer = stageTwoBytes.buffer.slice(
  stageTwoBytes.byteOffset,
  stageTwoBytes.byteOffset + stageTwoBytes.byteLength
);
const stageTwoRoot = new FBXLoader().parse(stageTwoBuffer, '');
if (!stageTwoRoot) throw new Error('FBXLoader returned no Stage 2 root');
restoreCadBridgeWorkingCoordinates(stageTwoRoot, stageTwoAsset.mayaExport);
stageTwoRoot.position.fromArray(stageTwoAsset.transform?.position || [0, 0, 0]);
stageTwoRoot.rotation.fromArray(stageTwoAsset.transform?.rotation || [0, 0, 0]);
stageTwoRoot.scale.fromArray(stageTwoAsset.transform?.scale || [1, 1, 1]);
stageTwoRoot.updateMatrixWorld(true);
const stageTwoBounds = new Box3().setFromObject(stageTwoRoot);
const stageTwoSize = stageTwoBounds.getSize(new Vector3());
const stageOneBounds = new Box3().setFromObject(root);
const stageOneLookup = buildTerrainHeightLookup(root, stageOneBounds, 15);
const stageTwoMeshAudit = [];
const stageTwoHeightAboveOriginal = [];
const stageTwoHeightAboveStageOne = [];
let stageTwoVertexCount = 0;
let stageTwoVisibleMeshCount = 0;
function sampleHighestSurfaceHeight(x, z, lookup) {
  const ix = Math.floor((x - lookup.originX) / lookup.cellSize);
  const iz = Math.floor((z - lookup.originZ) / lookup.cellSize);
  if (ix < 0 || iz < 0 || ix >= lookup.cols || iz >= lookup.rows) return null;
  const candidates = [
    ...(lookup.cells.get(iz * lookup.cols + ix) || []),
    ...lookup.large
  ];
  let highest = null;
  for (const triangle of candidates) {
    const wa = ((triangle.bz - triangle.cz) * (x - triangle.cx) +
      (triangle.cx - triangle.bx) * (z - triangle.cz)) / triangle.denominator;
    const wb = ((triangle.cz - triangle.az) * (x - triangle.cx) +
      (triangle.ax - triangle.cx) * (z - triangle.cz)) / triangle.denominator;
    const wc = 1 - wa - wb;
    if (wa >= -1e-5 && wb >= -1e-5 && wc >= -1e-5) {
      const y = wa * triangle.ay + wb * triangle.by + wc * triangle.cy;
      if (highest === null || y > highest) highest = y;
    }
  }
  return highest;
}
stageTwoRoot.traverseVisible(mesh => {
  if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
  mesh.updateWorldMatrix(true, false);
  const position = mesh.geometry.attributes.position;
  const meshBounds = new Box3().setFromObject(mesh);
  stageTwoVertexCount += position.count;
  stageTwoVisibleMeshCount++;
  const meshAboveOriginal = [];
  const meshAboveStageOne = [];
  const stride = Math.max(1, Math.floor(position.count / 4000));
  const point = new Vector3();
  for (let index = 0; index < position.count; index += stride) {
    point.fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld);
    const originalY = sampleHighestSurfaceHeight(point.x, point.z, terrainHeightLookup);
    const stageOneY = sampleHighestSurfaceHeight(point.x, point.z, stageOneLookup);
    if (originalY !== null) {
      meshAboveOriginal.push(point.y - originalY);
      stageTwoHeightAboveOriginal.push(point.y - originalY);
    }
    if (stageOneY !== null) {
      meshAboveStageOne.push(point.y - stageOneY);
      stageTwoHeightAboveStageOne.push(point.y - stageOneY);
    }
  }
  stageTwoMeshAudit.push({
    name: mesh.name || '(unnamed)',
    vertices: position.count,
    triangles: mesh.geometry.index
      ? Math.floor(mesh.geometry.index.count / 3)
      : Math.floor(position.count / 3),
    bounds: meshBounds.isEmpty() ? null : {
      min: meshBounds.min.toArray(), max: meshBounds.max.toArray(),
      size: meshBounds.getSize(new Vector3()).toArray()
    },
    aboveOriginalTerrainMeters: summarizeValues(meshAboveOriginal),
    aboveStageOneMeters: summarizeValues(meshAboveStageOne)
  });
});
const stageTwoHorizontalOverlapWithStageOne = stageTwoBounds.isEmpty() || stageOneBounds.isEmpty()
  ? [0, 0]
  : [
      Math.max(0, Math.min(stageTwoBounds.max.x, stageOneBounds.max.x) -
        Math.max(stageTwoBounds.min.x, stageOneBounds.min.x)),
      Math.max(0, Math.min(stageTwoBounds.max.z, stageOneBounds.max.z) -
        Math.max(stageTwoBounds.min.z, stageOneBounds.min.z))
    ];
const stageTwoHorizontalOverlapWithOriginal = stageTwoBounds.isEmpty() || terrainBounds.isEmpty()
  ? [0, 0]
  : [
      Math.max(0, Math.min(stageTwoBounds.max.x, terrainBounds.max.x) -
        Math.max(stageTwoBounds.min.x, terrainBounds.min.x)),
      Math.max(0, Math.min(stageTwoBounds.max.z, terrainBounds.max.z) -
        Math.max(stageTwoBounds.min.z, terrainBounds.min.z))
    ];
const stageTwoComparison = {
  manifest: {
    id: stageTwoAsset.id, name: stageTwoAsset.name, category: stageTwoAsset.category,
    phase: stageTwoAsset.phase, visible: stageTwoAsset.visible,
    transform: stageTwoAsset.transform, pluginVersion: stageTwoAsset.mayaExport?.pluginVersion,
    exportedRootName: stageTwoAsset.mayaExport?.exportedRootName,
    bytes: stageTwoBytes.byteLength, linearUnit: stageTwoAsset.mayaExport?.linearUnit,
    metersPerUnit: stageTwoAsset.mayaExport?.metersPerUnit
  },
  meshCount: stageTwoVisibleMeshCount,
  vertexCount: stageTwoVertexCount,
  bounds: stageTwoBounds.isEmpty() ? null : {
    min: stageTwoBounds.min.toArray(), max: stageTwoBounds.max.toArray(),
    size: stageTwoSize.toArray()
  },
  horizontalOverlapWithStageOneMeters: stageTwoHorizontalOverlapWithStageOne,
  horizontalOverlapWithOriginalTerrainMeters: stageTwoHorizontalOverlapWithOriginal,
  verticalSamplesAboveOriginalTerrainMeters: summarizeValues(stageTwoHeightAboveOriginal),
  verticalSamplesAboveStageOneMeters: summarizeValues(stageTwoHeightAboveStageOne),
  meshes: stageTwoMeshAudit
};

console.log(JSON.stringify({
  file,
  bytes: bytes.byteLength,
  stageTwoComparison,
  previousKnownGood: {
    commit: '6851eb9ba3566b9f283dd961d7519ed3623bf9d9',
    bytes: previousBytes.byteLength,
    rootBeforeTransform: previousRootInitial,
    meshCount: previousMeshCount,
    vertexCount: previousVertexCount,
    bounds: previousBounds.isEmpty() ? null : {
      min: previousBounds.min.toArray(),
      max: previousBounds.max.toArray(),
      size: previousSize.toArray()
    }
  },
  fbxUnitScaleFactor: root.userData?.unitScaleFactor ?? null,
  cadBridgeRestoration,
  crossMeshAngledSlopeCoincidence,
  exportedBoundsBeforeCadRestoration: exportedBounds.isEmpty() ? null : {
    min: exportedBounds.min.toArray(), max: exportedBounds.max.toArray()
  },
  manifestScale: scale ?? null,
  meshCount: meshes.length,
  visibleMeshCount,
  vertexCount,
  boundsEmpty: bounds.isEmpty(),
  bounds: bounds.isEmpty() ? null : { min: bounds.min.toArray(), max: bounds.max.toArray(), size: size.toArray() },
  terrainComparison: {
    sourceScene: realTerrainManifest.mayaExport?.sourceScene,
    realTerrainManifestBoundsCm: realTerrainManifest.mayaExport?.worldBounds ?? null,
    realTerrainScale: terrainScale,
    terrainGeometryDiagnostics,
    realTerrainBoundsMeters: terrainBounds.isEmpty() ? null : {
      min: terrainBounds.min.toArray(),
      max: terrainBounds.max.toArray(),
      size: terrainSize.toArray()
    },
    stageOneTerrainHorizontalOverlapMeters: horizontalOverlap,
    restoredStageOneSharesTerrainFrame,
    stageOneTerrainHeightComparison: terrainHeightComparison
  },
  rootTransform,
  rebaseTest: { before: rebaseBefore, sceneRootTransform, afterRemovingSceneRootTranslation: boundsAfterRootOffsetRemoved },
  scaleTests: {
    allDescendantScalesReset: allScalesResetBounds,
    descendantsWhoseScaleWasChanged: scaledNodes,
    allNonRootGroupsScaleReset: groupsResetBounds,
    normalizedWithoutToSketchfabOffset: normalizedHierarchyBounds,
    toSketchfabGroup: sketchfabGroupInfo
  },
  targetMeshHierarchy: hierarchy,
  meshes
}, null, 2));

if (!meshes.length || !vertexCount || bounds.isEmpty()) {
  throw new Error('Three.js FBXLoader found no usable mesh geometry.');
}
if (!visibleMeshCount) {
  throw new Error('Three.js FBXLoader found meshes, but all are hidden in the FBX hierarchy.');
}
if (asset.mayaExport?.cadBridge?.inverseApplied === true && !restoredStageOneSharesTerrainFrame) {
  throw new Error('Stage1 geometry does not overlap canonical Terrain after CAD Bridge restoration.');
}
