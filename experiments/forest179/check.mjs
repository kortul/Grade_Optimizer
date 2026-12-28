import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {partition,choose} from './forest.js'
const file=readFileSync(new URL('./snapshot.json',import.meta.url))
const {trees,diagnostics}=JSON.parse(file)
test('published scene and settled placements',()=>{
 assert.equal(createHash('sha256').update(file).digest('hex'),'66ca72de7b39ba35bf579722e655d7531cac960ddeed739ce38b76b9086558b3')
 assert.equal(diagnostics.liftRouteCount,4)
 assert.equal(diagnostics.stageTwoAssetCount,1)
 assert.equal(trees.length,620)
 assert.equal(new Set(trees.map(t=>t[4])).size,8)
})
for(const size of [64,128,256,Infinity])test('one assignment and conservative extents '+size,()=>{
 const cells=partition(trees,size),assigned=cells.flatMap(c=>c.rows)
 assert.equal(assigned.length,trees.length)
 assert.deepEqual(new Set(assigned),new Set(trees))
 if(size===Infinity)assert.equal(cells.length,1)
 for(const {box,rows} of cells)for(const [x,y,z,h] of rows){
   for(const sign of [-1,1]){
    assert.ok(box.containsPoint({x:x+sign*.34*h,y,z:z+sign*.34*h}))
    assert.ok(box.containsPoint({x,y:y+h,z}))
   }
 }
})
test('hysteresis and profiles',()=>{
 assert.equal(choose(50,'standard',2),2)
 assert.equal(choose(48,'standard',2),1)
 assert.equal(choose(60,'standard',1),1)
 assert.equal(choose(63,'standard',1),2)
 assert.equal(choose(135,'presentation',null),3)
 assert.equal(choose(2000,'compatible',null),1)
 assert.equal(choose(.5,'presentation',3),0)
})
