from playwright.sync_api import sync_playwright
import json,os
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME','/tmp/chromium'),args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport=dict(width=800,height=450))
 if os.getenv('THREE'):
  p.route('https://cdn.jsdelivr.net/npm/three@0.187.0/**',lambda r:r.fulfill(path=os.environ['THREE']+'/'+r.request.url.split('@0.187.0/')[1]))
 p.on('pageerror',lambda e:print(e))
 p.on('console',lambda m:print(m.text[:300]))
 p.goto('http://127.0.0.1:8179/experiments/profiles179/')
 p.wait_for_function('!!window.lab',timeout=90000)
 print(b.version)
 print(p.evaluate('''async()=>{let T=await import('three');return [lab.runs,lab.ground].map(o=>new T.Box3().setFromObject(o,true))}'''))
 p.set_default_timeout(120000)
 report={'browser':b.version,'renderer':p.evaluate("""()=>{
 const g=lab.renderer.getContext();return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}""")}
 def digest():
  return p.evaluate("""async()=>{
    const bytes=[], {ground,runs,lifts,lakes}=lab;
    for(const root of [ground,runs])root.traverse(o=>{
      if(o.isMesh) bytes.push(o.geometry.attributes.position.array,o.geometry.index?.array||'',new Float64Array(o.matrixWorld.elements))
    });
    bytes.push(JSON.stringify([lifts,lakes]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await new Blob(bytes).arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('')
  }""")
 original=digest()
 assert p.evaluate("lab.runs.userData.gradeOptimizerCadBridgeRestoration.meshCount===20 && lab.lakes.length===12 && lab.lifts.routes.length>0")
 for profile in ['Before','Compatible','Standard','Presentation']:
  p.select_option('select',profile)
  assert p.input_value('select')==profile
  p.evaluate('lab.reset();lab.draw()')
  p.screenshot(path=profile+'.jpg',quality=84)
  assert digest()==original
  row=p.evaluate("""async()=>{
    const {renderer:r,camera:c,controls,draw}=lab;
    const samples=[];
    for(let i=-3;i<12;i++){
      await new Promise(requestAnimationFrame);
      const start=performance.now();
      c.position.x=320+2*i;
      c.lookAt(controls.target);
      draw();
      const gl=r.getContext();
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
      if(i>=0)samples.push(+(performance.now()-start).toFixed(2));
    }
    return {samples,calls:r.info.render.calls,...r.info.memory,heap:performance.memory?.usedJSHeapSize}
  }""")
  row['digest']=original
  report[profile]=row
  print(profile,row)
 p.click('#season')
 assert digest()==original
 p.select_option('select','Compatible')
 assert p.evaluate('!lab.mirror.visible && !lab.renderer.shadowMap.enabled')
 p.add_init_script("HTMLCanvasElement.prototype.getContext=()=>null")
 p.reload()
 p.wait_for_function("document.querySelector('output').textContent.includes('Требуется WebGL 2')")
 with open('results.json','w') as f:json.dump(report,f,indent=2)
