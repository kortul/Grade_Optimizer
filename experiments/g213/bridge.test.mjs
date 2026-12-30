import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from './bridge.mjs';
import {session} from './session.mjs';
import {controller} from '../g214/passport.mjs';
test('G4 demo, stale passport, file isolation and late responses',async()=>{
  let state,release;
  const api=session({reset(){},show(){},error(e){throw e}},controller(x=>state=x));
  const pending=api.select(()=>new Promise(r=>release=r));
  for(const mode of ['full','partial','missing','stale']){
    await api.select(()=>example(mode));
    assert.equal(state.state,mode);
    if(mode==='stale') assert.equal(state.data,undefined);
    else assert.equal(state.data.stations[2].width,28);
  }
  const file=example('full');
  delete file.simulation;
  await api.select(()=>file);
  assert.equal(state.state,'empty');
  release(example('full'));
  await pending;
  assert.equal(state.state,'empty');
});

test('read failure clears G4 and a late rejection cannot erase its replacement',async()=>{
  let state,reject,errors=0;
  const api=session({reset(){},show(){},error(){errors++}},controller(x=>state=x));
  const pending=api.select(()=>new Promise((_,r)=>reject=r));
  await api.select(()=>example('full'));
  reject(Error('obsolete'));
  await pending;
  assert.equal(state.state,'full');
  assert.equal(errors,0);
  await api.select(()=>{throw Error('read')});
  assert.equal(errors,1);
  assert.equal(state.state,'empty');
  assert.equal(state.data,undefined);
});
