// One-use navigation state in this tab only. Never transfer camera coordinates in URLs.
const key='preview:g:overview:1'
export function remember(scene,host){
  document.addEventListener('click',event=>{
    const a=event.target.closest('a[href="./design/"]')
    if(!a||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey)return
    try{
      sessionStorage.removeItem(key)
      if(host.project()!=='alpine-resort'||!['queue1','queue2','original'].includes(host.current()))return
      sessionStorage.setItem(key,JSON.stringify({xyz:scene.pose().map(v=>v.toArray()),layer:host.current(),time:Date.now()}))
    }catch{}
  },true)
  const loading=document.querySelector('#sceneLoading')
  if(!loading)return
  const check=async()=>{
    if(loading.style.display!=='none')return
    observer.disconnect()
    try{
      const data=JSON.parse(sessionStorage.getItem(key))
      sessionStorage.removeItem(key)
      if(!data||host.project()!=='alpine-resort'||Date.now()-data.time>3600000||
        !['queue1','queue2','original'].includes(data.layer)||!Array.isArray(data.xyz)||data.xyz.length!==2||
        !data.xyz.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))return
      if(new URLSearchParams(location.search).get('returnG')!=='1'&&performance.getEntriesByType('navigation')[0]?.type!=='back_forward')return
      if(host.current()!==data.layer)await host.layer(data.layer)
      scene.apply(scene.pose().map((v,i)=>v.fromArray(data.xyz[i])))
      host.render()
    }catch(e){console.warn('Не удалось восстановить камеру',e)}
  }
  const observer=new MutationObserver(check)
  observer.observe(loading,{attributes:true,attributeFilter:['style']})
  check()
}
