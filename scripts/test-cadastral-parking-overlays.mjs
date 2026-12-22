import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appFile = html.match(/data-module-url=["']\.\/(app\.webgpu\.v\d+\.js)\?v=\d+["']/)?.[1];
assert.ok(appFile, 'production index must declare its active versioned WebGPU app module');
const app = readFileSync(new URL('../' + appFile, import.meta.url), 'utf8');
const scene = JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json', import.meta.url), 'utf8'));
const parkingSidecarPath = scene.dataFiles?.parkingCurves || null;
const parking = parkingSidecarPath
  ? JSON.parse(readFileSync(new URL('../clients/alpine-resort/' + parkingSidecarPath, import.meta.url), 'utf8'))
  : null;
const exporter = readFileSync(new URL('../maya/grade_optimizer_exporter.py', import.meta.url), 'utf8');

test('cadastral boundary is a bright-red ribbon at twice its previous width', () => {
  assert.ok(app.includes('const cadastralHalfWidthMeters=0.60;'),
    'cadastral half-width must be 0.60 m, giving a 1.20 m ribbon');
  assert.ok(app.includes('color:0xff0000,'),
    'cadastral ribbon must use pure bright red');
  assert.ok(app.includes('mesh.userData.widthMeters=cadastralHalfWidthMeters*2;'),
    'runtime diagnostics must report the actual cadastral ribbon width');
});

test('cadastral ribbon is depth-tested and tagged for ungraded display', () => {
  const start = app.indexOf('function renderCadastralBoundaryOverlay(data)');
  assert.ok(start >= 0, 'cadastral overlay renderer must exist');
  const renderer = app.slice(start);
  const materialStart = renderer.indexOf('const material=new THREE.MeshBasicNodeMaterial({');
  const materialEnd = renderer.indexOf('});', materialStart);
  assert.ok(materialStart >= 0 && materialEnd > materialStart,
    'cadastral ribbon must use a node material so it can mark the annotation MRT');
  const material = renderer.slice(materialStart, materialEnd + 3);
  assert.ok(material.includes('depthTest:true'),
    'cadastral geometry must be hidden by nearer terrain and piste surfaces');
  assert.ok(!material.includes('depthTest:false'),
    'cadastral geometry must never draw through terrain');
  assert.ok(app.includes('const CAMERA_ANNOTATION_MRT=mrt({overlayMask:vec4(1,1,1,1)});'));
  assert.ok(renderer.includes('material.mrtNode=CAMERA_ANNOTATION_MRT;'),
    'cadastral ribbon must use the shared annotation mask to bypass all global camera effects');
});

test('parking curves remain rendered and load after the core workspace', () => {
  assert.ok(app.includes('function renderParkingCurveOverlays(data)'));
  assert.ok(app.includes('function loadDeferredParkingCurves(manifest,slug,sequence)'));
  assert.ok(app.includes('scheduleDeferredParkingCurvesLoad(manifest,slug,parkingCurveLoadSequence)'));
  assert.ok(app.includes('const parkingHalfWidthMeters=0.25;'),
    'existing parking ribbon dimensions must remain unchanged');
  const parkingStart=app.indexOf('function renderParkingCurveOverlays(data)');
  const parkingEnd=app.indexOf('function disposeCadastralBoundaryOverlay()',parkingStart);
  const parkingRenderer=app.slice(parkingStart,parkingEnd);
  assert.ok(parkingRenderer.includes('createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial'),
    'parking CAD ribbons must bypass global camera effects via the shared annotation material');
});

test('parking CAD overlays remain visible in Queue 1 and Queue 2 overview',()=>{
  const start=app.indexOf('function syncParkingCurvesLayerVisibility()');
  const end=app.indexOf('function applyParkingCurvesVisibility',start);
  assert.ok(start>=0&&end>start,'parking visibility synchronizer must exist');
  const synchronizer=app.slice(start,end);
  assert.ok(synchronizer.includes("root.visible=state.parkingCurvesVisible&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')&&state.mode==='overview'&&!state.optimizeMode;"),
    'parking ribbons are resort-wide CAD overlays and must remain visible in both queue views');
});

test('published scene reconnects the optimized parking sidecar when it is registered', t => {
  if (!parkingSidecarPath) {
    t.skip('The current published scene.json does not register a parking-curves sidecar.');
    return;
  }
  assert.equal(parkingSidecarPath, 'data/parking-curves.json');
  assert.equal(parking.source, 'genplan-2026-10-05');
  assert.equal(parking.curves.length, 5179);
  const pointCount = parking.curves.reduce((sum, curve) => sum + curve.points.length, 0);
  assert.equal(pointCount, 27028);
  assert.equal(parking.geometryOptimization.algorithm, 'CAD paths + adaptive Bezier sampling');
  assert.equal(parking.geometryOptimization.storedPointCount, pointCount);
  assert.ok(parking.curves.every(curve =>
    Array.isArray(curve.points) && curve.points.length >= 2 &&
    curve.points.every(point => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite))
  ));
});

test('parking sidecar losslessly stores repeated CAD paths in lookup tables', t => {
  if (!parkingSidecarPath) {
    t.skip('The current published scene.json does not register a parking-curves sidecar.');
    return;
  }
  assert.equal(parking.schemaVersion, '1.1');
  const encoding = parking.metadataEncoding;
  assert.equal(encoding?.format, 'path-table-v1');
  assert.equal(encoding.sourcePaths.length, 36);
  assert.equal(encoding.workingGroups.length, 1);

  for (const curve of parking.curves) {
    assert.ok(Number.isInteger(curve.sourcePathRef));
    assert.ok(curve.sourcePathRef >= 0 && curve.sourcePathRef < encoding.sourcePaths.length);
    assert.ok(Number.isInteger(curve.workingGroupRef));
    assert.ok(curve.workingGroupRef >= 0 && curve.workingGroupRef < encoding.workingGroups.length);
    assert.ok(typeof curve.sourceShapeName === 'string' && curve.sourceShapeName.length > 0);
    assert.ok(!curve.sourceShapeName.includes('|'));

    // These are the exact CAD fields reconstructed from the compact references.
    const sourcePath = encoding.sourcePaths[curve.sourcePathRef];
    const sourceName = sourcePath.split('|').pop();
    const sourceShapePath = sourcePath + '|' + curve.sourceShapeName;
    const workingGroup = encoding.workingGroups[curve.workingGroupRef];
    assert.equal(sourceName, sourcePath.split('|').at(-1));
    assert.ok(sourceShapePath.startsWith(sourcePath + '|'));
    assert.ok(workingGroup.startsWith('|'));
    assert.match(curve.sourceUuid, /^[0-9A-Fa-f-]{10,36}$/);
    assert.match(curve.sourceDigest, /^[0-9a-f]{64}$/);
  }

  assert.ok(!('sourcePath' in parking.curves[0]));
  assert.ok(!('sourceShapePath' in parking.curves[0]));
  assert.ok(!('sourceName' in parking.curves[0]));
  assert.ok(!('workingGroup' in parking.curves[0]));
  assert.ok(exporter.includes('def _compact_parking_curve_payload(payload):'));
  assert.ok(exporter.includes('"format": "path-table-v1"'));
  assert.ok(exporter.includes('curve = dict(raw_curve)'),
    'the Maya exporter must retain the full curve record before removing duplicated metadata');
});

test('parking sidecar keeps the established geometry payload and compact transfer size', t => {
  if (!parkingSidecarPath) {
    t.skip('The current published scene.json does not register a parking-curves sidecar.');
    return;
  }
  const pointCount = parking.curves.reduce((sum, curve) => sum + curve.points.length, 0);
  assert.equal(pointCount, 27028);
  assert.deepEqual(parking.curves[0].points[0], [234.3505, 29.05, -805.7211]);
  assert.deepEqual(parking.curves[0].points[13], [234.3505, 29.05, -805.7211]);
  const sidecarText = readFileSync(new URL('../clients/alpine-resort/' + parkingSidecarPath, import.meta.url), 'utf8');
  assert.ok(gzipSync(sidecarText).length < 650000, 'compressed transfer budget');
  assert.ok(Buffer.byteLength(sidecarText, 'utf8') < 2400000,
    'the compact parking sidecar should remain below 2.40 MB for the full plan in UTF-8');
});

test('GP26 preserves the two existing buildings, replaces the oversized SPA and adds separate context',()=>{
  const keys=new Set(parking.curves.map(c=>c.id));
  assert.equal(keys.size,parking.curves.length);
  const bays=parking.curves.filter(c=>c.name==='ГП_Парковочные места снаружи');
  assert.equal(bays.length,1344);
  assert.equal(new Set(bays.map(c=>c.id.split('_')[2])).size,1326);
  for(const id of ['GP26_SPA','GP26_38_21_0','GP26_38_24_0',...[8,9,10,11].map(i=>'GP26_30_'+i+'_0')]) assert.ok(keys.has(id));
  for (const id of ['GP26_38_10_0','GP26_38_31_0']) assert.ok(!keys.has(id));
  const footprint=JSON.parse(readFileSync(new URL('../Spa/Genplan/AR05.json',import.meta.url)));
  assert.equal(footprint.length,14);
  const spa=parking.curves.find(c=>c.id==='GP26_SPA');
  assert.equal(spa.points.length,footprint.length);
  spa.points.forEach(([x,y,z],i)=>assert.ok(Math.hypot(x-footprint[i][0],z-footprint[i][1])<.001));
  for (const id of ['spa','skicenter','gp26']) {
    const models=scene.assets.filter(a=>a.id===id);
    assert.equal(models.length,1);
    assert.equal(models[0].file,'models/'+id+'.fbx');
  }
  const proxy=scene.assets.find(a=>a.id==='gp26');
  assert.deepEqual(proxy.transform.scale,[.01,.01,.01]);
  assert.equal(proxy.collision,false);
  assert.equal(proxy.activeTerrain,false);
  const data=readFileSync(new URL('../clients/alpine-resort/'+proxy.file,import.meta.url));
  assert.equal(data.subarray(0,18).toString(),'Kaydara FBX Binary');
});
