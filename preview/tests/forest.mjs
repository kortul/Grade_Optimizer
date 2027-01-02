import {parkingMask} from '../parking-clearance.mjs'
import * as T from 'three'
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js'
import {readFileSync as file} from 'node:fs'
import {activePistes,sampleForest} from '../forest-grid.mjs'
import {buildLiftTreeExclusionLookup,isTreePointInLiftClearance} from '../forest-clearance.v1.js'
import assert from 'node:assert/strict'
process.chdir(new URL('../',import.meta.url).pathname)
const dir='clients/alpine-resort/'
const manifest=JSON.parse(file(dir+'scene.json'))
const lifts=buildLiftTreeExclusionLookup(JSON.parse(file(dir+'data/ski-lifts.json')),{minX:0,minZ:0})
function load(path,meta){
 const root=new FBXLoader().parse(new Uint8Array(file(path)).buffer,'')
 const bridge=meta?.mayaExport?.cadBridge
 if(bridge?.inverseApplied){
   const {originalOffset:o,originalScale:s}=bridge.workingGroups.find(g=>g.originalOffset?.length===3&&g.originalScale>0)
   const seen=new Set()
   root.traverse(n=>{
    if(!n.isMesh||seen.has(n.geometry))return
    seen.add(n.geometry)
    const p=n.geometry.attributes.position
    for(let i=0;i<p.count;i++)p.setXYZ(i,(p.getX(i)-o[0])*s,(p.getY(i)-o[1])*s,(p.getZ(i)-o[2])*s)
    n.geometry.computeBoundingBox()
   })
 }
 if(meta){
   root.scale.fromArray(meta.transform.scale)
   root.position.fromArray(meta.transform.position)
   root.rotation.set(...meta.transform.rotation)
 }else root.scale.multiplyScalar(.01)
 root.updateMatrixWorld(true)
 return root
}
const terrain=load('assets/real-terrain.fbx'),bounds=new T.Box3().setFromObject(terrain)
const assets=manifest.assets.filter(a=>['stage_2','slopes_stage1'].includes(a.id)).map(meta=>({meta,root:load(dir+meta.file,meta)}))
const src=file('app.analysis.v78.1.js','utf8')
const extract=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)))
const place=Function('THREE',extract('const DEFAULT_FOREST_EDGE_DENSITY','const FOREST_EDGE_MAX_DISTANCE_METERS')+extract('function normalizeForestEdgeDensity','const state =')+extract('function forestPlacementRandom','function loadAiPineTextures')+';return buildSlopeEdgeTreePlacements')(T)
let first
const slopes=JSON.parse(file(dir+'slope-optimization.json')).slopes
function check(trees,layer){
 let hits=0,near=0
 for(const s of slopes){
   if(layer==='queue1'&&s.queue==='queue2')continue
   const poly=s.left.points.concat([...s.right.points].reverse())
   const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[2])
   const [l,r,b,t]=[Math.min(...xs)-5.1,Math.max(...xs)+5.1,Math.min(...zs)-5.1,Math.max(...zs)+5.1]
   for(const {x,z} of trees){
     if(x<l||x>r||z<b||z>t)continue
     let inside=false,min=Infinity
     for(let i=0,j=poly.length-1;i<poly.length;j=i++){
       const [a,,c]=poly[i],[u,,v]=poly[j]
       if((c>z)!==(v>z)&&x<a+(u-a)*(z-c)/(v-c))inside=!inside
       const f=Math.min(1,Math.max(0,((x-a)*(u-a)+(z-c)*(v-c))/((u-a)**2+(v-c)**2||1)))
       min=Math.min(min,(a+f*(u-a)-x)**2+(c+f*(v-c)-z)**2)
     }
     if(inside)hits++
     if(min<5.09**2)near++
   }
 }
 assert.equal(hits,0); assert.equal(near,0); console.log(layer,'piste hits',hits,'near',near)
}
for(const layer of ['queue1','queue2']){
 const pistes=activePistes(assets,layer)
 assert.equal(pistes.length,layer==='queue1'?1:2)
 const start=performance.now()
 const points=sampleForest(T,terrain,bounds,pistes,15).filter(p=>p.edgeDistance<=135&&!isTreePointInLiftClearance(p.x,p.z,lifts))
 const trees=place(points,manifest.forestEdgeDensity,[],bounds.max.y)
 console.log(layer,points.length,trees.length,Math.round(performance.now()-start),'ms',trees.filter(t=>t.y<50).length,'below 50m')
 check(trees,layer)
 assert.ok(trees.length>1000)
 assert.deepEqual(trees,place(points,manifest.forestEdgeDensity,[],bounds.max.y))
 assert.equal(place(points,0,[],bounds.max.y).length,0)
 if(first)assert.notDeepEqual(first,trees)
 else first=trees
}
const buildings=manifest.assets.filter(a=>['skicenter','spa'].includes(a.id)).map(meta=>({id:meta.id,meta,root:load(dir+meta.file,meta)}))
const state={slopeOptimizationData:{slopes},treeAreas:manifest.treeAreas,forestEdgeDensity:manifest.forestEdgeDensity,baseTerrain:terrain,skiLiftsData:JSON.parse(file(dir+'data/ski-lifts.json')),importedAssets:[...assets,...buildings]}
state.parkingCurvesData=JSON.parse(file(dir+'data/parking-curves.json'))
const mask=parkingMask(state.parkingCurvesData)
const square=[[0,0,0],[32,0,0],[32,0,32],[0,0,32]]
for(const closed of [true,false]){
 const test=parkingMask({curves:[{points:square,closed}]})
 assert.equal(test(16,16),closed)
 assert.equal(test(0,16),closed)
 assert.ok(test(16,4))
 assert.ok(!test(16,-7))
}
const api={parkingMask,THREE:T,state,buildLiftTreeExclusionLookup,isTreePointInLiftClearance,activePistes,sampleForest,
  clearTestForest(){},DEMO_TREES_DISABLED:false,isStageTwoForestAsset:a=>a.meta.phase==='stage_2'}
