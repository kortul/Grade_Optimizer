import * as T from 'three'
import assert from 'node:assert/strict'
import {makePowder} from '../powder.mjs'
const scene=new T.Scene(),cam=new T.PerspectiveCamera()
const drive=makePowder(T,scene,()=>.4)
const s={active:true,position:new T.Vector3(),velocity:new T.Vector3(0,0,-13),lastGroundNormal:new T.Vector3(0,1,0),lastGroundContact:true,airborneWorldY:null,skiSteerAngle:0}
const run=n=>{for(let i=0;i<n;i++)drive(s,cam,1/60,true);return scene.children[0].count}
const straight=run(60)
s.snowBraking=true
assert.ok(run(60)>straight*3)
s.airborneWorldY=1
assert.equal(run(45),0)
s.airborneWorldY=null
assert.ok(run(30)>0)
drive(s,cam,.02,false)
assert.equal(scene.children[0].visible,false)
assert.equal(s.position.length(),0)
assert.equal(s.velocity.z,-13)
