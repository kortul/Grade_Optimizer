import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as THREE from 'three'
import {applyStageOneSnowCorduroy} from '../stage-one-snow-materials.v1.js'
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const file=read('index.html').match(/data-module-url="\.\/([^"?]+)/)[1]
const source=read(file)
const fn=source.slice(source.indexOf('function makeSnowTextures()'),source.indexOf('\n}',source.indexOf('function makeSnowTextures()'))+2)
function generate(){
 const document={createElement:()=>({getContext(){return {
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
  putImageData:image=>{this.pixels=image.data}
 }}})}
 return Function('THREE','document','getRendererMaxAnisotropy','let snowTextures;'+fn+';return makeSnowTextures()')(THREE,document,()=>4)
}
const textures=generate()
const {map,bump,slopesMap}=textures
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
