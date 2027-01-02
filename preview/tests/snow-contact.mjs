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

// Seven samples per ski: feathered edge, crest, inner wall, floor, mirror.
const brake=t._section(10)
assert.ok(brake[4]-brake[10]>.045)
assert.ok(brake[10]>0)
assert.ok(t.geometry.attributes.normal.array.every(Number.isFinite))
assert.equal(t.geometry.drawRange.count,t.getStats().segmentCount*72)
assert.equal(t.geometry.attributes.color.getW(0),0)
const short=new SkiSnowTrailSystem(new T.Scene(),{leadMeters:0,maxLengthMeters:3})
s.airborneWorldY=null
for(let i=0;i<140;i++){
 s.position.z-=.31
 s.airborneWorldY=i===134?1:null
 short.update(s)
}
assert.ok(short.getStats().disconnectedSegments>0)
const live=new Set(short.samples.map(sample=>sample.slot))
assert.equal(live.size,short.samples.length)
for(const idx of short.indices.subarray(0,short.geometry.drawRange.count)){
 assert.ok(live.has(Math.floor(idx/14)))
}
for(const attr of Object.values(short.geometry.attributes))assert.ok(attr.updateRanges.length<=4)
