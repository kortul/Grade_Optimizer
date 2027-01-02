import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Mesh, BoxGeometry, MeshStandardMaterial, Texture} from 'three'
import {liftFinishes} from '../lift-finishes.mjs'

test('FBX lift finishes reuse shared LOD slots and leave geometry, template materials and authored maps intact',()=>{
  const geometry=new BoxGeometry(2,3,4)
  geometry.deleteAttribute('uv')
  const vertices=geometry.attributes.position.array.slice()
  const registry=liftFinishes()
  const mesh=new Mesh(geometry,new MeshStandardMaterial({name:'SkiChair_Chair'}))
  const original=mesh.material
  const chair=registry.apply(mesh)
  assert.ok(chair.colorNode)
  assert.equal(registry.apply(mesh.clone()),chair)
  assert.equal(mesh.material,original)
  let disposed=0
  chair.addEventListener('dispose',()=>disposed++)
  const tower=new MeshStandardMaterial({name:'SkiChair_PillarsBig'})
  const preserved=new MeshStandardMaterial({name:'Gondola_RedPaint',map:new Texture()})
  const other=new MeshStandardMaterial({name:'Custom'})
  mesh.material=[original,tower,preserved,other]
  const slots=registry.apply(mesh)
  assert.equal(slots[0],chair)
  assert.notEqual(slots[1],tower)
  assert.equal(slots[2],preserved)
  assert.equal(slots[3],other)
  assert.deepEqual(geometry.attributes.position.array,vertices)
  assert.equal(geometry.attributes.uv,undefined)
  registry.dispose()
  registry.dispose()
  assert.equal(disposed,1)
  assert.notEqual(registry.apply(mesh)[0],chair)
  registry.dispose()
})

import {Group,Vector3,Line2NodeMaterial} from 'three/webgpu'
import {Line2} from 'three/addons/lines/webgpu/Line2.js'
import {SkiLiftSystem} from '../ski-lifts.webgpu.v15.js'

test('cable casing follows the same corrected polyline without occluding the dark core',()=>{
  const record={data:{id:'test'},group:new Group(),cableData:{points:[new Vector3(),new Vector3(12,4,0)]}}
  SkiLiftSystem.prototype._buildCable.call({Line2Class:Line2,Line2NodeMaterialClass:Line2NodeMaterial},record)
  const [rim,core]=record.group.children
  assert.equal(core,record.cableMesh)
  assert.equal(core.geometry,rim.geometry)
  assert.ok(core.material.linewidth<rim.material.linewidth)
  assert.ok(core.material.depthTest&&rim.material.depthTest)
  assert.equal(rim.material.depthWrite,false)
  assert.ok(rim.renderOrder<core.renderOrder)
})
