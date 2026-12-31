import {sampleMesh} from './mesh.mjs'
import {sampleRuns} from './runs.mjs'
import {sampleTerrain} from './terrain.mjs'

const options=[
  ['B','Контроль','original'],['E','Минимальная правка','custom'],
  ['F','Минимум земляных работ','minFill'],['G','Комфорт начинающих','comfort'],
  ['H','Баланс','balanced']
]
const metric=(value,unit,covered=100)=>({
  value,unit,method:'simulation',scope:'union',excluded:[],
  coverage:[covered,100],status:value===null?'missing':covered===100?'full':'partial'
})
export const demo={
  schema:'svetloe.design-review/0.1',simulation:true,frame:'demo-local-y-up-m',project:'svetloe',
  variants:options.map(([variantId,title,role],i)=>{
    const revision='sim-'+variantId
    const runs=sampleRuns(i)
    return {
      simulation:true,variantId,role,mound:'G',queue:1,revision,reference:'sim-B',
      geometryRevision:revision,baselineRevision:'sim-B',referenceRevision:'sim-natural-1',
      calculationRevision:'calc-'+variantId,packageId:'demo-'+variantId,
      name:variantId+' · '+title,
      metrics:{fill:metric([320,null,260,350,300][i],'m³',i===4?80:100),
        cut:metric([0,null,15,12,10][i],'m³',i===4?80:100),
        area:metric(i===0?160:null,'m²')},
      sharedParts:[{id:'G23',owner:'G',runIds:['G2','G3']}],
      checks:['G1','platform','004','G4','joins'].map(id=>({id,revision,method:'simulation',result:'unknown',unknown:['all']})),
      mesh:sampleMesh(i),runs,...sampleTerrain(i,revision)
    }
  })
}
export function complete(m){
  return m?.status==='full'&&Number.isFinite(m.value)&&m.value>=0&&m.coverage?.[0]>0&&m.coverage[0]===m.coverage[1]
}
export function sharedPaths(v){
  const paths=[],seen=new Set()
  for(const r of v.runs){
    for(let i=0;i<r.stations.length-1;i++){
      const s=r.stations[i],b=r.stations[i+1].axis
      const key=JSON.stringify([s.shared,s.axis,b])
      if(s.shared&&seen.has(key))continue
      seen.add(key)
      paths.push([s.axis,b])
    }
  }
  return paths
}
export function groups(data){
  if(data.simulation!==true||data.schema!=='svetloe.design-review/0.1'||data.project!=='svetloe'||data.frame!=='demo-local-y-up-m')throw Error('Только учебные данные')
  const result=new Map()
  for(const v of data.variants){
    const key=v.mound+' · очередь '+v.queue
    const list=result.get(key)??[]
    if(v.simulation!==true||!v.revision||v.geometryRevision!==v.revision||v.reference!==v.baselineRevision||
      list.some(x=>x.revision===v.revision)||list.length&&list[0].reference!==v.reference)throw Error('Несовместимые ревизии')
    const ids=new Set()
    for(const p of v.sharedParts){
      const refs=v.runs.filter(r=>r.stations.some(s=>s.shared===p.id)).map(r=>r.id)
      if(!p.id||p.owner!==v.mound||ids.has(p.id)||refs.length<2||new Set(refs).size!==refs.length||
        refs.length!==p.runIds.length||!refs.every(id=>p.runIds.includes(id)))throw Error('Общее полотно')
      ids.add(p.id)
    }
    if(v.runs.some(r=>r.stations.some(s=>s.shared&&!ids.has(s.shared))))throw Error('Нет владельца')
    list.push(v)
    result.set(key,list)
  }
  for(const list of result.values())if(!list.some(v=>v.reference===v.revision&&v.variantId==='B'))throw Error('Нет контрольной версии')
  return result
}
