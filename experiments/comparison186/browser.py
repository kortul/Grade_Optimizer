"""Serve repository root on port 8186. THREE_DIR optionally points at unpacked three@0.187.0."""
import os, pathlib
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'), args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(viewport=dict(width=1200,height=760),has_touch=True)
    if 'THREE_DIR' in os.environ:
        page.route('https://cdn.jsdelivr.net/npm/three@0.187.0/**',lambda r:r.fulfill(path=pathlib.Path(os.environ['THREE_DIR'])/r.request.url.split('0.187.0/')[1],headers={'Access-Control-Allow-Origin':'*'}))
    page.on('pageerror',lambda e: print(e))
    page.on('console',lambda e: print(e.text[:300]) if e.type=='error' else None)
    page.goto('http://localhost:8186/experiments/comparison186/?test')
    page.wait_for_function('window.lab || document.querySelector("output").textContent.includes("недоступно")')
    print(page.locator('output').inner_text(),flush=True)
    ev=page.evaluate
    def settle():
        ev('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))')
    def pose():
        return ev('()=>[...lab.camera.position,...lab.camera.quaternion,...lab.controls.target,lab.camera.fov,...lab.camera.projectionMatrix.elements]')
    original=pose()
    for mode in ['A','B','split','wipe','map']:
        if mode in ["split","map"]:
            ev("lab.viewpoint(0)")
            ev("lab.select('A')")
            original=pose()
        if mode=="wipe":
            ev("lab.viewpoint(1)")
            ev("lab.select('A')")
            original=pose()
        page.click('[data-mode='+mode+']')
        settle()
        page.screenshot(path=mode+'.jpg',quality=90)
        if mode!='split': assert pose()==original
        print(mode,ev('lab.renderer.info.render.calls'),flush=True)
        if mode=='map':
            page.mouse.click(610,360)
            assert 'м' in page.locator('#sample').inner_text()
            page.screenshot(path='map.jpg',quality=90)
        ev("lab.viewpoint(1)")
        settle()
        metrics=ev("""async()=>{
          const {renderer:r,scene,camera,controls}=lab
          const gl=r.getContext()
          const bytes=new Set()
          scene.traverse(o=>{
            if(o.visible&&o.geometry){
              for(const a of [...Object.values(o.geometry.attributes),o.geometry.index])
                if(a)bytes.add(a.array)
            }
          })
          const timings=[], pixel=new Uint8Array(4)
          for(let i=0;i<15;i++){
            const start=performance.now()
            camera.position.x+=i%2?.1:-.1
            controls.update()
            await new Promise(resolve=>requestAnimationFrame(()=>{gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);resolve()}))
            if(i>=3)timings.push(performance.now()-start)
          }
          timings.sort((a,b)=>a-b)
          return [gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
              r.info.render.calls,r.info.render.triangles,r.info.memory,
              [...bytes].reduce((s,a)=>s+a.byteLength,0),timings[6],timings[11]]
        }""")
        print(metrics,flush=True)
        ev('lab.viewpoint(+document.querySelector("select").value)')
        original=pose()
    ev("lab.select('A')")
    settle()
    before=pose()
    for i in range(20):
        ev("lab.select('B')" if i%2==0 else "lab.select('A')")
        settle()
        assert pose()==before
    ev("lab.select('split')")
    for x in [220,850]:
        p=pose()
        page.mouse.move(x,380)
        page.mouse.down()
        page.mouse.move(x+55,405,steps=3)
        page.mouse.up()
        assert pose()!=p
    p=pose()
    page.mouse.wheel(0,150)
    settle()
    assert pose()!=p
    page.click('#save')
    saved=pose()
    page.click('#reset')
    page.select_option('select','6')
    assert all(abs(a-b)<1e-8 for a,b in zip(saved,pose()))
    ev("lab.select('wipe')")
    before=pose()
    page.mouse.move(600,380)
    page.mouse.down()
    page.mouse.move(820,380,steps=4)
    page.mouse.up()
    assert ev('lab.ratio')>.66 and pose()==before
    for w,h in [(390,844),(844,390),(393,852)]:
        page.set_viewport_size(dict(width=w,height=h))
        page.wait_for_function(f'lab.camera.aspect==={w}/{h}')
        assert pose()[:11]==before[:11]
        ev("lab.select('split')")
        assert ev("lab.camera.aspect")==int(w/2)/h
        ev("lab.select('wipe')")
    box=page.locator('#grip').bounding_box()
    cdp=page.context.new_cdp_session(page)
    for event,x in [('touchStart',box['x']+20),('touchMove',105),('touchEnd',None)]:
        cdp.send('Input.dispatchTouchEvent',dict(type=event,touchPoints=[] if x is None else [dict(x=x,y=box['y']+20)]))
    page.wait_for_function('lab.ratio<.35')
    page.click('#reset')
    page.screenshot(path='mobile.jpg',quality=90)
    ev('lab.dispose()')
    assert ev('!document.querySelector("canvas") && lab.renderer.info.memory.geometries===0')
    print('Browser checks passed')
