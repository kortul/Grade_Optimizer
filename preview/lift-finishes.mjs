import {DataTexture,MeshStandardNodeMaterial,SRGBColorSpace,RepeatWrapping,LinearMipmapLinearFilter,LinearFilter} from 'three/webgpu'
import {positionGeometry,texture,vec2,normalView,positionViewDirection} from 'three/tsl'

// Preview finishes for the current untextured Maya lift templates. Each
// template uses one material per existing slot across all instances and LODs.
const finishes={
  SkiChair_Chair:              ['chair',    0xb9c6cd,.42,.27],
  SkiChair_PillarsBig:         ['tower',    0xc3cdd0,.48,.34],
  TopRestaraunt_Metal:         ['steel',    0xa2adb7,.46,.32],
  Gondola_RedPaint:            ['enamel',   0xd83929,.28,.14],
  GondolaStation_BlackPlastic: ['trim',     0x344454,.58,.02],
  GondolaStation_Concrete:     ['concrete', 0xb2b1ab,.95,0],
  GondolaStation_MetalBrush:   ['steel',    0xd8dfe3,.34,.36],
  GondolaStation_DarkGlass:    ['glass',    0x39657c,.16,.12]
}

// Bake fine wear once rather than evaluating noise per fragment. Heights
// describe paint bands within each mesh, never world-space elevations.
function bakeFinish(kind,base){
  const w=128,h=256,pixels=new Uint8ClampedArray(w*h*4)
  let seed=34112
  const grain=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296-.5)
  for(let y=0;y<h;y++){
    const brush=grain()*10
    for(let x=0;x<w;x++){
      let tint=base,light=1,noise=grain()*9+brush
      if(kind==='tower'){
        if(y<16)tint=0x46525b
        if(y>=16&&y<29)tint=0xef5924
        if(y===18||y===26)tint=0xffe6cc
        if(y>193)tint=0x697781
        if(y%47===0)light=.71
      }else if(kind==='chair'){
        if(y<12||y>234)tint=0x485564
        if(y>=33&&y<99){
          tint=y>89?0xe13722:0x263646
          light=x%32<2?.62:1
          noise=grain()*14
        }
      }else if(kind==='concrete'){
        noise=grain()*30+grain()*10
        if(y%64===0||x===0)light=.83
      }else if(kind==='glass'){
        noise=0
        light=.72+.63*y/h
      }else if(kind==='enamel'){
        noise*=.4
        if(y>204&&y<211)tint=0xffede1
      }
      const i=4*(y*w+x)
      for(let j=0;j<3;j++)pixels[i+j]=((tint>>(16-j*8))&255)*light+noise
      pixels[i+3]=255
    }
  }
  const map=new DataTexture(new Uint8Array(pixels.buffer),w,h)
  map.name='Lift surface '+kind
  map.colorSpace=SRGBColorSpace
  map.wrapS=RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=LinearMipmapLinearFilter
  map.magFilter=LinearFilter
  map.needsUpdate=true
  return map
}

export function liftFinishes(){
  const cache=new Map()
  function apply(mesh){
    const geometry=mesh.geometry
    function replace(source){
      if(!source||source.map||!geometry?.attributes?.position)return source
      const spec=Object.hasOwn(finishes,source.name)?finishes[source.name]:null
      if(!spec)return source
      const key=geometry.uuid+':'+source.uuid
      if(cache.has(key))return cache.get(key).material
      if(!geometry.boundingBox)geometry.computeBoundingBox()
      const {min,max}=geometry.boundingBox
      if(!(max.y>min.y))return source
      const [kind,base,roughness,metalness]=spec
      const map=bakeFinish(kind,base)
      const material=new MeshStandardNodeMaterial({name:source.name,roughness,metalness})
      for(const field of ['side','opacity','transparent','depthTest','depthWrite','fog','wireframe'])material[field]=source[field]
      // Local projection works even on glass and concrete without UVs.
      // Remove the FBX origin before shading so the grain follows moving chairs.
      const p=positionGeometry.sub(min)
      const st=vec2(p.x.add(p.z.mul(.69)).div(max.y-min.y).mul(5),p.y.div(max.y-min.y))
      const albedo=texture(map,st).rgb
      const rim=normalView.dot(positionViewDirection).abs().oneMinus().clamp().pow(3)
      material.colorNode=albedo.add(rim.mul(kind==='glass' ? .53 : metalness*.3))
      cache.set(key,{material,map})
      return material
    }
    return Array.isArray(mesh.material)?mesh.material.map(replace):replace(mesh.material)
  }
  function dispose(){
    for(const {material,map} of cache.values()){material.dispose();map.dispose()}
    cache.clear()
  }
  return {apply,dispose}
}
