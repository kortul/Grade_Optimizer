import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.v290.js', import.meta.url), 'utf8');
const multiplayer = readFileSync(new URL('../multiplayer.v18.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('local and shared ruler labels keep a fixed 95% opacity', () => {
  const opacityStart = app.indexOf('function applyLabelOpacity(){');
  const opacityEnd = app.indexOf('// ===== 3D-линейка =====', opacityStart);
  assert.ok(opacityStart >= 0 && opacityEnd > opacityStart, 'global label opacity function must exist');
  const globalOpacityFunction = app.slice(opacityStart, opacityEnd);
  assert.ok(!globalOpacityFunction.includes('measureGroup'),
    'the general label slider must not change ruler label opacity');

  assert.ok(app.includes('MEASURE_LABEL_OPACITY=0.95'));
  assert.ok(app.includes('const ELEV_OFF=0;'), 'local ruler elevation datum offset must be zero');
  assert.ok(app.includes('opacity:MEASURE_LABEL_OPACITY'));
  assert.ok(multiplayer.includes('SHARED_MEASUREMENT_LABEL_OPACITY=0.95'));
  assert.ok(multiplayer.includes('SHARED_MEASUREMENT_ELEVATION_OFFSET=0;'), 'shared ruler elevation datum offset must be zero');
  assert.ok(multiplayer.includes('point.y+SHARED_MEASUREMENT_ELEVATION_OFFSET'));
  assert.ok(multiplayer.includes('opacity:SHARED_MEASUREMENT_LABEL_OPACITY'));
  assert.ok(app.includes("from './multiplayer.v17.js'"),
    'the active app must load the shared-label opacity fix');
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
  assert.ok(html.includes('./app.v290.js?v=326'),
    'index.html must activate the fixed ruler implementation');
});

console.log('Overview ruler opacity and Stage 1 geometry-picking regressions passed.');
