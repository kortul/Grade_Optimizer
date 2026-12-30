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
 b=pw.chromium.launch(**({'executable_path':os.environ['CHROME']} if os.getenv('CHROME') else {'channel':'chrome'}),headless=True,args=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1024,'height':768})
 errors=[]
 fixtures=[]
 p.on('request',lambda r:fixtures.append(r.url) if '/fixtures167/' in r.url else None)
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
 if isolated:
  for fault in ['absent','partial','stale']:
   pattern='**/experiments/concerns181/report.json'
   p.route(pattern,lambda r:r.fulfill(status=404) if fault=='absent' else r.fulfill(json={} if fault=='partial' else {'revision':'stale'}))
   p.goto(url,wait_until='load')
   p.click('#moundAnalysisToggle')
   p.wait_for_selector('#aw [data-act=retry]')
   assert not p.locator('#aw [data-act=xlsx]').count()
   p.click('#aw [data-act="tab:3"]')
   assert 'Исторические' in p.inner_text('#aw')
   p.unroute(pattern)
  print('Missing, partial and stale publication rejected',flush=True)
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
 p.wait_for_selector('#aw',state='attached')
 p.click('#moundAnalysisToggle')
 p.wait_for_selector('#aw [data-act="checks"]',timeout=120000)
 mark('summary',t)
 shot('summary')
 p.select_option('#aw #aw-stage','queue2')
 if not isolated:p.wait_for_function("window.__GRADE_OPTIMIZER_MODE_API.diagnostics().sceneLayer==='queue2'")
 click('routes')
 t=time.time()
 route('F2')
 assert 'Ширина' in p.inner_text('#aw-reading')
 mark('F2',t)
 p.locator('#aw-profile').click()
 p.wait_for_timeout(800)
 shot('F2')
 if not isolated:
  p.mouse.dblclick(512,384)
  assert 'F2' in p.inner_text('#aw')
  route('F2')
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
 if isolated:
  p.click('#aw [data-fill] summary')
  assert not fixtures, fixtures
  p.click('#aw [data-demo]')
  p.wait_for_selector('#aw [data-fill] pre:has-text("ТОЛЬКО ТЕСТ")')
  assert fixtures
  shot('receiver')
  with p.expect_download() as e:p.click('#aw [data-json]')
  demo=json.loads(e.value.path().read_text())
  assert demo['fixture'] and demo['registration']=='unknown'
  p.click('#aw [data-fill] summary')
 export('pass')
 export('xlsx')
 if not isolated:
  p.select_option('#aw-view','camera')
  export('exec')
  p.select_option('#aw-view','none')
  export('pass')
  export('xlsx')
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
 assert 'разница' in p.inner_text('#aw')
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
 cdp=p.context.new_cdp_session(p)
 def memory():
  cdp.send('HeapProfiler.collectGarbage')
  return [cdp.send('Runtime.getHeapUsage')['usedSize'],cdp.send('Memory.getDOMCounters')['jsEventListeners']]
 print('before switches',memory(),flush=True)
 t=time.time()
 for i in range(10):
  tab(2)
  tab(0)
 mark('20 switches',t)
 print('after switches',memory(),flush=True)
 t=time.time()
 for i in range(10):
  tab(2)
  tab(0)
 mark('another 20',t)
 print('after second batch',memory(),flush=True)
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
  assert 'Вариант 2' in p.inner_text('#aw output')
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




