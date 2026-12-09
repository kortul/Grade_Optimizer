import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.webgpu.v6.js', import.meta.url), 'utf8');
const scene = JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json', import.meta.url), 'utf8'));

test('Queue 2 geometry hidden in Queue 1 does not abort shared scene loading', () => {
  const queue2 = scene.assets.find(asset => asset.id === 'stage_2');
  assert.ok(queue2, 'published Queue 2 FBX asset must exist');
  assert.equal(queue2.phase, 'stage_2');
  assert.equal(queue2.visible, true);
  assert.notEqual(queue2.templateOnly, true);

  // Queue 1 is the startup layer. The Stage 2 root must be hidden by the phase gate,
  // but that root-level state must not be mistaken for hidden Maya mesh geometry.
  const startupLayer = 'queue1';
  const inQueue1 = queue2.phase === 'always' || queue2.phase === 'stage_1';
  assert.equal(inQueue1, false, 'Stage 2 must remain hidden in Queue 1');

  assert.match(
    app,
    /root\.visible=meta\.visible&&!meta\.templateOnly&&state\.sceneLayer!=='original'&&\s*isImportedAssetInScenePhase\(meta,state\.sceneLayer\);/,
    'asset visibility must still follow its queue phase'
  );
  assert.match(
    app,
    /let node=object,visible=true;[\s\S]*?while\(node&&node!==root\)\{\s*if\(node\.visible===false\)visible=false;\s*node=node\.parent;\s*\}/,
    'FBX geometry validation must inspect descendant visibility but ignore the phase-controlled root'
  );
  assert.match(
    app,
    /if\(!visibleMeshCount&&!meta\.templateOnly\)\s*\{\s*throw new Error\('FBX '\+item\.name/,
    'genuinely hidden non-template FBX geometry must still fail validation'
  );
  assert.match(
    app,
    /skiLiftSystem\.load\(state\.skiLiftsData,\{assets:state\.importedAssets,terrain:liftGroundTerrain\}\)/,
    'the shared ski-lift runtime must still load after asset validation'
  );
  assert.match(
    app,
    /if\(state\.baseTerrain\)buildTestForest\(\);/,
    'the forest must still rebuild after the imported project assets load'
  );
});
