import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleRuns,analyze,measureAxis} from './runs.mjs'

test('Shared pavement retains distinct route profiles and IDs',()=>{
  const runs=sampleRuns(),[,west,east]=runs
  assert.notEqual(west.id,east.id)
  assert.deepEqual(west.stations.slice(0,5),east.stations.slice(0,5))
  assert.deepEqual(west.stations[5].axis,east.stations[5].axis)
  assert.deepEqual(west.stations[5].section,east.stations[5].section)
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
test('Maya #111 · XZ chainage, positive left and spatial intervals',()=>{
  const r=sampleRuns()[0]
  r.stations=r.stations.slice(0,2)
  r.stations[0].axis=[0,15,0]
  r.stations[1].axis=[0,0,20]
  const {axis,sections,plan,length}=analyze(r)
  assert.equal(plan,20)
  assert.equal(length,25)
  assert.deepEqual(axis.atStation(10).point,[0,7.5,10])
  assert.deepEqual(axis.atStation(10,2).point,[2,7.5,10])
  assert.equal(axis.atDistance(20).stationM,16)
  assert.deepEqual(sections.map(t=>[t.startXZ,t.endXZ]),[[0,16],[16,20]])
})
test('Deviation uses matched reference tangent, never cached deviation or index',()=>{
  const r=sampleRuns()[0]
  r.referenceAxis=[[0,0,0],[0,0,10],[20,0,10]]
  r.stations=r.stations.slice(0,2)
  Object.assign(r.stations[0],{axis:[5,80,8],referenceStationM:15,deviation:99})
  delete r.stations[1].referenceStationM
  assert.deepEqual(analyze(r).deviations,[2,null])
  assert.throws(()=>measureAxis(r.referenceAxis).atStation(31),RangeError)
  assert.equal(sampleRuns()[1].stations[0].shared,'G23')
})
