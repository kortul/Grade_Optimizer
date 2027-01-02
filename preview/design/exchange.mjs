import {inspect} from '../experiments/g111/check.mjs'
import {loadedAssetSha256} from '../analysis-selection.v1.js'

const check=(condition,message)=>{if(!condition)throw Error(message)}
const decode=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
const id=x=>typeof x==='string'&&x.trim().length>0
// Registry comes from the operator, never from the packet. No public import control.
// A valid preflight never asserts engineering approval or authorises publication.
export function receiver(registry){
  const registryCopy=structuredClone(registry)
  let epoch=0
  return {
    clear(){epoch++},
    async read(load){
      const ticket=++epoch
      const packet=structuredClone(await load())
      const current=()=>check(ticket===epoch,'Поздний ответ')
      current()
      const {mesh,result,packageId,simulation}=packet
      const ref=registryCopy.find(r=>r.packageId===packageId)
      check(id(packageId)&&ref&&registryCopy.filter(r=>r.packageId===packageId).length===1,'ID пакета')
      const expected=ref.selection
      const [assetSha256,resultSha256]=await Promise.all([mesh,result].map(loadedAssetSha256))
      current()
      check(assetSha256===expected.assetSha256&&resultSha256===ref.resultSha256,'Байты не совпадают')
      const model=decode(mesh),fill=decode(result)
      check(typeof simulation==='boolean'&&[ref,expected,model,fill].every(v=>v.simulation===simulation),'Режим передачи')
      check(ref.registration?.frameId===expected.frameId&&id(expected.frameId)&&ref.registration.verified===true&&
        ref.registration.metersPerUnit===expected.metersPerUnit&&id(ref.registration.proof),'Привязка')
      check(['geometryRevision','calculationRevision','referenceRevision','objectId','frameId','assetId'].every(k=>id(expected[k])&&expected[k]===fill[k]),'Ревизия или объект')
      check(Array.isArray(fill.sharedParts)&&Array.isArray(ref.parts)&&fill.sharedParts.length===ref.parts.length&&
        new Set(fill.sharedParts.map(p=>p.id)).size===ref.parts.length&&
        fill.sharedParts.every(p=>id(p.id)&&p.owner===expected.objectId&&ref.parts.includes(p.id)),'Общее полотно')
      const proof=await inspect(mesh,expected,fill,ref.distanceM)
      current()
      let review
      if(packet.review!==undefined||ref.reviewSha256!==undefined||!simulation){
        check(packet.review instanceof ArrayBuffer&&await loadedAssetSha256(packet.review)===ref.reviewSha256,'Документ сравнения')
        current()
        const side=decode(packet.review)
        check(side.schema==='svetloe.design-review/0.1'&&side.simulation===simulation&&
          side.packageId===packageId&&side.assetSha256===assetSha256&&side.project==='svetloe'&&
          side.stageId===expected.stageId&&side.frameId===expected.frameId&&side.mound==='G','Привязка документа')
        const roles={B:'original',E:'custom',F:'minFill',G:'comfort',H:'balanced'}
        check(id(side.variantId)&&side.variantId===ref.variantId&&side.role===(roles[side.variantId]??'custom')&&
          side.geometryRevision===expected.geometryRevision&&side.revision===side.geometryRevision&&
          side.calculationRevision===expected.calculationRevision&&side.referenceRevision===expected.referenceRevision&&
          id(ref.baselineRevision)&&side.baselineRevision===ref.baselineRevision&&side.reference===side.baselineRevision&&
          (side.variantId==='B'?side.geometryRevision===side.baselineRevision:side.geometryRevision!==side.baselineRevision),'Версия проекта')
        check(Array.isArray(side.sharedParts)&&side.sharedParts.length===ref.parts.length&&
          new Set(side.sharedParts.map(p=>p.id)).size===ref.parts.length&&side.sharedParts.every(p=>
            ref.parts.includes(p.id)&&p.owner===model.objectId&&Array.isArray(p.runIds)&&p.runIds.length>1&&
            new Set(p.runIds).size===p.runIds.length&&p.runIds.every(r=>model.runIds.includes(r))),'Ссылки на общее полотно')
        review=side
      }
      // Only verified analytical bytes are used for geometry. Keep local metres distinct from world registration.
      const geometry={positions:model.vertices.flat().map(n=>n*model.metersPerUnit),indices:model.triangles.flat()}
      return {simulation,packageId,proof,geometry,review,approved:false}
    }
  }
}
