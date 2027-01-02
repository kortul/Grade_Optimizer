import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Vector3,MeshStandardNodeMaterial} from 'three/webgpu'
import {deposition,makeMantle} from '../snow-mantle.mjs'

test('stable varying snow height, slope and broken crust mip field',()=>{
  const map=deposition(128)
  const data=map.image.data
  assert.deepEqual(data,deposition(128).image.data)
  assert.ok(map.generateMipmaps)
  for(let i=0;i<4;i++)assert.ok(new Set(data.filter((_,k)=>k%4===i)).size>80)
})
test('detail grid follows the skier without rebuilding every frame or bridging non-snow',()=>{
  const scene=new Scene(),material=new MeshStandardNodeMaterial()
  const map=deposition(64)
  const {patch,update,dispose}=makeMantle(scene,new Map([['powder',material]]),new Map(),120,map)
  const triangle=Object.freeze({ax:-20,az:-20,ay:5,bx:20,bz:-20,by:5,cx:-20,cz:20,cy:5,
    den:1600,fnx:0,fny:1,fnz:0,snowKind:'powder',surfaceName:'test'})
  const skier={position:new Vector3(0,5,0),active:true,terrainLookup:{
    minX:-20,minZ:-20,cols:1,rows:1,cellSizeX:40,cellSizeZ:40,cells:[[triangle]]},
    nextGroundSample:{hit:{snowKind:'powder',surfaceName:'test'}}}
  update(skier)
  const g=patch.geometry,v=g.index.version
  assert.ok(g.drawRange.count>10000&&g.drawRange.count<20000)
  assert.ok(patch.material.positionNode)
  assert.equal(patch.userData.physicsCollision,false)
  for(const k of g.index.array.subarray(0,g.drawRange.count))assert.equal(g.attributes.position.getY(k),5)
  skier.position.x=.2;update(skier)
  assert.equal(g.index.version,v)
  skier.position.x=1;update(skier)
  assert.equal(g.index.version,v+1)
  skier.nextGroundSample.hit.surfaceName='bare';update(skier)
  assert.equal(g.drawRange.count,0)
  skier.liftRide={};update(skier)
  assert.equal(patch.visible,false)
  dispose()
  assert.equal(scene.children.length,0)
})
