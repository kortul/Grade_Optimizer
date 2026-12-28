"""Run from this directory with repo root served on localhost:8179."""
from playwright.sync_api import sync_playwright
import json, os, pathlib
def launch(p,gpu=False):
    browser=p.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'), args=['--no-sandbox','--enable-unsafe-swiftshader']+(['--enable-unsafe-webgpu','--use-angle=swiftshader'] if gpu else []))
    page=browser.new_page(viewport=dict(width=800,height=450))
    page.on('pageerror',lambda e: print('ERROR',str(e)[:400]))
    page.on('console',lambda m: print(m.text[:300]) if m.type=='error' else None)
    if os.getenv('THREE'):
        def local(r):
            version,path=r.request.url.split('three@0.')[1].split('/',1)
            r.fulfill(path=os.environ['THREE'].replace('REV',version.split('.')[0])+'/'+path.split('?')[0],headers={'Access-Control-Allow-Origin':'*'})
        page.route('https://cdn.jsdelivr.net/npm/three@**',local)
    return page
def patch(route):
    import hashlib
    src=route.fetch().text()
    assert hashlib.sha256(src.encode()).hexdigest()=='6323e89ce490e74fddf32cbd02cda41c8423c6d9ecb13e57685b44c784680e9d'
    src=src.replace('antialias:true,\n  powerPreference','forceWebGL:true,antialias:true,\n  powerPreference').replace('if(renderer.backend?.isWebGPUBackend!==true)','if(false)').replace('requestAnimationFrame(loop);','requestAnimationFrame(loop); renderedFrameSerial++; return;')
    route.fulfill(body=src+"""
window.timeForest=()=>{
 const saved=camera.position.clone(),sets=state.billboardMeshes
 const blocks=[]
 for(let b=0;b<11;b++){
   const version=sets[0].mesh.instanceMatrix.version
   const start=performance.now()
   for(let i=0;i<100;i++){
     camera.position.x+=.125
     lastForestBillboardUpdateAt=-Infinity
     updateForestBillboards()
   }
   blocks.push({ms:performance.now()-start,writes:sets[0].mesh.instanceMatrix.version-version})
 }
 camera.position.copy(saved)
 return {bytes:sets.reduce((n,s)=>n+s.mesh.instanceMatrix.array.byteLength,0),blocks}
}
window.snapshot=()=>{
 const a=state.importedAssets.map(o=>[o.meta?.name,o.meta?.category,o.root?.visible]);
 const trees=state.billboardMeshes.flatMap(({trees})=>trees.map(t=>[t.x,t.y,t.z,t.billboardHeight,t.variant]));
 let terrain=[];
 state.terrain?.traverse?.(o=>{if(o.isMesh)terrain.push([o.name,o.geometry.attributes.position.count,o.matrixWorld.toArray()])});
 return {diagnostics:state.forestBuildDiagnostics,trees,terrain,a,density:state.forestEdgeDensity,edge:state.forestEdgeSpriteCount,areas:state.treeAreas.length};
}
""",content_type="text/javascript")
if __name__=='__main__':
    with sync_playwright() as p:
        page=launch(p)
        page.route('**/app.webgpu.v78.js*',patch)
        page.goto('http://127.0.0.1:8179/')
        previous=None
        for i in range(10):
            page.wait_for_timeout(3000)
            data=page.evaluate('window.snapshot?.()')
            if data:
                print(len(data['trees']),len(data['a']),str(data['terrain'])[:300])
                if len(data['trees'])==620 and len(data['a'])==7:
                    encoded=json.dumps(data,separators=(',',':'))
                    if i>=6 and encoded==previous:
                        assert encoded==pathlib.Path('snapshot.json').read_text()
                        timing=page.evaluate('timeForest()')
                        assert all(b['writes']==100 for b in timing['blocks'])
                        pathlib.Path('production-cpu.json').write_text(json.dumps(timing,indent=2))
                        break
                    previous=encoded
        else: raise RuntimeError('No settled reference forest')
