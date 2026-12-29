import {load} from './sources.mjs'
import {cut,compare} from './core.mjs'
const cache=new Map()
async function get(id){
  if(!cache.has(id))cache.set(id,load(id))
  return cache.get(id)
}
onmessage=async({data:{seq,id,line,init}})=>{
  try{
    const [ground,layer]=await Promise.all([get(0),get(id)])
    if(init){
      const {meta,bounds,centres,skipped,v}=layer
      postMessage({seq,meta,bounds,centres,skipped,v,base:ground.v,natural:ground.meta})
    }else{
      const a=cut(ground,line),b=id?cut(layer,line):null
      postMessage({seq,a,b,r:compare(a,b||a)})
    }
  }catch(e){postMessage({seq,error:e.message})}
}
