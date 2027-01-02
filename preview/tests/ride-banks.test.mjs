import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,MeshBasicMaterial,Texture,DoubleSide} from 'three/webgpu'
import {coverRideBanks} from '../ride-banks.mjs'

test('ride snow restores shared black slots without touching terrain or disposing shared maps',()=>{
  const root=new Group(),map=new Texture()
  const bank=new MeshBasicMaterial({side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-2})
  bank.userData.gradeOptimizerAngledBlackMaterial=true
  const piste=new MeshBasicMaterial(),slots=[piste,bank]
  const a=new Mesh(undefined,slots),b=new Mesh(a.geometry,bank),other=new Mesh(a.geometry,piste)
  root.add(a,b,other)
  let disposed=0
  map.addEventListener('dispose',()=>assert.fail('shared map disposed'))
  const restore=coverRideBanks(root,map,120)
  assert.equal(a.material[0],piste)
  assert.equal(other.material,piste)
  assert.equal(a.material[1],b.material)
  assert.equal(b.material.isMeshStandardNodeMaterial,true)
  assert.equal(b.material.side,DoubleSide)
  assert.equal(b.material.polygonOffsetFactor,-2)
  assert.equal(a.geometry.attributes.uv,undefined)
  b.material.addEventListener('dispose',()=>disposed++)
  restore()
  restore()
  assert.equal(disposed,1)
  assert.equal(a.material,slots)
  assert.equal(b.material,bank)
})

test('off-piste snow restores the analysis terrain and leaves vertices intact',()=>{
  const base=new MeshBasicMaterial()
  base.userData.gradeOptimizerTerrainTexture='low-frequency-snow-albedo-only'
  const terrain=new Mesh(undefined,base),geometry=terrain.geometry
  const restore=coverRideBanks(terrain,new Texture(),120)
  assert.ok(terrain.material.roughnessNode)
  assert.equal(terrain.geometry,geometry)
  restore()
  assert.equal(terrain.material,base)
})

test('ride groomer material uses filtered normals, leaving the shared source intact',()=>{
  const base=new MeshBasicMaterial()
  base.map=new Texture()
  base.normalMap=new Texture()
  base.userData.gradeOptimizerSnowSurface='corduroy'
  const piste=new Mesh(undefined,base)
  const restore=coverRideBanks(piste,new Texture(),120,new Texture())
  assert.equal(piste.material.name,'Ride groomed snow')
  assert.ok(piste.material.normalNode&&piste.material.colorNode)
  restore()
  assert.equal(piste.material,base)
})
