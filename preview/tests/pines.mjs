import * as T from 'three'
import {makeWinterPines} from '../winter-pines.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const src=readFileSync(new URL('../app.analysis.v78.1.js',import.meta.url),'utf8')
assert.ok(src.includes("if(new URLSearchParams(location.search).get('winterPines')!=='0')"))
const trees=[3,15,20,90].map(x=>({x,y:0,z:0,billboardHeight:12,billboardWidth:6}))
const cards=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial(),4)
const pines=makeWinterPines(T,2)
const state={forestGroup:{updatePines:pines.update},billboardMeshes:[{mesh:cards,trees,offset:0}]}
const camera={position:new T.Vector3()}
let now=0
const step=Function('THREE','state','camera','performance',
 src.slice(src.indexOf('const forestUp='),src.indexOf('function disposeObjectTree(root)'))+
 ';return updateForestBillboards')(T,state,camera,{now:()=>now+=200})
function check(x,y,expected){
 camera.position.set(x,y,0)
 step()
 const positions=mesh=>Array.from({length:mesh.count},(_,i)=>mesh.instanceMatrix.array[i*16+12])
 assert.deepEqual(positions(pines.mesh),expected)
 assert.deepEqual([...positions(cards),...positions(pines.middle),...expected].sort((a,b)=>a-b),[3,15,20,90])
}
check(0,0,[3,15])
check(90,0,[90])
check(90,55,[90])
check(90,80,[])
check(90,55,[])
check(90,0,[90])
assert.ok(pines.mesh.geometry.attributes.normal.array.every(Number.isFinite))
console.log('Near/far transitions, cap, altitude and instance conservation passed')

// A tree leaving the detailed band stays volumetric at intermediate distances.
const forest=new T.Group()
forest.add(cards,pines.mesh,pines.middle)
function middle(distance,expected){
 camera.position.set(90+distance,0,0)
 step()
 const instances=[]
 forest.traverse(m=>{
   if(!m.isInstancedMesh)return
   for(let i=0;i<m.count;i++)instances.push({x:m.instanceMatrix.array[16*i+12],mesh:m})
 })
 assert.deepEqual(instances.map(t=>t.x).sort((a,b)=>a-b),[3,15,20,90])
 const tree=instances.find(t=>t.x===90).mesh
 if(expected==='card')assert.equal(tree,cards)
 else if(expected==='near')assert.equal(tree,pines.mesh)
 else {
   assert.notEqual(tree,cards)
   assert.ok(tree.geometry.attributes.position.count<pines.mesh.geometry.attributes.position.count/3)
 }
}
middle(55,'middle')
middle(44,'middle')
middle(30,'near')
middle(44,'near')
middle(120,'card')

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
assert.equal(dense.mesh.count,48)
assert.equal(dense.middle.count,144)
assert.equal(selected.size,192)
const bytes=[dense.mesh,dense.middle].reduce((n,m)=>n+m.instanceMatrix.array.byteLength+m.geometry.index.array.byteLength+
  Object.values(m.geometry.attributes).reduce((a,v)=>a+v.array.byteLength,0),0)
assert.ok(bytes<=160*1024)
console.log('Middle band, bark and dense forest budget passed',bytes,'bytes')
