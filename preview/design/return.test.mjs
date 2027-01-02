import test from 'node:test'
import assert from 'node:assert/strict'
import {remember} from './return.mjs'
test('One-time return: recover pose and layer, discard bad or unrelated sessions',async()=>{
  let click,show,value,applied,layer='queue2'
  const loading={style:{display:'flex'}}
  globalThis.document={addEventListener(_,fn){click=fn},querySelector:()=>loading}
  globalThis.sessionStorage={setItem(k,v){value=v},getItem(){return value??null},removeItem(){value=null}}
  globalThis.MutationObserver=class{constructor(fn){show=fn}observe(){}disconnect(){}}
  globalThis.location={search:'?returnG=1'}
  const xyz=[[5,6,7],[1,0,1]]
  const scene={pose:()=>xyz.map(a=>({toArray:()=>a,fromArray:v=>v})),apply(p){applied=p}}
  const host={project:()=>'alpine-resort',current:()=>layer,layer:l=>layer=l,render(){}}
  remember(scene,host)
  click({target:{closest:()=>true}})
  const original=value
  layer='queue1'
  loading.style.display='none'
  await show()
  assert.equal(layer,'queue2')
  assert.deepEqual(applied,xyz)
  assert.equal(value,null)
  applied=null
  value=original.replace('[5,6,7]','[5,null,7]')
  await show()
  assert.equal(applied,null)
  location.search='?returnG=10'
  value=original
  await show()
  assert.equal(applied,null)
})
