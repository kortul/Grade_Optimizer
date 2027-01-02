import {MeshStandardNodeMaterial} from 'three/webgpu'
import {positionWorld,texture,vec3,vec4,normalView,normalMap,cameraViewMatrix,cameraPosition,reference,vec2} from 'three/tsl'

// World-space snow for the skier only. Keep engineering material slots and
// source UVs untouched, including meshes shared with the analysis view.
export function coverRideBanks(root,map,tileMeters,field=null,sun=null,cut=null){
  const swaps=[], replacements=new Map()
  function snow(source){
    const terrain=source?.userData?.gradeOptimizerTerrainTexture==='low-frequency-snow-albedo-only'
    const groomed=field&&source?.map&&source.normalMap&&source.userData?.gradeOptimizerSnowSurface==='corduroy'
    if(!groomed&&!terrain&&source?.userData?.gradeOptimizerAngledBlackMaterial!==true)return source
    if(replacements.has(source))return replacements.get(source)
    const material=new MeshStandardNodeMaterial()
    for(const key of ['side','opacity','transparent','alphaTest','depthTest','depthWrite',
      'polygonOffset','polygonOffsetFactor','polygonOffsetUnits','wireframe'])material[key]=source[key]
    if(cut)material.maskNode=cut.keepSurface()
    material.name='Ride bank snow'
    material.roughness=.96
    const base=texture(map,positionWorld.xz.div(tileMeters)).rgb
    // Cross the broad drifts with smaller, oblique wind-packed patches.
    const windUV=positionWorld.xz.add(positionWorld.zx.mul(.37)).div(5.2)
    const wind=texture(map,windUV).r
    material.colorNode=base.mul(wind.mul(.36).add(.69))
    material.roughnessNode=wind.mul(.24).add(.74)
    if(field){
      const large=texture(field,windUV.mul(.29)).r.sub(.5)
      const fine=texture(field,windUV.mul(1.63))
      const frost=large.mul(.23).add(fine.r.sub(.5).mul(.15))
      const drift=vec3(fine.g.sub(.5),0,fine.b.sub(.5))
      const detail=cameraViewMatrix.mul(vec4(drift,0)).xyz
      let surface=base, n=normalView
      if(groomed){
        material.name='Ride groomed snow'
        surface=texture(source.map).rgb
        n=normalMap(texture(source.normalMap))
      }
      material.colorNode=surface.mul(vec3(1.25,1.15,1.06).add(frost.mul(groomed ? .85 : 1.55)))
      const eye=cameraPosition.sub(positionWorld)
      const distance=eye.length()
      if(!groomed){
        // Broad changes in snow cover across the distant valley. A slow
        // second octave breaks the tile repetition without changing heights.
        const basin=texture(field,positionWorld.xz.mul(vec2(.0013,.0018))).r
        const distant=distance.smoothstep(130,660)
        const patch=basin.mul(.78).add(large.mul(.28)).smoothstep(.26,.55)
        const tint=patch.mix(vec3(.24,.36,.45),vec3(.99,1,1))
        material.colorNode=material.colorNode.mul(distant.mix(vec3(1),tint))
      }
      if(sun){
        // Each crystal occupies the same piece of snow as the camera moves.
        // Mip filtering and distance fade suppress sub-pixel glitter.
        const v=eye.normalize()
        const seed=fine.a
        const alignment=seed.mul(28).add(v.x.mul(12)).add(v.z.mul(17)).add(v.y.mul(7)).sin()
        const glint=alignment.smoothstep(.91,1).mul(seed.smoothstep(.60,.82))
          .mul(distance.smoothstep(5,20).oneMinus())
          .mul(reference('intensity','float',sun).clamp(0,1))
        material.emissiveNode=vec3(2.6,2.85,3.0).mul(glint)
      }
      material.normalNode=n.add(detail.mul(groomed ? .16 : .53)).normalize()
      material.roughnessNode=large.mul(.24).add(groomed ? .69 : .88).clamp(.48,.99)
    }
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
