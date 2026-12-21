import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resampleSlopeAnalysisLinePositions, SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS } from '../slope-line-lod.v1.js';

const html=readFileSync(new URL('../webgpu-test.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../app.webgpu.v6.js',import.meta.url),'utf8');
const weather=readFileSync(new URL('../weather-system.webgpu.v3.js',import.meta.url),'utf8');
const optics=readFileSync(new URL('../camera-optics.webgpu.v2.js',import.meta.url),'utf8');
const lifts=readFileSync(new URL('../ski-lifts.webgpu.v4.js',import.meta.url),'utf8');
const productionHtml=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const productionAppMatch=productionHtml.match(/data-module-url=["']\.\/([^?"']+\.js)\?v=\d+["']/i);
assert.ok(productionAppMatch,'production bootstrap must import an explicit cache-busted WebGPU module');
const productionApp=readFileSync(new URL('../'+productionAppMatch[1],import.meta.url),'utf8');
const stageOneMaterialsSource=readFileSync(new URL('../stage-one-materials.v1.js',import.meta.url),'utf8');
const hardRefreshWorker=readFileSync(new URL('../grade-optimizer-hard-refresh-sw.js',import.meta.url),'utf8');
const webglApp=readFileSync(new URL('../app.v295.js',import.meta.url),'utf8');
const skierController=readFileSync(new URL('../skier-controller.v120.js',import.meta.url),'utf8');
const skierRouteAssist=readFileSync(new URL('../skier-route-assist.v1.js',import.meta.url),'utf8');
const skierRouteAssistNetwork=readFileSync(new URL('../skier-route-assist.v2.js',import.meta.url),'utf8');

