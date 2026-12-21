import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appFile = html.match(/data-module-url=["']\.\/(app\.webgpu\.v\d+\.js)\?v=\d+["']/)?.[1];
assert.ok(appFile, 'production index must declare its active versioned WebGPU app module');
const app = readFileSync(new URL('../' + appFile, import.meta.url), 'utf8');
const scene = JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json', import.meta.url), 'utf8'));
const parkingSidecarPath = scene.dataFiles?.parkingCurves || null;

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

test('published scene reconnects the optimized parking sidecar when it is registered', t => {
  if (!parkingSidecarPath) {
    assert.fail('Parking sidecar must be registered');
  }
  assert.equal(parkingSidecarPath, 'data/parking-curves.json');
  const parking = JSON.parse(readFileSync(new URL('../clients/alpine-resort/' + parkingSidecarPath, import.meta.url), 'utf8'));
  assert.equal(parking.source, 'maya-nurbs-bezier-parking-curves');
  assert.equal(parking.curves.length, 1634);
  const pointCount = parking.curves.reduce((sum, curve) => sum + curve.points.length, 0);
  assert.equal(pointCount, parking.geometryOptimization.storedPointCount);
  assert.ok(parking.geometryOptimization.toleranceMeters <= 0.01);
  assert.ok(parking.curves.every(curve =>
    Array.isArray(curve.points) && curve.points.length >= 2 &&
    curve.points.every(point => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite))
  ));
});

 test('parking render cache preserves every coordinate and closure',()=>{
 const source=JSON.parse(readFileSync(new URL('../clients/alpine-resort/'+parkingSidecarPath,import.meta.url),'utf8'));
 const cache=JSON.parse(readFileSync(new URL('../clients/alpine-resort/'+scene.parkingRenderCache.path,import.meta.url),'utf8'));
 assert.deepEqual(cache.curves,source.curves.map(c=>({closed:c.closed,points:c.points})));
 });
