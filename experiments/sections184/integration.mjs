import {method,point,len} from './core.mjs'
import {sheet,csv} from './chart.mjs'

// One inspector per workspace. Feed physical XZ in metres from the host pick.
// Overlay ownership and restoration stay with the host, including camera state.
export function inspector({onCursor=()=>{},onExit=()=>{}}={}){
  const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
  let current,seq=0,pending,disposed=false
  function reject(error){
    if(pending)pending.reject(error)
    pending=null
  }
  worker.onerror=()=>reject(new Error('Не удалось рассчитать профиль'))
  worker.onmessage=({data:m})=>{
    if(!pending||m.seq!==seq)return
    if(m.error)return reject(new Error(m.error))
    const {resolve,line}=pending
    pending=null
    current={line,a:m.a,b:m.b,r:m.r,method}
    resolve(current)
  }
  return {
    section(line,id=0){
      if(disposed)throw Error('Осмотр завершён')
      if(!Number.isInteger(id)||id<0||id>4||line.length!==2||
        line.some(p=>p.length!==2||p.some(n=>!Number.isFinite(n)||Math.abs(n)>10000))||
        len(line)<.01)throw Error('Проверьте линию и источник')
      reject(new DOMException('Разрез изменён','AbortError'))
      current=null
      return new Promise((resolve,reject)=>{
        pending={resolve,reject,line:line.map(p=>p.slice())}
        worker.postMessage({line,id,seq:++seq})
      })
    },
    select(station,focus=false){
      if(!current||!Number.isFinite(station)||station<0||station>current.a.L)return
      onCursor({station,xz:point(current.line,station),focus,section:current})
    },
    export(name){
      if(!current)throw Error('Нет активного разреза')
      return {svg:sheet(current,name),csv:csv(current,name)}
    },
    dispose(){
      if(disposed)return
      disposed=true
      worker.terminate()
      reject(new DOMException('Осмотр завершён','AbortError'))
      current=null
      onExit()
    }
  }
}
