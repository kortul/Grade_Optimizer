import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { findQueueOneSlopeOptimizationCenterline, findSlopeOptimizationCenterlineForQueue, getSkierRouteCurveQueue, isSkierRouteCurveAllowedForQueue } from '../skier-route-queue.v3.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const exporter = read('maya/grade_optimizer_exporter.py');
const html = read('index.html');
const activeAppMatch = html.match(/data-module-url=["']\.\/([^?"']+\.js)\?v=\d+["']/i);
assert.ok(activeAppMatch, 'index.html must declare the active WebGPU app module');
const app = read(activeAppMatch[1]);
const readme = read('maya/README.md');

test('Maya Exporter supports two exclusive queues plus shared slope curves', () => {
  assert.match(exporter, /VERSION = "0\.13\.\d+"/);
  assert.ok(exporter.includes('def _slope_curve_dag_path_key(value):'));
  assert.ok(exporter.includes('output_uuids = {}'));
  assert.ok(exporter.includes('projector_uuids = {}'));
  assert.ok(exporter.includes('def _normalize_slope_queue(value, fallback="queue1"):'));
  assert.ok(exporter.includes('"shared", "common", "both", "bothqueues", "allqueues"'));
  assert.ok(exporter.includes('"обеочередиобщая"'));
  assert.ok(exporter.includes('r"[^a-zа-яё0-9]+"'), 'queue normalization must strip punctuation from localized labels such as «Обе очереди (общая)»');
  assert.ok(exporter.includes('normalized_leaf in ("queue1", "очередь1")'));
  assert.ok(exporter.includes('normalized_leaf in ("queue2", "очередь2")'));
  assert.ok(exporter.includes('queue_groups = {"queue1": {}, "queue2": {}, "shared": {}}'));
  assert.ok(exporter.includes('allowMultiSelection=True'));
  assert.ok(exporter.includes('label="Обе очереди (общая)"'));
  assert.ok(exporter.includes('def _selected_slope_curve_records():'));
  assert.ok(exporter.includes('def assign_selected_slope_curve_queue(*_):'));
  assert.ok(exporter.includes('if source_uuid:'));
  assert.ok(exporter.includes('target["queue"] = queue'));
});

test('S2_ marks a distinct Queue 2 curve while its displayed name remains unprefixed', () => {
  assert.ok(exporter.includes('SLOPE_QUEUE2_NAME_PREFIX = "S2_"'));
  assert.ok(exporter.includes('def _slope_curve_has_queue2_prefix(value):'));
  assert.ok(exporter.includes('def _slope_curve_display_name(value):'));
  assert.ok(exporter.includes('def _slope_curve_is_queue2_variant(curve, provenance=None):'));
  assert.ok(exporter.includes('identity_name = SLOPE_QUEUE2_NAME_PREFIX + curve_name'));
  assert.ok(exporter.includes('curve_identity_name = SLOPE_QUEUE2_NAME_PREFIX + curve_name'));
  assert.ok(exporter.includes('if explicit_queue2:\n                found = ['));
  assert.ok(exporter.includes('queue = "queue2" if explicit_queue2 else _normalize_slope_queue('));
  assert.ok(exporter.includes('Запись Queue 1 не изменена.'));
  assert.ok(exporter.includes('and not explicit_queue2'));
  assert.ok(exporter.includes('"name": curve_name,'));
  assert.ok(exporter.includes('candidate = base_id + "_" + suffix'));
  assert.ok(app.includes('function slopeCurveDisplayName(curve){'));
  assert.ok(app.includes('name:slopeCurveDisplayName(curve),'));
  assert.ok(app.includes('.map(curve=>({...curve,name:slopeCurveDisplayName(curve)}))'));
  assert.match(html,/app\.webgpu\.v\d+\.js\?v=\d+/);
});

