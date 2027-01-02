import {SkierController} from '../skier-controller.v123.js'
import * as T from 'three'
import {indexTrunks} from '../forest-contact.mjs'
import {makeWinterPines,enablePineFade} from '../winter-pines.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const src=readFileSync(new URL('../app.analysis.v78.1.js',import.meta.url),'utf8')
assert.ok(src.includes("if(new URLSearchParams(location.search).get('winterPines')!=='0')"))
const trees=[3,15,20,90].map(x=>({x,y:0,z:0,billboardHeight:12,billboardWidth:6}))
const cards=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial(),4)
enablePineFade(T,cards)
const pines=makeWinterPines(T,2)
const state={forestGroup:{updatePines:pines.update},billboardMeshes:[{mesh:cards,trees,offset:0}]}
const camera={position:new T.Vector3()}
let now=0,frameMs=200
const step=Function('THREE','state','camera','performance',
 src.slice(src.indexOf('const forestUp='),src.indexOf('function disposeObjectTree(root)'))+
 ';return updateForestBillboards')(T,state,camera,{now:()=>now+=frameMs})
function check(x,y){
 camera.position.set(x,y,0)
 step()
 const layers=new Map(trees.map(t=>[t.x,[]]))
 for(const mesh of [pines.mesh,pines.middle,cards]){
   const range=mesh.geometry.attributes.pineCoverage
   for(let i=0;i<mesh.count;i++){
     const anchor=mesh.geometry.attributes.pineCenter
     const x=mesh.instanceMatrix.array[16*i+12]
     assert.deepEqual([anchor.getX(i),anchor.getY(i),anchor.getZ(i)],[x,6,0])
     layers.get(x).push([range.getX(i),range.getY(i),mesh])
   }
 }
 // Every sample belongs to exactly one LOD, even where two overlap.
 for(const ranges of layers.values()){
   let end=0
   for(const [a,b] of ranges){
     assert.equal(a,end)
     assert.ok(b>a)
     end=b
   }
   assert.equal(end,1)
 }
 return layers.get(90)
}
check(0,0)
assert.deepEqual(check(90,0),[[0,1,pines.mesh]])
assert.deepEqual(check(90,72),[[0,1,pines.middle]])
assert.deepEqual(check(210,0),[[0,1,cards]])
assert.ok(pines.mesh.geometry.attributes.normal.array.every(Number.isFinite))
for(const [start,end,mesh] of [[30,48,pines.mesh],[64,96,pines.middle]]){
 let previous=1
 for(let d=start;d<=end;d++){
   const layers=check(90+d,0)
   const weight=layers.find(l=>l[2]===mesh)?.[1]||0
   assert.ok(previous>=weight&&previous-weight<.1)
   previous=weight
 }
 assert.equal(previous,0)
}
// At 24 m/s each 60 Hz frame advances 40 cm. The previous 32 ms
// throttle froze every second frame, then jumped through two steps.
state.mode='skier'
frameMs=1000/60
for(const [start,end,mesh] of [[30,48,pines.mesh],[60,96,pines.middle]]){
 let previous=1
 for(let i=1;i<=(end-start)/.4;i++){
   const layers=check(90+start+i*.4,0)
   const weight=layers.find(l=>l[2]===mesh)?.[1]||0
   assert.ok(previous>weight&&previous-weight<.034)
   previous=weight
 }
 assert.equal(previous,0)
}
const version=cards.instanceMatrix.version
step()
assert.equal(cards.instanceMatrix.version,version)
frameMs=200
const approaching=check(134,0)
check(130,0)
assert.deepEqual(check(134,0),approaching)
console.log('Continuous detail transitions, altitude and sample conservation passed')

