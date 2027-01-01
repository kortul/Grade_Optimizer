import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as THREE from 'three'
import {applyStageOneSnowCorduroy} from '../stage-one-snow-materials.v1.js'
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const file=read('index.html').match(/data-module-url="\.\/([^"?]+)/)[1]
const source=read(file)
const fn=source.slice(source.indexOf('function makeSnowTextures('),source.indexOf('\n}',source.indexOf('function makeSnowTextures('))+2)
function generate(baseline=false){
 const document={createElement:()=>({getContext(){return {
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
  putImageData:image=>{this.pixels=image.data}
 }}})}
 return Function('THREE','document','getRendererMaxAnisotropy','baseline','let snowTextures;'+fn+';return makeSnowTextures(baseline)')(THREE,document,()=>4,baseline)
}
const textures=generate()
const {map,bump,slopesMap}=textures
const previous=generate(true)
assert.deepEqual(previous.map.image.pixels,map.image.pixels)
assert.notDeepEqual(previous.slopesMap.image.pixels,slopesMap.image.pixels)
assert.equal(previous.bump.image.pixels[0],170)
assert.equal(bump.image.pixels[0],158)
assert.deepEqual(slopesMap.image.pixels,generate().slopesMap.image.pixels)
assert.notDeepEqual(map.image.pixels,slopesMap.image.pixels)
assert.equal(slopesMap.repeat.y,bump.repeat.y)
assert.equal(bump.anisotropy,4)
for(let y=0;y<512;y+=8){
 const i=y*512*4
 assert.ok(bump.image.pixels[i]>bump.image.pixels[i+4*512*4])
}
const root=new THREE.Group()
for(const name of ['Slopes','Original Terrain','AngledSlopes']){
 const mesh=new THREE.Mesh(new THREE.PlaneGeometry(10,10),new THREE.MeshStandardMaterial({name}))
 mesh.rotation.x=-1.3
 root.add(mesh)
}
const positions=root.children.map(m=>m.geometry.attributes.position.array.slice())
applyStageOneSnowCorduroy(THREE,root,{map:slopesMap,bumpMap:bump})
root.children.forEach((m,i)=>{
 assert.deepEqual(m.geometry.attributes.position.array,positions[i])
 assert.equal(m.material.bumpMap,i===0?bump:null)
})
console.log('Winter texture repeatability, pitch, filtering, surface isolation and positions OK')

import {reviewViews} from '../snow-review.mjs'
const {curves}=JSON.parse(read('clients/alpine-resort/data/slope-curves.json'))
const {anchor,side,views}=reviewViews(THREE,curves)
assert.deepEqual(views.map(v=>v[0]),['Первое лицо','Третье лицо','Дрон','Обзор'])
assert.equal(new Set(views.map(([,eye])=>eye.toArray().join())).size,4)
assert.ok(Math.abs(views[0][1].y-anchor.y-1.65)<1e-6)
assert.ok(Math.abs(side.dot(views[0][2].clone().sub(anchor)))<1e-6)
assert.throws(()=>reviewViews(THREE,[{id:'a1',queue:'queue2',points:[[0,0,0]]}]))
assert.deepEqual(reviewViews(THREE,curves).views,views)
const field=textures.normal.image.data
assert.equal(field.length,512*512*4)
assert.ok(field[2]>236)
assert.ok((field[1+2*512*4]-128)*(field[1+6*512*4]-128)<0)
assert.deepEqual(textures.normal.repeat,slopesMap.repeat)
