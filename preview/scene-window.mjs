// Download ahead of CPU parsing. Keep manifest order for scene assembly and
// bound queued array buffers even if a large FBX takes a long time to parse.
export async function* sceneWindow(entries,load,limit=3){
  const pending=[]
  for(let i=0;i<entries.length;i++){
    while(pending.length<limit && i+pending.length<entries.length){
      const entry=entries[i+pending.length]
      pending.push(Promise.resolve().then(()=>load(entry)).then(
        data=>({entry,data}),error=>({error})))
    }
    const result=await pending.shift()
    if('error' in result)throw result.error
    yield result
  }
}
