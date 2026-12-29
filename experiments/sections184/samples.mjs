import {writeFile,readFile} from 'node:fs/promises'
import {load} from './sources.mjs'
import {cut,compare,method} from './core.mjs'
import {sheet,csv} from './chart.mjs'
const read=async p=>(await readFile(new URL('../../'+p,import.meta.url))).buffer
const natural=await load(0,read)
for(const id of [1,3]){
  const layer=await load(id,read),[x,z,X,Z]=layer.bounds
  const mid=layer.centres?.AA_Horizontal_Terraces[1]??(z+Z)/2
  const line=[[x,mid],[X,mid]]
  const a=cut(natural,line),b=cut(layer,line)
  const data={a,b,line,r:compare(a,b),method}
  const title=id===1?'Первая очередь · сечение по центру охвата':'Насыпь H · вариант 1 · зона террас'
  await writeFile('sample'+id+'.svg',sheet(data,title))
  await writeFile('sample'+id+'.csv',csv(data,title))
}
