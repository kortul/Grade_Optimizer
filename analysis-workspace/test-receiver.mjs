import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectFill} from './receiver.mjs';

const read = name => readFileSync(new URL('./fixtures167/'+name,import.meta.url));
const expected = JSON.parse(read('selection.json'));
const result = JSON.parse(read('result.json'));
const asset = {id:'mock-model', sourceBuffer:Uint8Array.from(read('model.txt')).buffer,
  draft:false, metersPerUnit:0.01, frameId:'demo-local'};
const check = (patch, model={}, selection={}) =>
  inspectFill({...asset,...model},{...expected,...selection},{...result,...patch});

test('zero, no package, missing, incomplete and unsupported', async () => {
  assert.equal((await inspectFill(asset, expected, null)).state,'missing');
  const zero = await check({value:0, horizontal:'unknown'}, {displayOffset:100});
  assert.equal(zero.value,0);
  assert.equal(zero.registration,'unknown');
  for (const [state,patch] of [
    ['missing',{value:null}],['missing',{coverage:null}],['missing',{date:'2026-02-31'}],
    ['partial',{coverage:0.9}],['unsupported',{schema:'next'}],['unsupported',{fixture:false}],
    ['unsupported',{unit:'cm³'}],['unsupported',{value:'0'}],['unsupported',{coverage:2}]
  ]) {
    const report = await check(patch);
    assert.equal(report.state,state);
    assert.ok(!('value' in report));
  }
});

test('selection and result cannot jointly override loaded evidence', async () => {
  for (const metersPerUnit of [1,0.0001,null]) {
    assert.equal((await check({metersPerUnit},{},{metersPerUnit})).state,'stale');
  }
  for (const patch of [{draft:true},{frameId:'other'},{id:null},{sourceBuffer:new ArrayBuffer(4)}])
    assert.equal((await check({},patch)).state,'stale');
  for (const key of Object.keys(expected))
    assert.equal((await check({[key]:null})).value,undefined,key);
});