const at=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)))
function runtime(s){
 const parts=[at(s,'const DEFAULT_FOREST_EDGE_DENSITY','const state =').split('\n').filter(l=>l.startsWith('const FOREST_')||l.startsWith('const DEFAULT_FOREST_')).join('\n'),
 at(s,'function normalizeForestEdgeDensity','const state ='),
 at(s,'let forestPlacementCache','function loadAiPineTextures'),
 at(s,'const SKI_CENTER_TREE_CLEARANCE_METERS','function buildTestForest'),
 at(s,'function isImportedAssetInScenePhase','function hasQueue2SceneAssets'),
 at(s,'function buildTestForest','// Fence generation includes')+'return trees;}']
 return Function(...Object.keys(api),parts.join('\n')+';return buildTestForest')(...Object.values(api))
}
for(const s of process.argv[2]?[file(process.argv[2],'utf8'),src]:[src]){
 const build=runtime(s)
 let firstLayout
 for(const layer of ['queue1','queue2','queue1']){
   state.sceneLayer=layer
   for(const a of assets)a.root.visible=a.meta.phase==='stage_1'||layer==='queue2'
   const trees=build({reusePlacements:true})
   console.log('runtime',layer,trees.length,trees.filter(t=>t.edgeSprite&&t.y<50).length,'low')
   const added=trees.filter(t=>t.pocket)
   const lowerA=added.filter(t=>t.x>380&&t.x<610&&t.z> -1100&&t.z< -880)
   console.log('infill',added.length,'lower A sector',lowerA.length)
   if(s===src)assert.ok(lowerA.length>0)
   if(s===src){
     if(!firstLayout)firstLayout=trees
     else if(layer==='queue1')assert.deepEqual(trees,firstLayout)
     else {
       const keys=new Set(trees.map(t=>t.x+':'+t.z))
       const changed=firstLayout.filter(t=>!keys.has(t.x+':'+t.z)).length
       console.log('changed positions',changed)
       assert.ok(changed>0)
     }
     assert.ok(!trees.some(t=>mask(t.x,t.z)))
     check(trees,layer)
     assert.ok(!trees.some(t=>isTreePointInLiftClearance(t.x,t.z,lifts)))
     assert.deepEqual(trees,build({reusePlacements:true}))
   }
 }
}

// Exercise the layer transition, rebuild and real checkbox handler without a GPU.
for(const disabled of [false,true])for(const preference of [true,false]){
 const current={sceneLayer:'queue1',forestGroup:{},treesVisible:preference&&!disabled}
 const input={},writes=[]
 const {change,apply,sync}=Function('state','treesLayerVisibilityInput','DEMO_TREES_DISABLED','localStorage','TREE_VISIBILITY_STORAGE_KEY',
   at(src,'function syncTreesVisibility','function getSafetyFenceCenterlineRecords')+
   'return {apply:applyTreesVisibility,sync:syncTreesVisibility,change(layer){'+
   at(src,'  const previousLayer=state.sceneLayer;','    state.curves=null;')+
   '}syncTreesVisibility()}}')(current,input,disabled,{setItem:(k,v)=>writes.push(v)},'trees')
 for(const layer of ['original','queue2','original','queue1','queue2']){
   change(layer)
   const blocked=disabled||layer==='original'
   const visible=!blocked&&preference
   assert.equal(current.forestGroup.visible,visible)
   assert.equal(input.checked,visible)
   assert.equal(input.disabled,blocked)
   current.forestGroup={}
   sync()
   if(blocked)apply(!preference)
   assert.equal(current.forestGroup.visible,visible)
   assert.equal(current.treesVisible,preference&&!disabled)
   assert.equal(input.checked,visible)
   assert.deepEqual(writes,[])
 }
 if(!disabled){
   apply(!preference)
   change('original')
   change('queue1')
   assert.equal(current.forestGroup.visible,!preference)
   assert.deepEqual(writes,[String(!preference)])
 }
}
console.log('Tree layer transitions OK')
