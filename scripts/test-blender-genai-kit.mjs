import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const readText = path => readFileSync(resolve(root, path), 'utf8');
const readJson = path => JSON.parse(readText(path));
const builderPath = 'blender/genai/build_genai_scene.py';
const builder = readText(builderPath);
const sourcePrep = readText('scripts/build-genai-source-glbs.mjs');
const guide = readText('blender/genai/README_RU.md');
const prompt = readText('blender/genai/PROMPT_TEMPLATE_RU.md');
const inspector = readText('blender/genai/inspect_ai_scene.py');
const spatialApi = readText('blender/genai/ai_scene_api.py');
const agentGuide = readText('blender/genai/AI_AGENT_GUIDE_RU.md');
const workflow = readText('.github/workflows/blender-genai-scene.yml');
const terrain = readJson('assets/real-terrain.json');
const scene = readJson('clients/alpine-resort/scene.json');
const lifts = readJson('clients/alpine-resort/data/ski-lifts.json');

assert.equal(terrain.assetId, 'real-terrain');
assert.equal(terrain.mayaExport.linearUnit, 'cm');
assert.equal(terrain.mayaExport.metersPerUnit, 0.01);
assert.ok(existsSync(resolve(root, 'blender/genai/inspect_ai_scene.py')) &&
  existsSync(resolve(root, 'blender/genai/ai_scene_api.py')) &&
  existsSync(resolve(root, 'blender/genai/AI_AGENT_GUIDE_RU.md')),
  'AI spatial inspection CLI, API and Astra guide must exist.');
assert.ok(existsSync(resolve(root, terrain.file)), 'Canonical Maya terrain FBX must exist.');

const stage1 = scene.assets.find(asset => asset.id === 'slopes_stage1');
const stage2 = scene.assets.find(asset => asset.id === 'stage_2');
assert.ok(stage1 && stage2, 'The published client manifest must retain Stage 1 and Stage 2 Maya assets.');
assert.equal(stage1.phase, 'stage_1');
assert.equal(stage2.phase, 'stage_2');
assert.equal(stage1.mayaExport.cadBridge.inverseApplied, true);
assert.equal(stage2.mayaExport.cadBridge.inverseApplied, true);
for (const asset of [stage1, stage2]) {
  assert.ok(existsSync(resolve(root, 'clients/alpine-resort', asset.file)), asset.file + ' must exist.');
  assert.deepEqual(asset.transform.scale, [0.01, 0.01, 0.01]);
  assert.ok(Array.isArray(asset.mayaExport.cadBridge.workingGroups?.[0]?.originalOffset));
  assert.equal(asset.mayaExport.cadBridge.workingGroups[0].originalScale, 1000);
}
assert.ok(existsSync(resolve(root, 'clients/alpine-resort/models/skicenter.fbx')));

assert.ok(sourcePrep.includes('new FBXLoader()') &&
  sourcePrep.includes('new GLTFExporter()') &&
  sourcePrep.includes('transformCadBridgeGeometry') &&
  sourcePrep.includes('class NodeFileReader') &&
  sourcePrep.includes('globalThis.FileReader = NodeFileReader'),
  'Maya FBX must be converted through the production Three.js loader and exporter.');
assert.ok(sourcePrep.includes('function normalizeGlbAccessorBounds') &&
  sourcePrep.includes('values.every(value => typeof value === "number" && Number.isFinite(value))') &&
  sourcePrep.includes('GLB invalid accessor bounds removed (geometry unchanged)') &&
  sourcePrep.includes('normalizeGlbAccessorBounds(binary, assetId)'),
  'Optional malformed glTF accessor bounds must be removed before Blender import without touching geometry buffers.');
assert.ok(sourcePrep.includes('function sanitizeNonFiniteUvAttributes(root, assetLabel)') &&
  sourcePrep.includes('for (const name of ["uv", "uv1"])') &&
  sourcePrep.includes('sanitizeNonFiniteUvAttributes(root, assetId)'),
  'Only malformed optional UV channels may be neutralized for untextured GenAI clay staging.');
assert.ok(sourcePrep.includes('function assertFiniteGeometry(root, assetLabel)') &&
  sourcePrep.includes('dropped corrupt non-spatial optional attributes') &&
  sourcePrep.includes('invalid source positions / indices') &&
  sourcePrep.includes('geometry.deleteAttribute(name)') &&
  sourcePrep.includes('assertFiniteGeometry(root, assetId)'),
  'Three.js source preprocessing must reject non-finite Maya geometry values before GLB export.');
assert.ok(sourcePrep.includes('(x - offset[0]) * scale') &&
  sourcePrep.includes('(y - offset[1]) * scale') &&
  sourcePrep.includes('(z - offset[2]) * scale') &&
  sourcePrep.includes('root.scale.multiplyScalar(metres)') &&
  sourcePrep.includes('applyManifestTransform(root, item.transform || {})'),
  'Three.js source preprocessing must match the browser CAD Bridge and manifest transform sequence.');
assert.ok(builder.includes('import_glb_asset') &&
  builder.includes('bpy.ops.import_scene.gltf') &&
  builder.includes('source_models') &&
  builder.includes('real_terrain.glb'),
  'Blender must consume prepared world-space GLB assets instead of independently reinterpreting FBX transforms.');
assert.ok(builder.includes('root["go_asset_id"] = "real_terrain"') &&
  builder.includes('root["go_category"] = "terrain"'),
  'Canonical terrain must be a named AI asset in the Blender inventory.');
