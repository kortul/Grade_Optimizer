import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleTerrain,lines,connections,circulation,profileMetrics,render} from './terrain.mjs'

test('Separate projected and surface areas, chainage along city in plan',()=>{
  const b={demo:true,city:[[0,0,0],[10,0,0]],mountain:[[0,3,4],[10,3,4]]}
  assert.deepEqual(circulation(b),{widths:[4,4],projectedM2:40,surfaceM2:50,chainages:[0,10]})
  b.mountain.reverse()
  assert.equal(circulation(b),null)
})

test('Stable section bindings, explicit gaps, no repairs or stale revisions',()=>{
  const v={revision:'r1',...sampleTerrain(1,'r1')}
  const b=v.baseLine
  b.links.reverse()
  const {links,known,total,gaps}=connections(b,v.revision)
  assert.deepEqual([known,total,gaps],[5,6,1])
  assert.equal(links[0].connected,null)
  assert.equal(links[1].connected,false)
  assert.equal(links[2].index,5)
  assert.notDeepEqual(links[1].path.at(-1),b.mountain[links[1].index])
  for(const patch of [{baseId:'bad'},{chainageM:null},{chainageM:900},{revision:'old'},{targetId:'bad'},{targetId:''}]){
    const copy=structuredClone(b)
    Object.assign(copy.links[1],patch)
    assert.equal(connections(copy,v.revision).links[1].connected,null)
  }
  assert.ok(lines(v,'base').length)
  assert.deepEqual(lines({...v,revision:'r2'},'base'),[])
  assert.deepEqual(lines({...v,revision:'r2'},'terraces'),[])
})

test('Final calculation with conflict is not approved and focus uses exact XYZ',t=>{
  assert.equal(profileMetrics([[0,0,0],[1,Math.tan(35*Math.PI/180),0]]).steep,false)
  const v={revision:'A',...sampleTerrain(2,'A')}
  v.terraces.approval='approved'
  const nodes=[]
  const previous=globalThis.document
  t.after(()=>{if(previous) globalThis.document=previous; else delete globalThis.document})
  globalThis.document={createElement(tag){
    const node={tag,children:[],append(child){this.children.push(child)}}
    nodes.push(node)
    return node
  }}
  let target
  render({replaceChildren(){}},v,p=>target=p,'terraces')
  assert.ok(nodes.some(n=>n.textContent?.includes('не принято')))
  const button=nodes.find(n=>n.tag==='button' && n.children.some(c=>c.textContent?.includes('трасса G2')))
  button.onclick()
  assert.deepEqual(target,v.terraces.steps[0].intersections[0].point)
  assert.ok(button.children.some(c=>c.textContent.startsWith('XYZ')))
})
