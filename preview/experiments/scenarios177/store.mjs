import {validate} from './model.mjs'
const conflict='Запись уже изменена или удалена. Обновите список или сохраните копию.'
export async function openStore(database='svetloe-local-177', check=validate){
 let db
 try{
  db=await new Promise((resolve,reject)=>{
   const r=indexedDB.open('preview219:' + database,1)
   r.onupgradeneeded=()=>r.result.createObjectStore('drafts')
   r.onerror=r.onblocked=reject
   r.onsuccess=()=>resolve(r.result)
  })
 }catch{}
 const memory=new Map()
 async function run(key,expected,d){
  if(d)check(d)
  const next={token:crypto.randomUUID(),d}
  if(key&&!d&&!expected)throw Error(conflict)
  function apply(old,store){
   if(old?.token!==expected||old&&(!expected||old.d?.id!==key))throw Error(conflict)
   if(d)store.put(next,key)
   else store.delete(key)
  }
  if(!db){
   if(!key)return [...memory.values()].map(v=>structuredClone(v))
   apply(memory.get(key),{put:v=>memory.set(key,structuredClone(v)),delete:k=>memory.delete(k)})
   return next.token
  }
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('drafts',key?'readwrite':'readonly')
   const store=tx.objectStore('drafts'),keys=key?null:store.getAllKeys(),q=key?store.get(key):store.getAll()
   if(key)q.onsuccess=()=>{try{apply(q.result,store)}catch(e){reject(e.name==='QuotaExceededError'?Error('Недостаточно места. Экспортируйте JSON.'):e);tx.abort()}}
   tx.oncomplete=()=>resolve(key?next.token:q.result.map((r,i)=>r?.d?.id===keys.result[i]?r:null))
   tx.onabort=()=>reject(Error('Не удалось записать данные. Проверьте свободное место и экспортируйте JSON.'))
  })
 }
 return {persistent:!!db,async list(){
  const rows=[],raw=await run()
  for(const row of raw)try{if(typeof row.token==='string'&&check(row.d))rows.push(row)}catch{}
  return {rows,broken:raw.length-rows.length}
 },save:(d,token)=>run(d.id,token,d),remove:(id,token)=>run(id,token)}
}