assert.ok(builder.includes('configure_clay_reference_render(scene)'),
  'The saved .blend must retain the clay reference display setup.');
assert.ok(builder.includes('write_scene_inventory(inventory_path, scene)') &&
  builder.includes('OUTPUT_DIR = SCRIPT_PATH.parent / "scene"'),
  'The build must save a tracked scene and machine-readable inventory beside it.');
assert.ok(builder.includes('root.hide_viewport = not asset_visible') &&
  builder.includes('root.hide_render = not asset_visible') &&
  builder.includes('stage_mode == "both"'),
  'Both Stage 1 and Stage 2 must be visible in the default AI spatial scene using Blender visibility properties.');
assert.ok(builder.includes('new_collection("99_AI_CONCEPT_WORKSPACE")') &&
  builder.includes('scene["source_geometry_read_only"] = True'),
  'AI concept objects must have their own workspace collection while Maya source geometry stays read-only.');
assert.ok(builder.includes('scene["source_git_sha"] = os.environ.get("GO_SOURCE_GIT_SHA", os.environ.get("GITHUB_SHA", ""))'),
  'Generated scene freshness must be tied to the source Git revision.');
assert.ok(builder.includes('scene.render.engine = "BLENDER_WORKBENCH"'),
  'Optional reference renders must be clay-only Workbench renders.');
assert.ok(builder.includes('pointsMeters') && builder.includes('y_up_to_blender(point)'),
  'Lift paths must be sourced from exported world-space cable points.');
assert.ok(builder.includes('templateOnly') && builder.includes('continue\n'),
  'Unplaced Maya template assets must not be scattered into the staging scene.');
assert.ok(builder.includes('visual_settings.get("cameraFov", 56.0)') &&
  builder.includes('bpy.context.view_layer.update()'),
  'Overview camera FOV must follow project visual settings and geometry bounds must be evaluated before camera framing.');
assert.ok(builder.includes('data.sensor_fit = "VERTICAL"') &&
  builder.includes('data.lens = data.sensor_height / (2.0 * math.tan(math.radians(fov_degrees) * 0.5))'),
  'Blender cameras must preserve the viewer camera vertical field of view.');
assert.ok(builder.includes('overviewCameras') &&
  builder.includes('for key in (\"A1\", \"A3\")') &&
  builder.includes('\"CAM_AI_OVERVIEW_\" + key') &&
  builder.includes('CAM_AI_STAGE_FOCUS') &&
  builder.includes('CAM_AI_FULL_TERRAIN'),
  'Saved overview cameras and generated staging cameras must be included.');

assert.ok(Array.isArray(lifts.routes) && lifts.routes.length === 4,
  'The current Alpine Resort project must retain its four exported lift cable routes.');
for (const route of lifts.routes) {
  assert.ok(Array.isArray(route.cable?.pointsMeters) && route.cable.pointsMeters.length > 1,
    'Lift route ' + route.id + ' must have an exported cable polyline.');
}

assert.ok(guide.includes('Maya остаётся единственным источником истины.'));
assert.ok(guide.includes('AI-агенту, а не пользователю'));
assert.ok(guide.includes('машиночитаемые габариты'));
assert.ok(agentGuide.includes('Не проси пользователя открывать Blender'));
assert.ok(agentGuide.includes('99_AI_CONCEPT_WORKSPACE'));
assert.ok(agentGuide.includes('world-space bounds'));
assert.ok(spatialApi.includes('"size_m"') && spatialApi.includes('"center_m"'));
assert.ok(spatialApi.includes('sample_surface_at_xy') && spatialApi.includes('"height_m"'));
assert.ok(spatialApi.includes('go_category') && spatialApi.includes('is_effectively_visible'));
assert.ok(inspector.includes('--sample-xy') && inspector.includes('--sample-go-xz') && inspector.includes('sample_surface_at_go_xz') && inspector.includes('--inventory'));
assert.ok(prompt.includes('реальные world-space размеры'));
assert.ok(prompt.includes('Не перемещай существующие горы'));
assert.ok(workflow.includes('source_export_inventory.json') &&
  workflow.includes('source_to_blender') &&
  workflow.includes('matrix_error < 0.10') &&
  workflow.includes('terrain_bounds = assets["real_terrain"]["bounds"]') &&
  workflow.includes('slope_bounds["min_m"][axis]'),
  'Blender inventory must match Three.js world-space bounds after coordinate conversion and remain aligned with the real terrain.');
assert.ok(workflow.includes('npm install --no-save') &&
  workflow.includes('three@0.187.0') &&
  workflow.includes('node --check scripts/build-genai-source-glbs.mjs') &&
  workflow.includes('node scripts/build-genai-source-glbs.mjs') &&
  workflow.includes("'scripts/build-genai-source-glbs.mjs'"),
  'GitHub Actions must preprocess Maya FBX with the production Three.js r187 pipeline before Blender.');
assert.ok(workflow.includes('apt-get install -y --no-install-recommends blender python3-numpy') &&
  workflow.includes('/usr/lib/python3/dist-packages') &&
  workflow.includes('import bpy, sys, numpy') &&
  workflow.includes('--python-exit-code 1') &&
  workflow.includes('GradeOptimizer_AI_Scene.blend') &&
  workflow.includes('scene_inventory.json') &&
  workflow.includes('git push') &&
  workflow.includes('actions/upload-artifact@v4'),
  'GitHub Actions must build, validate, upload and commit the actual Blender scene and inventory.');

console.log('✓ Blender GenAI kit source, transforms, cameras, lift guides and clay-only contract passed.');
