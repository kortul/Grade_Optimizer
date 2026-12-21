import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const exporter = read('maya/grade_optimizer_exporter.py');
const runtime = read('ski-lifts.webgpu.v13.js');
const html = read('index.html');
const activeModuleMatch = html.match(/data-module-url=["']\.\/([^?"']+\.js)\?v=\d+["']/i);
assert.ok(activeModuleMatch, 'production HTML must declare a versioned active WebGPU module');
const app = read(activeModuleMatch[1]);
const scene = JSON.parse(read('clients/alpine-resort/scene.json'));
const liftManifest = JSON.parse(read('clients/alpine-resort/data/ski-lifts.json'));

test('Maya Lift Station Builder diagnostics feed the same chair template used by the WebGPU runtime', () => {
  assert.ok(exporter.includes('LIFT_TEMPLATE_ASSETS = ('));
  assert.ok(exporter.includes('("chair", "lift_chair", "Lift Chair Template")'));
  assert.ok(exporter.includes('root_node_name = str(source.get("path") or "").rsplit("|", 1)[-1].strip()'));
  assert.ok(exporter.includes('"rootNodeName": root_node_name'));
  assert.ok(exporter.includes('"assetUnitScaleToMeters": float((report.get("scene") or {}).get("unitScaleToMeters") or 0.01)'));
  assert.ok(exporter.includes('anchors = dict(source.get("anchors") or {})'));
  assert.ok(exporter.includes('for anchor_name in ("attach", "front")'),
    'the exporter must reject missing chair attachment/orientation anchors');
  assert.ok(exporter.includes('LIFT_CHAIR_LOW_POLY_TRIANGLE_BUDGET = 2800'));

  const chair = liftManifest.templates?.chair;
  assert.equal(chair?.assetId, 'lift_chair');
  assert.ok(chair?.rootNodeName);
  for (const name of ['attach', 'front']) {
    const point = chair?.anchors?.[name]?.localPositionMeters;
    assert.ok(Array.isArray(point) && point.length === 3 && point.every(Number.isFinite),
      'the current chair template must have a valid ' + name + ' anchor');
  }
  assert.ok(scene.assets.some(item =>
    item.id === 'lift_chair' && item.file === 'models/lift_chair.fbx' && item.templateOnly === true
  ), 'the client scene must load the replaceable lift_chair FBX as a template-only asset');
});

test('Maya Exporter replaces the three lift FBX templates and manifests transactionally, then exposes the files to Git', () => {
  const exportStart = exporter.indexOf('def export_ski_lifts(');
  const exportEnd = exporter.indexOf('def refresh_lift_diagnostics_status(', exportStart);
  assert.ok(exportStart >= 0 && exportEnd > exportStart);
  const fn = exporter.slice(exportStart, exportEnd);

  assert.ok(fn.includes('for key, asset_id, label in LIFT_TEMPLATE_ASSETS:'));
  assert.ok(fn.includes('temporary_model = os.path.join(model_dir, asset_id + ".exporting.fbx")'));
  assert.ok(fn.includes('final_model = os.path.join(model_dir, asset_id + ".fbx")'));
  assert.ok(fn.includes('_export_lift_template_fbx(node, temporary_model)'));
  assert.ok(fn.includes('transaction_files = [(record["temporary"], record["final"]) for record in export_records]'));
  assert.ok(fn.includes('transaction_files.append((temporary_manifest, scene_path))'));
  assert.ok(fn.includes('os.replace(temporary, final_path)'));
  assert.ok(fn.includes('changed_paths = [record["final"] for record in export_records]'));
  assert.ok(fn.includes('_git_changes_for_paths(repo, changed_paths)'));
  assert.ok(fn.includes('high-poly fallback отключён'));
  assert.ok(fn.includes('LIFT_CHAIR_LOW_POLY_TRIANGLE_BUDGET'));
});

test('the active WebGPU runtime consumes the latest exported chair and never keeps or restores high-poly geometry', () => {
  assert.ok(runtime.includes("const chairRoot = this.assetRoots.get(templates.chair?.assetId || 'lift_chair')"));
  assert.ok(runtime.includes('CHAIR_LOW_POLY_TRIANGLE_BUDGET = 2800'));
  assert.ok(runtime.includes('_activateLowPolyChairBatches(chairRoot, templates.chair)'));
  assert.ok(runtime.includes('_removeChairTemplateSourceMeshes(chairRoot, template)'));
  assert.ok(runtime.includes('_disableChairBatches(chairRoot, templates.chair)'));
  assert.ok(runtime.includes("chairLowPolyMode = 'low-poly-only'"));
  assert.ok(runtime.includes("chairHighPolyFallbackUsed = false"));
  assert.ok(!runtime.includes('legacyMesh'));
  assert.ok(!runtime.includes('_restoreLegacyChairMeshes'));
  assert.ok(runtime.includes("from './ski-lift-lod.v2.js'"));
});

test('production pages load the runtime version that enforces the Maya chair template budget', () => {
  assert.ok(app.includes("from './ski-lifts.webgpu.v13.js?v=1'"));
  assert.match(html, /data-module-url="\.\/app\.webgpu\.v\d+\.js\?v=\d+"/);
  assert.match(html, /new URL\('\.\/app\.webgpu\.v\d+\.js\?v=\d+'/);
});

console.log('Maya Lift Builder → Maya Exporter / Git → low-poly-only WebGPU chair pipeline passed.');
