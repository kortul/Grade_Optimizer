import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalysisSelection, loadedAssetSha256 } from '../analysis-selection.v1.js';

test('fingerprint uses actual loaded bytes and ignores presentation lifts', async () => {
  const model = { sourcePath: 'same.glb', sourceBuffer: new TextEncoder().encode('abc').buffer };
  const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  for (const y of [0, 0.05, 0.10]) {
    model.position = { y };
    assert.equal(await loadedAssetSha256(model.sourceBuffer), expected);
  }
  new Uint8Array(model.sourceBuffer)[0]++;
  assert.notEqual(await loadedAssetSha256(model.sourceBuffer), expected);
  for (const missing of [null, undefined, new ArrayBuffer(0)]) {
    await assert.rejects(loadedAssetSha256(missing));
  }
});

test('AA → AB → AA accepts only the latest result including after late errors', async () => {
  const task = createAnalysisSelection();
  const aa = { id: 'AA', sourceBuffer: new ArrayBuffer(2) };
  const ab = { id: 'AB', sourceBuffer: new ArrayBuffer(2) };
  let selected;
  const seen = [];
  function open(asset) {
    selected = asset;
    const deferred = Promise.withResolvers();
    const done = task.select({
      asset, currentAsset: () => selected,
      read(signal) { deferred.signal = signal; return deferred.promise; },
      display: value => seen.push(value), fail: error => seen.push(error)
    });
    return { ...deferred, done };
  }
  const first = open(aa), second = open(ab), third = open(aa);
  assert.ok(first.signal.aborted && second.signal.aborted);
  third.resolve(0);
  await third.done;
  second.reject(new Error('late'));
  first.resolve(99);
  await Promise.all([first.done, second.done]);
  assert.deepEqual(seen, [0]);
  const draft = open(aa);
  aa.sourceBuffer = new ArrayBuffer(3);
  draft.resolve(88);
  await draft.done;
  const closed = open(ab);
  task.clear();
  closed.resolve(77);
  await closed.done;
  assert.deepEqual(seen, [0]);
});

import { localMismatch } from '../analysis-selection.v1.js';

test('local dependencies are independent of survey control and of each other', async () => {
  const digest = await loadedAssetSha256(new Uint8Array([1, 2]).buffer);
  const expected = {
    publicationId:'p', stageId:'s', designId:'d', alternativeId:'AA', gradingId:'g',
    baselineId:'b', referenceRevision:'r', geometryRevision:'v', objectId:'m',
    calculationRevision:'c', scope:'fill', frameId:'f', assetId:'a',
    metersPerUnit:0.01, assetSha256:digest
  };
  assert.equal(localMismatch(expected, {...expected, horizontal:'unknown',
    vertical:'unknown', atlas:'unverified'}, digest), null);
  for (const key of Object.keys(expected)) {
    assert.ok(localMismatch(expected, {...expected, [key]:'changed'}, digest), key);
    const missing = {...expected};
    delete missing[key];
    assert.ok(localMismatch(missing, missing, digest), key);
  }
  for (const scale of [1, 0.0001, 0, '0.01', NaN, null]) {
    assert.equal(localMismatch(expected, {...expected, metersPerUnit:scale}, digest), 'scale');
  }
  assert.equal(localMismatch(expected, expected, '0'.repeat(64)), 'asset');
});
