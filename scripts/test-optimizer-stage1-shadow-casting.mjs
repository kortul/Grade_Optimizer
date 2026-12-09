import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleUrl=html.match(/data-module-url="([^"]+)"/)?.[1];
assert.ok(moduleUrl,'index must declare the active WebGPU app module');
const modulePath=moduleUrl.split('?')[0].replace('./','');
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
const liftImportLine=app.split('\n').find(line=>line.includes("from './ski-lifts.webgpu."));
const liftImportPath=liftImportLine?.match(/'([^']+)'/)?.[1];
assert.ok(liftImportPath,'active WebGPU app must import a ski-lift runtime');
const lifts = readFileSync(new URL('../'+liftImportPath.slice(2).split('?')[0], import.meta.url), 'utf8');
const skierImportLine=app.split('\n').find(line=>line.includes("from './skier-controller."));
const skierImportPath=skierImportLine?.match(/'([^']+)'/)?.[1];
assert.ok(skierImportPath,'active WebGPU app must import a skier controller');
const skier = readFileSync(new URL('../'+skierImportPath.slice(2).split('?')[0], import.meta.url), 'utf8');
const skier = readFileSync(new URL('../'+skierMatch[1], import.meta.url), 'utf8');

test('Stage 1 mesh casters are temporarily disabled only while optimization is open', () => {
  assert.match(app, /const stageOneShadowCasterOverrides=new Map\(\)/);
  assert.match(app, /function isStageOneShadowAsset\(asset\)/);
  assert.match(app, /root\.userData\?\.gradeOptimizerShadowParticipation/);
  assert.match(app, /function syncStageOneShadowCasterOverrides\(\)[\s\S]*?asset\.root\.traverse\(object=>\{/);
  assert.match(app, /if\(!object\.isMesh\)return;[\s\S]*?object\.castShadow=false;/);
  assert.match(app, /object\.castShadow=record\.castShadow/);
  assert.match(app, /if\(changed&&renderer\?\.shadowMap\)renderer\.shadowMap\.needsUpdate=true/);
});

test('optimizer entry, exit and view-mode transitions restore original shadow state', () => {
  const start = app.indexOf('async function setOptimizerOpen(open)');
  const end = app.indexOf('optimizerToggleButton.addEventListener', start);
  const toggle = app.slice(start, end);
  assert.match(toggle, /state\.optimizeMode = open;\s*syncGlobalSceneLayerVisibility\(\);\s*skiLiftSystem\.setDisplayEnabled\(!open\);\s*syncEffectiveSunIntensityControls\(\);\s*syncStageOneShadowCasterOverrides\(\)/);
  assert.match(app, /state\.optimizeMode=false;\s*syncEffectiveSunIntensityControls\(\);\s*updateDaylight\(state\.dayTime\);\s*syncStageOneShadowCasterOverrides\(\);\s*syncSlopeBoundaryPreviewVisibility\(\)/);
});

test('newly loaded Stage 1 assets receive the active optimizer override', () => {
  assert.match(app, /state\.importedAssets\.push\(asset\);\s*syncStageOneShadowCasterOverrides\(\);/);
  assert.match(app, /state\.importedAssets\.push\(\{id,name:meta\.name[\s\S]*?syncStageOneShadowCasterOverrides\(\);/);
});

test('Stage 1 shadow receiving remains unchanged', () => {
  const start = app.indexOf('function syncStageOneShadowCasterOverrides()');
  const end = app.indexOf('function applyStageGeometryOpacity()', start);
  const helper = app.slice(start, end);
  assert.doesNotMatch(helper, /receiveShadow\s*=/);
});

test('lift stations, benches, supports and moving chairs do not cast shadows', () => {
  assert.match(lifts, /node\.castShadow = false/);
  assert.match(lifts, /batch\.castShadow = false/);
  assert.match(lifts, /record\.group\.traverse\(object => \{\s*if \(object\.isMesh\) object\.castShadow = false;/);
});

test('skier rigs, imported benches and vegetation do not cast shadows', () => {
  assert.match(skier, /for \(const root of \[this\.skiRig, this\.skierAvatar\]\)[\s\S]*?if \(object\.isMesh\) object\.castShadow = false;/);
  assert.match(app, /function isImportedShadowCasterExcluded\(object,root\)/);
  assert.ok(app.includes(String.raw`return /\b(?:lift|chairlift|gondola|support|pylon|tower|bench|benches|seat|seating|tree|pine|spruce|fir|forest|vegetation)\b/.test(normalized);`),
    'imported asset names must match the intended shadow-caster exclusions');
  assert.match(app, /object\.castShadow=!excludedFromShadowCasting/);
  assert.match(app, /mesh\.castShadow=false/);
});

test('index loads the shadow-fix release', () => {
  assert.match(html, /app\.webgpu\.v\d+\.js\?v=\d+/, 'index must load the active WebGPU module with a cache-busting version');
  assert.ok(html.includes('id="gradeOptimizerAppModuleBootstrap"')&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(html));
  assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/);
});

console.log('Stage 1 shadow-caster override tests passed.');
