import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleTerrain,lines,circulation,profileMetrics} from './terrain.mjs'

test('Profile uses vertical height and both plan axes, threshold is strict',()=>{
  const m=profileMetrics([[0,1,0],[3,13,4]])
  assert.equal(m.height,12)
  assert.equal(m.length,13)
  assert.equal(m.steep,true)
  assert.equal(profileMetrics([[0,0,0],[1,Math.tan(35*Math.PI/180),0]]).steep,false)
  assert.equal(profileMetrics([[1,1,1],[1,1,1]]),null)
})
test('Paired plan area excludes vertical displacement and is independent of other budgets',()=>{
  const baseLine={confirmed:true,city:[[0,1,0],[10,2,0]],mountain:[[0,6,20],[10,4,10]]}
  const variant={runs:500,clearing:900,baseLine}
  const original=structuredClone(variant)
  assert.deepEqual(circulation(baseLine),{area:150,widths:[20,10]})
  assert.equal(lines(variant,'base').length,4)
  assert.deepEqual(variant,original)
  delete baseLine.confirmed
  assert.deepEqual(lines(variant,'base'),[])
  assert.equal(circulation({...baseLine,confirmed:true,mountain:[]}),null)
})
test('No synthetic gap repair or mixing of overlays',()=>{
  const v=sampleTerrain()
  const b=v.baseLine, overlay=lines(v,'base')
  const gap=b.links.find(l=>l.connected===false)
  assert.ok(overlay.includes(gap.path))
  assert.notDeepEqual(gap.path.at(-1),b.mountain[gap.station])
  assert.equal(circulation(b).widths[5],14)
  assert.ok(!lines(v,'terraces').includes(b.city))
  assert.deepEqual(lines(v,'other'),[])
  assert.equal(lines(v,'terraces').length,12)
})
