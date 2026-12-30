"""Run from repository root with CHROME and THREE_DIR pointing to Chromium and unpacked Three r187."""
from playwright.sync_api import sync_playwright,expect
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from pathlib import Path
import os
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
Thread(target=server.serve_forever,daemon=True).start()
base='http://127.0.0.1:%s/'%server.server_port
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROME'],args=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':1280,'height':800})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('pageerror',lambda e:print(str(e)[:150]))
 p.set_default_timeout(12000)
 def serve(r):
  url=r.request.url
  prefix='https://cdn.jsdelivr.net/npm/three@0.187.0/'
  if url.startswith(prefix):
   return r.fulfill(path=Path(os.environ['THREE_DIR'])/url[len(prefix):],headers={'Access-Control-Allow-Origin':'*'})
  if url.endswith("/analysis-integration.html") and os.getenv("PANEL_ONLY"):
   import re
   html=Path("analysis-integration.html").read_text()
   scripts=re.findall(r"<script[^>]*>.*?</script>",html,re.S)
   return r.fulfill(content_type="text/html",body="<body>"+next(s for s in scripts if "importmap" in s)+scripts[-1])
  if url.startswith(base):return r.continue_()
  r.abort()
 p.route('**/*',serve)
 p.goto(base+'analysis-integration.html',wait_until='domcontentloaded')
 writes=[]
 p.on("download",lambda d:writes.append("download"))
 p.on("request",lambda r: writes.append(r.method) if r.method!="GET" else None)
 p.evaluate("window.beforeG=JSON.stringify([localStorage,sessionStorage])")
 panel=p.locator('details').filter(has=p.locator('[aria-label="Источник G"]'))
 panel.locator('summary').click(force=True)
 source=panel.locator('[aria-label="Источник G"]')
 box=panel.locator('[data-passport]')
 for mode in ['full','partial','missing','stale','full']:
  source.select_option(mode)
  expect(box).to_have_attribute('data-state',mode,timeout=12000)
  if mode=='stale':assert '28 м' not in box.inner_text()
  else:
   box.locator('select').select_option(index=2)
   assert '28 м' in box.locator('option:checked').text_content()
  p.wait_for_timeout(350)
  print(mode,'OK')
 for width,height in [(1280,800),(390,844),(320,640)]:
  p.set_viewport_size(dict(width=width,height=height))
  p.wait_for_timeout(200)
  if os.getenv("CAPTURE"): p.screenshot(path=f"panel{width}.png")
  assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().left>=0")

 panel.locator('[aria-label="Ревизия"]').select_option('B')
 expect(box).to_be_hidden()
 assert not box.inner_text()
 panel.locator('[aria-label="Ревизия"]').select_option('A')
 assert not box.inner_text()
 assert not writes
 changes=p.evaluate("""JSON.parse(beforeG).map((a,i)=>{
   const b=[localStorage,sessionStorage][i];
   return Object.keys({...a,...b}).filter(k=>a[k]!==b[k])
 })""")
 allowed=set() if os.getenv("PANEL_ONLY") else {"gradeOptimizerMultiplayerName","grade_optimizer_weather_v4"}
 print("storage keys",changes)
 assert not changes[1] and set(changes[0])<=allowed
 print('reset OK')
 b.close()
 assert not errors,errors[:1]
