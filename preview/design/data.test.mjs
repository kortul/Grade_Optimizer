import test from 'node:test'
import assert from 'node:assert/strict'
import {demo,groups} from './data.mjs'
import {analyze} from './runs.mjs'
test('Review is simulation only, identities and baseline are mandatory',()=>{
  assert.equal(groups(demo).size,1)
  assert.throws(()=>groups({...demo,simulation:false}))
  assert.throws(()=>groups({...demo,variants:demo.variants.slice(1)}))
  assert.throws(()=>groups({...demo,variants:[...demo.variants,demo.variants[0]]}))
  for(const v of demo.variants){
    for(const r of v.runs.slice(0,3)){
      const w=analyze(r).widths
      assert.equal(w[0],20)
      assert.equal(w[9],40)
      assert.ok(w.every((x,j)=>!j||x>=w[j-1]))
    }
    assert.ok(v.mesh.positions.every(Number.isFinite))
    assert.ok(v.mesh.indices.every(j=>Number.isInteger(j)&&j>=0&&j<v.mesh.positions.length/3))
  }
})
