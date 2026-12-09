import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/quality-check.yml', import.meta.url), 'utf8');

assert.match(app, /canonicalTerrainLoaded:false/, 'shared canonical terrain must be tracked explicitly');
assert.match(app, /state\.canonicalTerrainLoaded=!!canonicalTerrain/, 'full load must mark the reusable terrain source');
assert.match(app, /function focusCameraOnSelectedSlope\(\)/, 'camera must have a dedicated selected-slope framing function');
assert.match(app, /for\(const key of \['centre','left','right'\]\)/, 'camera framing must use the selected piste boundaries');
assert.match(app, /controls\.target\.copy\(center\)/, 'camera target must be moved to the selected slope center');
assert.match(app, /function selectSlope\(id\)/, 'all slope buttons must use one selection handler');
assert.match(app, /state\.root&&state\.canonicalTerrainLoaded&&state\.optimizeMode/, 'fast switching is allowed only when shared terrain is already loaded');
assert.match(app, /async function switchSlopeWithoutReload\(id\)/, 'slope data must be switched without rebuilding the base scene');
assert.match(app, /await loadOptimizerData\(id,isCurrentLoad\)/, 'fast switching must load only the selected slope data');
assert.match(app, /b\.addEventListener\('click',\(\)=>selectSlope\(n\)\)/, 'slope selector must not call full scene loading directly');

const fastSwitchStart = app.indexOf('async function switchSlopeWithoutReload(id)');
const fastSwitchEnd = app.indexOf('\n}\n', fastSwitchStart);
assert.ok(fastSwitchStart >= 0 && fastSwitchEnd > fastSwitchStart, 'fast switch function must be present');
const fastSwitch = app.slice(fastSwitchStart, fastSwitchEnd);
assert.match(fastSwitch, /rebuild\(\);[\s\S]*?focusCameraOnSelectedSlope\(\)/, 'the fast switch must frame the selected piste after rebuilding it');
assert.doesNotMatch(fastSwitch, /loadCanonicalTerrainFbx|scene\.remove\(state\.root\)|sceneLoadingEl\.style\.display/,
  'fast switching must keep the existing terrain scene and avoid the full-scene loading cover');

assert.match(app, /restoreSavedOverviewCameraForCurrentSlope\(\);\s*focusCameraOnSelectedSlope\(\);/,
  'even a full fallback load must finish by centering on the selected slope');
assert.match(html, /app\.webgpu\.v\d+\.js\?v=\d+/, 'index must activate the production WebGPU module');
assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/, 'production must not load a WebGL renderer');
assert.match(app, /if\(state\.curves&&optimizerHasRenderedGeometry\(\)\)\{\s*focusCameraOnSelectedSlope\(\);\s*return;/, 'opening an already-built optimizer must still frame the selected slope');
assert.match(app, /await ensureSlopeOptimizerHeightLookup\(\);\s*await ensureSlopeOptimizerStageOneSurfaceLookup\(\);\s*setOptimizerLoadingText\('Оптимизация склона — идёт расчёт…'\);\s*await waitForAnimationFrameOrHidden\(\);\s*await rebuild\(\);\s*focusCameraOnSelectedSlope\(\);/, 'first WebGPU optimizer build must prepare terrain lookup, rebuild and center the selected slope');
assert.match(workflow, /node scripts\/test-optimizer-slope-switch\.mjs/, 'slope switching regression test must run in CI');

console.log('In-place slope switching and selected-slope camera framing passed.');
