import * as T from 'three'
import assert from 'node:assert/strict'
import {SkiSnowTrailSystem} from '../ski-snow-trails.v5.js'
import {cirrusTexture} from '../cirrus.mjs'
const t=new SkiSnowTrailSystem(new T.Scene())
const s={active:true,lastGroundContact:true,lastGroundNormal:new T.Vector3(0,1,0),airborneWorldY:null,position:new T.Vector3(),velocity:new T.Vector3(0,0,-12)}
for(let i=0;i<15;i++){
 s.position.z-=.36;s.snowBraking=i>=6;t.update(s)
}
const span=i=>Math.abs(t._section(i)[6]-t._section(i)[0])
assert.ok(span(10)>2*span(1))
assert.ok(t._section(10)[1]>t._section(1)[1])
s.airborneWorldY=1
const n=t.samples.length
t.update(s)
assert.equal(t.samples.length,n)
const field=cirrusTexture(T)
assert.equal(field.wrapS,T.RepeatWrapping)
assert.deepEqual(field.image.data,cirrusTexture(T).image.data)
assert.ok(new Set(field.image.data).size>170)
