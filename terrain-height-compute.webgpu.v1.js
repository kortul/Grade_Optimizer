import {
  Fn, If, Loop, float, floor, uint, max,
  instanceIndex, storage
} from 'three/tsl';

const EMPTY_HEIGHT = -3.402823466e+38;
const GPU_SAMPLE_MIN_POINTS = 1024;
const MAX_GPU_QUERY_POINTS = 65536;

function numeric(value, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

export function packTerrainHeightLookup(lookup) {
  if (!lookup?.cells || !(lookup.cols > 0) || !(lookup.rows > 0)) {
    throw new TypeError('A populated terrain height lookup is required.');
  }

  const triangles = [];
  const triangleIndex = new Map();
  const add = triangle => {
    const existing = triangleIndex.get(triangle);
    if (existing !== undefined) return existing;
    const index = triangles.length;
    triangleIndex.set(triangle, index);
    triangles.push(triangle);
    return index;
  };

  const offsets = new Uint32Array(lookup.cols * lookup.rows + 1);
  const cellTriangleIds = [];
  for (let cell = 0; cell < lookup.cols * lookup.rows; cell++) {
    offsets[cell] = cellTriangleIds.length;
    const bucket = lookup.cells.get(cell) || [];
    for (const triangle of bucket) cellTriangleIds.push(add(triangle));
  }
  offsets[offsets.length - 1] = cellTriangleIds.length;

  const largeTriangleIds = [];
  for (const triangle of lookup.large || []) largeTriangleIds.push(add(triangle));

  const a = new Float32Array(triangles.length * 4);
  const b = new Float32Array(triangles.length * 4);
  const c = new Float32Array(triangles.length * 4);
  triangles.forEach((triangle, index) => {
    const offset = index * 4;
    a.set([triangle.ax, triangle.az, triangle.ay, triangle.den], offset);
    b.set([triangle.bx, triangle.bz, triangle.by, 0], offset);
    c.set([triangle.cx, triangle.cz, triangle.cy, 0], offset);
  });

  return {
    originX: numeric(lookup.originX),
    originZ: numeric(lookup.originZ),
    cellSize: numeric(lookup.cellSize, 1),
    cols: Math.max(1, Math.floor(numeric(lookup.cols, 1))),
    rows: Math.max(1, Math.floor(numeric(lookup.rows, 1))),
    offsets,
    cellTriangleIds: Uint32Array.from(cellTriangleIds),
    largeTriangleIds: Uint32Array.from(largeTriangleIds),
    triangleA: a,
    triangleB: b,
    triangleC: c,
    triangleCount: triangles.length,
    cellReferenceCount: cellTriangleIds.length,
    largeTriangleCount: largeTriangleIds.length
  };
}

function sampleTriangle(pack, triangleIndex, x, z, currentBest) {
  const offset = triangleIndex * 4;
  const ax = pack.triangleA[offset], az = pack.triangleA[offset + 1];
  const ay = pack.triangleA[offset + 2], den = pack.triangleA[offset + 3];
  const bx = pack.triangleB[offset], bz = pack.triangleB[offset + 1];
  const by = pack.triangleB[offset + 2];
  const cx = pack.triangleC[offset], cz = pack.triangleC[offset + 1];
  const cy = pack.triangleC[offset + 2];
  if (!Number.isFinite(den) || Math.abs(den) < 1e-10) return currentBest;
  const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den;
  const wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
  const wc = 1 - wa - wb;
  if (wa < -1e-5 || wb < -1e-5 || wc < -1e-5) return currentBest;
  const y = wa * ay + wb * by + wc * cy;
  return Number.isFinite(y) && (currentBest === null || y > currentBest) ? y : currentBest;
}

export function samplePackedTerrainHeight(pack, x, z) {
  if (!pack || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  const cellX = Math.floor((x - pack.originX) / pack.cellSize);
  const cellZ = Math.floor((z - pack.originZ) / pack.cellSize);
  if (cellX < 0 || cellZ < 0 || cellX >= pack.cols || cellZ >= pack.rows) return null;
  const cell = cellZ * pack.cols + cellX;
  const start = pack.offsets[cell], end = pack.offsets[cell + 1];
  let best = null;
  for (let index = start; index < end; index++) {
    best = sampleTriangle(pack, pack.cellTriangleIds[index], x, z, best);
  }
  for (const triangleIndex of pack.largeTriangleIds) {
    best = sampleTriangle(pack, triangleIndex, x, z, best);
  }
  return best;
}

function makeAttribute(THREE, typedArray, itemSize) {
  return new THREE.StorageBufferAttribute(typedArray, itemSize, typedArray.constructor);
}

function buildComputeNode(attributes, pack, pointCount) {
  const pointBuffer = storage(attributes.points, 'vec2', pointCount).toReadOnly();
  const offsetBuffer = storage(attributes.offsets, 'uint', pack.offsets.length).toReadOnly();
  const cellIndexBuffer = storage(attributes.cellTriangleIds, 'uint', Math.max(1, pack.cellTriangleIds.length)).toReadOnly();
  const largeIndexBuffer = storage(attributes.largeTriangleIds, 'uint', Math.max(1, pack.largeTriangleIds.length)).toReadOnly();
  const triangleABuffer = storage(attributes.triangleA, 'vec4', pack.triangleCount).toReadOnly();
  const triangleBBuffer = storage(attributes.triangleB, 'vec4', pack.triangleCount).toReadOnly();
  const triangleCBuffer = storage(attributes.triangleC, 'vec4', pack.triangleCount).toReadOnly();
  const outputBuffer = storage(attributes.output, 'float', pointCount);

  const compute = Fn(() => {
    const query = pointBuffer.element(instanceIndex);
    const x = query.x;
    const z = query.y;
    const cellX = floor(x.sub(float(pack.originX)).div(float(pack.cellSize)));
    const cellZ = floor(z.sub(float(pack.originZ)).div(float(pack.cellSize)));
    const bestY = float(EMPTY_HEIGHT).toVar();

    const inBounds = cellX.greaterThanEqual(float(0))
      .and(cellZ.greaterThanEqual(float(0)))
      .and(cellX.lessThan(float(pack.cols)))
      .and(cellZ.lessThan(float(pack.rows)));

    const considerTriangle = triangleIndex => {
      const a = triangleABuffer.element(triangleIndex);
      const b = triangleBBuffer.element(triangleIndex);
      const c = triangleCBuffer.element(triangleIndex);
      const wa = b.y.sub(c.y).mul(x.sub(c.x))
        .add(c.x.sub(b.x).mul(z.sub(c.y))).div(a.w);
      const wb = c.y.sub(a.y).mul(x.sub(c.x))
        .add(a.x.sub(c.x).mul(z.sub(c.y))).div(a.w);
      const wc = float(1).sub(wa).sub(wb);
      const inside = wa.greaterThanEqual(float(-1e-5))
        .and(wb.greaterThanEqual(float(-1e-5)))
        .and(wc.greaterThanEqual(float(-1e-5)));
      If(inside, () => {
        const height = wa.mul(a.z).add(wb.mul(b.z)).add(wc.mul(c.z));
        bestY.assign(max(bestY, height));
      });
    };

    If(inBounds, () => {
      const cellId = uint(cellZ).mul(uint(pack.cols)).add(uint(cellX));
      const start = offsetBuffer.element(cellId);
      const end = offsetBuffer.element(cellId.add(uint(1)));
      const cursor = uint(0).toVar();
      cursor.assign(start);
      Loop(cursor.lessThan(end), () => {
        considerTriangle(cellIndexBuffer.element(cursor));
        cursor.addAssign(uint(1));
      });
    });

    const largeCursor = uint(0).toVar();
    Loop(largeCursor.lessThan(uint(pack.largeTriangleCount)), () => {
      considerTriangle(largeIndexBuffer.element(largeCursor));
      largeCursor.addAssign(uint(1));
    });

    outputBuffer.element(instanceIndex).assign(bestY);
  })().compute(pointCount, [64]);

  return compute;
}

export async function sampleTerrainHeightsGpu(THREE, renderer, lookup, points, {
  minimumPoints = GPU_SAMPLE_MIN_POINTS,
  maxBatchPoints = MAX_GPU_QUERY_POINTS,
  onDiagnostics = null
} = {}) {
  if (!Array.isArray(points) || points.length === 0) return new Float32Array(0);
  if (renderer?.backend?.isWebGPUBackend !== true ||
      typeof renderer.computeAsync !== 'function' ||
      typeof renderer.getArrayBufferAsync !== 'function' ||
      typeof THREE?.StorageBufferAttribute !== 'function') {
    return null;
  }
  if (points.length < minimumPoints) return null;

  const pack = packTerrainHeightLookup(lookup);
  if (!pack.triangleCount || !pack.offsets.length) return null;

  const values = new Float32Array(points.length);
  const batchSize = Math.max(1, Math.min(MAX_GPU_QUERY_POINTS, Math.floor(maxBatchPoints) || MAX_GPU_QUERY_POINTS));
  let elapsedComputeMs = 0, readbackMs = 0;
  const packedAttributes = {
    offsets: makeAttribute(THREE, pack.offsets, 1),
    cellTriangleIds: makeAttribute(THREE, pack.cellTriangleIds.length ? pack.cellTriangleIds : new Uint32Array([0]), 1),
    largeTriangleIds: makeAttribute(THREE, pack.largeTriangleIds.length ? pack.largeTriangleIds : new Uint32Array([0]), 1),
    triangleA: makeAttribute(THREE, pack.triangleA, 4),
    triangleB: makeAttribute(THREE, pack.triangleB, 4),
    triangleC: makeAttribute(THREE, pack.triangleC, 4)
  };

  try {
    for (let start = 0; start < points.length; start += batchSize) {
      const end = Math.min(points.length, start + batchSize);
      const count = end - start;
      const queryData = new Float32Array(count * 2);
      for (let index = 0; index < count; index++) {
        const point = points[start + index];
        queryData[index * 2] = Number(point.x);
        queryData[index * 2 + 1] = Number(point.z);
      }

      const attributes = {
        ...packedAttributes,
        points: makeAttribute(THREE, queryData, 2),
        output: new THREE.StorageBufferAttribute(count, 1, Float32Array)
      };
      const computeNode = buildComputeNode(attributes, pack, count);
      try {
        const computeStarted = performance.now();
        await renderer.computeAsync(computeNode);
        elapsedComputeMs += performance.now() - computeStarted;

        const readbackStarted = performance.now();
        const buffer = await renderer.getArrayBufferAsync(attributes.output);
        readbackMs += performance.now() - readbackStarted;
        const output = new Float32Array(buffer);
        for (let index = 0; index < count; index++) {
          values[start + index] = output[index] <= EMPTY_HEIGHT * 0.5 ? NaN : output[index];
        }
      } finally {
        computeNode.dispose?.();
        attributes.points.dispose?.();
        attributes.output.dispose?.();
      }
    }

    onDiagnostics?.({
      pointCount: points.length,
      batchSize,
      triangleCount: pack.triangleCount,
      cellReferenceCount: pack.cellReferenceCount,
      largeTriangleCount: pack.largeTriangleCount,
      computeMs: elapsedComputeMs,
      readbackMs
    });
    return values;
  } catch (error) {
    console.warn('[Grade Optimizer WebGPU Compute] Terrain-height batch failed; using the CPU sampler for this rebuild.', error);
    return null;
  } finally {
    for (const attribute of Object.values(packedAttributes)) attribute.dispose?.();
  }
}

export const TERRAIN_GPU_SAMPLE_MIN_POINTS = GPU_SAMPLE_MIN_POINTS;