// The exposed trunk needs varied bark and the close crown a finer silhouette.
const {position,color}=pines.mesh.geometry.attributes
const bark=new Set()
for(let i=0;i<position.count;i++){
 if(position.getY(i)<.09 && Math.hypot(position.getX(i),position.getZ(i))<.02)
   bark.add(color.getX(i))
}
assert.ok(bark.size>=3)
// Indexed sprays share corners. Count actual triangles and include indices
// in the geometry budget, including the distant band.
for(const {geometry,material} of [pines.mesh,pines.middle]){
 const {position,uv}=geometry.attributes
 assert.ok(geometry.index.count/3<=1300)
 assert.ok(geometry.index.array.every(i=>i<position.count))
 assert.equal(uv.count,position.count)
 assert.ok(uv.array.every(v=>v>=0 && v<=1))
 assert.ok(new Set(uv.array).size>=10)
 assert.ok(material.alphaTest>0 && !material.transparent)
 geometry.computeBoundingBox()
 assert.ok(geometry.boundingBox.max.y>=.98 && geometry.boundingBox.max.y<1.04)
 assert.ok(geometry.boundingBox.min.y>=-.03)
}
assert.ok(pines.middle.geometry.index.count<pines.mesh.geometry.index.count/3)

const dense=makeWinterPines(T)
const grove=Array.from({length:5500},(_,i)=>({x:i%75-37,z:Math.floor(i/75)-37,y:0,billboardHeight:12}))
const selected=dense.update([{trees:grove}],new T.Vector3())
assert.ok(dense.mesh.count>40&&dense.mesh.count<=48)
assert.ok(dense.middle.count>100&&dense.middle.count<=144)
assert.ok(selected.size>130&&selected.size<=144)
const bytes=[dense.mesh,dense.middle].reduce((n,m)=>n+m.instanceMatrix.array.byteLength+m.geometry.index.array.byteLength+
  Object.values(m.geometry.attributes).reduce((a,v)=>a+v.array.byteLength,0),0)
assert.ok(bytes<=160*1024)
console.log('Middle band, bark and dense forest budget passed',bytes,'bytes')

const collide=indexTrunks([{x:12,y:0,z:0,billboardHeight:12}])
const skier={position:new T.Vector3(10,0,-2),velocity:new T.Vector3(25,0,25),
 obstacleCollisionRadius:.6,obstacleCollisionHeight:1.8,lastGroundNormal:new T.Vector3(0,1,0)}
const target={x:14,z:2}
const stop=collide(skier,target)
assert.ok(skier.velocity.length()>10&&skier.velocity.length()<13&&Math.hypot(stop.x-12,stop.z)>.73)
skier.position.set(10,0,.4)
skier.velocity.set(36,0,0)
const side=collide(skier,{x:14,z:.4})
assert.ok(side.x<14&&side.z>.4&&skier.velocity.x>0&&skier.velocity.length()<36)
assert.ok(Math.hypot(side.x-12,side.z)>.6+.012*12)
skier.airborneWorldY=14
assert.equal(collide(skier,target),target)
skier.airborneWorldY=null
skier.position.set(12.1,0,0)
assert.equal(collide(skier,target),target)
console.log('Trunk sweeps, glancing slowdown, overflight and escape passed')

// Exercise the preview integration with the original static obstacle resolver.
const Controller=Function('state','SkierController',
 src.slice(src.indexOf('class ForestSkierController'),src.indexOf('const skierController = new ForestSkierController'))+
 ';return ForestSkierController')(state,SkierController)
const rider=Object.assign(Object.create(Controller.prototype),skier)
state.forestGroup.resolveTrunks=collide
rider.position.set(10,0,0)
rider.velocity.set(50,0,0)
state.forestGroup.visible=false
assert.equal(rider._resolveObstacleMotion(14,0).x,14)
assert.equal(rider.velocity.x,50)
state.forestGroup.visible=true
assert.ok(rider._resolveObstacleMotion(14,0).x<12)
assert.ok(Math.abs(rider.velocity.length()-17)<1e-6)
rider.setStaticObstacleBoxes([{minX:10.8,maxX:11,minZ:-1,maxZ:1}])
assert.ok(rider._resolveObstacleMotion(14,0).blockedX)
console.log('Layer visibility and static obstacles passed')
