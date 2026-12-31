import test from 'node:test';
import assert from 'node:assert/strict';
import {review,controller} from './passport.mjs';
import {demo} from './demo.mjs';

test('measured mock narrowing and unique ownership, including zero',async()=>{
  const r=await review(demo());
  assert.equal(r.state,'full');
  assert.equal(r.data.stations[2].width,28);
  assert.deepEqual(r.volumes,[{id:'solo',owner:'mock-G4',fill:0}]);
  assert.deepEqual(r.shared,[{id:'junction',owner:'mock-G3'}]);
  assert.equal(r.warnings.length,2);
});
for(const state of ['partial','missing','stale']) test(state,async()=>{
  const r=await review(demo(state));
  assert.equal(r.state,state);
  assert.ok(!r.volumes?.length && !r.data?.parts);
  if(state==='stale') assert.ok(!r.data);
});
for(const key of ['runId','revision','referenceRevision','geometryRevision','calculationRevision',
  'assetId','objectId','frameId','assetSha256','publicationId','gradingId','metersPerUnit'])
  test(key,async()=>{
    const d=demo();
    d.passport[key]='other';
    assert.deepEqual(await review(d),{state:'stale'});
  });
for(const [name,change] of Object.entries({
  units:p=>p.units[0]='cm',nominal:p=>p.stations[2].width=40,
  gap:p=>p.stations.splice(2,1),section:p=>p.stations[0].section=[],
  exclusion:p=>p.exclusions[0].to++,omitted:p=>p.exclusions=[],
  duplicate:p=>p.parts.push(p.parts[1]),owner:p=>p.parts[1].owner=p.runId,
  lost:p=>p.parts.pop(),negative:p=>p.parts[0].fill=-1,
  real:p=>p.simulation=false,version:p=>p.schema='other',overload:p=>p.value=1,
  scale:(_,d)=>d.distance*=100,bytes:(_,d)=>d.bytes=d.bytes.slice(2),
  missingControl:(_,d)=>delete d.expected
})) test(name,async()=>{
  const d=demo(); change(d.passport,d); await assert.rejects(review(d));
});
test('late success, failure and reset',async()=>{
  const states=[], c=controller(r=>states.push(r.state));
  await Promise.all([c.select(demo()),c.select({...demo(),distance:2}),c.select(demo('partial'))]);
  const pending=c.select(demo()); c.clear(); await pending;
  assert.deepEqual(states,['loading','loading','loading','partial','loading','empty']);
});
for(const [name,patch] of Object.entries({
  otherOwner:f=>f.sharedParts[0].owner='mock-G',
  missingShared:f=>f.sharedParts=[],
  repeated:f=>f.sharedParts.push(f.sharedParts[0]),
  unmarked:f=>delete f.simulation
})) test(name,async()=>{
  const d=demo(); patch(d.fill); await assert.rejects(review(d));
});
test('no Q51 means no route metrics even if mound has value',async()=>{
  const d=demo(); delete d.passport;
  assert.deepEqual(await review(d),{state:'missing'});
});
