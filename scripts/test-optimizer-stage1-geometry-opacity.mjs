import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');

assert.match(app, /stageOneGeometryOpacity:\s*0/, 'Queue 1 geometry opacity must default to 0%');
assert.match(app, /function syncStageGeometryOpacityOverrides\(\)/, 'optimizer must build isolated material overrides for Stage 1');
assert.match(app, /phase!=='stage_1'&&phase!=='stage_2'/, 'opacity must target assets assigned to Queue 1 and Queue 2 only');
assert.match(app, /stageTwoGeometryOpacity:\s*0/, 'Queue 2 geometry opacity must default to 0%');
assert.match(app, /const opacity=getStageGeometryOpacity\(phase\)/, 'each queue must use its own opacity setting');
assert.match(app, /clonedMaterialsByPhase/, 'shared materials must be cloned independently per queue');
assert.match(app, /material\.opacity=\(Number\.isFinite\(original\.opacity\)\?original\.opacity:1\)\*opacity/, 'opacity must scale each source material opacity');
assert.match(app, /material\.transparent=opacity<0\.999999\|\|!!original\.transparent/, 'transparent rendering must be enabled below 100%');
assert.match(app, /material\.depthWrite=opacity<0\.999999\?false:original\.depthWrite/, 'transparent geometry must not write opaque depth');
assert.match(app, /function restoreStageGeometryOpacityOverrides\(\)/, 'original geometry materials must be restorable');
assert.match(app, /state\.optimizeMode = open;\s*syncGlobalSceneLayerVisibility\(\);\s*skiLiftSystem\.setDisplayEnabled\(!open\);\s*syncEffectiveSunIntensityControls\(\);\s*syncStageOneShadowCasterOverrides\(\);\s*syncSlopeBoundaryPreviewVisibility\(\);\s*weatherSystem\.setCloudsVisible\(!open\);\s*weatherSystem\.setVolumetricsVisible\(!open\);\s*updateDaylight\(state\.dayTime\);\s*applyStageGeometryOpacity\(\);/, 'optimizer entry/exit must include Queue 2 in the combined phase view and apply queue-specific opacity');
assert.match(app, /stageOneGeometryOpacityInput\.addEventListener\('input'/, 'Queue 1 opacity slider must update live');
assert.match(app, /stageTwoGeometryOpacityInput\.addEventListener\('input'/, 'Queue 2 opacity slider must update live');
assert.match(app, /const needsOverride=\['stage_1','stage_2'\]\.some\(phase=>getStageGeometryOpacity\(phase\)<0\.999999\)/, 'restoration must occur only when both queue-specific opacity overrides return to fully opaque');
assert.match(app, /restoreStageGeometryOpacityOverrides\(\);\s*applyTerrainLook\(\);\s*applyDesignLook\(\);\s*syncTreesVisibility\(\);/, 'switching away from optimizer mode must restore materials and the overview presentation');

assert.match(html, /id="stageOneGeometryOpacity"[^>]*value="0"/, 'Queue 1 legend slider must start at 0%');
assert.match(html, /id="stageTwoGeometryOpacity"[^>]*value="0"/, 'Queue 2 legend slider must start at 0%');
assert.match(html, /id="vStageTwoGeometryOpacity">0%/, 'Queue 2 legend must show its 0% default');
assert.match(html, /id="vStageOneGeometryOpacity">0%/, 'legend must display its default opacity of 0%');
assert.match(html, /Геометрия Очередь 1/, 'Stage 1 legend row must use the Queue 1 label');
for (const id of ['pLightOn', 'pLight', 'pSunRot', 'pShadow']) {
  assert.doesNotMatch(html, new RegExp('id="' + id + '"'), id + ' control must be removed from the optimizer legend');
}
assert.match(html, /app\.webgpu\.v\d+\.js\?v=\d+/, 'index must load the active cache-busted WebGPU module');
assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/, 'production must not load a WebGL renderer');

console.log('Stage 1 optimizer geometry opacity passed.');

assert.match(html, /#app\.optimizer-open #legend \.optimizer-legend-display\{display:block\}/, 'optimizer legend must expose its display toggles while Stage 1 geometry controls remain available');
