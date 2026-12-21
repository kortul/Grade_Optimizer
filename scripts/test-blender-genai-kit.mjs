import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const readText = path => readFileSync(resolve(root, path), 'utf8');
const readJson = path => JSON.parse(readText(path));
const builderPath = 'blender/genai/build_genai_scene.py';
const builder = readText(builderPath);
const guide = readText('blender/genai/README_RU.md');
const prompt = readText('blender/genai/PROMPT_TEMPLATE_RU.md');
const windowsBuilderPath = 'blender/genai/BUILD_GENAI_SCENE.bat';
const windowsBuilder = readText(windowsBuilderPath);
const terrain = readJson('assets/real-terrain.json');
const scene = readJson('clients/alpine-resort/scene.json');
const lifts = readJson('clients/alpine-resort/data/ski-lifts.json');

assert.equal(terrain.assetId, 'real-terrain');
assert.equal(terrain.mayaExport.linearUnit, 'cm');
assert.equal(terrain.mayaExport.metersPerUnit, 0.01);
assert.ok(existsSync(resolve(root, windowsBuilderPath)) &&
  windowsBuilder.includes('build_genai_scene.py') &&
  guide.includes('BUILD_GENAI_SCENE.bat'),
  'A one-click Windows build entrypoint and documentation must be present.');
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

assert.ok(builder.includes('scene.unit_settings.scale_length = 0.01'),
  'FBX import must preserve raw Maya centimetre coordinates before explicit Grade Optimizer scaling.');
assert.ok(builder.includes('(vertex.co.x - offset[0]) * scale') &&
  builder.includes('(vertex.co.y - offset[1]) * scale') &&
  builder.includes('(vertex.co.z - offset[2]) * scale'),
  'CAD Bridge restoration must match Grade Optimizer vertex restoration.');
assert.ok(builder.includes('root.scale = (metres, metres, metres)'),
  'Canonical terrain must convert declared Maya units to metres.');
assert.ok(builder.includes('apply_manifest_transform(root, item.get("transform") or {})'),
  'Client assets must apply their saved scene.json transforms.');
assert.ok(builder.includes('bpy.ops.import_scene.fbx') &&
  builder.includes('use_image_search=False') &&
  builder.includes('material.use_nodes = False'),
  'The GenAI staging kit must import source geometry without recreating texture/PBR look development.');
assert.ok(builder.includes('configure_clay_reference_render(scene)'),
  'The saved .blend must open ready for clay F12 rendering even without the optional batch-render flag.');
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

assert.ok(guide.includes('Maya remains the only modelling source of truth.'));
assert.ok(guide.toLowerCase().includes('neutral clay materials only'));
assert.ok(guide.toLowerCase().includes('fabricate chairlifts, towers or terminal buildings'));
assert.ok(prompt.includes('обязательный референс камеры, композиции и пространственной геометрии'));
assert.ok(prompt.includes('Не перемещай существующие склоны'));

console.log('✓ Blender GenAI kit source, transforms, cameras, lift guides and clay-only contract passed.');
