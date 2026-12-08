import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { Box3, Vector3 } from 'three';

const manifest = JSON.parse(readFileSync('clients/alpine-resort/scene.json', 'utf8'));
const stage1 = manifest.assets.find(item => item.id === 'slopes_stage1');
const stage2 = manifest.assets.find(item => item.id === 'stage_2');
if (!stage1 || !stage2) throw new Error('Queue 1 / Queue 2 slope assets are missing from scene.json');

function parseAsset(asset) {
  const path = 'clients/alpine-resort/' + asset.file;
  const bytes = readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const root = new FBXLoader().parse(buffer, '');
  const bridge = asset.mayaExport?.cadBridge;
  let bridgeSummary = null;
  if (bridge?.inverseApplied === true) {
    const record = (bridge.workingGroups || []).find(item =>
      Array.isArray(item?.originalOffset) && item.originalOffset.length === 3 &&
      Number.isFinite(Number(item?.originalScale)) && Number(item.originalScale) > 0
    );
    if (!record) throw new Error(asset.id + ': CAD Bridge source transform missing');
    const offset = record.originalOffset.map(Number);
    const factor = Number(record.originalScale);
    const seen = new Set();
    let vertices = 0;
    root.traverse(object => {
      if (!object.isMesh || !object.geometry || seen.has(object.geometry)) return;
      const geometry = object.geometry;
      const p = geometry.attributes?.position;
      if (!p) return;
      seen.add(geometry);
      for (let i = 0; i < p.count; i++) {
        p.setXYZ(i,
          (p.getX(i) - offset[0]) * factor,
          (p.getY(i) - offset[1]) * factor,
          (p.getZ(i) - offset[2]) * factor
        );
      }
      p.needsUpdate = true;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      vertices += p.count;
    });
    bridgeSummary = { offset, factor, transformedVertices: vertices };
  }
  const transform = asset.transform || {};
  if (Array.isArray(transform.position)) root.position.fromArray(transform.position);
  if (Array.isArray(transform.rotation)) root.rotation.fromArray(transform.rotation);
  if (Array.isArray(transform.scale)) root.scale.fromArray(transform.scale);
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root);
  const dimensions = bounds.getSize(new Vector3());
  const meshes = [];
  let vertices = 0, triangles = 0;
  root.traverse(object => {
    if (!object.isMesh || !object.geometry?.attributes?.position) return;
    const p = object.geometry.attributes.position;
    const count = object.geometry.index?.count ?? p.count;
    const triCount = Math.floor(count / 3);
    vertices += p.count;
    triangles += triCount;
    const box = new Box3().setFromObject(object);
    meshes.push({
      name: object.name || '(unnamed)',
      vertices: p.count,
      triangles: triCount,
      bounds: box.isEmpty() ? null : { min: box.min.toArray(), max: box.max.toArray() },
      materialNames: (Array.isArray(object.material) ? object.material : [object.material])
        .map(material => material?.name || '(unnamed)')
    });
  });
  return {
    asset, path, bytes: bytes.byteLength, root, bridgeSummary,
    meshCount: meshes.length, vertices, triangles,
    bounds: bounds.isEmpty() ? null : { min: bounds.min.toArray(), max: bounds.max.toArray(), size: dimensions.toArray() },
    meshes
  };
}

function buildHeightLookup(root, cellSize = 25) {
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root);
  const size = bounds.getSize(new Vector3());
  const cols = Math.max(1, Math.ceil(size.x / cellSize));
  const rows = Math.max(1, Math.ceil(size.z / cellSize));
  const cells = new Map(), large = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let triangleCount = 0;
  const insert = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(denominator) < 1e-10) return;
    const t = { ax, ay, az, bx, by, bz, cx, cy, cz, denominator };
    const ix0 = Math.max(0, Math.floor((Math.min(ax,bx,cx)-bounds.min.x)/cellSize));
    const ix1 = Math.min(cols-1, Math.floor((Math.max(ax,bx,cx)-bounds.min.x)/cellSize));
    const iz0 = Math.max(0, Math.floor((Math.min(az,bz,cz)-bounds.min.z)/cellSize));
    const iz1 = Math.min(rows-1, Math.floor((Math.max(az,bz,cz)-bounds.min.z)/cellSize));
    if (ix1 < ix0 || iz1 < iz0) return;
    const count = (ix1-ix0+1)*(iz1-iz0+1);
    if (count > 256) large.push(t);
    else for (let z=iz0; z<=iz1; z++) for (let x=ix0; x<=ix1; x++) {
      const key = z*cols+x;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
    triangleCount++;
  };
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    const geometry = mesh.geometry, p = geometry.attributes.position, index = geometry.index;
    const count = index ? index.count : p.count;
    for (let i=0; i+2<count; i+=3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i+1) : i+1;
      const ic = index ? index.getX(i+2) : i+2;
      a.fromBufferAttribute(p, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(p, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(p, ic).applyMatrix4(mesh.matrixWorld);
      insert(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
    }
  });
  return { bounds, cellSize, cols, rows, cells, large, triangleCount };
}

