import {
  Fn, If, Loop, float, floor, uint, max,
  instanceIndex, storage
} from 'three/tsl';
import { packTerrainHeightLookup } from './terrain-height-compute-core.v1.js';
import { sampleTerrainHeight } from './safety-fences.v1.js?v=6';

const EMPTY_HEIGHT = -3.402823466e+38;
const GPU_SAMPLE_MIN_POINTS = 1024;
const MAX_GPU_QUERY_POINTS = 65536;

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

const terrainGpuResourceCache = new WeakMap();

function getPersistentTerrainGpuResources(THREE, renderer, lookup) {
  let perRenderer = terrainGpuResourceCache.get(lookup);
  if (!perRenderer) {
    perRenderer = new WeakMap();
    terrainGpuResourceCache.set(lookup, perRenderer);
  }

  let resources = perRenderer.get(renderer);
  if (resources) return resources;

  const pack = packTerrainHeightLookup(lookup);
  resources = { pack, attributes: null, disabled: false };
  if (!pack.triangleCount || !pack.offsets.length) {
    resources.disabled = true;
    perRenderer.set(renderer, resources);
    return resources;
  }

  resources.attributes = {
    offsets: makeAttribute(THREE, pack.offsets, 1),
    cellTriangleIds: makeAttribute(THREE, pack.cellTriangleIds.length ? pack.cellTriangleIds : new Uint32Array([0]), 1),
    largeTriangleIds: makeAttribute(THREE, pack.largeTriangleIds.length ? pack.largeTriangleIds : new Uint32Array([0]), 1),
    triangleA: makeAttribute(THREE, pack.triangleA, 4),
    triangleB: makeAttribute(THREE, pack.triangleB, 4),
    triangleC: makeAttribute(THREE, pack.triangleC, 4)
  };
  resources.dispose = () => {
    for (const attribute of Object.values(resources.attributes || {})) attribute.dispose?.();
    resources.attributes = null;
  };
  perRenderer.set(renderer, resources);
  return resources;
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
  if (points.length < minimumPoints || !lookup) return null;

  let resources;
  try {
    resources = getPersistentTerrainGpuResources(THREE, renderer, lookup);
  } catch (error) {
    console.warn('[Grade Optimizer WebGPU Compute] Could not prepare terrain buffers; using the CPU sampler.', error);
    return null;
  }
  if (!resources || resources.disabled || !resources.attributes) return null;

  const { pack, attributes: packedAttributes } = resources;
  const values = new Float32Array(points.length);
  const batchSize = Math.max(1, Math.min(MAX_GPU_QUERY_POINTS, Math.floor(maxBatchPoints) || MAX_GPU_QUERY_POINTS));
  let elapsedComputeMs = 0, readbackMs = 0, validationMaxErrorMeters = 0;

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
        points: makeAttribute(THREE, queryData, 2),
        output: new THREE.StorageBufferAttribute(count, 1, Float32Array)
      };
      let computeNode = null;
      try {
        computeNode = buildComputeNode({ ...packedAttributes, ...attributes }, pack, count);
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
        computeNode?.dispose?.();
        attributes.points.dispose?.();
        attributes.output.dispose?.();
      }
    }

    // Keep the GPU path conservative: compare deterministic samples against
    // the established CPU barycentric sampler before the optimizer consumes
    // any GPU heights. If float precision or driver behavior differs materially,
    // discard the entire batch and let the existing CPU path run unchanged.
    const validationCount = Math.min(24, points.length);
    for (let sample = 0; sample < validationCount; sample++) {
      const index = validationCount === 1
        ? 0
        : Math.floor(sample * (points.length - 1) / (validationCount - 1));
      const point = points[index];
      const expected = sampleTerrainHeight(lookup, Number(point.x), Number(point.z));
      const actual = Number.isFinite(values[index]) ? values[index] : null;
      if (expected === null || actual === null) {
        if (expected !== actual) throw new Error('GPU/CPU terrain lookup disagrees about a terrain hit.');
      } else {
        const error = Math.abs(expected - actual);
        validationMaxErrorMeters = Math.max(validationMaxErrorMeters, error);
        if (error > 0.03) throw new Error('GPU/CPU terrain-height difference exceeds 3 cm: ' + error.toFixed(4) + ' m.');
      }
    }

    onDiagnostics?.({
      pointCount: points.length,
      batchSize,
      triangleCount: pack.triangleCount,
      cellReferenceCount: pack.cellReferenceCount,
      largeTriangleCount: pack.largeTriangleCount,
      computeMs: elapsedComputeMs,
      readbackMs,
      validationSamples: validationCount,
      validationMaxErrorMeters,
      buffersReused: true
    });
    return values;
  } catch (error) {
    resources.disabled = true;
    resources.dispose?.();
    console.warn('[Grade Optimizer WebGPU Compute] Terrain-height batch failed; using the CPU sampler for this rebuild and disabling this kernel for the current terrain.', error);
    return null;
  }
}

export const TERRAIN_GPU_SAMPLE_MIN_POINTS = GPU_SAMPLE_MIN_POINTS;