test('Queue 1 and Queue 2 show only their own curves plus shared curves', () => {
  assert.ok(app.includes("const queue1Active=state.sceneLayer==='queue1'&&queue1Visible;"));
  assert.ok(app.includes("const queue2Active=state.sceneLayer==='queue2'&&queue2Visible;"));
  assert.ok(app.includes("const sharedActive=queueView&&"));
  assert.ok(app.includes("const sharedGroups=createQueueLayerGroups('shared');"));
  assert.ok(app.includes("root.add(queue1Groups.group,queue2Groups.group,sharedGroups.group);"));
  assert.ok(app.includes("['queue1','queue2','shared'].includes(rawQueue)?rawQueue:'queue1'"));
  assert.match(
    app,
    /if\(state\.sceneLayer==='queue1'&&state\.slopeAnalysisQueues\.queue1!==false\)\{\s*activeQueues\.add\('queue1'\);\s*activeQueues\.add\('shared'\);\s*\}else if\(state\.sceneLayer==='queue2'&&state\.slopeAnalysisQueues\.queue2===true\)\{\s*activeQueues\.add\('queue2'\);\s*activeQueues\.add\('shared'\);/
  );
  assert.ok(app.includes("SlopeAnalysis_Shared"));
  assert.ok(app.includes("if(!activeQueues.has(record.queue||'queue1')||distanceSquared>keepDistanceSquared||"), 'inactive Queue 1 angle DOM markers must be removed immediately when Queue 2 is selected');
});


test('Skier mode Queue 1 spawn candidates exclude every Queue 2 duplicate and retain shared slopes',()=>{
  const queue1={name:'A1',queue:'queue1',points:[[0,100,0],[0,90,-20]]};
  const queue2ByMetadata={name:'A1',queue:'queue2',points:[[10,100,0],[10,90,-20]]};
  const queue2ByPrefix={id:'S2_B1',name:'B1',points:[[20,100,0],[20,90,-20]]};
  const queue2BySourcePath={name:'H2',sourcePath:'|Projected_Slope_Curves_GRP|Queue_2|S2_H2'};
  const shared={name:'G1',queue:'shared',points:[[30,100,0],[30,90,-20]]};
  const curves=[queue1,queue2ByMetadata,queue2ByPrefix,queue2BySourcePath,shared];

  assert.equal(getSkierRouteCurveQueue(queue1),'queue1');
  assert.equal(getSkierRouteCurveQueue(queue2ByMetadata),'queue2');
  assert.equal(getSkierRouteCurveQueue(queue2ByPrefix),'queue2');
  assert.equal(getSkierRouteCurveQueue(queue2BySourcePath),'queue2');
  assert.equal(getSkierRouteCurveQueue(shared),'shared');

  const queue1Candidates=curves.filter(curve=>isSkierRouteCurveAllowedForQueue(curve,'queue1'));
  assert.deepEqual(queue1Candidates,[queue1,shared],
    'only Queue 1 and explicitly shared curves may supply skier spawn routes');
  assert.equal(isSkierRouteCurveAllowedForQueue(queue2ByMetadata,'queue1'),false);
  assert.equal(isSkierRouteCurveAllowedForQueue(queue2ByPrefix,'queue1'),false);
  assert.equal(isSkierRouteCurveAllowedForQueue(shared,'queue1'),true);
});

test('production skier route picker, nearest-piste index and route start all enforce Queue 1 ownership',()=>{
  assert.ok(app.includes("if(!isSkierRouteCurveAllowedForQueue(curve,'queue1'))continue;"),
    'Queue 2 must be removed before its centerlines enter nearest-piste guidance');
  assert.ok(app.includes("if(!isSkierRouteCurveAllowedForQueue(option?.curve,'queue1'))"),
    'stale or externally supplied Queue 2 route options must be rejected at spawn time');
  assert.match(app,/for\(const curve of curves\)\{\s*if\(!isSkierRouteCurveAllowedForQueue\(curve,'queue1'\)\)continue;/,
    'route picker must only list Queue 1 and shared slopes');
});

test('Queue 2 visibility migrates from the old empty placeholder and UI explains exclusive replacement', () => {
  assert.ok(app.includes("SLOPE_ANALYSIS_LAYER_SETTINGS_KEY='go_slope_analysis_layer_settings_v3'"));
  assert.ok(app.includes("localStorage.getItem('go_slope_analysis_layer_settings_v2')"));
  assert.ok(app.includes('queues:{...(previousSettings.queues||{}),queue2:true}'));
  assert.ok(html.includes('Новые версии склонов + общие G/H/T/U, A3–A6 и B3'));
  assert.ok(html.includes('Трассы Queue 1 + общие G/H/T/U, A3–A6 и B3'));
  assert.ok(html.includes('Старые версии заменённых склонов Queue 1, их углы и названия здесь скрыты.'));
  assert.ok(readme.includes('все текущие G/H/T/U, а также A3, A4, A5, A6 и B3'));
  assert.ok(readme.includes('a1_queue2'));
});


test('optimizer resolves complete boundaries only for the selected queue, resolving duplicate display names',()=>{
  const queue1A1={id:'a1',name:'A1',queue:'queue1',points:[[0,100,0],[0,90,-20]]};
  const queue2A1={id:'a1_queue1',name:'A1',queue:'queue2',sourcePath:'|Queue_2|S2_A1',points:[[10,100,0],[10,90,-20]]};
  const queue1B2={id:'b2_queue1',name:'B2',queue:'queue1',points:[[20,100,0],[20,90,-20]]};
  const queue2B2={id:'b2',name:'B2',queue:'queue2',sourcePath:'|Queue_2|S2_B2',points:[[30,100,0],[30,90,-20]]};
  const sharedH1={id:'h1',name:'H1',queue:'shared',points:[[40,100,0],[40,90,-20]]};
  const curves=[queue1A1,queue2A1,queue1B2,queue2B2,sharedH1];

  assert.equal(findQueueOneSlopeOptimizationCenterline(
    {id:'a1',centerlineId:'a1',name:'A1'},curves
  ),queue1A1,'Queue 2 duplicate must not make A1 ambiguous');
  assert.equal(findQueueOneSlopeOptimizationCenterline(
    {id:'b2',centerlineId:'b2',name:'B2',boundaryGeneration:{stageOneSource:'models/slopes_stage1.fbx'}},curves
  ),queue1B2,'legacy B2 boundary ID must fall back to the unique Queue 1 display name');
  assert.equal(findQueueOneSlopeOptimizationCenterline(
    {id:'h1',centerlineId:'h1',name:'H1'},curves
  ),sharedH1,'shared pistes are available in the Queue 1 optimizer');
  assert.equal(findQueueOneSlopeOptimizationCenterline(
    {id:'s2_a1',centerlineId:'s2_a1',name:'A1',queue:'queue2'},curves
  ),null,'explicit Queue 2 boundary records must be excluded');

  const records=[
    {id:'a1',centerlineId:'a1',name:'A1'},
    {id:'b2',centerlineId:'b2',name:'B2',boundaryGeneration:{stageOneSource:'models/slopes_stage1.fbx'}},
    {id:'h1',centerlineId:'h1',name:'H1'},
    {id:'s2_a1',centerlineId:'s2_a1',name:'A1',queue:'queue2'}
  ];
  const listed=records
    .map(record=>({record,centerline:findQueueOneSlopeOptimizationCenterline(record,curves)}))
    .filter(entry=>entry.centerline);
  assert.deepEqual(listed.map(entry=>entry.record.name),['A1','B2','H1']);

  assert.ok(app.includes('findSlopeOptimizationCenterlineForQueue(item,sharedCurves,selectedQueue)'),
    'slope list must resolve boundaries against the selected queue');
  assert.ok(app.includes('findSlopeOptimizationCenterlineForQueue(record,sharedCurves,selectedQueue)'),
    'loading a selected slope must use the same queue-aware resolver');

  const queue2BoundaryA1={id:'a1_queue1',centerlineId:'a1_queue1',name:'A1',queue:'queue2'};
  assert.equal(findSlopeOptimizationCenterlineForQueue(queue2BoundaryA1,curves,'queue2'),queue2A1,
    'Queue 2 boundary must resolve to its own same-named centerline');
  assert.equal(findSlopeOptimizationCenterlineForQueue(
    {id:'a1',centerlineId:'a1',name:'A1'},curves,'queue2'
  ),null,'Queue 1 A1 boundaries must never be reused for Queue 2 A1');
  assert.equal(findSlopeOptimizationCenterlineForQueue(
    {id:'h1',centerlineId:'h1',name:'H1'},curves,'queue2'
  ),sharedH1,'shared pistes are available in the Queue 2 optimizer');
  assert.ok(app.includes("const selectedQueue=state.sceneLayer==='queue2'?'queue2':'queue1';") &&
            !app.includes('Queue 2 · ожидают границы Left / Right') &&
            !app.includes('pendingQueueTwoNames') &&
            !app.includes('slope-btn-unavailable'),
    'optimizer list must show only real selectable slopes, not raw centerline diagnostics or disabled placeholder buttons');
});
