import {readFileSync} from 'node:fs'
import {physical} from './model.js'
import {decode} from './terrain.js'
import test from 'node:test'
import assert from 'node:assert/strict'
const read=p=>readFileSync(new URL('../../clients/alpine-resort/'+p,import.meta.url))
const {assets}=JSON.parse(read('scene.json'))
const {slopes}=JSON.parse(read('slope-optimization.json'))
// Check physical alignment independently of screen projection. Find the nearest
// vertical mesh intersection at each sampled published Left / Right coordinate.
function error({points,faces},[x,y,z]){
 let best=Infinity
 for(const [i,j,k] of faces){
  const a=points[i],b=points[j],c=points[k]
  if(x<Math.min(a[0],b[0],c[0])||x>Math.max(a[0],b[0],c[0])||
     z<Math.min(a[2],b[2],c[2])||z>Math.max(a[2],b[2],c[2]))continue
  const dx=b[0]-a[0],dz=b[2]-a[2],u=c[0]-a[0],v=c[2]-a[2],det=dx*v-dz*u
  if(!det)continue
  const s=((x-a[0])*v-(z-a[2])*u)/det,t=(dx*(z-a[2])-dz*(x-a[0]))/det
  if(s<0||t<0||s+t>1)continue
  best=Math.min(best,Math.abs(a[1]+s*(b[1]-a[1])+t*(c[1]-a[1])-y))
 }
 return best
}
test('stage mesh registration against real boundary probes',async()=>{
 const models=[]
 for(const id of ['slopes_stage1','stage_2']){
  const asset=assets.find(a=>a.id===id)
  const mesh=await decode(Uint8Array.from(read(asset.file)).buffer,asset)
  models.push(mesh)
  const errors=[]
  for(const r of slopes.map(physical).filter(r=>(r.queue==='queue2')===(id==='stage_2'))){
   for(const side of ['left','right']){
    const pts=r[side].points
    for(const f of [.25,.5,.75]){
     const p=pts[Math.floor(f*pts.length)]
     errors.push(Math.min(...models.map(m=>error(m,p))))
    }
   }
  }
  errors.sort((a,b)=>a-b)
  console.log(id,mesh.points.length,mesh.faces.length,errors.length,errors.filter(e=>e<.01).length,errors[Math.floor(errors.length/2)],errors.at(-1))
  assert.ok(errors.at(-1)<.06)
 }
})
