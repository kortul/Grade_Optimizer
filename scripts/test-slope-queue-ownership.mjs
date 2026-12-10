import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const exporter = read('maya/grade_optimizer_exporter.py');
const app = read('app.webgpu.v6.js');
const html = read('index.html');
const readme = read('maya/README.md');

test('Maya Exporter supports two exclusive queues plus shared slope curves', () => {
  assert.match(exporter, /VERSION = "0\.12\.6"/);
  assert.ok(exporter.includes('def _slope_curve_dag_path_key(value):'));
  assert.ok(exporter.includes('records_by_uuid = {}'));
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

test('same-named Queue 1 and Queue 2 curves receive collision-safe IDs without changing display names', () => {
  assert.ok(exporter.includes('def _slope_curve_export_id(curve_name, queue, existing_records, cached_record=None):'));
  assert.ok(exporter.includes('cached_id = str((cached_record or {}).get("id") or "").strip()'));
  assert.ok(exporter.includes('candidate = base_id + "_" + suffix'));
  assert.ok(exporter.includes('curve.rsplit("|", 1)[-1], group_metadata["queue"]'));
  assert.ok(exporter.includes('"name": curve.rsplit("|", 1)[-1]'));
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
