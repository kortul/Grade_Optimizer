import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,proposal,compare,band} from './contract.mjs'
const diff=compare(fixture,proposal)
test('identical surfaces and zero',()=>{
  assert.equal(compare(fixture,fixture,fixture,fixture)(6,6).delta,0)
  assert.equal(diff(0,6).percent,null)
  assert.equal(diff(0,0).delta,0)
})
test('B minus A and symmetric threshold',()=>{
  assert.equal(diff(4,5).percent,25)
  assert.equal(diff(4,3).delta,-1)
  assert.deepEqual([-2,-1,0,1,2,null].map(d=>band(d,1)),['down','same','same','same','up','missing'])
})
test('partial intersection preserves only paired samples',()=>{
  assert.deepEqual([[1,2],[null,2],[3,undefined],[NaN,4]].map(p=>diff(...p).delta),[1,null,null,null])
})
for(const key of Object.keys(fixture))test('reject altered '+key,()=>{
  const changed={...proposal,[key]:key==='metresPerUnit'?100:'wrong'}
  assert.throws(()=>compare(fixture,changed))
  assert.throws(()=>compare({...fixture,[key]:undefined},proposal))
  assert.equal(compare(fixture,fixture,fixture,fixture)(4,4).delta,0)
})
test('unknown survey and display offsets are independent',()=>{
  assert.equal(compare({...fixture,offset:.05},{...proposal,offset:.1,survey:'unknown'})(4,4).delta,0)
  assert.throws(()=>compare(proposal,fixture))
})
