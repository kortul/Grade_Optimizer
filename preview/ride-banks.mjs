import {snowShelter} from './snow-shelter.mjs'
import {deposition} from './snow-mantle.mjs?v=2'
import {MeshStandardNodeMaterial} from 'three/webgpu'
import {positionWorld,texture,vec3,vec4,normalView,normalMap,cameraViewMatrix,cameraPosition,reference,vec2,normalWorld} from 'three/tsl'

// World-space snow for the skier only. Keep engineering material slots and
// source UVs untouched, including meshes shared with the analysis view.
export function coverRideBanks(root,map,tileMeters,field=null,sun=null,cut=null){
  const swaps=[], replacements=new Map()
  const deposits=field?deposition():null
  const shelter=field&&sun&&cut?snowShelter(sun):null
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
      const eye=cameraPosition.sub(positionWorld)
      const distance=eye.length()
      const v=eye.normalize()
      // Warp in metres, independent of the skier. Sample a second orientation
      // and use the snow height to offset the apparent bed at grazing angles.
      const basinUV=positionWorld.xz.mul(.0127)
      const terrainNoise=texture(deposits,basinUV)
      const warp=terrainNoise.ra.sub(.5)
      const q=positionWorld.xz.add(warp.mul(1.7))
      const blanket=texture(deposits,vec2(q.x.add(q.y.mul(.54)),q.y.sub(q.x.mul(.54))).div(31.7))
      const bed=texture(deposits,q.div(8.7))
      const parallax=v.xz.div(v.y.abs().max(.36)).mul(bed.r.sub(.42))
        .mul(groomed ? .062 : .14).mul(distance.smoothstep(6,23).oneMinus())
      const displaced=q.add(parallax)
      const relief=texture(deposits,displaced.div(8.7))
      const alternate=texture(deposits,vec2(displaced.x.sub(displaced.y),displaced.x.add(displaced.y)).div(6.31))
      const granules=texture(deposits,vec2(displaced.y,displaced.x.negate()).div(1.37))

      const terrainLight=shelter?.sample??vec3(0)
      const pocket=terrainLight.r
      const rim=terrainLight.g.smoothstep(.04,.94)
      const shadeSun=terrainLight.b
      const loose=blanket.r.mul(.64).add(relief.r.mul(.36)).add(pocket.mul(.09)).smoothstep(.34,.59)
      const cover=loose.mul(.57).add(rim.mul(.94)).clamp(0,1)
      const crust=relief.a.mul(.6).add(blanket.a.mul(.4)).smoothstep(.36,.68).mul(loose.oneMinus())
      // Illustrative wind-polished glaze. No change to friction or grading.
      const exposed=normalWorld.y.abs().oneMinus().mul(1.2).min(.14)
      const ice=terrainNoise.r.mul(.26).add(blanket.r.mul(.42)).add(alternate.r.mul(.22))
        .add(relief.r.mul(.10)).add(exposed).sub(pocket.mul(.15)).smoothstep(.54,.65)
        .mul(rim.oneMinus())
      const roughSnow=ice.oneMinus()
      const amount=roughSnow.mul(groomed?loose.mul(.68).add(.26).add(rim.mul(.65)).min(1.09):loose.mul(.48).add(.65))
      const slopes=relief.gb.sub(.5).mul(.71).add(alternate.gb.sub(.5).mul(.58)).add(vec2(granules.b.negate().add(.5),granules.g.sub(.5)).mul(.72))
        .add(blanket.gb.sub(.5).mul(.48)).mul(amount)
      const powderNormal=cameraViewMatrix.mul(vec4(slopes.x,0,slopes.y,0)).xyz
      let surface=base, n=normalView
      if(groomed){
        material.name='Ride groomed snow'
        surface=cover.max(ice).mix(texture(source.map).rgb,base)
        n=cover.max(ice).mix(normalMap(texture(source.normalMap)),normalView)
      }
      // Cool the pockets below the wind lips and light the exposed shoulders.
      const shade=relief.r.sub(.43).mul(.59).add(granules.r.sub(.44).mul(.54))
        .add(blanket.r.sub(.43).mul(.36)).mul(amount)
      const occlusion=shade.min(0).mul(vec3(1.1,.81,.45))
      material.colorNode=surface.mul(vec3(1.49,1.37,1.26).add(frost.mul(.85))
        .add(shade).add(occlusion).sub(vec3(.16,.064,.012).mul(crust)))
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
        // Approximate self-shading of the small ridges unresolved by the sun shadow map.
        const light=reference('position','vec3',sun).sub(reference('position','vec3',sun.target)).normalize()
        const rake=slopes.dot(light.xz).mul(reference('intensity','float',sun).clamp(0,1))
        const hollow=relief.r.mul(.6).add(granules.r.mul(.4)).smoothstep(.24,.45).oneMinus().mul(amount)
        material.colorNode=material.colorNode.mul(vec3(1.09,1.08,1.06)
          .add(rake.mul(.98)).sub(vec3(.39,.30,.18).mul(hollow)).max(.24))
        const direct=reference('intensity','float',sun).clamp(0,1)
        const lee=shadeSun.mul(direct)
        const sky=vec3(1).sub(vec3(.39,.30,.18).mul(pocket))
          .mul(vec3(1).sub(vec3(.54,.42,.26).mul(lee)))
        const flecks=granules.a.sub(.5).mul(.52).mul(amount)
        const ridge=relief.r.smoothstep(.42,.64).mul(amount)
        material.colorNode=material.colorNode.mul(sky)
          .mul(vec3(1.06,1.05,1.04).add(flecks).add(ridge.mul(.22)))
        const seed=fine.a
        const alignment=seed.mul(28).add(v.x.mul(12)).add(v.z.mul(17)).add(v.y.mul(7)).sin()
        const glint=alignment.smoothstep(.94,1).mul(seed.smoothstep(.66,.88)).mul(lee.oneMinus())
          .mul(distance.smoothstep(5,20).oneMinus())
          .mul(reference('intensity','float',sun).clamp(0,1))
        material.emissiveNode=vec3(2.6,2.85,3.0).mul(glint)
      }
      const grazing=v.dot(normalWorld).abs().oneMinus().pow(3)
      const glaze=vec3(.32,.61,.82).add(grazing.mul(.42)).add(granules.r.sub(.5).mul(.13))
      material.colorNode=ice.mix(material.colorNode,glaze)
      if(source.userData?.gradeOptimizerAngledBlackMaterial){
        const ledge=normalWorld.y.abs().add(relief.r.sub(.5).mul(.12)).smoothstep(.77,.98)
        material.colorNode=material.colorNode.mul(ledge.mix(vec3(.22,.31,.39),vec3(.86,.92,.99)))
      }
      material.normalNode=n.add(detail.mul(groomed ? .16 : .53)).add(powderNormal).normalize()
      material.roughnessNode=ice.mix(loose.mul(.27).add(.68).sub(crust.mul(.36)).clamp(.34,.99),granules.r.mul(.14).add(.13))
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
  const restore=()=>{
    shelter?.dispose()
    deposits?.dispose()
    for(const {mesh,original,next} of swaps)if(mesh.material===next)mesh.material=original
    for(const material of replacements.values())material.dispose()
    swaps.length=0
    replacements.clear()
  }
  restore.update=shelter?.update
  return restore
}
