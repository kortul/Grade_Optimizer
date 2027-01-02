import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Mesh,PlaneGeometry,MeshStandardMaterial,Texture,DirectionalLight} from 'three/webgpu'
import {coverRideBanks} from '../ride-banks.mjs'
import {SnowCut} from '../snow-cut.mjs'
import {deposition} from '../snow-mantle.mjs'

test('stable varying snow height, slope and broken crust mip field',()=>{
  const map=deposition(128)
  const data=map.image.data
  assert.deepEqual(data,deposition(128).image.data)
  assert.ok(map.generateMipmaps)
  for(let i=0;i<4;i++)assert.ok(new Set(data.filter((_,k)=>k%4===i)).size>80)
})
test('ice and parallax use original terrain with no moving overlay or vertex offset',()=>{
  const scene=new Scene(),material=new MeshStandardMaterial({map:new Texture(),normalMap:new Texture()})
  material.userData.gradeOptimizerSnowSurface='corduroy'
  const piste=new Mesh(new PlaneGeometry(),material)
  scene.add(piste)
  const cut=new SnowCut()
  const restore=coverRideBanks(scene,new Texture(),120,new Texture(),new DirectionalLight(),cut)
  const vertices=piste.geometry.attributes.position.array.slice()
  for(let i=0;i<60;i++)restore.update({active:true,position:{x:i,y:20,z:0}})
  assert.equal(scene.children.length,1)
  assert.equal(piste.material.positionNode,null)
  assert.ok(piste.material.colorNode&&piste.material.roughnessNode&&piste.material.maskNode)
  assert.deepEqual(piste.geometry.attributes.position.array,vertices)
  restore()
  assert.equal(piste.material,material)
  cut.dispose()
})
