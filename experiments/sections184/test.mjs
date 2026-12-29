import assert from 'node:assert/strict'
import {frame,index,cut,at,compare,method,measure,reopen} from './core.mjs'
import {physical} from './sources.mjs'
const meta={frame,unit:'m',revision:'1',publication:'p',id:'test'}
const line=[[0,0],[10,0]]
const plane=(a,b,y=0,Y=y,z=0)=>{
  const p=[a,y,z-10],q=[a,y,z+10],r=[b,Y,z-10],s=[b,Y,z+10]
  return [...p,...q,...r,...q,...s,...r]
}
const profile=(v,l=line)=>cut(index(meta,new Float64Array(v)),l)
const ground=profile(plane(0,10)),area=v=>compare(ground,profile(v))
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-6,a+' != '+b)
near(at(ground,7),0)
near(at(profile(plane(0,10,2,12)),4),6)
near(area([...plane(0,5,0,4),...plane(5,10,4,0)]).positive,20)
near(area(plane(0,10,3)).net,30)
const c=area(plane(0,10,-2,2))
near(c.positive,5);near(c.negative,-5);near(c.net,0);near(c.zeros[0],5)
assert.deepEqual(c.max,[10,2]);assert.deepEqual(c.min,[0,-2])
const patches=[...plane(1,3,2),...plane(6,9,2)]
assert.deepEqual(area(patches).gaps,[[0,1],[3,6],[9,10]])
near(area(patches).known,5);near(area(patches).net,10)
assert.equal(area(patches).intervals.length,2)
assert.equal(at(profile(patches),4),null)
const wall=[4,0,-1,4,0,1,4,4,0]
assert.equal(profile(wall).walls.length,1)
assert.equal(at(profile([...wall,...plane(0,10)]),4),null)
near(area([...plane(0,10),...plane(2,4,2)]).known,8)
near(at(profile(plane(0,10,1,11),line.toReversed()),2),9)
assert.throws(()=>profile(plane(0,10),[line[0],line[0]]))
near(at(profile(plane(0,10),[[0,10],[10,-10]]),5),0)
near(at(profile(plane(0,10),[[0,10],[10,10]]),0),0)
near(area([...plane(0,10),2,1,0,4,3,0,3,0,0]).known,8)
near(area([...plane(0,10,1),...plane(0,10,1),1,1,0,1,1,0,1,1,0]).net,10)
const n=1e9
near(at(profile(plane(n,n+10,1,11,n),[[n,n],[n+10,n]]),3),4)
const m={linearUnit:'cm',metersPerUnit:.01,transform:{position:[0,.1,0]}}
assert.throws(()=>physical([0,1,2],{...m,metersPerUnit:1}))
assert.deepEqual(physical([0,100,200],m,[100,100,100]),[1,2,3])
assert.deepEqual(physical([5,8,0],{...m,cadBridge:{inverseApplied:true,workingGroups:[{originalScale:1000,originalOffset:[4,6,0]}]}}),[10,20,0])
const saved=JSON.parse(JSON.stringify({sources:[meta],method,line}))
assert.equal(reopen(saved,[meta]),'current')
assert.equal(reopen(saved,[{...meta,revision:'2'}]),'stale')
assert.equal(reopen(saved,[{...meta,frame:'other'}]),'blocked')
const dx=6/Math.tan(35*Math.PI/180)
const terrace=[...plane(0,dx,0,6),...plane(dx,dx+3,6)]
const p=profile(terrace,[[0,0],[dx+3,0]])
const face=measure([0,at(p,0)],[dx,at(p,dx)])
near(face.angle,35);assert.ok(face.length>10);near(at(p,dx+3),6)
const oblique=profile(terrace,[[dx,0],[dx+3,3]])
assert.ok(oblique.L>3);near(at(oblique,3),6)
near(compare({...ground,exaggeration:5},profile(plane(0,10,1))).net,10)
for(const y of [1,2,3])near(compare(ground,profile(plane(0,10,y))).net,10*y)
assert.throws(()=>compare(ground,{...ground,meta:{...meta,frame:'unknown'}}))
console.log('Section regressions passed')
assert.throws(()=>compare(ground,profile(plane(0,10),line.toReversed())))
