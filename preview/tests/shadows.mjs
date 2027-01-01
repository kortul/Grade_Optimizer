import assert from 'node:assert/strict'
import * as T from 'three'
import {makeContactShadow,snapShadowCenter} from '../winter-shadows.mjs'

const skier={active:true,lastGroundContact:true,airborneWorldY:null,position:new T.Vector3(2,7,9),lastGroundNormal:new T.Vector3(0,1,.25).normalize()}
const sun=new T.DirectionalLight()
sun.castShadow=true
const dir=new T.Vector3(1,1,0).normalize()
const mesh=makeContactShadow(T)
mesh.follow(skier,dir,sun)
assert.ok(mesh.visible)
assert.ok(mesh.position.x<2)
assert.ok(Math.abs(mesh.position.clone().sub(skier.position).dot(skier.lastGroundNormal))<.06)
const clear=mesh.material.opacity
dir.x*=-1
sun.intensity=.1
mesh.follow(skier,dir,sun)
assert.ok(mesh.position.x>2&&mesh.material.opacity<clear)
for(const key of ['liftRide','airborneHeight']){
 skier[key]=3
 mesh.follow(skier,dir,sun)
 assert.equal(mesh.visible,false)
 skier[key]=0
}
sun.visible=false
mesh.follow(skier,dir,sun)
assert.equal(mesh.visible,false)
const anchor=new T.Vector3(100,50,5)
for(const size of [1024,2048,4096]){
 const snapped=snapShadowCenter(T,anchor,dir,320,size)
 assert.ok(snapped.distanceTo(anchor)<640/size)
 const moved=snapShadowCenter(T,anchor.clone().add(new T.Vector3(0,0,10)),dir,320,size)
 const pixels=(moved.z-snapped.z)*size/640
 assert.ok(Math.abs(pixels-Math.round(pixels))<1e-8)
}
