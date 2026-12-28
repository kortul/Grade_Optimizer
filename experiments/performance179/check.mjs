import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {distribution,schedule,summary} from './stats.mjs'
import {movingBatches} from './lift.js'
import {clearAboveBounds} from './clearance.js'
test('nearest rank, long stalls, no synthetic GPU or display data',()=>{
  assert.equal(distribution([1,2,3,2000]).p99,2000)
  assert.equal(distribution([null]),null)
  const run={warm:1,frames:[{interval:1000},{interval:20,gpu:null}],callbacks:[10,10]}
  assert.equal(summary(run).submissionHz,50)
  assert.equal(summary(run).presentedHz,null)
  assert.equal(summary({...run,cpuOnly:true}).submissionHz,null)
  assert.deepEqual(schedule(['a','b']),['full','a','b','b','a','full'])
})
test('stationary, missing and moving routes',()=>{
  const route={chairAnchors:{},cableData:{length:20},chairBatches:[{}]}
  const system={settings:{speedKmh:18},chairBatches:[route]}
  assert.equal(movingBatches(system,1).size,1)
  assert.equal(movingBatches(system,0).size,0)
  route.chairAnchors=null
  assert.equal(movingBatches(system,1).size,0)
})
test('only skip clearance rays strictly above complete bounds',()=>{
  const c={terrainBounds:{max:{y:100}},minimumTerrainClearance:3}
  for(const y of [0,103,103.0001,NaN])assert.equal(clearAboveBounds(c,{y}),false)
  assert.ok(clearAboveBounds(c,{y:104}))
  c.terrainBounds.max.y=-Infinity
  assert.equal(clearAboveBounds(c,{y:104}),false)
})
test('all generated modules parse, default preserves native gate',()=>{
  for(const expression of ['overlay(False)','overlay(True)','lifts()','optics()','annotations()']){
    const source=execFileSync('python3',['-B','-c','from launch import *; print('+expression+')'],{
      cwd:new URL('.',import.meta.url),encoding:'utf8',maxBuffer:5e6})
    execFileSync(process.execPath,['--input-type=module','--check'],{input:source})
    if(expression==='overlay(False)'){
      assert.match(source,/if\(renderer.backend\?\.isWebGPUBackend!==true\)/)
      assert.match(source,/lab.submit\(/)
      assert.doesNotMatch(source,/forceWebGL:true/)
    }
  }
})
