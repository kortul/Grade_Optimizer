import { sampleTerrainHeight } from './safety-fences.v1.js';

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

