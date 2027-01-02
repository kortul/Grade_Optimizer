import {MeshStandardNodeMaterial} from 'three/webgpu'
import {positionWorld,texture} from 'three/tsl'

// World-space snow for the skier only. Keep engineering material slots and
// source UVs untouched, including meshes shared with the analysis view.
export function coverRideBanks(root,map,tileMeters){
  const swaps=[], replacements=new Map()
  function snow(source){
    if(source?.userData?.gradeOptimizerAngledBlackMaterial!==true)return source
    if(replacements.has(source))return replacements.get(source)
    const material=new MeshStandardNodeMaterial()
    for(const key of ['side','opacity','transparent','alphaTest','depthTest','depthWrite',
      'polygonOffset','polygonOffsetFactor','polygonOffsetUnits','wireframe'])material[key]=source[key]
    material.name='Ride bank snow'
    material.roughness=.96
    material.colorNode=texture(map,positionWorld.xz.div(tileMeters)).rgb
    replacements.set(source,material)
    return material
  }
  root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const original=mesh.material
    const next=Array.isArray(original)?original.map(snow):snow(original)
    if(Array.isArray(original)?next.every((m,i)=>m===original[i]):next===original)return
    mesh.material=next
    swaps.push({mesh,original,next})
  })
  return ()=>{
    for(const {mesh,original,next} of swaps)if(mesh.material===next)mesh.material=original
    for(const material of replacements.values())material.dispose()
    swaps.length=0
    replacements.clear()
  }
}
