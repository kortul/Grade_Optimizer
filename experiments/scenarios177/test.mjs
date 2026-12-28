import assert from 'node:assert/strict'
import {examples,create,edit,copy,compare,results,parse,validate,mismatch,number,date} from './model.mjs'
import {openStore} from './store.mjs'
import {readFileSync} from 'node:fs'
const [p,q,partial]=examples
const snapshot=JSON.stringify(examples)
const original=create(p,'Один')
const d=edit(original,p,'usable',75)
const sibling=create(q,'Два')
const clone=copy(d,'Три')
clone.overrides.usable=60
assert.notEqual(d.id,clone.id)
assert.equal(d.overrides.usable,75)
assert.deepEqual(edit(d,p,'usable',90).overrides,{})
assert.deepEqual(parse(JSON.stringify(d)),d)
for(const k of Object.keys(p.source)){
 const next={...p,source:{...p.source,[k]:'changed'}}
 assert.deepEqual(mismatch(sibling,q),[])
 assert.throws(()=>compare(next,null,d))
}
assert.deepEqual(mismatch(d,{...p,color:'red',title:'Новый вид'}),[])
assert.ok(mismatch(d,null).length)
assert.throws(()=>compare(p,d,sibling))
assert.equal(results(p,d).values.balance,-600)
assert.equal(results(p,d).values.outgoing,0)
assert.equal(results(p,d).values.fill,p.fill)
assert.equal(results(p,edit(d,p,'depth',0)).values.fill,undefined)
assert.match(results(partial).state,/Частичное/)
assert.equal(results({...p,cut:null}).values.available,undefined)
assert.equal(compare(p,null,d).find(x=>x.key==='incoming').percent,null)
assert.equal(compare(p,null,d).find(x=>x.key==='balance').diff,-1800)
assert.match(number(2.5),/2,5/)
assert.match(date(d.created),/\d+\.\d+\./)
for(const bad of [{version:2},{source:{}},{name:'<script>'},{name:'../x'},{units:{usable:'%',depth:'cm'}},{overrides:{depth:null}},{overrides:{usable:0}},{overrides:{depth:Infinity}},{overrides:{price:1}},{extra:1},{modified:'x'}])
 assert.throws(()=>validate({...d,...bad}))
for(const bad of ['{','null',' '.repeat(17000),'{"__proto__":{}}'])assert.throws(()=>parse(bad))
const db=await openStore()
assert.equal(db.persistent,false)
const t=await db.save(d)
await assert.rejects(db.save(d))
assert.deepEqual((await db.list()).rows[0].d,d)
await db.remove(d.id,t)
await assert.rejects(db.save(d,t))
assert.equal(JSON.stringify(examples),snapshot)
for(const f of ['app','model','store'])assert.doesNotMatch(readFileSync(new URL(f+'.mjs',import.meta.url),'utf8'),/fetch\(|localStorage|showDirectoryPicker|createWritable|saveProject|projectFolder|writeProject|\.\.\//)
const app=readFileSync(new URL('../../app.webgpu.v78.js',import.meta.url),'utf8')
for(const expr of ['usable=cut*P.usable,bal=usable-fill','Math.max(0,best.fill-best.usable)','Math.max(0,best.usable-best.fill)'])assert.ok(app.includes(expr))
console.log('Model, isolation, compatibility and fallback passed')