test('production and preview pages start the native WebGPU app directly',()=>{
  for(const page of [html,productionHtml]){
    assert.ok(page.includes('three@0.187.0/build/three.webgpu.js'));
    assert.ok(page.includes('three@0.187.0/build/three.tsl.js'));
    if(page===html)assert.match(page,/src=["']\.\/app\.webgpu\.v6\.js\?v=\d+["']/);
    else assert.ok(page.includes('id="gradeOptimizerAppModuleBootstrap"')&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(page));
    assert.ok(page.includes('id="webgpuPreviewStatus"'));
    assert.ok(page.includes('id="webgpuPreviewError"'));
    assert.ok(page.includes('id="screenshotStatus"'));
    assert.ok(!page.includes('renderer-bootstrap.v1.js'));
    assert.ok(!page.includes('app.v295.js'));
    assert.ok(!page.includes('three@0.160.0'));
    assert.ok(!page.includes('fallbackToWebGL'));
    assert.ok(!page.includes('__GRADE_OPTIMIZER_FALLBACK_TO_WEBGL'));
  }
  assert.ok(html.includes('WEBGPU · INITIALIZING'));
  assert.ok(productionHtml.includes('WEBGPU · INITIALIZING'));
});

test('WebGPU preview requires a native WebGPU backend and uses the r187 renderer',()=>{
  assert.ok(app.includes("import * as THREE from 'three/webgpu'"));
  assert.ok(app.includes('new THREE.WebGPURenderer'));
  assert.ok(app.includes('await withStartupTimeout(renderer.init(),30000'));
  assert.ok(app.includes('renderer.backend?.isWebGPUBackend!==true'));
  assert.ok(app.includes("from './weather-system.webgpu.v3.js?v=4'"));
  assert.ok(app.includes("from './camera-optics.webgpu.v2.js'"));
  assert.ok(app.includes("from './ski-snow-trails.v5.js?v=1'"));
  assert.ok(app.includes("from './skier-controller.v120.js?v=125'"));
  assert.ok(app.includes("from './stage-one-snow-materials.v1.js?v=3'"));
  assert.ok(app.includes("from './ski-lifts.webgpu.v4.js?v=6'"));
  assert.ok(app.includes('renderer.toneMappingExposure=BASE_TONE_MAPPING_EXPOSURE*Math.pow(2,opticsSettings.exposure);'));
  assert.ok(app.includes('const RENDERER_SUN_REFERENCE_LUX=100000'));
  assert.ok(app.includes('hemisphere.intensity=(0.10+daylight*0.72)*weatherLighting.ambient*ambientFillScale'));
  assert.ok(!app.includes('/RESORT_SOLAR.sunIlluminanceLux'));
  assert.ok(app.includes("from './ski-lifts.webgpu.v4.js?v=6'"));
  assert.ok(app.includes("from 'three/addons/lines/webgpu/Line2.js'"));
  assert.ok(app.includes("from 'three/addons/lines/LineGeometry.js'"));
  assert.ok(app.includes('new THREE.Line2NodeMaterial'));
  assert.ok(app.includes('linewidth:SLOPE_ANALYSIS_LINE_WIDTH_PX'));
  assert.ok(app.includes("from './slope-line-lod.v1.js?v=1'"));
  assert.ok(app.includes('const linePositions=resampleSlopeAnalysisLinePositions('));
  assert.ok(app.includes('geometry.setPositions(linePositions)'));
  assert.ok(app.includes('geometry.setColors(lineColors)'));
  assert.ok(app.includes('slopeAnalysisRenderedPointCount'));
  assert.ok(!app.includes('geometry.setColors(curveColors)'));
  assert.ok(app.includes('new Line2(geometry,material)'));
  assert.ok(!app.includes("from 'three/addons/lines/LineMaterial.js'"));
  assert.ok(!app.includes('new THREE.LineBasicMaterial({\n        vertexColors:true'));
});

test('realistic resort sun uses calendar date, geographic position, lux and color temperature in both renderers',()=>{
  for(const source of [app,webglApp]){
    assert.ok(source.includes("from './solar-position.v1.js?v=1'"));
    assert.ok(source.includes('latitude:60.52372'));
    assert.ok(source.includes('longitude:29.80154'));
    assert.ok(source.includes('timezoneOffsetHours:3'));
    assert.ok(source.includes('northOffsetDegrees:254'));
    assert.ok(source.includes('sunTemperatureKelvin:5600'));
    assert.ok(source.includes('sunIlluminanceLux:100000'));
    assert.ok(source.includes('function setSolarMonth(month'));
    assert.ok(source.includes('calculateSolarPosition({'));
  }
  assert.ok(html.includes('id="sunMonth"'));
  assert.ok(html.includes('15 МАР 2026'));
  assert.ok(html.includes('100 000 lux'));
  assert.ok(productionHtml.includes('id="sunMonth"'));
  assert.ok(productionHtml.includes('100 000 lux'));
  assert.ok(productionHtml.includes('id="gradeOptimizerAppModuleBootstrap"'));
  assert.match(productionHtml,/app\.webgpu\.v\d+\.js\?v=\d+/);
});

test('WebGPU weather uses TSL volumes and GPU-instanced TSL snowfall',()=>{
  assert.ok(weather.includes("from 'three/tsl'"));
  assert.ok(!weather.includes('new THREE.ShaderMaterial'));
  assert.ok(!weather.includes('vertexShader:'));
  assert.ok(!weather.includes('fragmentShader:'));
  assert.equal((weather.match(/new THREE.MeshBasicNodeMaterial/g)||[]).length,3);
  assert.ok(weather.includes('buildCloudVolumeNode'));
  assert.ok(weather.includes('buildGroundFogVolumeNode'));
  assert.ok(weather.includes('cloudVolumeMaterial.colorNode=cloudOutput.rgb'));
  assert.ok(weather.includes('groundFogVolumeMaterial.colorNode=groundFogOutput.rgb'));
  assert.ok(weather.includes('new THREE.InstancedBufferGeometry()'));
  assert.ok(weather.includes("instancedBufferAttribute(snowCenterAttribute,'vec3')"));
  assert.ok(weather.includes('snowMaterial.positionNode=snowPositionNode'));
  assert.ok(weather.includes('snowMaterial.opacityNode=snowTextureNode.a'));
  assert.ok(weather.includes('this.snowGeometry.instanceCount=flakes'));
  assert.ok(weather.includes('this.snowUniforms.time.value=this.elapsed'));
  assert.ok(!weather.includes('this.snowMaterial=new THREE.PointsMaterial'));
  assert.ok(!weather.includes('this.snowGeometry.attributes.position.needsUpdate'));
  assert.ok(weather.includes('cloud-atlas'));
  assert.ok(!weather.includes('.uniforms.'));
});

test('WebGPU runtime reports per-frame draw calls separately from cumulative render invocations',()=>{
  assert.ok(app.includes('resolveRendererFrameStats(renderer.info.render)'));
  assert.ok(app.includes('runtimePerformance.drawCalls=rendererFrameStats.drawCalls'));
  assert.ok(app.includes('runtimePerformance.renderCallsThisFrame=rendererFrameStats.renderCallsThisFrame'));
  assert.ok(app.includes('runtimePerformance.renderCallsTotal=rendererFrameStats.renderCallsTotal'));
  assert.ok(!app.includes('runtimePerformance.drawCalls=renderer.info.render.calls'));
});

test('skier GPU diagnostics expose triangle-heavy scene groups and a temporary post-processing A/B switch',()=>{
  assert.ok(app.includes('topTriangleContributors:rows.slice().sort((a,b)=>b.triangles-a.triangles).slice(0,18)'));
  assert.ok(app.includes('setPostProcessingForDiagnostics(enabled)'));
  assert.ok(app.includes('cameraOptics.enabled=!!enabled'));
  assert.ok(app.includes('return {enabled:cameraOptics.enabled,mode:state.mode,temporary:true}'));
});

test('ski-trail geometry updates are timed separately from the skier controller and frame residual',()=>{
  assert.ok(app.includes('const skiTrailsUpdateStarted=performance.now()'));
  assert.ok(app.includes('runtimePerformance.skiTrailsUpdateMs=performance.now()-skiTrailsUpdateStarted'));
  assert.ok(app.includes("'skiTrailsUpdateMs'"));
  assert.ok(app.includes('runtimePerformance.skiTrailsUpdateMs'));
  assert.ok(app.includes('runtimePerformance.skierUpdateMs-runtimePerformance.skiTrailsUpdateMs'));
});

test('WebGPU draw diagnostics capture actual per-object submissions only when explicitly enabled',()=>{
  assert.ok(app.includes('const originalRendererInfoUpdate=renderer.info.update.bind(renderer.info)'));
  assert.ok(app.includes('renderer.info.update=function(object,count,instanceCount)'));
  assert.ok(app.includes('captureRenderObjectDiagnostics(frames=45)'));
  assert.ok(app.includes('rendererObjectDrawDiagnostics.enabled'));
  assert.ok(app.includes('unattributedTriangles:renderer.info.render.triangles-capturedTriangles'));
  assert.ok(app.includes('renderObjectDiagnostics:getRendererObjectDrawDiagnostics()'));
});

test('WebGPU camera optics keeps the legacy performance-pass contract',()=>{
  assert.ok(optics.includes("from 'three/tsl'"));
  assert.ok(optics.includes('motionBlur('));
  assert.ok(optics.includes('bloom('));
  assert.ok(optics.includes('new RenderPipeline(renderer)'));
  assert.ok(optics.includes('this.bloomPass={enabled:true}'));
  assert.ok(optics.includes('this.bokehPass={enabled:false}'));
  assert.ok(optics.includes('this.lensPass={enabled:false}'));
  assert.ok(optics.includes('qualityPixelRatio()'));
  assert.ok(optics.includes('composerFailed=false'));
  assert.ok(optics.includes('this.bloomPass.enabled?this._bloomBaseStrength:0'));
  assert.ok(app.includes('cameraOptics.setMotionBlurSpeed'));
  assert.ok(app.includes('function resolveOptimizerTerrainRoot()'));
  assert.ok(app.includes('grade_optimizer_webgpu_trees_visible_v1'));
  assert.ok(app.includes('__GRADE_OPTIMIZER_WEBGPU_DIAGNOSTICS__'));
  assert.ok(app.includes('function ensureWebGpuCompatibleMaterials(root)'));
  assert.ok(app.includes('library?.getMaterialNodeClass?.(source.type)'));
  assert.ok(app.includes('gradeOptimizerWebGpuFallbackFrom'));
  assert.ok(app.includes('state.canonicalTerrainError=String(realTerrainError?.message||realTerrainError)'));
});

test('WebGPU ski-lift cables use Line2NodeMaterial with 3px screen-space width',()=>{
  assert.ok(lifts.includes("from 'three/addons/lines/LineGeometry.js'"));
  assert.ok(lifts.includes('new this.Line2NodeMaterialClass'));
  assert.ok(lifts.includes('new this.Line2Class'));
  assert.ok(app.includes('Line2NodeMaterialClass:THREE.Line2NodeMaterial'));
  assert.ok(app.includes('Line2Class:Line2'));
  assert.ok(lifts.includes('linewidth:3'));
  assert.ok(lifts.includes("cableRepresentation='WebGPU Line2NodeMaterial'"));
  assert.ok(!lifts.includes('new THREE.TubeGeometry'));
});

test('isometric route steering releases pointer lock and normal camera modes restore mouse-look',()=>{
  const controller=readFileSync(new URL('../skier-controller.v120.js',import.meta.url),'utf8');
  assert.ok(controller.includes("if(globalThis.document&&globalThis.document.pointerLockElement===this.domElement)"));
  assert.ok(controller.includes('globalThis.document.exitPointerLock?.()'));
  assert.ok(controller.includes("const mouseRouteControl=this.isMouseRoutePresentationActive()"));
  assert.ok(controller.includes("if(!this.isMouseRoutePresentationActive())this.keys.add(key)"));
  assert.ok(app.includes("skierController.isMouseRoutePresentationActive?.()"));
  assert.ok(app.includes('кликни по сцене для обзора мышью'));
  assert.ok(app.includes('мышь захвачена для обзора'));
});

test('mouse route skiing offers one grouped piste picker with square piste choices and a ±20m corridor',()=>{
  assert.ok(app.includes("from './skier-controller.v120.js?v=125'"));
  assert.ok(skierController.includes("from './skier-route-assist.v1.js'"));
  assert.ok(skierController.includes('isMouseRoutePresentationActive()'));
  assert.ok(skierController.includes("const order=['isometric','first','third']"));
  assert.ok(skierController.includes('this.setCameraPresentation(order[(index+1)%order.length])'));
  assert.ok(skierController.includes("this.setCameraPresentation('first');"));
  assert.ok(skierController.includes('corridorHalfWidthMeters:THREE.MathUtils.clamp(Number(corridorHalfWidthMeters)||20,5,50)'));
  assert.ok(skierController.includes('const mouseRouteControl=this.isMouseRoutePresentationActive()'));
  assert.ok(skierRouteAssist.includes('export function computeRouteAssistSteering'));
  assert.ok(skierRouteAssist.includes('export function constrainRouteAssistPosition'));
  assert.ok(app.includes("const SKIER_ZONE_ANNOUNCEMENTS={"));
  assert.ok(app.includes("const routeGroup=String(group||'').trim().toUpperCase();"));
  assert.ok(app.includes("const groupOrder=['A','B','C','G','H','U'];"));
  assert.ok(app.includes("startDistance:nearestSpawn.startDistance,slot:nearestSpawn.slot"));
  assert.ok(app.includes("const standaloneC=source.match(/(?:^|[^A-Z0-9])C(?=$|[^A-Z0-9])/);"));
  assert.ok(app.includes("corridorHalfWidthMeters:20,sampleSpacingMeters:3"));
  assert.ok(app.includes("skierController.setRouteAssist(routeStart.routePoints"));
  assert.ok(productionHtml.includes('aria-label="Выбор склона для лыжника"'));
  assert.ok(productionHtml.includes('class="assist-route-groups"'));
  assert.ok(!productionHtml.includes('skierRouteAssistSummitButtons'));
  assert.ok(!productionHtml.includes('м от вершины'));
  assert.ok(productionHtml.includes('aspect-ratio:1'));
  for(const id of ['skierRouteAssistPanel','skierRouteAssistRouteButtons']){
    assert.ok(productionHtml.includes('id="'+id+'"'),'missing mouse route picker UI: '+id);
  }
  for(const id of ['skierRouteAssistToggle','skierRouteAssistDisable','skierEasyLiftAction']){
    assert.ok(!productionHtml.includes('id="'+id+'"'),'redundant skier H-panel action must stay removed: '+id);
  }
  const skierHudStart=productionHtml.indexOf('<div id="skierHud"');
  const skierPickerStart=productionHtml.indexOf('<div id="skierRouteAssistPanel"',skierHudStart);
  const skierHudMarkup=productionHtml.slice(skierHudStart,skierPickerStart);
  assert.ok(!skierHudMarkup.includes('skierRouteAssistToggle'));
  assert.ok(!skierHudMarkup.includes('skierRouteAssistDisable'));
  assert.ok(!skierHudMarkup.includes('skierEasyLiftAction'));
  assert.ok(productionHtml.includes('title="F — первое лицо"'));
  assert.ok(productionHtml.includes('<kbd>F</kbd><span>1-Е ЛИЦО</span>'));
  assert.ok(productionHtml.includes('title="C — третье лицо"'));
  assert.ok(productionHtml.includes('<kbd>C</kbd><span>3-Е ЛИЦО</span>'));
  assert.ok(productionHtml.includes('title="Z — вид сверху"'));
  assert.ok(productionHtml.includes('<kbd>Z</kbd><span>ВИД СВЕРХУ</span>'));
  assert.ok(skierController.includes("this.setCameraPresentation('third')"));
  assert.ok(skierController.includes("this.setCameraPresentation('isometric')"));
});

console.log('WebGPU test-copy wiring checks passed.');


test('WebGPU uses the r187 anisotropy API for snow, trees, fences and editor textures',()=>{
  assert.ok(app.includes('function getRendererMaxAnisotropy()'));
  assert.ok(app.includes("typeof renderer.getMaxAnisotropy==='function'"));
  assert.ok(!app.includes('renderer.capabilities.getMaxAnisotropy()'));
  assert.equal((app.match(/getRendererMaxAnisotropy\(\)/g)||[]).length,8);
});

test('All parsed FBX/GLTF and URL-loaded GLTF materials receive WebGPU compatibility conversion',()=>{
  assert.ok(app.includes('ensureWebGpuCompatibleMaterials(root);\n    return {scene:root};'));
  assert.ok(app.includes('ensureWebGpuCompatibleMaterials(sceneRoot);\n    resolve(gltf);'));
  assert.ok(app.includes('ensureWebGpuCompatibleMaterials(sceneRoot);\n  resolve(gltf);'));
});

test('WebGPU mode switching awaits errors and keeps CameraOptics pass handles defined',()=>{
  assert.ok(app.includes('async set(mode){'));
  assert.ok(app.includes('await setSceneMode(mode);'));
  assert.ok(app.includes('lastModeSwitchError'));
  assert.ok(app.includes("function getCameraOpticsPassHandle(name,defaultEnabled)"));
  assert.doesNotMatch(app,/cameraOptics\\.(?:bloomPass|bokehPass|lensPass)\\.enabled/);
  assert.ok(html.includes('const actual=await api.set(mode);'));
  assert.ok(html.includes('const actual=await api.toggle();'));
  assert.ok(html.includes("showError(event.reason?.stack||event.reason?.message||String(event.reason||'Unknown async error'))"));
});

test('Optimizer and forest can recover the canonical terrain and report missing terrain explicitly',()=>{
  assert.ok(app.includes("reason:'terrain-not-found'"));
  assert.ok(app.includes('if(!state.root?.isObject3D)return null;'));
  assert.match(app,/reason:candidates\.length\s*\?\s*'ambiguous-root-without-terrain-name'\s*:\s*'root-has-no-meshes'/);
  assert.ok(app.includes('treeCount:trees.length'));
  assert.ok(app.includes('sampledCandidates:sampledCandidateCount'));
});

test('optimizer segment-angle labels are enabled while the slope optimizer is open',()=>{
  const start=productionApp.indexOf('function updateOptimizerAngleMeshLabels(){');
  const end=productionApp.indexOf('function syncSlopeLayersPanelPosition()',start);
  assert.ok(start>=0&&end>start,'optimizer angle-label visibility updater must exist');
  const updater=productionApp.slice(start,end);
  assert.ok(updater.includes("const enabled=state.mode==='overview'&&state.optimizeMode&&!!state.labelsGroup?.visible&&"),
    'segment-angle labels must be enabled in Overview while the optimizer result labels are visible');
  assert.ok(updater.includes('optimizerAngleMeshLabelSystem.setVisible(enabled);'),
    'the per-frame visibility updater must apply the optimizer label state');
  assert.ok(productionApp.includes('optimizerAngleLabelRecords.push({')&&
            productionApp.includes('optimizerAngleMeshLabelSystem.setRecords(optimizerAngleLabelRecords);')&&
            productionApp.includes('optimizerAngleMeshLabelSystem.attach(lg);'),
    'optimizer station angles must be built from section rows and attached to the result label group');
});

test('WebGPU sky uses a texture-backed dome while volumetric weather remains TSL-native',()=>{
  assert.ok(weather.includes('new THREE.CanvasTexture(this.skyCanvas)'));
  assert.ok(weather.includes('this.skyDomeMaterial = new THREE.MeshBasicMaterial'));
  assert.ok(weather.includes('map: this.skyTexture'));
  assert.ok(weather.includes('this.skyTexture.needsUpdate=true'));
  assert.ok(!weather.includes('this.skyDomeMaterial = new THREE.MeshBasicNodeMaterial'));
  assert.ok(weather.includes('this.cloudVolumeMaterial.colorNode=cloudOutput.rgb'));
  assert.ok(weather.includes('this.groundFogVolumeMaterial.colorNode=groundFogOutput.rgb'));
});

test('Stage1 overlap priority splits only near-coincident white faces into the black Angled material',()=>{
  assert.ok(productionApp.includes("from './stage-one-surface-priority.v2.js?v=1'"));
  assert.ok(productionApp.includes('enforceStageOneSurfaceRenderPriority(THREE,root)'));
  assert.ok(productionApp.includes('prioritizeStageOneAngledOverlappingSlopes(THREE,root,{'));
  assert.ok(productionApp.includes('maxVerticalGapMeters:0.10'));
  const pisteLineMaterialStart=productionApp.indexOf('const material=new THREE.Line2NodeMaterial({');
  const pisteLineMaterialEnd=productionApp.indexOf('});',pisteLineMaterialStart);
  const pisteLineMaterial=pisteLineMaterialStart>=0
    ?productionApp.slice(pisteLineMaterialStart,pisteLineMaterialEnd+3)
    :'';
  assert.ok(pisteLineMaterial.includes('lights:false'), 'piste classification lines must not receive scene lighting');
  assert.ok(pisteLineMaterial.includes('fog:false'), 'piste classification lines must not be faded by scene fog');
  assert.ok(pisteLineMaterial.includes('toneMapped:false'), 'piste classification colors must bypass tone mapping');
  assert.ok(pisteLineMaterial.includes('depthTest:true'), 'piste lines must remain occluded by terrain and geometry');
  assert.ok(productionApp.includes('const CAMERA_ANNOTATION_MRT=mrt({overlayMask:vec4(1,1,1,1)});'));
  assert.ok(productionApp.includes('material.mrtNode=CAMERA_ANNOTATION_MRT;'),
    'piste annotations must use the shared clean post-processing annotation channel');
  assert.ok(productionApp.includes("import { mrt, vec4 } from 'three/tsl'"));
  assert.ok(productionApp.includes('black: 0x171717'));
  assert.ok(productionApp.includes("green: '#009B3A'"));
  assert.ok(productionHtml.includes('.slope-difficulty-green{--slope-analysis-color:#009B3A}'),
    'the piste difficulty legend and CSS labels must share the calmer green');
  assert.ok(productionApp.includes("blue: '#007BFF'"));
  assert.ok(productionApp.includes("red: '#FF242F'"));
  const priority=readFileSync(new URL('../stage-one-surface-priority.v2.js',import.meta.url),'utf8');
  assert.ok(priority.includes('clipTriangle(subject, angledTriangle.worldPoints)'));
  assert.ok(priority.includes('maxVerticalGapMeters'));
  assert.ok(priority.includes('output.addGroup(slopesElementCount, angledElementCount, 1)'));
  assert.ok(!priority.includes('sourcePosition.setY'));
});
 
test('production Stage 1 Angled surfaces are unlit black after material conversion and settings restore',()=>{
  assert.match(productionAppMatch[1],/^app\.webgpu\.v\d+\.js$/);
  assert.ok(productionApp.includes("from './stage-one-materials.v1.js?v=3'"));
  assert.ok(productionApp.includes('enforceStageOneAngledBlackMaterial(THREE,root)'));
  assert.ok(productionApp.includes("appearance:'unlit-black'"));
  assert.ok(stageOneMaterialsSource.includes('side: THREE.DoubleSide ?? source.side ?? THREE.FrontSide'));
  assert.ok(stageOneMaterialsSource.includes('canonicalBlack.side = THREE.DoubleSide ?? canonicalBlack.side'));
  assert.ok(stageOneMaterialsSource.includes('gradeOptimizerAngledTwoSided: true'));
  assert.ok(productionApp.includes('ensureWebGpuCompatibleMaterials(root);'));
  assert.ok(productionApp.includes('ensureWebGpuCompatibleMaterials(sceneRoot);'));
  assert.ok(productionApp.includes('configureWebGpuStageOneMaterialProfiles(root);'));
  assert.ok(productionApp.includes('configureWebGpuStageOneMaterialProfiles(sceneRoot);'));
  assert.ok(productionApp.includes('const stageOneMerge=shareStageOneMaterialsByKind(root);'));
});

test('production AngledSlopes stays unlit, fog-free and double-sided',()=>{
  assert.ok(productionApp.includes('function configureWebGpuStageOneMaterialProfiles(root)'));
  assert.ok(productionApp.includes('enforceStageOneAngledBlackMaterial(THREE,root)'));
  assert.ok(stageOneMaterialsSource.includes('canonicalBlack.fog = false'));
  assert.ok(stageOneMaterialsSource.includes('canonicalBlack.side = THREE.DoubleSide ?? canonicalBlack.side'));
  assert.ok(productionApp.includes('configureWebGpuStageOneMaterialProfiles(root);'));
  assert.ok(productionApp.includes('configureWebGpuStageOneMaterialProfiles(sceneRoot);'));
});

test('Safety fences find Stage 1 by stable asset id and retry after client assets load',()=>{
  assert.ok(app.includes('asset.id,asset.name,asset.root.name,asset.meta?.id'));
  assert.ok(app.includes('grade_optimizer_webgpu_safety_fences_visible_v1'));
  assert.ok(app.includes('function resumeSafetyFenceBuildAfterAssetsReady('));
  assert.ok(app.includes("resumeSafetyFenceBuildAfterAssetsReady('client-workspace-assets')"));
  assert.ok(app.includes("'stage-one-asset-not-found'"));
  assert.ok(app.includes('count:state.safetyFenceCount'));
  assert.ok(app.includes('curveCount:getSafetyFenceCenterlineRecords().length'));
});

test('WebGPU v6 grounds station entrances and House bottom geometry independently',()=>{
  assert.ok(app.includes("from './ski-lifts.webgpu.v4.js?v=6'"));
  assert.ok(lifts.includes('function buildTerrainHeightSampler('));
  assert.ok(lifts.includes('_resolveVerticalDatumCorrection(record,templates.support,templates.station)'));
  assert.ok(lifts.includes('supportSamples,stationSamples,entranceSamples,houseSamples'));
  assert.ok(lifts.includes("side+'-entrance-controller'"));
  assert.ok(lifts.includes('_sampleHouseGeometryGrounding(node,0.05)'));
  assert.ok(lifts.includes('houseGeometrySamples.push'));
  assert.ok(lifts.includes('record.entranceVerticalCorrections[side]'));
  assert.ok(lifts.includes('record.houseGeometryVerticalCorrections[side]'));
  assert.ok(lifts.includes('appliedCorrectionMeters:correction'));
  assert.ok(lifts.includes('const correctionAt=distance=>'));
  assert.ok(lifts.includes('record.cableVerticalCorrectionProfile=profile'));
  assert.ok(lifts.includes('record.cableData.points[index].y+=correction'));
  assert.ok(lifts.includes('stationWorld.elements[13]+=record.stationVerticalCorrections?.[side]||0'));
  assert.ok(lifts.includes('record.stationHouseAnchors[side]=houseBounds.getCenter(new THREE.Vector3()).toArray()'));
  assert.ok(lifts.includes("placementSource:'station-fbx-template-relative'"));
  assert.ok(!lifts.includes('matrixFromMeters(houseWorldValues)'), 'absolute House world matrices must never be copied into an FBX instance');
  assert.ok(lifts.includes('terrainPlaneRmsMeters<=0.35'));
  assert.ok(lifts.includes('maxTerrainTiltDegrees=30'));
  assert.ok(lifts.includes('makeRotationFromQuaternion(tiltQuaternion)'));
  assert.ok(lifts.includes('terrainPlaneNormalWorld'));
  assert.ok(lifts.includes('sourceMatrix.elements[13]+=itemCorrection'));
  assert.ok(lifts.includes('groundingDiagnostics:record.groundingDiagnostics||null'));
  assert.ok(lifts.includes('supportVerticalCorrections:record.supportVerticalCorrections||null'));
  assert.ok(lifts.includes('const surfaceLift = 0.075;'));
});

test('WebGPU startup and module-load failures stay on the WebGPU-only page',()=>{
  assert.ok(app.includes("textContent='WEBGPU НЕ ЗАПУЩЕН'"));
  assert.ok(app.includes("webgpuPreviewError.textContent=(error?.message||String(error))"));
  assert.ok(app.includes('WebGL fallback отключён.'));
  assert.doesNotMatch(app,/GRADE_OPTIMIZER_FALLBACK_TO_WEBGL|fallbackToWebGL/);
  assert.ok(html.includes("showError('Не удалось загрузить WebGPU-приложение или один из его модулей: '+moduleUrl)"));
  assert.ok(productionHtml.includes("showError('Не удалось загрузить WebGPU-приложение или один из его модулей: '+moduleUrl.href)"));
  assert.doesNotMatch(html,/GRADE_OPTIMIZER_FALLBACK_TO_WEBGL|fallbackToWebGL|renderer-bootstrap|app\.v295/);
});

test('Queue 1 demo is a separate Overview-only entry that reuses the live production app',()=>{
  const demo=readFileSync(new URL('../demo-queue1.html',import.meta.url),'utf8');
  assert.ok(demo.includes('id="demoFrame"'));
  assert.ok(demo.includes('src="./index.html?demo=queue1"'));
  assert.ok(demo.includes("forwarded.set('demo','queue1')"));
  assert.ok(demo.includes("['project','client','remote','shadows']"));
  assert.ok(productionHtml.includes("get('demo')==='queue1'"));
  assert.ok(productionHtml.includes("classList.add('queue1-demo')"));
  for(const id of [
    'sceneBar','sceneLayerSwitcher','sceneEditorPanel','sceneHierarchyPanel',
    'weatherPanel','slopeLayersPanel','legend','measureBtn','screenshotBtn'
  ]){
    assert.ok(productionHtml.includes('html.queue1-demo #'+id),
      'Queue 1 demo must hide '+id);
  }
  assert.ok(app.includes("const QUEUE1_DEMO_MODE=WORKSPACE_QUERY.get('demo')==='queue1'"));
  assert.ok(app.includes("if(QUEUE1_DEMO_MODE&&mode!=='overview')return"));
  assert.ok(app.includes("if(QUEUE1_DEMO_MODE&&open)return false"));
  assert.ok(app.includes("if(QUEUE1_DEMO_MODE&&layer!=='queue1')return false"));
  assert.ok(app.includes("event.ctrlKey&&!QUEUE1_DEMO_MODE"));
  assert.ok(app.includes("new URL('./demo-queue1.html',window.location.href)"));
  assert.ok(app.includes("window.open(demoUrl.href,'_blank','noopener,noreferrer')"));
  assert.ok(productionHtml.includes('id="appVersionTag"'));
  assert.ok(productionHtml.includes('aria-label="Версия проекта 41">v41</span>'));
});

test('toolbar hard refresh button performs a cache-busted reload and the online status is last',()=>{
  assert.ok(productionHtml.includes('id="clearMyFlags"'));
  assert.ok(productionHtml.includes('id="hardRefreshAppButton"'));
  const toolbarStart=productionHtml.indexOf('<div id="sceneBar">');
  const layerPosition=productionHtml.indexOf('id="slopeLayersToggle"',toolbarStart);
  const onlinePosition=productionHtml.indexOf('id="multiplayerStatus"',toolbarStart);
  assert.ok(productionHtml.indexOf('id="hardRefreshAppButton"',toolbarStart)<onlinePosition);
  assert.ok(onlinePosition>layerPosition,'online status must be the final top-toolbar item');
  const skierPosition=productionHtml.indexOf('id="skierMode"',toolbarStart);
  const dronePosition=productionHtml.indexOf('id="droneModeButton"',toolbarStart);
  assert.ok(skierPosition<dronePosition&&dronePosition<layerPosition,
    'toolbar order must be Skier, Drone, Layers');

  const measurePosition=productionHtml.indexOf('id="measureBtn"');
  const screenshotPosition=productionHtml.indexOf('id="screenshotBtn"');
  const basketPosition=productionHtml.indexOf('id="clearMyFlags"',measurePosition);
  assert.ok(screenshotPosition>measurePosition&&basketPosition>screenshotPosition);
  assert.ok(productionHtml.includes('#measureBtn{right:70px!important}'));
  assert.ok(productionHtml.includes('#screenshotBtn{right:124px!important}'));
  assert.ok(productionHtml.includes('width:46px!important;height:46px!important'));
  assert.ok(productionHtml.includes('Обновить приложение без кэша'));
  assert.ok(productionHtml.includes("__go_force_refresh"));
  assert.ok(productionHtml.includes("cache:'reload'"));
  assert.ok(productionHtml.includes("grade-optimizer-hard-refresh-sw.js?v=1"));
  assert.ok(productionHtml.includes("window.__GRADE_OPTIMIZER_REFRESH_SW_READY"));
  assert.ok(productionHtml.includes("navigator.serviceWorker.ready"));
  assert.ok(hardRefreshWorker.includes("if(request.mode==='navigate')return fetch(request);"));
  assert.ok(hardRefreshWorker.includes("new Request(request,{cache:'reload'})"));
  assert.ok(hardRefreshWorker.includes("await self.clients.get(event.clientId)"));
  assert.ok(productionHtml.includes("cache:'reload'"));
  assert.ok(productionHtml.includes("XMLHttpRequest.prototype.open"));
  assert.ok(productionHtml.includes("import(appUrl.href)"));
  assert.ok(productionHtml.includes("cleanUrl.searchParams.delete('__go_force_refresh')"));
  assert.ok(productionHtml.includes("window.location.replace(nextUrl.href)"));
  assert.match(productionHtml,/app\.webgpu\.v\d+\.js\?v=\d+/);
});

test('runtime WebGPU device loss is reported and never switches to WebGL',()=>{
  assert.ok(app.includes('const originalOnDeviceLost=renderer.onDeviceLost.bind(renderer)'));
  assert.ok(app.includes("webgpuPreviewStatus.textContent='WEBGPU DEVICE LOST'"));
  assert.ok(app.includes('GPU device lost:'));
  assert.doesNotMatch(app,/GRADE_OPTIMIZER_FALLBACK_TO_WEBGL|fallbackToWebGL/);
});

test('WebGPU skiing renders procedural corduroy and dynamic UV-free ski grooves',()=>{
  assert.ok(app.includes("from './ski-snow-trails.v5.js?v=1'"));
  assert.ok(app.includes('new SkiSnowTrailSystem(scene'));
  assert.ok(app.includes('skierSnowTrails.update(skierController'));
  assert.ok(app.includes('skierSnowTrails.setVisible'));
  assert.ok(app.includes("from './stage-one-snow-materials.v1.js?v=3'"));
  assert.ok(app.includes("bump.name='GO_Stage1_Slopes_Corduroy_Bump'"));
  assert.ok(app.includes('map:textures.slopesMap'));
  assert.ok(app.includes('bumpMap:textures.bump'));
  assert.ok(app.includes('slopesMap.repeat.set(24,24)'));
  assert.ok(app.includes('applySnowCorduroyToStageOneAsset(root)'));
  assert.ok(app.includes('bump.repeat.set(24,24)'));
  assert.ok(app.includes("gradeOptimizerTerrainTexture:'low-frequency-snow-albedo-only'"));
  const terrainMaterialFactory=app.slice(
    app.indexOf('function setTerrainSnowMaterial'),
    app.indexOf('function applySnowCorduroyToStageOneAsset')
  );
  assert.ok(terrainMaterialFactory.length>0);
  assert.ok(!terrainMaterialFactory.includes('bumpMap'), 'Original Terrain must remain free of corduroy bump');
  const snowMaterialHelper=readFileSync(new URL('../stage-one-snow-materials.v1.js',import.meta.url),'utf8');
  assert.ok(snowMaterialHelper.includes("gradeOptimizerSnowSurface: 'corduroy'"));
  assert.ok(snowMaterialHelper.includes("return semanticKind === 'slopes'"));
  assert.ok(snowMaterialHelper.includes("return String(material?.name || '').trim().toLowerCase() === 'slopes'"));
});

test('startup failures and stalled terrain requests cannot leave an endless loading cover',()=>{
  assert.ok(app.includes('withStartupTimeout(renderer.init(),30000'));
  assert.ok(app.indexOf('function withStartupTimeout')>=0&&app.indexOf('function withStartupTimeout')<app.indexOf('await withStartupTimeout(renderer.init()'));
  assert.ok(app.includes("!window.__GRADE_OPTIMIZER_STARTUP_FAILED"));
  assert.ok(app.includes('loadCanonicalTerrainFbx(isCurrentLoad,event=>'));
  assert.ok(app.includes('withStartupTimeout(\n        loadGLTF('));
  assert.ok(app.includes("withStartupTimeout(loadSlopeList(),20000,'Список склонов не загрузился')"));
  assert.ok(app.includes('window.__GRADE_OPTIMIZER_SHOW_STARTUP_ERROR?.'));
  assert.ok(productionHtml.includes('window.__GRADE_OPTIMIZER_SHOW_STARTUP_ERROR=showError'));
  assert.ok(productionHtml.includes('Не удалось запустить 3D-сцену'));
  assert.ok(productionHtml.includes('Не удалось загрузить модуль приложения:'));
  assert.ok(productionHtml.includes('Перезагрузить Grade Optimizer'));
});


test('WebGPU runtime badge is hidden outside Scene Editor and shown inside settings',()=>{
  const style=productionHtml.split('<style id="webgpu-preview-style">')[1]?.split('</style>')[0]||'';
  assert.ok(style.includes('#webgpuPreviewStatus{display:none;'));
  assert.ok(style.includes('body:has(#app.editor-open) #webgpuPreviewStatus{display:block}'));
  assert.ok(style.includes('#webgpuPreviewError{display:none;'),
    'the independent startup error overlay must keep its own visibility rules');
});


test('V toggles skier and drone directly without opening the piste picker',()=>{
  assert.ok(app.includes("async toggle(){\n    return await this.set(state.mode==='skier'?'drone':'skier');"));
  assert.ok(!app.includes("return openSkierRouteAssistPicker()?'pending':state.mode;"));
});

test('clicking the skier toolbar button opens the piste picker, including from active skier mode',()=>{
  const bridgeStart=productionHtml.indexOf('<script id="grade-optimizer-mode-bridge">');
  const bridgeEnd=productionHtml.indexOf('</script>',bridgeStart);
  const bridge=productionHtml.slice(bridgeStart,bridgeEnd);
  assert.ok(bridge.includes('api.openSkierRouteAssistPicker()'));
  assert.ok(!bridge.includes("api?.get?.()==='skier'"),
    'the skier toolbar button must not interpret a second click as a switch to drone');
  assert.ok(app.includes('function openSkierRouteAssistPicker(){'));
  assert.ok(app.includes("const activeSkier=state.mode==='skier'&&skierController.active"));
  assert.ok(app.includes('if(activeSkier&&skierController.setMouseSteeringPaused)'));
  assert.ok(app.includes("if(!alreadyActive){"));
  assert.ok(app.includes("await setSceneMode('skier',{skierSpawnHint:selectedSpawnHint})"));
});

test('mouse route assist uses the nearest piste across the complete resort and a 20m maximum distance',()=>{
  assert.ok(skierController.includes("from './skier-route-assist.v2.js?v=3'"));
  assert.ok(skierController.includes('computePisteNetworkSteering'));
  assert.ok(skierController.includes('constrainToNearestPiste'));
  assert.ok(skierController.includes('this.getNearestPiste(this.position,100)'));
  assert.ok(app.includes('getNearestPiste:(position,maxDistance=100)=>findNearestPiste(position,maxDistance)'));
  assert.ok(app.includes('sampleSpacingMeters=2'));
  assert.ok(skierRouteAssistNetwork.includes('export function computePisteNetworkSteering'));
  assert.ok(skierRouteAssistNetwork.includes('export function constrainToNearestPiste'));
  assert.ok(app.includes('не дальше 20 м от ближайшей трассы'));
  assert.ok(!app.includes('коридор ±20 м от центра трассы'));
});


test('dense slope-analysis polylines are resampled in world space with endpoints preserved',()=>{
  assert.equal(SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS,0.5);
  const dense=[];
  for(let index=0;index<=500;index++){
    const x=index*0.02;
    dense.push(x,Math.sin(x*0.4)*0.4,Math.cos(x*0.3)*0.2);
  }

  const sampled=resampleSlopeAnalysisLinePositions(dense);
  assert.ok(sampled.length/3<dense.length/3/15,'dense centerline should lose at least 15x points');
  assert.deepEqual(sampled.slice(0,3),dense.slice(0,3));
  assert.deepEqual(sampled.slice(-3),dense.slice(-3));

  let maxSegmentLength=0;
  for(let index=3;index<sampled.length;index+=3){
    maxSegmentLength=Math.max(maxSegmentLength,Math.hypot(
      sampled[index]-sampled[index-3],
      sampled[index+1]-sampled[index-2],
      sampled[index+2]-sampled[index-1]
    ));
  }
  assert.ok(maxSegmentLength<=SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS+1e-5);
});

test('slope-analysis line resampler tolerates duplicate and short input points',()=>{
  assert.deepEqual(resampleSlopeAnalysisLinePositions([0,1,2]),[0,1,2]);
  assert.deepEqual(
    resampleSlopeAnalysisLinePositions([0,0,0,0,0,0,1,0,0,2,0,0],1),
    [0,0,0,1,0,0,2,0,0]
  );
});
