import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
const multiplayer = readFileSync(new URL('../multiplayer.v22.js', import.meta.url), 'utf8');
const liftModuleMatch=app.match(/from ["']\.\/(ski-lifts\.webgpu\.v\d+\.js)\?v=\d+["']/);
assert.ok(liftModuleMatch, 'active WebGPU app must declare a cache-busted lift module');
const skiLifts = readFileSync(new URL('../' + liftModuleMatch[1], import.meta.url), 'utf8');

test('local and shared ruler labels keep a fixed 95% opacity', () => {
  const opacityStart = app.indexOf('function applyLabelOpacity(){');
  const opacityEnd = app.indexOf('// ===== 3D-линейка =====', opacityStart);
  assert.ok(opacityStart >= 0 && opacityEnd > opacityStart, 'global label opacity function must exist');
  const globalOpacityFunction = app.slice(opacityStart, opacityEnd);
  assert.ok(!globalOpacityFunction.includes('measureGroup'),
    'the general label slider must not change ruler label opacity');

  assert.ok(app.includes('MEASURE_LABEL_OPACITY=0.95'));
  assert.ok(app.includes('const CAMERA_ANNOTATION_MRT=mrt({overlayMask:vec4(1,1,1,1)});'));
  assert.ok(app.includes('annotationMrtNode:CAMERA_ANNOTATION_MRT'));
  assert.ok(app.includes('createCameraAnnotationMaterial(THREE.LineBasicNodeMaterial'));
  assert.ok(app.includes('createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial'));
  assert.ok(app.includes('createCameraAnnotationMaterial(THREE.SpriteNodeMaterial'));
  assert.ok(app.includes('material.mrtNode=CAMERA_ANNOTATION_MRT;'));
  assert.ok(app.includes('annotationMrtNode:CAMERA_ANNOTATION_MRT,\n  onChange: manifest =>'));
  assert.ok(app.includes("createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{\n    color:0xf2a63b"),'parking CAD ribbon bypasses CameraOptics');
  assert.ok(app.includes("material.mrtNode=CAMERA_ANNOTATION_MRT;"),'cadastral and route lines use the shared annotation mask');
  assert.ok(app.includes('annotationMrtNode:CAMERA_ANNOTATION_MRT'));
  assert.ok(app.includes('new THREE.CSS2DRenderer')||app.includes('new CSS2DRenderer'),'CSS2D labels remain in their separate DOM overlay');
  assert.ok(skiLifts.includes('this.annotationMrtNode = annotationMrtNode'));
  assert.ok(skiLifts.includes('material.mrtNode=this.annotationMrtNode'),'ski-lift cable curves bypass CameraOptics');
  assert.match(app, /from ["']\.\/ski-lifts\.webgpu\.v\d+\.js\?v=\d+["']/,
    'active lift module must use a cache-busted version');
  assert.ok(!app.includes('new THREE.LineBasicMaterial')&&!app.includes('new THREE.LineDashedMaterial')&&!app.includes('new THREE.SpriteMaterial'),
    'active app must not create post-processed legacy line or sprite materials for annotation overlays');

  assert.ok(app.includes('const MEASURE_ANNOTATION_MRT=CAMERA_ANNOTATION_MRT;'));
  assert.ok(app.includes('createMeasureAnnotationMaterial(THREE.SpriteNodeMaterial'));
  assert.ok(app.includes('createMeasureAnnotationMaterial(THREE.MeshBasicNodeMaterial'));
  assert.ok(app.includes('createMeasureAnnotationMaterial(THREE.LineDashedNodeMaterial'));
  assert.ok(app.includes('texture.colorSpace=THREE.SRGBColorSpace;'));
  assert.ok(app.includes('material.mrtNode=MEASURE_ANNOTATION_MRT;'));
  assert.ok(!app.includes('ELEV_OFF') && !app.includes('21.21'),
    'active app must not contain the legacy Maya elevation offset in ruler or optimizer labels');
  const rulerStart = app.indexOf('// ===== 3D-линейка =====');
  const rulerEnd = app.indexOf('const screenshotBtn', rulerStart);
  const rulerBlock = app.slice(rulerStart, rulerEnd);
  assert.ok(!rulerBlock.includes('ELEV_OFF') && !rulerBlock.includes('21.21'),
    'local ruler must not contain the legacy Maya elevation offset');
  assert.ok(app.includes("measureGroup.add(measureLabel([{text:'H '+p.y.toFixed(1),color:'#101820'"),
    'local ruler must display the sampled Y coordinate directly');
  assert.ok(app.includes('opacity:MEASURE_LABEL_OPACITY'));
  assert.ok(app.includes('function measurePathDistance(points=measurePts){'));
  assert.ok(app.includes('function addMeasureSegment(a,b,index){'));
  assert.ok(app.includes('function updateMeasureTotalLabel(){'));
  assert.ok(app.includes("event.key==='Escape'||event.key==='Enter'"),'Enter and Escape finish a multi-point measurement');
  assert.ok(app.includes("color:'#69bfff'"),'local ruler distance must be blue');
  assert.ok(app.includes("color:'#ffd54a'"),'local ruler angle and grade must be yellow');
  assert.ok(app.includes("color:'#101820',background:'rgba(255,230,150,0.96)'"),'local ruler heights must be black on a light backing');
  assert.ok(app.includes('const gradePercent=dh>1e-6?Math.abs(dzv)/dh*100:(Math.abs(dzv)>1e-6?Infinity:0);'));
  assert.ok(app.includes("gradePercent.toFixed(1)+'%'"));
  assert.ok(app.includes("text:ang.toFixed(1)+'° · '+gradePercentText"));
  assert.ok(multiplayer.includes('SHARED_MEASUREMENT_LABEL_OPACITY=0.95'));
  assert.ok(multiplayer.includes('for(let index=1;index<points.length;index++)'),'shared ruler renders every segment in the polyline');
  assert.ok(multiplayer.includes('totalDistance+=distance;'),'shared ruler calculates cumulative segment length');
  assert.ok(multiplayer.includes('points.length>64'),'shared ruler client enforces the bounded polyline size');
  assert.ok(multiplayer.includes('SHARED_MEASUREMENT_ANNOTATION_MRT'));
  assert.ok(multiplayer.includes('SpriteNodeMaterial'));
  assert.ok(multiplayer.includes('MeshBasicNodeMaterial'));
  assert.ok(multiplayer.includes('LineDashedNodeMaterial'));
  assert.ok(multiplayer.includes('const SHARED_MEASUREMENT_ANNOTATION_MRT=mrt({overlayMask:vec4(1,1,1,1)});'));
  assert.ok(multiplayer.includes('createSharedMeasurementAnnotationMaterial(THREE.SpriteNodeMaterial'));
  assert.ok(multiplayer.includes('createSharedMeasurementAnnotationMaterial(THREE.MeshBasicNodeMaterial'));
  assert.ok(multiplayer.includes('createSharedMeasurementAnnotationMaterial(THREE.LineDashedNodeMaterial'));
  assert.ok(multiplayer.includes('texture.colorSpace=THREE.SRGBColorSpace;'));
  assert.ok(multiplayer.includes('material.mrtNode=SHARED_MEASUREMENT_ANNOTATION_MRT;'));
  assert.ok(!multiplayer.includes('SHARED_MEASUREMENT_ELEVATION_OFFSET') && !multiplayer.includes('21.21'),
    'shared ruler must not contain the legacy Maya elevation offset');
  assert.ok(multiplayer.includes("addLabel([{text:'H '+point.y.toFixed(1),color:'#101820'"),
    'shared ruler must display the sampled Y coordinate directly');
  assert.ok(multiplayer.includes('opacity:SHARED_MEASUREMENT_LABEL_OPACITY'));
  assert.ok(multiplayer.includes("color:'#69bfff'"),'shared ruler distance must be blue');
  assert.ok(multiplayer.includes("color:'#ffd54a'"),'shared ruler angle and grade must be yellow');
  assert.ok(multiplayer.includes("color:'#101820',background:'rgba(255,230,150,0.96)'"),'shared ruler heights must be black on a light backing');
  assert.ok(multiplayer.includes('const gradePercent=horizontal>1e-6?Math.abs(deltaY)/horizontal*100:(Math.abs(deltaY)>1e-6?Infinity:0);'));
  assert.ok(multiplayer.includes("gradePercent.toFixed(1)+'%'"));
  assert.ok(multiplayer.includes("text:angle.toFixed(1)+'° · '+gradePercentText"));
  assert.ok(app.includes("from './multiplayer.v22.js?v=2'"),
    'the active app must load the cache-busted multi-point shared ruler');
});

test('Overview ruler raycasts the complete visible geometry set, including imported Stage 1 assets', () => {
  const targetStart = app.indexOf('function getOverviewGeometryTargets(){');
  const targetEnd = app.indexOf('function focusOverviewGeometryAt(', targetStart);
  assert.ok(targetStart >= 0 && targetEnd > targetStart, 'shared Overview geometry picker must exist');
  const targetFunction = app.slice(targetStart, targetEnd);
  assert.ok(targetFunction.includes('state.importedAssets.forEach(asset=>{if(asset?.root)roots.push(asset.root);})'),
    'visible imported model roots, including Stage 1 Geo, must be included');

  const pointerStart = app.indexOf("renderer.domElement.addEventListener('pointerup',e=>{");
  const pointerEnd = app.indexOf('function normalizeOverviewCameraMap(', pointerStart);
  assert.ok(pointerStart >= 0 && pointerEnd > pointerStart, 'Overview ruler pointer handler must exist');
  const pointerHandler = app.slice(pointerStart, pointerEnd);
  assert.ok(pointerHandler.includes('clickRay.intersectObjects(targets,false)'));
  assert.ok(pointerHandler.includes('const targets=getOverviewGeometryTargets();'));
  assert.ok(pointerHandler.includes('item.object?.isMesh&&item.face'),
    'only actual mesh-surface hits should create ruler points');
  assert.ok(pointerHandler.includes('const p=hit.point.clone();'),
    'the nearest valid mesh hit must be used instead of the first unfiltered hit');
  assert.ok(pointerHandler.includes('const previous=measurePts[measurePts.length-1]||null;'));
  assert.ok(pointerHandler.includes('addMeasureSegment(previous,p,measurePts.length-2);'));
  assert.ok(pointerHandler.includes('updateMeasureTotalLabel();'));
  assert.ok(!pointerHandler.includes('if(measurePts.length===2)'), 'adding a second point must not end the measuring session');
  assert.ok(/^app\.webgpu\.v\d+\.js$/.test(modulePath)&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(moduleMatch[1])&&!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'), 'index.html must activate the native WebGPU app through its cache-busted module bootstrap');
});

console.log('Overview ruler opacity and Stage 1 geometry-picking regressions passed.');
