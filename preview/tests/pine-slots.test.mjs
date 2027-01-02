import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {makeWinterPines,setupPineCards} from '../winter-pines.mjs'

test('fixed GPU slots restore coverage through positive and negative grid boundaries',()=>{
  const trees=[-200,-96,-95,0,96,183].map(x=>({x,y:0,z:0,billboardHeight:12,billboardWidth:6}))
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshStandardNodeMaterial(),trees.length)
  const sets=[{mesh,trees}]
  const cards=setupPineCards(T,sets)
  const near=makeWinterPines(T,8)
  const {pineCenter,pineCoverage}=mesh.geometry.attributes
  const version=mesh.instanceMatrix.version
  for(const x of [-200,-150,-96,-.01,0,95,96,200,400]){
    const selected=near.update(sets,new T.Vector3(x,0,0))
    cards(selected)
    for(const [i,t] of trees.entries()){
      assert.equal(pineCenter.getX(i),t.x)
      assert.equal(selected.has(t),Math.abs(t.x-x)<96)
      assert.ok(Math.abs((selected.get(t)||0)-pineCoverage.getX(i))<1e-6)
      assert.equal(pineCoverage.getY(i),1)
    }
  }
  assert.equal(mesh.instanceMatrix.version,version)
  assert.equal(mesh.count,trees.length)
})
