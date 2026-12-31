import { classifyStageOneSurfaceKind } from './stage-one-materials.v1.js';

/**
 * The Stage 1 FBX contains thin black AngledSlopes faces which overlap white
 * Slopes faces from both the same mesh and neighboring intersection meshes.
 * A camera-facing depth test can therefore select white or black depending
 * on the viewing angle. Where the two authored surfaces overlap in XZ and
 * remain within a small vertical tolerance, transfer only that white overlap
 * patch to the Angled material. Geometry heights and all vertex attributes
 * are interpolated and preserved; no whole source face is simply recolored.
 *
 * Call after applying final asset transforms. World coordinates must be metres.
 */
export function prioritizeStageOneAngledOverlappingSlopes(THREE, root, {
  maxVerticalGapMeters = 0.10,
  minOverlapAreaMeters2 = 1e-5,
  cellSizeMeters = 8
} = {}) {
  const stats = {
    changedMeshes: 0,
    sourceSlopesTriangles: 0,
    recoloredSourceSlopesTriangles: 0,
    recoloredTriangleFragments: 0,
    recoloredProjectedAreaM2: 0,
    generatedTriangles: 0,
    maxVerticalGapMeters
  };
  if (!THREE?.BufferGeometry || !THREE?.BufferAttribute || !root?.traverse) return stats;
  if (!Number.isFinite(maxVerticalGapMeters) || maxVerticalGapMeters <= 0) {
    throw new RangeError('maxVerticalGapMeters must be positive and expressed in metres.');
  }

  root.updateWorldMatrix?.(true, true);
  const meshRecords = [];
  const angledTriangles = [];
  const slopesTriangles = [];
  let globalAngledMaterial = null;

  const materialKind = material =>
    classifyStageOneSurfaceKind(material?.userData?.gradeOptimizerStageOneSurfaceKind) ||
    classifyStageOneSurfaceKind(material?.userData?.gradeOptimizerFbxSourceMaterialName) ||
    classifyStageOneSurfaceKind(material?.name);

  const groupAt = (groups, offset) => {
    if (!groups.length) return 0;
    for (const group of groups) {
      if (offset >= group.start && offset + 3 <= group.start + group.count) {
        return group.materialIndex ?? 0;
      }
    }
    return 0;
  };

  const area2 = points =>
    (points[1].x - points[0].x) * (points[2].z - points[0].z) -
    (points[1].z - points[0].z) * (points[2].x - points[0].x);

  const cross2 = (ax, az, bx, bz, px, pz) =>
    (bx - ax) * (pz - az) - (bz - az) * (px - ax);

  const polygonArea = polygon => {
    if (polygon.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length];
      sum += p.x * q.z - q.x * p.z;
    }
    return Math.abs(sum) * 0.5;
  };

  const cleanPolygon = polygon => {
    const output = [];
    for (const point of polygon) {
      const previous = output[output.length - 1];
      if (!previous || Math.hypot(point.x - previous.x, point.z - previous.z) > 1e-8) {
        output.push(point);
      }
    }
    if (output.length > 1) {
      const first = output[0], last = output[output.length - 1];
      if (Math.hypot(first.x - last.x, first.z - last.z) <= 1e-8) output.pop();
    }
    return output;
  };

  const clipTriangle = (subject, clip) => {
    const orientation = Math.sign(area2(clip));
    if (!orientation) return [];
    let polygon = subject.map(point => ({ x: point.x, z: point.z }));
    for (let edge = 0; edge < 3 && polygon.length; edge++) {
      const p = clip[edge], q = clip[(edge + 1) % 3];
      const input = polygon;
      polygon = [];
      const signed = point => orientation * cross2(p.x, p.z, q.x, q.z, point.x, point.z);
      for (let i = 0; i < input.length; i++) {
        const current = input[i], previous = input[(i + input.length - 1) % input.length];
        const dc = signed(current), dp = signed(previous);
        const currentInside = dc >= -1e-9, previousInside = dp >= -1e-9;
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
      polygon = cleanPolygon(polygon);
    }
    return polygon;
  };

  const clipByValue = (polygon, valueFn) => {
    if (polygon.length < 3) return [];
    const output = [];
    for (let i = 0; i < polygon.length; i++) {
      const current = polygon[i], previous = polygon[(i + polygon.length - 1) % polygon.length];
      const dc = valueFn(current), dp = valueFn(previous);
      const currentInside = dc <= 1e-9, previousInside = dp <= 1e-9;
      if (currentInside !== previousInside) {
        const denominator = dp - dc;
        const t = Math.abs(denominator) > 1e-12 ? dp / denominator : 0;
        output.push({
          x: previous.x + (current.x - previous.x) * t,
          z: previous.z + (current.z - previous.z) * t
        });
      }
      if (currentInside) output.push(current);
    }
    return cleanPolygon(output);
  };

  const splitByClipEdge = (polygon, a, b, orientation) => {
    const inside = [], outside = [];
    const signed = point => orientation * cross2(a.x, a.z, b.x, b.z, point.x, point.z);
    for (let i = 0; i < polygon.length; i++) {
      const current = polygon[i], previous = polygon[(i + polygon.length - 1) % polygon.length];
      const dc = signed(current), dp = signed(previous);
      const currentInside = dc >= -1e-9, previousInside = dp >= -1e-9;
      if (currentInside !== previousInside) {
        const denominator = dp - dc;
        const t = Math.abs(denominator) > 1e-12 ? dp / (dp - dc) : 0;
        const intersection = {
          x: previous.x + (current.x - previous.x) * t,
          z: previous.z + (current.z - previous.z) * t
        };
        inside.push(intersection);
        outside.push(intersection);
      }
      if (currentInside) inside.push(current);
      else outside.push(current);
    }
    return { inside: cleanPolygon(inside), outside: cleanPolygon(outside) };
  };

  const subtractConvexPolygon = (subject, clip) => {
    const orientation = Math.sign(polygonAreaSigned(clip));
    if (!orientation || subject.length < 3 || clip.length < 3) {
      return { outside: [subject], inside: [] };
    }
    let pending = [subject];
    const outside = [];
    for (let edge = 0; edge < clip.length && pending.length; edge++) {
      const next = [];
      const a = clip[edge], b = clip[(edge + 1) % clip.length];
      for (const polygon of pending) {
        const split = splitByClipEdge(polygon, a, b, orientation);
        if (split.outside.length >= 3 && polygonArea(split.outside) > 1e-9) outside.push(split.outside);
        if (split.inside.length >= 3 && polygonArea(split.inside) > 1e-9) next.push(split.inside);
      }
      pending = next;
    }
    return { outside, inside: pending };
  };

  function polygonAreaSigned(polygon) {
    if (polygon.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length];
      sum += p.x * q.z - q.x * p.z;
    }
    return sum * 0.5;
  }

  const barycentric = (points, point) => {
    const [a, b, c] = points;
    const denominator = cross2(a.x, a.z, b.x, b.z, c.x, c.z);
    if (Math.abs(denominator) < 1e-12) return null;
    const w1 = cross2(a.x, a.z, point.x, point.z, c.x, c.z) / denominator;
    const w2 = cross2(a.x, a.z, b.x, b.z, point.x, point.z) / denominator;
    return [1 - w1 - w2, w1, w2];
  };

  const interpolateY = (triangle, point) => {
    const weights = barycentric(triangle.worldPoints, point);
    if (!weights) return NaN;
    return weights[0] * triangle.worldPoints[0].y +
      weights[1] * triangle.worldPoints[1].y +
      weights[2] * triangle.worldPoints[2].y;
  };

  const cellKey = (x, z) => Math.floor(z / cellSizeMeters) + ':' + Math.floor(x / cellSizeMeters);
  const cells = new Map();
  const largeAngledTriangles = [];
  const addAngledToGrid = triangle => {
    const minX = Math.floor(triangle.minX / cellSizeMeters);
    const maxX = Math.floor(triangle.maxX / cellSizeMeters);
    const minZ = Math.floor(triangle.minZ / cellSizeMeters);
    const maxZ = Math.floor(triangle.maxZ / cellSizeMeters);
    const total = (maxX - minX + 1) * (maxZ - minZ + 1);
    if (total > 2500) {
      largeAngledTriangles.push(triangle);
      return;
    }
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const key = cellKey(x * cellSizeMeters, z * cellSizeMeters);
        let bucket = cells.get(key);
        if (!bucket) { bucket = []; cells.set(key, bucket); }
        bucket.push(triangle);
      }
    }
  };

  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position || !mesh.material) return;
    mesh.updateWorldMatrix?.(true, false);
    const geometry = mesh.geometry;
    if (Object.values(geometry.morphAttributes || {}).some(items => items?.length)) return;
    const attributes = Object.entries(geometry.attributes || {});
    if (!attributes.length || attributes.some(([, attribute]) =>
      !attribute?.array || attribute.isInterleavedBufferAttribute ||
      attribute.isInstancedBufferAttribute || !Number.isInteger(attribute.itemSize) ||
      attribute.itemSize < 1
    )) return;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const kinds = materials.map(materialKind);
    if (!kinds.some(kind => kind === 'slopes' || kind === 'angled')) return;

    const record = {
      mesh, geometry, attributes, materials, kinds,
      slopeMaterial: materials[kinds.indexOf('slopes')] || null,
      angledMaterial: materials[kinds.indexOf('angled')] || null,
      triangles: [],
      hasOverlap: false
    };
    if (!globalAngledMaterial && record.angledMaterial) globalAngledMaterial = record.angledMaterial;
    meshRecords.push(record);

    const position = geometry.attributes.position;
    const index = geometry.index;
    const elementCount = index?.count ?? position.count;
    const drawStart = Math.max(0, Number(geometry.drawRange?.start) || 0);
    const drawCount = Number.isFinite(geometry.drawRange?.count)
      ? geometry.drawRange.count : elementCount;
    const drawEnd = Math.min(elementCount, drawStart + drawCount);
    const groups = geometry.groups || [];

    for (let offset = drawStart; offset + 2 < drawEnd; offset += 3) {
      const materialIndex = groupAt(groups, offset);
      const kind = kinds[materialIndex] || kinds[0] || '';
      if (kind !== 'slopes' && kind !== 'angled') continue;
      const indices = [
        index ? index.getX(offset) : offset,
        index ? index.getX(offset + 1) : offset + 1,
        index ? index.getX(offset + 2) : offset + 2
      ];
      const worldPoints = indices.map(vertexIndex => {
        const point = new THREE.Vector3().fromBufferAttribute(position, vertexIndex);
        point.applyMatrix4(mesh.matrixWorld);
        return { x: point.x, y: point.y, z: point.z };
      });
      if (Math.abs(area2(worldPoints)) < 1e-9) continue;
      const triangle = {
        record, kind, indices, worldPoints,
        id: (mesh.uuid || mesh.name || 'mesh') + ':' + offset,
        minX: Math.min(...worldPoints.map(point => point.x)),
        maxX: Math.max(...worldPoints.map(point => point.x)),
        minZ: Math.min(...worldPoints.map(point => point.z)),
        maxZ: Math.max(...worldPoints.map(point => point.z)),
        split: null
      };
      record.triangles.push(triangle);
      if (kind === 'angled') angledTriangles.push(triangle);
      else {
        slopesTriangles.push(triangle);
        stats.sourceSlopesTriangles++;
      }
    }
  });

  if (!globalAngledMaterial || !angledTriangles.length || !slopesTriangles.length) {
    root.userData = root.userData || {};
    root.userData.gradeOptimizerAngledOverlapPriority = stats;
    return stats;
  }

  angledTriangles.forEach(addAngledToGrid);

  const candidateFor = triangle => {
    const minX = Math.floor(triangle.minX / cellSizeMeters);
    const maxX = Math.floor(triangle.maxX / cellSizeMeters);
    const minZ = Math.floor(triangle.minZ / cellSizeMeters);
    const maxZ = Math.floor(triangle.maxZ / cellSizeMeters);
    const total = (maxX - minX + 1) * (maxZ - minZ + 1);
    if (total > 2500) return angledTriangles;
    const candidates = new Set(largeAngledTriangles);
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const bucket = cells.get(cellKey(x * cellSizeMeters, z * cellSizeMeters)) || [];
        bucket.forEach(item => candidates.add(item));
      }
    }
    return candidates;
  };

  for (const slopeTriangle of slopesTriangles) {
    const subject = slopeTriangle.worldPoints.map(point => ({ x: point.x, z: point.z }));
    let remaining = [subject];
    const blackFragments = [];
    const seen = new Set();

    for (const angledTriangle of candidateFor(slopeTriangle)) {
      if (seen.has(angledTriangle.id)) continue;
      seen.add(angledTriangle.id);
      const intersection = clipTriangle(subject, angledTriangle.worldPoints);
      if (intersection.length < 3 || polygonArea(intersection) <= minOverlapAreaMeters2) continue;

      const difference = point =>
        interpolateY(slopeTriangle, point) - interpolateY(angledTriangle, point);
      let near = clipByValue(intersection, point => difference(point) - maxVerticalGapMeters);
      near = clipByValue(near, point => -difference(point) - maxVerticalGapMeters);
      if (near.length < 3 || polygonArea(near) <= minOverlapAreaMeters2) continue;

      const nextRemaining = [];
      for (const piece of remaining) {
        const split = subtractConvexPolygon(piece, near);
        nextRemaining.push(...split.outside);
        blackFragments.push(...split.inside);
      }
      remaining = nextRemaining;
      if (!remaining.length) break;
    }

    if (blackFragments.length) {
      slopeTriangle.split = { slopes: remaining, angled: blackFragments };
      slopeTriangle.record.hasOverlap = true;
      stats.recoloredSourceSlopesTriangles++;
      stats.recoloredProjectedAreaM2 += blackFragments.reduce((sum, polygon) => sum + polygonArea(polygon), 0);
      stats.recoloredTriangleFragments += blackFragments.reduce((sum, polygon) => sum + Math.max(1, polygon.length - 2), 0);
    }
  }

  const appendPolygon = (buckets, attributes, triangle, polygon, kind) => {
    const bucket = buckets[kind];
    if (!bucket || polygon.length < 3) return 0;
    const [p0, ...rest] = polygon;
    let triangleCount = 0;
    for (let index = 0; index + 1 < rest.length; index++) {
      const points = [p0, rest[index], rest[index + 1]];
      if (polygonArea(points) <= 1e-10) continue;
      for (const point of points) {
        const weights = barycentric(triangle.worldPoints, point);
        if (!weights) continue;
        for (const [name, attribute] of attributes) {
          const stride = attribute.itemSize;
          const source = attribute.array;
          const values = bucket.attributes.get(name);
          const i0 = triangle.indices[0] * stride;
          const i1 = triangle.indices[1] * stride;
          const i2 = triangle.indices[2] * stride;
          for (let component = 0; component < stride; component++) {
            values.push(
              source[i0 + component] * weights[0] +
              source[i1 + component] * weights[1] +
              source[i2 + component] * weights[2]
            );
          }
        }
      }
      triangleCount++;
    }
    return triangleCount;
  };

  for (const record of meshRecords) {
    if (!record.hasOverlap) continue;
    if (!record.slopeMaterial || !globalAngledMaterial) continue;

    const buckets = {
      slopes: { attributes: new Map(record.attributes.map(([name]) => [name, []])) },
      angled: { attributes: new Map(record.attributes.map(([name]) => [name, []])) }
    };
    let slopesElementCount = 0, angledElementCount = 0;
    for (const triangle of record.triangles) {
      if (triangle.kind === 'angled') {
        const polygon = triangle.worldPoints.map(point => ({ x: point.x, z: point.z }));
        angledElementCount += appendPolygon(buckets, record.attributes, triangle, polygon, 'angled') * 3;
        continue;
      }
      if (triangle.split) {
        for (const polygon of triangle.split.slopes) {
          slopesElementCount += appendPolygon(buckets, record.attributes, triangle, polygon, 'slopes') * 3;
        }
        for (const polygon of triangle.split.angled) {
          angledElementCount += appendPolygon(buckets, record.attributes, triangle, polygon, 'angled') * 3;
        }
      } else {
        const polygon = triangle.worldPoints.map(point => ({ x: point.x, z: point.z }));
        slopesElementCount += appendPolygon(buckets, record.attributes, triangle, polygon, 'slopes') * 3;
      }
    }

    const output = new THREE.BufferGeometry();
    output.name = (record.geometry.name || record.mesh.name || 'Stage1') + '_AngledPriority';
    output.userData = {
      ...(record.geometry.userData || {}),
      gradeOptimizerAngledPriority: {
        maxVerticalGapMeters,
        recoloredProjectedAreaM2: stats.recoloredProjectedAreaM2
      }
    };
    for (const [name, sourceAttribute] of record.attributes) {
      const slopeValues = buckets.slopes.attributes.get(name);
      const angledValues = buckets.angled.attributes.get(name);
      const typed = new sourceAttribute.array.constructor(slopeValues.length + angledValues.length);
      typed.set(slopeValues, 0);
      typed.set(angledValues, slopeValues.length);
      const attribute = new THREE.BufferAttribute(typed, sourceAttribute.itemSize, sourceAttribute.normalized);
      attribute.name = sourceAttribute.name || '';
      if (sourceAttribute.usage !== undefined && attribute.setUsage) attribute.setUsage(sourceAttribute.usage);
      if (sourceAttribute.gpuType !== undefined) attribute.gpuType = sourceAttribute.gpuType;
      output.setAttribute(name, attribute);
    }
    if (slopesElementCount > 0) output.addGroup(0, slopesElementCount, 0);
    if (angledElementCount > 0) output.addGroup(slopesElementCount, angledElementCount, 1);
    output.setDrawRange(0, slopesElementCount + angledElementCount);
    output.computeBoundingBox?.();
    output.computeBoundingSphere?.();

    record.mesh.geometry = output;
    record.mesh.material = [record.slopeMaterial, globalAngledMaterial];
    record.mesh.userData = {
      ...(record.mesh.userData || {}),
      gradeOptimizerAngledPriorityApplied: {
        recoloredSlopesTriangles: record.triangles.filter(triangle => triangle.split).length,
        recoloredFragments: record.triangles
          .filter(triangle => triangle.split)
          .reduce((sum, triangle) => sum + triangle.split.angled.reduce((count, polygon) => count + Math.max(1, polygon.length - 2), 0), 0)
      }
    };
    stats.changedMeshes++;
    stats.generatedTriangles += (slopesElementCount + angledElementCount) / 3;
  }

  root.userData = root.userData || {};
  root.userData.gradeOptimizerAngledOverlapPriority = stats;
  return stats;
}

