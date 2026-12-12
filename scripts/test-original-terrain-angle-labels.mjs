import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');

test('Original Terrain removes slope angle labels and Queue 1 restores their normal eligibility', () => {
  const updateStart = app.indexOf('function updateSlopeAnalysisAngleLabelVisibility(force=false){');
  const updateEnd = app.indexOf('function syncSlopeLayersPanelPosition(){', updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart, 'angle label visibility updater must exist');
  const updater = app.slice(updateStart, updateEnd);
  assert.match(
    updater,
    /const anglesEnabled=angleGroups\.length>0&&state\.mode==='overview'/,
    'angle labels must only be eligible in an active queue view and Overview'
  );
  assert.ok(updater.includes("state.sceneLayer==='queue1'&&state.slopeAnalysisQueues.queue1!==false") &&
            updater.includes("else if(state.sceneLayer==='queue2'&&state.slopeAnalysisQueues.queue2===true)") &&
            updater.includes("activeQueues.add('shared');"),
            'each tab must show only its own curve labels plus shared labels, never the replaced queue’s labels');
  assert.ok(
    updater.includes('if(!anglesEnabled){') && updater.includes('removeRecord(record)'),
    'disabling angle labels must remove already-created DOM markers'
  );

  assert.ok(app.includes("slope-label-occlusion.v2.js?v=1"), 'the lightweight terrain occlusion helper must be loaded');
  assert.ok(updater.includes('isSlopeLabelTerrainOccluded'), 'visible angle labels must be checked against terrain height samples');
  assert.ok(app.includes('sampleSpacingMeters:10,maxSamples:64,startInsetMeters:1,endInsetMeters:1'));
  assert.ok(app.includes('clearanceMeters:0.25,minHorizontalDistanceMeters:1.5'),
    'angle labels close to the camera must still be tested for occlusion');
  assert.ok(app.includes('function getSlopeAnalysisAngleOcclusionState()'));
  assert.ok(app.includes('function getVisibleSlopeAnalysisSurfaceAssets()'));
  assert.ok(app.includes('buildStageOneSlopeSurfaceLookup(THREE,root'));
  assert.ok(app.includes('buildGenericSlopeAnalysisHeightLookup(root)'),
    'Queue geometry without semantic slope materials must still receive a generic height index');
  assert.ok(app.includes('ensureSlopeAnalysisAngleOcclusionLookups(occlusionState)'),
    'visible Queue 1 / Queue 2 surfaces must be indexed automatically for label occlusion');
  assert.ok(app.includes(':!!occlusionState?.pending'),
    'labels must remain hidden while a visible surface index is being built');
  assert.ok(app.includes('slopeAnalysisLabelOcclusionLastUpdatedAt=0;')&&
    app.includes('updateSlopeAnalysisAngleLabelVisibility(true);'),
    'new surface indexes must immediately refresh DOM label visibility');
  assert.ok(updater.includes('SLOPE_ANALYSIS_LABEL_OCCLUSION_INTERVAL_MS'), 'terrain occlusion work must be throttled');
  assert.ok(updater.includes('occlusionCameraMovedSquared>=0.25'), 'terrain samples must be reused while the camera only rotates');
  assert.ok(updater.includes('slopeAnalysisLabelOcclusionNeedsRefresh'), 'new labels and rebuilt indexes must still trigger an immediate visibility refresh');
  assert.ok(app.includes('yieldEveryVertices:6000,yieldEveryTriangles:3000')&&app.includes('cellSize:3.0,yieldEveryTriangles:4000'), 'large lookup builds must yield to rendering in smaller chunks');
  assert.ok(updater.includes("const visibility=occluded?'hidden':'visible'")&&updater.includes('if(element.style.visibility!==visibility)element.style.visibility=visibility'), 'occluded DOM labels must be hidden without removing their records or rewriting unchanged visibility');

  assert.ok(updater.includes("root.getObjectByName('SlopeAnalysis_'+queue+'_Names')"), 'queue-specific piste name labels must be included in the terrain visibility updater');
  assert.ok(updater.includes('state.slopeAnalysisLayers.names!==false'), 'name label occlusion must follow the independent names-layer toggle');
  assert.ok(updater.includes('namesGroup.updateWorldMatrix(true,true)'), 'name label world positions must include their parent transforms');
  assert.ok(updater.includes('updateTerrainOcclusion(label.element,slopeAnalysisNameLabelWorldPosition)'), 'visible names in the camera frustum must reuse terrain occlusion checks');

  const switchStart = app.indexOf('async function setGlobalSceneLayer(layer){');
  const switchEnd = app.indexOf('\nfunction applyModeWeatherDefault()', switchStart);
  assert.ok(switchStart >= 0 && switchEnd > switchStart, 'global scene-layer switcher must exist');
  const switcher = app.slice(switchStart, switchEnd);
  assert.match(
    switcher,
    /syncGlobalSceneLayerVisibility\(\);\s*updateSlopeAnalysisAngleLabelVisibility\(true\);/,
    'switching scene layers must immediately refresh and remove stale angle labels'
  );
  assert.ok(html.includes('id="gradeOptimizerAppModuleBootstrap"')&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(html)&&!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'), 'index.html must activate the native WebGPU app through its cache-busted module bootstrap');
});

console.log('Original Terrain angle-label visibility regression passed.');
