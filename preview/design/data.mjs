import {sampleMesh} from './mesh.mjs'
import {sampleRuns} from './runs.mjs'
import {sampleTerrain} from './terrain.mjs'

export const demo = {
  schema:'svetloe.design-review/0.1',simulation:true, frame:'demo-local-y-up-m',
  variants:['Исходная','Минимум объёма','Комфорт','Баланс','Ревизия 05'].map((name,i)=>({
    mound:'G',queue:1,revision:'G-0'+(i+1),name,reference:'G-01',
    fillM3:[42000,35100,47500,39800,null][i],cutM3:[0,5200,1100,2200,null][i],
    mesh:sampleMesh(i),runs:sampleRuns(i),...sampleTerrain(i)
  }))
}
export function groups(data){
  if(data.simulation!==true || data.schema!==demo.schema || data.frame!==demo.frame) throw Error('Только учебные данные')
  const result=new Map()
  for(const v of data.variants){
    const key=v.mound+' · очередь '+v.queue
    const list=result.get(key)??[]
    if(!v.revision || list.some(x=>x.revision===v.revision) || list.length && list[0].reference!==v.reference) throw Error('Несовместимые ревизии')
    list.push(v)
    result.set(key,list)
  }
  for(const list of result.values()) if(!list.some(v=>v.reference===v.revision)) throw Error('Нет исходной версии')
  return result
}