/**
 * Final Stage 1 render-state pass.
 *
 * The white Slopes material can be FrontSide while Angled is DoubleSide.
 * That leaves the white face able to disappear on its reverse side and expose
 * a second, nearly coincident surface. Both semantic materials must render
 * from either side. Where they coincide, give the authored black Angled face
 * an explicit depth-buffer lead over the white snow material.
 *
 * Run after the generic imported-slope depth bias, otherwise that later pass
 * would overwrite the material-specific priority.
 */
export function enforceStageOneSurfaceRenderPriority(THREE, root, {
  // Small additional depth-buffer priority for piste faces over the terrain.
  // This is render-only: it does not translate meshes or affect world-space Y.
  slopesPolygonOffsetFactor = -2,
  slopesPolygonOffsetUnits = -1,
  angledPolygonOffsetFactor = -4,
  angledPolygonOffsetUnits = -4
} = {}) {
  const stats = {
    meshes: 0,
    slopesMaterials: 0,
    angledMaterials: 0,
    adjustedMaterials: 0
  };
  if (!THREE?.DoubleSide || !root?.traverse) return stats;

  const materialKind = material =>
    classifyStageOneSurfaceKind(material?.userData?.gradeOptimizerStageOneSurfaceKind) ||
    classifyStageOneSurfaceKind(material?.userData?.gradeOptimizerFbxSourceMaterialName) ||
    classifyStageOneSurfaceKind(material?.name);

  root.traverse(object => {
    if (!object.isMesh || !object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    let meshAdjusted = false;

    const adjusted = materials.map(material => {
      if (!material) return material;
      const kind = materialKind(material);
      if (kind !== 'slopes' && kind !== 'angled') return material;

      if (kind === 'slopes') {
        stats.slopesMaterials++;
        // Keep the white piste surface just in front of Original Terrain in depth.
        // Angled keeps its stronger local bias so it wins only its authored overlap.
        material.polygonOffset = true;
        material.polygonOffsetFactor = slopesPolygonOffsetFactor;
        material.polygonOffsetUnits = slopesPolygonOffsetUnits;
      } else {
        stats.angledMaterials++;
        material.polygonOffset = true;
        material.polygonOffsetFactor = angledPolygonOffsetFactor;
        material.polygonOffsetUnits = angledPolygonOffsetUnits;
      }

      material.side = THREE.DoubleSide;
      material.depthTest = true;
      if (!material.transparent) material.depthWrite = true;
      material.needsUpdate = true;
      stats.adjustedMaterials++;
      meshAdjusted = true;
      return material;
    });

    object.material = Array.isArray(object.material) ? adjusted : adjusted[0];
    if (meshAdjusted) stats.meshes++;
  });

  root.userData = root.userData || {};
  root.userData.gradeOptimizerStageOneRenderPriority = stats;
  return stats;
}
