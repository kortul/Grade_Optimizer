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
 b=pw.chromium.launch(executable_path=os.environ['CHROME'],args=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan','--disable-vulkan-surface','--disable-gpu-watchdog'])
 p=b.new_page(viewport={'width':1280,'height':800})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('pageerror',lambda e:print(str(e)[:150]))
 p.set_default_timeout(60000)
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
 if not os.getenv('PANEL_ONLY'):
  p.locator('#sceneLoading').wait_for(state='hidden',timeout=120000)
  p.wait_for_selector('#moundAnalysisToggle',timeout=30000)
  print('Scene ready')
  graphics=p.locator('#reviewTools details').filter(has=p.locator('[data-graphics]'))
  graphics.locator('summary').click(timeout=60000)
  profile=graphics.locator('select')
  for key in ['Compatible','Standard','Presentation','Original']:
   profile.select_option(key,timeout=60000)
   print(key,graphics.locator('output').inner_text())
  graphics.locator('summary').click(timeout=60000)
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
  if os.getenv('CHECK_MESH'):
   panel.get_by_label('Учебная сетка').check()
   expect(panel.locator('output + div canvas')).to_be_visible(timeout=60000)
  expect(box).to_have_attribute('data-state',mode,timeout=60000)
  if mode=='stale':assert '28 м' not in box.inner_text()
  else:
   box.locator('select').select_option('40')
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
 expect(panel.locator('canvas:visible')).to_have_count(0)
 source.select_option('full')
 expect(box).to_have_attribute('data-state','full')
 panel.locator('summary').click()
 expect(box).to_have_attribute('data-state','empty')
 if os.getenv("ADAPTER_SAMPLE"):
  import json
  sample=json.loads(Path(os.environ["ADAPTER_SAMPLE"]).read_text())
  assert sample['simulation'] is True
  # Fixed independent test vector from #117 verify.mjs, never a real registry.
  selection=dict(simulation=True,schema="g-selection/0.1",fixture=False,draft=False,
    assetSha256="c18849767a41bc95e20c7edc529ff88b69e7e608b70b2ea56c229626fadb4937",
    assetId="sim-mesh",objectId="sim-G",runId="sim-G4",geometryRevision="g1",
    frameId="sim-local",metersPerUnit=.01,publicationId="sim-p",stageId="S1",
    designId="sim-d",alternativeId="sim-a",gradingId="sim-grade",baselineId="sim-ground",
    referenceRevision="b1",calculationRevision="c1",scope="fill",domainM2=3,control=[0,1])
  panel.locator("summary").click()
  form=panel.locator("form:visible")
  for i,data in enumerate([json.dumps(selection),sample['mesh'],json.dumps(sample['results'][0])]):
   form.locator('input').nth(i).set_input_files(dict(name="input.json",mimeType="application/json",buffer=data.encode()))
  form.locator("input[type=number]").fill("3")
  expect(panel.locator("output")).to_contain_text("sim-G4",timeout=30000)
  expect(box).to_be_hidden()
  assert not box.inner_text()
  form.locator("input[type=number]").fill("300")
  expect(panel.locator("output")).to_contain_text("Проверка не пройдена")
  expect(panel.locator('canvas:visible')).to_have_count(0)
  print("Python mesh, absent Q51 and scale reset OK")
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