function sampleHeight(x, z, lookup) {
  const ix = Math.floor((x-lookup.bounds.min.x)/lookup.cellSize);
  const iz = Math.floor((z-lookup.bounds.min.z)/lookup.cellSize);
  if (ix < 0 || iz < 0 || ix >= lookup.cols || iz >= lookup.rows) return null;
  const list = [...(lookup.cells.get(iz*lookup.cols+ix) || []), ...lookup.large];
  let highest = -Infinity;
  for (const t of list) {
    const wa = ((t.bz-t.cz)*(x-t.cx)+(t.cx-t.bx)*(z-t.cz))/t.denominator;
    const wb = ((t.cz-t.az)*(x-t.cx)+(t.ax-t.cx)*(z-t.cz))/t.denominator;
    const wc = 1-wa-wb;
    if (wa >= -1e-5 && wb >= -1e-5 && wc >= -1e-5) {
      highest = Math.max(highest, wa*t.ay + wb*t.by + wc*t.cy);
    }
  }
  return Number.isFinite(highest) ? highest : null;
}

function summarize(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b);
  const at = p => sorted[Math.floor((sorted.length-1)*p)];
  return {
    samples: values.length,
    min: sorted[0],
    p05: at(.05),
    median: at(.5),
    mean: values.reduce((sum,v)=>sum+v,0)/values.length,
    p95: at(.95),
    max: sorted[sorted.length-1],
    belowMinus02m: values.filter(v=>v < -.2).length,
    withinPlusMinus02m: values.filter(v=>Math.abs(v)<=.2).length,
    abovePlus02m: values.filter(v=>v > .2).length
  };
}

function compareBounds(a,b) {
  if (!a || !b) return null;
  const x = Math.max(0,Math.min(a.max[0],b.max[0])-Math.max(a.min[0],b.min[0]));
  const z = Math.max(0,Math.min(a.max[2],b.max[2])-Math.max(a.min[2],b.min[2]));
  return { overlapXmeters:x, overlapZmeters:z, overlapAreaOfAabbM2:x*z };
}

const one = parseAsset(stage1);
const two = parseAsset(stage2);
if (!one.meshCount || !one.vertices || !two.meshCount || !two.vertices) {
  throw new Error('Stage 1 or Stage 2 FBX contains no renderable polygon mesh');
}

const stage1Heights = buildHeightLookup(one.root);
const twoPositions = [];
two.root.updateMatrixWorld(true);
two.root.traverseVisible(mesh => {
  if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
  const p = mesh.geometry.attributes.position;
  const step = Math.max(1, Math.floor(p.count/1800));
  const world = new Vector3();
  for (let i=0; i<p.count; i+=step) {
    world.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
    twoPositions.push(world.clone());
  }
});
const deltas = [];
for (const point of twoPositions) {
  const y1 = sampleHeight(point.x,point.z,stage1Heights);
  if (y1 !== null) deltas.push(point.y-y1);
}
const horizontalOverlap = compareBounds(one.bounds,two.bounds);
const insideStage1Aabb = twoPositions.filter(p =>
  p.x>=one.bounds.min[0]&&p.x<=one.bounds.max[0]&&
  p.z>=one.bounds.min[2]&&p.z<=one.bounds.max[2]
).length;

console.log(JSON.stringify({
  project: manifest.clientId,
  generatedAt: new Date().toISOString(),
  stage1: {
    id: stage1.id, category: stage1.category, phase: stage1.phase,
    bytes: one.bytes, meshCount: one.meshCount, vertices: one.vertices,
    triangles: one.triangles, bounds: one.bounds,
    cadBridgeRestoration: one.bridgeSummary
  },
  stage2: {
    id: stage2.id, name: stage2.name, category: stage2.category, phase: stage2.phase,
    file: stage2.file, bytes: two.bytes, meshCount: two.meshCount, vertices: two.vertices,
    triangles: two.triangles, bounds: two.bounds,
    cadBridgeRestoration: two.bridgeSummary,
    meshes: two.meshes
  },
  composition: {
    stage1Stage2HorizontalAabbOverlap: horizontalOverlap,
    sampledStage2Vertices: twoPositions.length,
    sampledStage2VerticesInsideStage1Aabb: insideStage1Aabb,
    fractionInsideStage1Aabb: twoPositions.length ? insideStage1Aabb/twoPositions.length : 0,
    stage2SurfaceMinusStage1SurfaceMeters: summarize(deltas)
  }
},null,2));

if (two.asset.phase !== 'stage_2') throw new Error('Stage 2 asset phase must be stage_2');
if (two.asset.category !== 'slope') throw new Error('Stage 2 asset category must be slope');
