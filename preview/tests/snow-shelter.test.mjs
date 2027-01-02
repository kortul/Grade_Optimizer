import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildShelter} from '../snow-shelter.mjs'

const at=(x,z,c)=>4*(z*160+x)+c
function bake(profile,light={x:1,y:.3,z:0},ox=0){
  const triangles=[]
  for(let i=1;i<profile.length;i++){
    const [x,y,kind='groomed']=profile[i-1],[u,v]=profile[i]
    if(!kind)continue
    for(const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]] of [
      [[x,y,0],[u,v,0],[x,y,160]],[[x,y,160],[u,v,0],[u,v,160]]
    ])triangles.push(Object.freeze({ax,ay,az,bx,by,bz,cx,cy,cz,snowKind:kind,den:(u-x)*160}))
  }
  const bytes=new Uint8Array(160*160*4)
  const grid={cols:1,rows:1,minX:0,minZ:0,cellSizeX:200,cellSizeZ:160,cells:[triangles]}
  for(const _ of buildShelter(grid,ox,0,light,bytes)){}
  return (x,c)=>bytes[at(x-ox,80,c)]
}
test('planar snow has no false concavity, an uphill obstruction follows the sun',()=>{
  const plane=bake([[0,40],[160,0]])
  assert.equal(plane(80,0),0)
  assert.equal(plane(80,2),0)
  const bank=[[0,0],[80,0],[88,6],[160,6]]
  const forward=bake(bank),back=bake(bank,{x:-1,y:.3,z:0})
  assert.ok(forward(80,0)>160)
  assert.ok(forward(78,2)>200)
  assert.equal(back(78,2),0)
  assert.equal(forward(92,0),0)
  assert.equal(forward(78,2),bake(bank,undefined,24)(78,2))
})
test('deposit fades inward from the real boundary and ignores absent terrain',()=>{
  const edge=bake([[0,0],[80,0,'powder'],[160,0]])
  assert.equal(edge(80,1),255)
  assert.ok(edge(78,1)>edge(77,1))
  assert.equal(edge(74,1),0)
  assert.equal(edge(82,1),0)
  const gap=bake([[0,0],[80,0,null],[160,0]])
  assert.equal(gap(80,1),0)
  assert.equal(gap(81,3),0)
})
