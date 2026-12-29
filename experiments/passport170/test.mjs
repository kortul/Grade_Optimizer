import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {catalog,profile,pick} from './model.js'
import {classifySlopeDifficulty as local,classifySlopeRouteDifficulty as route} from '../../slope-difficulty.v1.js'
import {shared} from '../../scripts/queue2-geometry.mjs'
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
const {slopes}=JSON.parse(read('../../clients/alpine-resort/slope-optimization.json'))
const make=points=>profile({curve:{id:'sample',points}})
const edge=q=>catalog([],slopes,q,true)
test('analysis copy matches the active source, production import remains unchanged',()=>{
 const path=read('../../index.html').match(/data-module-url="\.\/([^?"]+)/)[1]
 const app=read('../../'+path)
 const code=read('./analysis.js')
 assert.ok(app.includes(code.slice(code.indexOf('function slopePointAtDistance'),code.indexOf('export {')).trim()))
 assert.ok(app.includes(code.match(/^const SLOPE_ANALYSIS_INTERVAL_METERS = .*?;/m)[0]))
 assert.ok(!read('../../index.html').includes('passport170'))
})
test('raw plan versus 3D, repeated sample, descent and station roundtrip',()=>{
 const points=[[0,0,0],[3,4,0],[3,4,0],[3,4,6]]
 for(const axis of [points,points.toReversed()]){
  const m=make(axis)
  assert.equal(m.s,9)
  assert.equal(m.analysis.totalLengthMeters,11)
  assert.equal(m.drop,4)
  assert.equal(m.at(6).h,6)
  assert.deepEqual(m.at(7.5).p,[1.5,2,0])
  assert.equal(pick(m.nodes,([x,y,z])=>[10*x,10*z],15,0),7.5)
  assert.equal(m.widths.length,0)
 }
 assert.throws(()=>make([[1,2,3],[1,2,3]]))
 assert.throws(()=>make([[1,2,3],[1,0,3]]))
})
test('partial elevation never counted as zero or bridged',()=>{
 const m=make([[0,10,0],[10,9,0],[20,null,0],[30,0,0],[40,0,0]])
 assert.equal(m.analysis,null)
 assert.equal(m.at(20),null)
 assert.equal(m.at(4).h,null)
 assert.equal(m.covered,20)
 assert.equal(m.sustained(0,30),null)
 assert.equal(m.sustained(30,10),0)
 assert.equal(m.sustained(30,20),null)
 assert.throws(()=>make([[0,0,0],[NaN,4,0],[10,1,1]]))
})
test('PR 195 thresholds, unequal lengths, cumulative tolerance and mean floor',()=>{
 for(const [a,c] of [[8.5,'green'],[14,'blue'],[21.8,'red']]){
  assert.equal(local(a),c)
  assert.notEqual(local(a+.00001),c)
 }
 assert.equal(route({blue:9,red:6,black:5}),'green')
 assert.equal(route({blue:9,red:6,black:5.000001}),'blue')
 assert.equal(route({black:20},'red'),'red')
 const m=make([[0,0,0],[20,0,0],[24,-3,0]])
 assert.equal(m.analysis.difficultyShares.black,20)
 assert.equal(m.analysis.routeDifficulty,'blue')
 assert.equal(m.at(22).section.difficulty,'black')
 const reversed=make([[24,-3,0],[20,0,0],[0,0,0]])
 assert.equal(reversed.analysis.difficultyShares.blue,80)
 assert.equal(reversed.at(22).section.difficulty,'blue')
})
test('duplicate display labels and shared selection keep distinct contexts',()=>{
 const curves=['queue1','queue2','shared'].map((queue,i)=>({queue,id:'curve'+i,name:'A1'}))
 const a=catalog(curves,[],'queue1'),b=catalog(curves,[],'queue2')
 assert.deepEqual(a.map(c=>c.curve.id),['curve0','curve2'])
 assert.deepEqual(b.map(c=>c.curve.id),['curve1','curve2'])
 assert.equal(new Set([...a,...b].map(c=>c.key)).size,4)
})
test('published pairs across both queues including H1–H5',()=>{
 const a=edge('queue1'),b=edge('queue2')
 assert.equal(a.length,22)
 assert.equal(b.length,44)
 assert.equal(b.filter(t=>t.owner==='queue2').length,27)
 assert.deepEqual(b.filter(t=>t.owner==='shared').map(t=>t.curve.name).sort(),[...shared].sort())
 for(const item of [...a,...b]){
  const m=profile(item)
  assert.ok(m.s>0&&m.analysis)
  if(item.owner==='queue2')assert.equal(m.widths.length,item.r.left.points.length)
 }
 const h=a.find(i=>i.curve.id==='h1')
 const m=profile(h)
 assert.equal(m.widths.length,457)
 for(const row of m.widths)assert.deepEqual(m.at(row.s).p,row.l)
 assert.equal(profile({...h,r:{...h.r,right:{points:h.r.right.points.toReversed()}}}).widths.length,0)
 assert.equal(profile({...h,r:null}).widths.length,0)
})
test('paired stations on descending and ascending source axes, changed geometry rejected',()=>{
 const r={...slopes[0],left:{points:[[0,1,1],[3,1,1],[5,1,1]]},right:{points:[[0,1,-1],[3,1,-1],[5,1,-1]]},
  centerlineRange:{startFraction:0,endFraction:1,endDistanceMeters:5},
  boundaryGeneration:{...slopes[0].boundaryGeneration,diagnostics:{validStations:3,sampledStations:3,minimumMeasuredWidthMeters:2,maximumMeasuredWidthMeters:2}}}
 for(const end of [0,2]){
  const curve={points:[[0,1,0],[5,end,0]]}
  assert.equal(profile({curve,r}).widths[1].s,end?2:3)
  assert.equal(profile({curve:{points:[[0,1,3],[5,end,3]]},r}).widths.length,0)
 }
})
test('no automatic storage or project writes',()=>{
 for(const file of ['app','view','model','analysis']){
  assert.doesNotMatch(read('./'+file+'.js'),/localStorage|indexedDB|sendBeacon|writeFile|method\s*:\s*['"](POST|PUT|PATCH|DELETE)/i)
 }
})
const source=new URL('../../clients/alpine-resort/data/slope-curves.json',import.meta.url)
test('complete checkout: actual published axes and resolved ownership',{skip:!existsSync(source)},()=>{
 const {curves}=JSON.parse(readFileSync(source))
 for(const q of ['queue1','queue2']){
  const list=catalog(curves,slopes,q)
  assert.equal(list.length,q==='queue1'?22:44)
  assert.equal(list.filter(i=>i.owner==='shared').length,17)
  for(const item of list){
   assert.ok(item.r)
   const m=profile(item)
   assert.ok(m.analysis)
   if(item.owner==='queue2')assert.equal(m.widths.length,item.r.left.points.length)
  }
 }
})
test('archived A1 axis and its controlled gap remain distinct from the current publication',()=>{
 const {centre}=JSON.parse(read('../../assets/bak/slope1.curves.json'))
 const m=make(centre)
 assert.ok(m.reverse&&m.analysis.totalLengthMeters>m.s)
 assert.equal(m.at(0).i,centre.length-1)
 const broken=make(centre.map((p,i)=>i===80?[p[0],null,p[2]]:p))
 assert.equal(broken.analysis,null)
 assert.equal(broken.at(broken.nodes.find(n=>n.i===80).s),null)
})
test('Stage 1 removes the display lift once, composite edges are physical already',()=>{
 for(const q of ['queue1','queue2']){
  const item=edge(q).find(t=>t.owner===q)
  const original=slopes.find(r=>r.id===item.r.id)
  assert.equal(item.curve.points[0][1],original.left.points[0][1]-(q==='queue1' ? 0.1 : 0))
 }
})
for(const id of ['f2','f3'])test(id+' exact final ownership station',()=>{
 const {curves}=JSON.parse(readFileSync(source))
 const item=catalog(curves,slopes,'queue2').find(i=>i.r?.name.toLowerCase()===id)
 const m=profile(item),n=item.r.left.points.length
 console.log(id,m.s*(n-1)/(n-1)-m.s)
 assert.equal(m.widths.length,n)
 assert.equal(m.widths.at(-1).s,m.s)
})
