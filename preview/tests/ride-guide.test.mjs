import test from 'node:test'
import assert from 'node:assert/strict'
import {makeGuide} from '../ride-guide.mjs'

test('dash phase survives source vertices, tracks ground and leaves gaps',()=>{
  const points=[[0,14,0],[0,14,0],[2.25,12,0],[12,10,0]]
  const copy=structuredClone(points)
  const {geometry:g,material}=makeGuide(points,x=>12-x*.2)
  assert.deepEqual(points,copy)
  assert.equal(g.index.count,2*6*18)
  assert.equal(material.depthTest,true)
  const p=g.attributes.position
  for(let i=0;i<p.count;i++){
    assert.ok(p.getX(i)%6<=3)
    assert.ok(Math.abs(p.getY(i)-(12-p.getX(i)*.2+.075))<1e-5)
  }
})
test('no geometry connects missing ground or a vertical jump',()=>{
  for(const height of [x=>x===1?undefined:0,x=>x<1?10:1]){
    const {geometry:g}=makeGuide([[0,1,0],[4,1,0]],height)
    assert.ok(g.index.count>0)
    assert.ok(g.index.count<6*18)
  }
})
