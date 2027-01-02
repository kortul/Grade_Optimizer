import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {receiver} from './exchange.mjs'
import {demo,groups,complete,sharedPaths} from './data.mjs'
const source=JSON.parse(readFileSync(new URL('../../docs/g-exchange/adapter.json',import.meta.url)))
const encode=s=>new TextEncoder().encode(s).buffer
// Fixed synthetic expectation, never populated from the producer at runtime.
const expected={simulation:true,schema:'g-selection/0.1',fixture:false,draft:false,
  assetSha256:'c18849767a41bc95e20c7edc529ff88b69e7e608b70b2ea56c229626fadb4937',
  assetId:'sim-mesh',objectId:'sim-G',runId:'sim-G4',geometryRevision:'g1',frameId:'sim-local',
  metersPerUnit:0.01,publicationId:'sim-p',stageId:'S1',designId:'sim-d',alternativeId:'sim-a',
  gradingId:'sim-grade',baselineId:'sim-ground',referenceRevision:'b1',calculationRevision:'c1',
  scope:'fill',domainM2:3,control:[0,1]};
const digests=["9efe1de6ed8c4267d3d8e8766fb435f4f69e84f796d162fa1fbc44c8c2909ba6","73a56d27f6b69390b93a43b37286d19034411915542d647c98a2721e72f70139","b3e6fec8d1580834ec1aa85494ec896bee445d697f4822733a27933d4155e33a","1b119289525ccda549bdb4226bc30a0756f7e742c1b1961b4f0396172098eb6e"]
function fixture(i=0){
  const packet={packageId:'sim-adapter',simulation:source.simulation,mesh:encode(source.mesh),result:encode(JSON.stringify(source.results[i]))}
  const record={packageId:'sim-adapter',simulation:true,selection:structuredClone(expected),distanceM:3,
    registration:{frameId:'sim-local',metersPerUnit:.01,verified:true,proof:'synthetic-control-3m'},
    resultSha256:digests[i],parts:['sim-common']}
  return {record,packet}
}
test('Pinned #117 adapter cases preserve zero, missing, warning and simulation',async()=>{
  for(const [i,value] of [0,2.125,undefined,undefined].entries()){
    const {record,packet}=fixture(i)
    const out=await receiver([record]).read(()=>packet)
    assert.equal(out.proof.value,value)
    assert.equal(out.approved,false)
    assert.equal(out.simulation,true)
    assert.deepEqual(out.proof.warnings,i===3?['SIM_GAP']:[])
  }
})
test('Identity, revision, scale, registration, simulation and bytes fail closed',async()=>{
  for(const change of [
    (r,p)=>p.packageId='other',r=>r.selection.geometryRevision='old',r=>r.distanceM=300,
    r=>r.registration=null,r=>r.selection.metersPerUnit=1,(r,p)=>p.simulation=false,
    r=>r.selection.simulation=false,r=>r.parts=[],r=>r.selection.calculationRevision='old',
    (r,p)=>p.mesh=encode(source.mesh+' '),(r,p)=>p.result=encode('{}')
  ]){
    const {record,packet}=fixture()
    change(record,packet)
    await assert.rejects(receiver([record]).read(()=>packet))
  }
  for(const parts of [[{id:'sim-common',owner:'bad'}],Array(2).fill({id:'sim-common',owner:'sim-G'})]){
    const {record,packet}=fixture()
    const result=JSON.stringify({...source.results[0],sharedParts:parts})
    packet.result=encode(result)
    record.resultSha256=createHash('sha256').update(result).digest('hex')
    await assert.rejects(receiver([record]).read(()=>packet),/полотно/)
  }
})
test('Delayed response cannot replace a newer read',async()=>{
  const {record,packet}=fixture(),gate=receiver([record])
  let release
  const old=gate.read(()=>new Promise(resolve=>release=resolve))
  await gate.read(()=>packet)
  release(packet)
  await assert.rejects(old,/Поздний/)
})
test('Maya #111 control values and shared pavement ownership',()=>{
  const v=demo.variants[0]
  assert.deepEqual(demo.variants.map(x=>x.variantId),['B','E','F','G','H'])
  assert.equal(v.metrics.area.value,100+80-20)
  assert.equal(v.metrics.fill.value,2*v.metrics.area.value)
  assert.equal(v.metrics.cut.value,0)
  assert.ok(complete(v.metrics.cut))
  assert.ok(!complete(demo.variants[4].metrics.fill))
  assert.equal(sharedPaths(v).length,4*12-5)
  for(const change of [x=>x.sharedParts.push(x.sharedParts[0]),x=>x.sharedParts[0].owner='H',x=>x.runs.pop()&&x.runs.pop()]){
    const d=structuredClone(demo)
    change(d.variants[0])
    assert.throws(()=>groups(d))
  }
})
test('Combined synthetic document, analytical geometry in metres and review revision gate',async()=>{
  // Separate extension of the adapter case. The unchanged #117 mesh lists just G4.
  const {record,packet}=fixture()
  const mesh=JSON.parse(source.mesh)
  mesh.runIds.push('G2','G3')
  const digest=b=>createHash('sha256').update(new Uint8Array(b)).digest('hex')
  packet.mesh=encode(JSON.stringify(mesh))
  const assetSha256=record.selection.assetSha256=digest(packet.mesh)
  packet.result=encode(JSON.stringify({...source.results[0],assetSha256}))
  record.resultSha256=digest(packet.result)
  Object.assign(record,{variantId:'B',baselineRevision:'g1'})
  const doc={schema:'svetloe.design-review/0.1',simulation:true,project:'svetloe',mound:'G',
    packageId:packet.packageId,assetSha256,stageId:'S1',frameId:'sim-local',variantId:'B',role:'original',
    geometryRevision:'g1',revision:'g1',baselineRevision:'g1',reference:'g1',calculationRevision:'c1',
    referenceRevision:'b1',sharedParts:[{id:'sim-common',owner:'sim-G',runIds:['G2','G3']}]}
  const submit=patch=>{
    packet.review=encode(JSON.stringify({...doc,...patch}))
    record.reviewSha256=digest(packet.review)
    return receiver([record]).read(()=>packet)
  }
  const out=await submit({})
  assert.equal(out.review.variantId,'B')
  assert.deepEqual(out.geometry.positions,[0,0,0,3,0,0,0,.01,2])
  for(const patch of [{simulation:false},{revision:'g2'},{referenceRevision:'g1'},{role:'comfort'},
    {assetSha256:'wrong'},{sharedParts:[]},{baselineRevision:'b1'},{calculationRevision:'old'}])
    await assert.rejects(submit(patch))
})
