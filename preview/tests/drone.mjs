import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js'
import {DroneController} from '../drone-controller.v79.js'
import {buildTerrainHeightLookup,sampleTerrainHeight} from '../safety-fences.v1.js'
const terrain=new FBXLoader().parse(new Uint8Array(readFileSync(new URL('../assets/real-terrain.fbx',import.meta.url))).buffer,'')
terrain.scale.multiplyScalar(.01)
terrain.updateMatrixWorld(true)
const d=Object.assign(Object.create(DroneController.prototype),{
  velocity:new T.Vector3(),camera:new T.PerspectiveCamera(),terrainBounds:new T.Box3(),heightRevision:0,
  minimumTerrainClearance:2.5,rayOrigin:new T.Vector3(),groundDown:new T.Vector3(0,-1,0),
  raycaster:new T.Raycaster(),sampleHeight:sampleTerrainHeight,
  prepareHeight:r=>buildTerrainHeightLookup(T,r,{cellSize:12,yieldControl:async()=>{}})
})
d.setTerrain(terrain)
const points=Array.from({length:80},(_,i)=>[200+(i*137)%1100,-500-(i*83)%1250])
const measure=()=>{
 const start=performance.now()
 const heights=points.map(([x,z])=>d.getTerrainHeight(x,z))
 console.log(((performance.now()-start)/points.length).toFixed(4),'ms/query')
 return heights
}
const original=measure()
await d.prepareGround()
assert.ok(d.heightLookup)
const indexed=measure()
assert.ok(original.filter(Number.isFinite).length>70)
for(let i=0;i<points.length;i++){
 assert.ok(original[i]===indexed[i]||Math.abs(original[i]-indexed[i])<.001)
 const [x,z]=points[i],p=new T.Vector3(x,0,z)
 if(original[i]!=null){
  d.enforceTerrainClearance(p)
  assert.ok(Math.abs(p.y-original[i]-2.5)<.001)
 }
}
const cached=d.heightLookup
let release
d.prepareHeight=()=>new Promise(r=>release=r)
const pending=d.prepareGround()
d.setTerrain(null)
release(cached)
await pending
assert.equal(d.heightLookup,null)
console.log('80 ground samples, clearance and stale terrain OK')
