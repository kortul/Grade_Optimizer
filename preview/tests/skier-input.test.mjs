import test from 'node:test';
import assert from 'node:assert/strict';
import { SkiInput } from '../ski-input.mjs';

const event=(clientX,clientY,button=0)=>({clientX,clientY,button,pointerId:1});
test('click gives one impulse, cancelled or returned drags give none',()=>{
  const input=new SkiInput();
  input.begin(event(0,0));
  input.end(event(2,2));
  assert.ok(input.read().push);
  assert.ok(!input.read().push);
  input.begin(event(0,0));
  input.move(event(-160,-50));
  assert.equal(input.read().steer,-1);
  assert.ok(input.read().tuck);
  input.move(event(50,60));
  assert.ok(input.read().brake);
  input.end(event(0,0));
  assert.ok(!input.read().push);
  input.begin(event(0,0));
  input.reset();
  input.end(event(0,0));
  assert.ok(!input.read().push);
});
test('secondary drag only looks, keyboard and standard pad work independently',()=>{
  const input=new SkiInput();
  input.begin(event(0,0,2));
  assert.deepEqual(input.move(event(20,40)),[20,40]);
  input.end(event(20,40,2));
  assert.equal(input.read().steer,0);
  assert.ok(!input.read().push);
  const pad={mapping:'standard',axes:[0.8,0.9],buttons:[{pressed:true}]};
  assert.ok(input.read(new Set(),pad).brake);
  assert.equal(input.read(new Set(['a']),pad).steer,-1);
  assert.ok(input.read(new Set(['w'])).tuck);
});
