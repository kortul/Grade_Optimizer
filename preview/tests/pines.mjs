import * as T from 'three'
import {makeWinterPines} from '../winter-pines.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const src=readFileSync(new URL('../app.analysis.v78.1.js',import.meta.url),'utf8')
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
 assert.deepEqual([...positions(cards),...expected].sort((a,b)=>a-b),[3,15,20,90])
}
check(0,0,[3,15])
check(90,0,[90])
check(90,55,[90])
check(90,80,[])
check(90,55,[])
check(90,0,[90])
assert.ok(pines.mesh.geometry.attributes.normal.array.every(Number.isFinite))
console.log('Near/far transitions, cap, altitude and instance conservation passed')
