import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {profile} from '../passport170/model.js'
import {prepare,screen,defaults,crossing} from './screen.js'
const make=ps=>prepare(profile({curve:{points:ps.map(([x,y])=>[x,y,0])}}))
const line=[[0,100],[7,93],[7,93],[123, -23]]
test('descending and reversed, duplicates, irregular stations',()=>{
 for(const a of [line,line.toReversed()])for(const w of make(a).grades){
  assert.equal(w.min.deg,45);assert.equal(w.max.g,100)
 }
})
test('signed uphill with fixed travel direction',()=>{
 const m=make(line).m
 const grades=prepare({...m,at:s=>({p:[s,s,0]})}).grades
 assert.equal(grades[0].min.g,-100)
})
test('short windows',()=>{
 for(const s of [19,49,99])for(const g of make([[0,1],[s,0]]).grades)assert.equal(!!g.min,s>=g.d)
})
test('gaps and absent endpoints',()=>{
 for(const a of [[[0,1],[11,null],[20,0],[22,0]],[[0,null],[10,10],[25,2]]])
 assert.equal(make(a).grades[0].min,undefined)
})
test('exact minimum, adjacent flats, and local reversal',()=>{
 const data=make([[0,50],[5,50],[10,50],[20,60],[50,0]])
 const hits=screen(data).hits
 assert.equal(hits.find(x=>x.type==='Пологий').length,10)
 assert.equal(hits.find(x=>x.type==='Обратный').low,-100)
 assert.ok(screen(make([[0,1],[20,1],[40,1]])).hits.some(x=>x.low===0))
})
test('transition',()=>assert.equal(screen(make([[0,20],[20,0],[40,0]])).hits.find(x=>x.delta).delta,-45))
test('paired edges and downhill sign with reversed source',()=>{
 for(const reverse of [false,true]){
  const m=make(line).m
  m.reverse=reverse
  m.widths=[40,20,40].map((w,i)=>({s:20*i,w,l:[0,0,0],b:[0,2,0]}))
  const hits=screen(prepare(m),{...defaults,cross:10}).hits
  assert.equal(hits.find(x=>x.type==='Поперечный').value,reverse?-10:10)
  assert.equal(hits.find(x=>x.type==='Сужение').loss,50)
 }
})
test('fold, incomplete, zero width',()=>{
 const r=JSON.parse(readFileSync('../../clients/alpine-resort/slope-optimization.json')).slopes.find(x=>x.id==='stage2_f2')
 const curve=JSON.parse(readFileSync('../../clients/alpine-resort/data/slope-curves.json')).curves.find(x=>x.name==='F2')
 assert.ok(profile({r,curve}).widths.length)
 for(const op of [a=>a.pop(),a=>a[1]=r.left.points[1],a=>[a[1],a[2]]=[a[2],a[1]]]){
  const copy=structuredClone(r);op(copy.right.points);assert.equal(profile({r:copy,curve}).widths.length,0)
 }
})
test('line intersection and separated crossing',()=>{
 const check=y=>crossing([[0,0,0],[2,0,0]],[[1,y,-1],[1,y,1]],true)
 assert.equal(check(0),'intersection');assert.equal(check(5),'separated');assert.equal(check(null),'plan only')
})
test('no project storage',()=>{
 for(const f of ['worker','screen','ui'])assert.doesNotMatch(readFileSync(f+'.js','utf8'),/localStorage|indexedDB|sendBeacon|writeFile|POST|PATCH/)
})
test('a different publication cannot reuse cached measurements',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response('{}'))
 await assert.rejects(import('./worker.js'),/revision/)
})
test('real report has 49 axes, both queues and complete own widths',()=>{
 const {routes}=JSON.parse(readFileSync('report.json'))
 assert.equal(new Set(routes.map(r=>r.key)).size,66)
 assert.equal(new Set(routes.map(r=>JSON.parse(r.key)[3])).size,49)
 assert.equal(routes.filter(r=>r.owner==='queue2'&&r.minimum).length,27)
 assert.ok(routes.every(r=>r.grades.every(g=>g.status==='full')))
})
