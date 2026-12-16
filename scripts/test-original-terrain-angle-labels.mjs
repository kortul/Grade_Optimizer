import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
const glyphModule = readFileSync(new URL('../slope-angle-mesh-labels.v1.js', import.meta.url), 'utf8');

test('instanced polygon angle labels preserve queue ownership and hide on Original Terrain', () => {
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

  assert.ok(updater.includes('if(!anglesEnabled){') &&
            updater.includes('slopeAngleMeshLabelSystem.setVisible(false);') &&
            updater.includes('slopeAngleMeshLabelSystem.clear();'),
            'disabling angle labels must hide and clear the instanced mesh batch');
  assert.ok(updater.includes('slopeAngleMeshLabelSystem.setVisible(true);') &&
            updater.includes('slopeAngleMeshLabelSystem.update('),
            'visible angle labels must be drawn as active instanced glyph meshes');
  assert.ok(updater.includes('slopeAngleMeshLabelSystem.getWorldRadius(') &&
            updater.includes('forEachSlopeAngleSpatialCandidate('),
            'camera frustum and spatial culling must be preserved');

  assert.ok(glyphModule.includes('new this.THREE.InstancedMesh('),
    'glyphs must use InstancedMesh rather than one mesh per label');
  assert.match(glyphModule, /new this\.TextGeometryClass\(character/,
    'glyph shapes must be polygonal TextGeometry');
  assert.match(glyphModule, /depthTest:\s*true/,
    'angle glyphs must participate in the terrain depth test');
  assert.match(glyphModule, /depthWrite:\s*false/,
    'annotation glyphs must not write over the terrain depth buffer');
  assert.match(glyphModule, /setOpacity\(value\)/,
    'the existing angle opacity control must still be supported');
  assert.ok(app.includes('slopeAngleMeshLabelSystem.setOpacity(state.slopeAnalysisOpacity.angles);'),
    'the angle opacity slider must update the instanced mesh material');

  assert.ok(app.includes('optimizerAngleLabelRecords.push({') &&
            app.includes('worldHeightMeters:3.75') &&
            app.includes('optimizerAngleMeshLabelSystem.update('),
    'optimizer cross-section degree readouts must also use polygon glyph meshes');
  assert.ok(!app.includes("lg.add(makeSprite((r.slope===null?'—':slope.toFixed(1))+'°'"),
    'the primary optimizer angle marker must not fall back to a canvas sprite');
  assert.ok(!app.includes("makeSprite('орг. уклон: '+slope.toFixed(1)+'°'") &&
            app.includes("text:slope.toFixed(1)+'°'"),
    'the original-terrain slope degree value must also be a polygon glyph mesh');

  assert.ok(app.includes("slope-label-occlusion.v2.js?v=1"), 'the height-field occlusion helper remains available for sparse route names');
  assert.ok(updater.includes('updateNameTerrainOcclusion(label.element,slopeAnalysisNameLabelWorldPosition)'),
    'sparse route-name CSS labels must retain terrain occlusion');
  assert.ok(!updater.includes('updateNameTerrainOcclusion(record') &&
            !updater.includes('record.marker'),
    'the angle batch must not perform per-label DOM or CPU height-sampling updates');
  assert.ok(app.includes('function getSlopeAnalysisAngleOcclusionState()'));
  assert.ok(app.includes('function getVisibleSlopeAnalysisSurfaceAssets()'));
  assert.ok(app.includes('buildStageOneSlopeSurfaceLookup(THREE,root'));
  assert.ok(app.includes('buildGenericSlopeAnalysisHeightLookup(root)'),
    'Queue geometry without semantic slope materials must still receive a generic height index for route names');
  assert.ok(app.includes('ensureSlopeAnalysisAngleOcclusionLookups(occlusionState)'),
    'visible Queue 1 / Queue 2 surfaces must be indexed automatically for sparse route-name occlusion');
  assert.ok(app.includes(':!!occlusionState?.pending'),
    'route names must remain hidden while a visible surface index is being built');

  assert.ok(updater.includes('SLOPE_ANALYSIS_LABEL_OCCLUSION_INTERVAL_MS'), 'sparse route-name occlusion work must remain throttled');
  assert.ok(updater.includes('occlusionCameraMovedSquared>=0.25'), 'terrain samples must be reused while the camera only rotates');
  assert.ok(app.includes('yieldEveryVertices:6000,yieldEveryTriangles:3000')&&app.includes('cellSize:3.0,yieldEveryTriangles:4000'),
    'large lookup builds must yield to rendering in smaller chunks');
  assert.ok(updater.includes("const visibility=occluded?'hidden':'visible'")&&updater.includes('if(element.style.visibility!==visibility)element.style.visibility=visibility'),
    'sparse occluded route-name DOM labels must be hidden without rewriting unchanged visibility');

  assert.ok(updater.includes("root.getObjectByName('SlopeAnalysis_'+queue+'_Names')"),
    'queue-specific piste name labels must be included in the terrain visibility updater');
  assert.ok(updater.includes('state.slopeAnalysisLayers.names!==false'),
    'name label occlusion must follow the independent names-layer toggle');
  assert.ok(updater.includes('namesGroup.updateWorldMatrix(true,true)'),
    'name label world positions must include their parent transforms');

  const switchStart = app.search(/async function setGlobalSceneLayer\\(layer(?:,\\s*\\{preserveEditor=false\\}\\s*=\\s*\\{\\})?\\)\\{/);
  const switchEnd = app.indexOf('\nfunction applyModeWeatherDefault()', switchStart);
  assert.ok(switchStart >= 0 && switchEnd > switchStart, 'global scene-layer switcher must exist');
  const switcher = app.slice(switchStart, switchEnd);
  assert.match(switcher,/if\\(!preserveEditor&&appRoot\\.classList\\.contains\\('editor-open'\\)\\)/,
    'annotation queue selection must be able to preserve the open Scene Editor');
  assert.match(
    switcher,
    /syncGlobalSceneLayerVisibility\(\);\s*updateSlopeAnalysisAngleLabelVisibility\(true\);/,
    'switching scene layers must immediately refresh and remove stale angle labels'
  );
  const activeBootstrap=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["'](\.\/app\.webgpu\.v\d+\.js\?v=\d+)["']/i);
  assert.ok(activeBootstrap&&!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'),
    'index.html must activate the native WebGPU app through its cache-busted module bootstrap');
});

console.log('Instanced polygon slope-angle label visibility regression passed.');
