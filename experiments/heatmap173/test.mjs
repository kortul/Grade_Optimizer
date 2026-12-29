import assert from 'node:assert/strict'
import {frame,index} from '../sections184/core.mjs'
import {physical} from '../sections184/sources.mjs'
import {grid,probe,status,stats,section,refine} from './engine.mjs'
import {checked} from './contours.mjs'
const meta={frame,id:'test',unit:'m',revision:'a',publication:'1',design:'test'}
const mesh=v=>index(meta,Float64Array.from(v))
function rect(x,X,z,Z,y=0,other=false){
 const p=(a,b)=>[a,typeof y==='function'?y(a,b):y,b]
 const a=p(x,z),b=p(X,z),c=p(X,Z),d=p(x,Z)
 return (other?[a,b,d,d,b,c]:[a,b,c,c,d,a]).flat()
}
const plane=y=>mesh(rect(0,10,0,10,y)),A=plane(0),B=plane(5)
for(const d of [0,5,-5,1e-11]){
 const g=grid(A,plane(d),1),s=stats(g)
 assert(Math.abs(s.mean-d)<1e-12)
 assert.equal(s.valid,100)
 assert.equal(stats(g,10).mean,s.mean)
 assert.equal(stats(g,10).near,100)
 assert.equal(s.area[d>0?'positive':d<0?'negative':'zero'],100)
}
assert.equal(stats(grid(B,A,1)).bins[2].negative,100)
const ramp=plane(x=>x-5),r=grid(A,ramp,1)
assert.equal(stats(r).mean,0)
assert.equal(stats(r).area.positive,50)
const contours=checked(r,A,ramp,0)
assert(contours.length>0)
for(let i=0;i<contours.length;i+=7)assert.equal(contours[i+1],5)
const gap=mesh([...rect(0,10,0,4),...rect(0,10,6,10)])
assert.equal(probe(gap,B,[5,5]).state,'missingA')
assert.equal(probe(A,gap,[5,5]).state,'missingB')
assert.equal(stats(grid(A,gap,1)).unknown,20)
const hole=mesh([...gap.v,...rect(0,4,4,6),...rect(6,10,4,6)])
assert.equal(stats(grid(A,hole,1)).unknown,4)
const clipped=checked(grid(hole,ramp,1),hole,ramp,0)
for(let i=0;i<clipped.length;i+=7)assert(Math.max(clipped[i+2],clipped[i+5])<=4||Math.min(clipped[i+2],clipped[i+5])>=6)
for(const extra of [B.v,[5,0,0,5,20,5,5,0,10],[5,0,5,5,0,5,5,0,5]])
 assert.equal(probe(A,mesh([...A.v,...extra]),[5,5]).state,'ambiguous')
assert.equal(probe(A,mesh([...A.v,...A.v]),[5,5]).d,0)
const py=mesh([[0,0],[10,0],[10,10],[0,10]].flatMap(([x,z],i,a)=>[x,0,z,5,6,5,a[(i+1)%4][0],0,a[(i+1)%4][1]]))
const pyramid=grid(A,py,.1)
assert(Math.abs(stats(pyramid).mean*100-200)<.05)
assert.equal(probe(A,py,[5,5]).d,6)
assert.equal(stats(grid(A,plane(x=>Math.min(x,10)),1)).mean*100,500)
const prism=mesh([...rect(0,5,0,10,x=>x),...rect(5,10,0,10,x=>10-x)])
assert.equal(stats(grid(A,prism,1)).mean*100,250)
// Opposite diagonal creases cross at the centre. All corner differences equal 5.
const a=mesh(rect(0,10,0,10,(x,z)=>x===z?0:5))
const b=mesh(rect(0,10,0,10,(x,z)=>x===z?5:10,true))
const best=refine(a,b,stats(grid(a,b,1)).max,1,1)
assert.equal(best.d,10)
assert.equal(section(a,b,best,20,12).centre.d,10)
assert.equal(status(A,{...B,meta:{...meta,unit:'cm'}}),'incompatible')
assert.equal(status(A,null),'unsupported')
assert.equal(status(A,{...B,meta:{...meta,revision:'b'}},r),'stale')
assert.throws(()=>physical([0,0,0],{linearUnit:'m'}))
assert.equal(physical([0,100,0],{linearUnit:'cm',metersPerUnit:.01},[0,100,0])[1],2)
assert.equal(probe(A,{...B,displayLift:.1},[1,1]).d,5)
const far=y=>mesh(rect(1e6,1e6+10,-1e6,-1e6+10,y))
assert.equal(probe(far(1),far(6),[1e6+5,-1e6+5]).d,5)
console.log('Depth regressions passed')
