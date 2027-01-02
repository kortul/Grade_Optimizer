import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {SkiSnowTrailSystem} from '../ski-snow-trails.v5.js'
import {coverRideBanks} from '../ride-banks.mjs'

function ski(kind,brake=false){
  const trail=new SkiSnowTrailSystem(new T.Scene(),{leadMeters:0})
  const skier={position:new T.Vector3(856,155,-1300),active:true,lastGroundContact:true,
    lastGroundNormal:new T.Vector3(0,1,0),velocity:new T.Vector3(0,0,-12),
    nextGroundSample:{hit:{snowKind:kind}},airborneWorldY:null,snowBraking:brake}
  const move=()=>{skier.position.z-=.32;trail.update(skier)}
  for(let i=0;i<32;i++)move()
  return {trail,skier,move}
}
test('groomed grooves cut below the surface, powder yields more, braking loads the edge',()=>{
  const floor=(kind,brake)=>ski(kind,brake).trail.samples.at(-4).section[10]-155
  assert.ok(floor('groomed')<-.02)
  assert.ok(floor('powder')<floor('groomed')-.04)
  assert.ok(floor('powder',true)<floor('powder')-.02)
  assert.ok(floor(null)>0)
})
test('paired cuts in world coordinates leave the center intact; no bridges or stale holes',()=>{
  const {skier,trail,move}=ski('powder')
  const {center,data}=trail.cut
  const get=(x,z)=>data[Math.floor((z-center.value.z)*32+256)*512+Math.floor((x-center.value.x)*32+256)]
  for(const x of [-.18,.18])assert.equal(get(856+x,skier.position.z+1),128)
  assert.equal(get(856,skier.position.z+1),0)
  assert.ok(trail.samples[1].section[10]>155)
  skier.airborneWorldY=156
  move();move();move()
  skier.airborneWorldY=null
  move();move();move();move()
  assert.equal(get(856+.18,skier.position.z+1.55),0)
  assert.equal(get(856+.18,skier.position.z+3),128)
  trail.clear()
  assert.ok(data.every(v=>v===0))
})
test('snow mask is temporary, collision vertices and material are preserved',()=>{
  const {trail}=ski('groomed')
  const source=new T.MeshStandardMaterial({map:new T.Texture(),normalMap:new T.Texture()})
  source.userData.gradeOptimizerSnowSurface='corduroy'
  const piste=new T.Mesh(new T.PlaneGeometry(),source)
  const positions=piste.geometry.attributes.position.array.slice()
  const restore=coverRideBanks(piste,new T.Texture(),120,new T.Texture(),null,trail.cut)
  assert.ok(piste.material.maskNode)
  restore()
  assert.equal(piste.material,source)
  assert.deepEqual(piste.geometry.attributes.position.array,positions)
})
