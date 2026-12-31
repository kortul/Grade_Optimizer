import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleRuns,analyze} from './runs.mjs'

test('Shared pavement retains distinct route profiles and IDs',()=>{
  const runs=sampleRuns(),[,west,east]=runs
  assert.notEqual(west.id,east.id)
  assert.deepEqual(west.stations.slice(0,6),east.stations.slice(0,6))
  assert.notDeepEqual(west.stations[6].axis,east.stations[6].axis)
  assert.deepEqual(runs.map(r=>analyze(r).actual),['green','blue','red','blue'])
  assert.deepEqual(runs[3].targets,[])
  const {widths}=analyze(runs[3])
  assert.equal(Math.min(...widths),20)
  assert.equal(Math.max(...widths),40)
})
test('Last partial spatial interval contributes by length',()=>{
  const r=sampleRuns()[0]
  r.stations=r.stations.slice(0,3)
  r.stations.forEach((s,j)=>s.axis=[[0,3,0],[20,3,0],[24,0,0]][j])
  const a=analyze(r)
  assert.equal(a.length,25)
  assert.equal(a.shares.black,20)
  assert.equal(a.mean,15)
  assert.equal(a.actual,'blue')
})
test('Missing edges or duplicate stations fail closed',()=>{
  const r=sampleRuns()[0]
  r.stations[1].axis=r.stations[0].axis
  assert.throws(()=>analyze(r),/Разрыв/)
  r.stations[0].section=[]
  assert.throws(()=>analyze(r),/сечение/)
})
