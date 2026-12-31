const FORCE_REFRESH_PARAM='__go_force_refresh';

self.addEventListener('install',event=>{
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate',event=>{
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;

  let requestUrl;
  try{requestUrl=new URL(request.url);}catch{return;}
  if(requestUrl.origin!==self.location.origin)return;

  event.respondWith((async()=>{
    let forceReload=requestUrl.searchParams.has(FORCE_REFRESH_PARAM);

    // Native ES-module graph requests do not pass through window.fetch.
    // Keep the one-shot token on the document URL until the main app module
    // has evaluated, so its client URL marks every same-origin module request.
    if(!forceReload&&event.clientId){
      try{
        const client=await self.clients.get(event.clientId);
        if(client?.url){
          forceReload=new URL(client.url).searchParams.has(FORCE_REFRESH_PARAM);
        }
      }catch{}
    }

    if(!forceReload)return fetch(request);

    // A unique navigation URL already bypasses its previous cache entry.
    // For static JS modules, CSS, images and other subresources, explicitly
    // force a network revalidation instead of accepting the browser cache.
    if(request.mode==='navigate')return fetch(request);
    return fetch(new Request(request,{cache:'reload'}));
  })());
});
