import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.v295.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const bootstrap = readFileSync(new URL('../renderer-bootstrap.v1.js', import.meta.url), 'utf8');

test('Original Terrain removes slope angle labels and Queue 1 restores their normal eligibility', () => {
  const updateStart = app.indexOf('function updateSlopeAnalysisAngleLabelVisibility(force=false){');
  const updateEnd = app.indexOf('function syncSlopeLayersPanelPosition(){', updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart, 'angle label visibility updater must exist');
  const updater = app.slice(updateStart, updateEnd);
  assert.match(
    updater,
    /const enabled=state\.sceneLayer==='queue1'&&state\.mode==='overview'/,
    'angle labels must only be eligible while Queue 1 is active'
  );
  assert.ok(
    updater.includes('if(!enabled){') && updater.includes('removeRecord(record)'),
    'disabling angle labels must remove already-created DOM markers'
  );

  const switchStart = app.indexOf('async function setGlobalSceneLayer(layer){');
  const switchEnd = app.indexOf('\nfunction applyModeWeatherDefault()', switchStart);
  assert.ok(switchStart >= 0 && switchEnd > switchStart, 'global scene-layer switcher must exist');
  const switcher = app.slice(switchStart, switchEnd);
  assert.match(
    switcher,
    /syncGlobalSceneLayerVisibility\(\);\s*updateSlopeAnalysisAngleLabelVisibility\(true\);/,
    'switching scene layers must immediately refresh and remove stale angle labels'
  );
  assert.ok(html.includes('./app.webgpu.v6.js?v=11')&&!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'), 'index.html must activate the native WebGPU app directly');
  assert.match(bootstrap,/await import\('\.\/app\.v295\.js\?v=\d+'\)/,
    'renderer bootstrap must load the current cache-busted app module');
});

console.log('Original Terrain angle-label visibility regression passed.');
