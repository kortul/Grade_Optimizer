from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import time,os,json
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/analysis-integration.html'%server.server_port
out=Path('analysis-workspace/evidence')
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1024,'height':768})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:print(m.text[:180],flush=True) if m.type=='error'  else None)
 p.set_default_timeout(60000)
 start=time.time()

 isolated=os.getenv('ISOLATED')=='1'
 if isolated:
  p.route('**/analysis-integration.html',lambda r:r.fulfill(content_type='text/html',body="""<!doctype html><meta charset=utf-8>
  <style>body{background:#223849;color:white;font:14px system-ui}#moundAnalysisPanel{position:absolute;top:82px;left:8px;width:min(365px,calc(100% - 46px));padding:14px;background:#10202e;overflow:auto;border-radius:12px}</style>
  <button id=moundAnalysisToggle onclick="moundAnalysisPanel.hidden=false">АНАЛИЗ</button> Проверка панели · без 3D
  <div id=moundAnalysisPanel hidden><button id=moundAnalysisClose onclick="moundAnalysisPanel.hidden=true"></button></div>
  <script type=module>import {mount} from './analysis-workspace/workspace.mjs';window.calls=[];mount({show:(a,s,h,w)=>calls.push([s,h?.type,w?.length]),pose(){},restore(){},forget(){}})</script>"""))
 p.goto(url,wait_until='domcontentloaded')
 def shot(name):
  p.screenshot(path=out/(('panel-' if isolated else '')+name+'.jpg'),quality=85,timeout=120000)
 def click(a):p.click('#aw [data-act="'+a+'"]')
 def tab(i):click('tab:'+str(i))
 def route(name):
  v=p.locator('#aw #aw-route option').evaluate_all('(opts,name)=>opts.find(o=>o.textContent.split(" ")[0]===name).value',name)
  p.select_option('#aw #aw-route',v)
  return v
 def mark(name,t):
  print(name,round(time.time()-t,3),p.evaluate('performance.memory?.usedJSHeapSize'),flush=True)
 def export(a):
  t=time.time()
  with p.expect_download(timeout=90000) as event:click(a)
  d=event.value
  d.save_as(Path(os.environ.get('REPORT_DIR','../'))/d.suggested_filename)
  assert d.path().stat().st_size>1000
  mark(a,t)
 if not isolated:
  p.locator('#sceneLoading').wait_for(state='hidden',timeout=180000)
  p.wait_for_selector('#moundAnalysisToggle')
  mark('overview',start)
  p.wait_for_timeout(500)
  p.mouse.move(650,430)
  p.mouse.wheel(0,480)
  p.wait_for_timeout(900)
  shot('overview')
 t=time.time()
 p.click('#moundAnalysisToggle')
 p.wait_for_selector('#aw [data-act="checks"]',timeout=120000)
 mark('summary',t)
 shot('summary')
 p.select_option('#aw #aw-stage','queue2')
 click('routes')
 t=time.time()
 route('F2')
 assert 'Ширина' in p.inner_text('#aw-reading')
 mark('F2',t)
 p.locator('#aw-profile').click()
 p.wait_for_timeout(800)
 shot('F2')
 click('toggle')
 p.locator('#aw .list button').first.click()
 if isolated:assert p.evaluate('calls.at(-1)[1] && calls.at(-1)[2]===2')
 p.wait_for_timeout(900)
 shot('concern')
 click('collapse')
 shot('station')
 click('collapse')
 tab(5)
 shot('reports')
 export('pass')
 export('xlsx')
 if not isolated:
  p.select_option('#aw-view','camera')
  export('exec')
 tab(2)
 h=route('H1')
 p.select_option('#aw #aw-stage','queue1')
 assert p.input_value('#aw #aw-route')==h
 tab(5)
 export('xlsx')
 tab(2)
 route('H4')
 assert 'недоступны' in p.inner_text('#aw-reading')
 shot('H4')
 tab(5)
 export('tech')
 tab(4)
 p.fill('#aw #aw-limit','30')
 click('save')
 p.wait_for_selector('[data-act=json]')
 shot('scenario')
 click('copy')
 p.wait_for_function("document.querySelector('#aw-title').value.includes('копия')")
 with p.expect_download() as e:click('json')
 p.set_input_files('#aw-import',e.value.path())
 p.wait_for_function("document.querySelector('#aw-draft').options.length===4")
 tab(5)
 export('xlsx')
 tab(4)
 click('reset')
 tab(0)
 t=time.time()
 for i in range(10):
  tab(2)
  tab(0)
 mark('20 switches',t)
 for width in [1920,1440,1280,1024,768,390]:
  p.set_viewport_size(dict(width=width,height=844))
  assert p.evaluate("document.querySelector('#aw').scrollWidth<=document.querySelector('#aw').clientWidth+1")
  shot(str(width))
 click('close')
 p.wait_for_selector('#moundAnalysisPanel',state='hidden')
 t=time.time()
 p.click('#moundAnalysisToggle')
 p.wait_for_selector('#aw [data-act="checks"]')
 mark('warm summary',t)
 if not isolated:
  p.set_viewport_size(dict(width=1280,height=900))
  tab(1)
  p.wait_for_selector('[data-mound-variant="1"]:enabled',state='attached')
  shot('mounds')
  tab(3)
  click('variant:1')
  click('variant:2')
  shot('comparison')
  tab(0)
  click('close')
  p.click('#optimizerToggle')
  p.wait_for_selector('#optimizerToggle.active')
  p.click('#overviewMode')
  for mode in ['skier','drone','overview']:
   result=p.evaluate('mode=>window.__GRADE_OPTIMIZER_MODE_API.set(mode)',mode)
   print(mode,result,flush=True)
   p.wait_for_function('mode=>window.__GRADE_OPTIMIZER_MODE_API.get()===mode',arg=mode,timeout=30000)

 assert not errors,errors
 b.close()




