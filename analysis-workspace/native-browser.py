from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import time
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/analysis-integration.html'%server.server_port
out=Path('analysis-workspace/native-evidence')
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1024,'height':768})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:print(m.text[:180],flush=True) if m.type=='error'  else None)
 p.set_default_timeout(60000)
 p.on('response',lambda r:print(r.status,r.url) if r.status>=400 else None)
 start=time.time()

 p.goto(url,wait_until='domcontentloaded')
 def shot(name):
  p.screenshot(path=out/(name+'.jpg'),quality=85,timeout=120000)
 def click(a):p.click('#aw [data-act="'+a+'"]')
 def tab(i):click('tab:'+str(i))
 def mark(name,t):
  print(name,round(time.time()-t,3),p.evaluate('performance.memory?.usedJSHeapSize'),flush=True)

 p.locator('#sceneLoading').wait_for(state='hidden',timeout=180000)
 p.wait_for_selector('#moundAnalysisToggle')
 mark('overview',start)
 p.wait_for_timeout(500)
 p.mouse.move(650,430)
 p.mouse.wheel(0,480)
 p.wait_for_timeout(900)
 p.click('#moundAnalysisToggle')
 p.wait_for_selector('#aw [data-act="checks"]',timeout=120000)
 print(p.evaluate('async()=>{let a=await navigator.gpu.requestAdapter();return [a?.info.vendor,a?.info.architecture,a?.info.description]}'))
 tab(6)
 t=time.time()
 click('terrain:0')
 p.wait_for_selector('.peak')
 mark('heat',t)
 p.click('.peak')
 assert '43.93' in p.inner_text('.reading')
 with p.expect_download() as ev:p.click('.pointCSV')
 assert '6ebcc33532' in ev.value.path().read_text(encoding='utf8')
 for w,h in [(1440,900),(390,844),(768,1024),(1280,800),(1920,1080)]:
  p.set_viewport_size(dict(width=w,height=h))
  p.wait_for_timeout(500)
  assert p.evaluate("document.querySelector('#aw').scrollWidth<=document.querySelector('#aw').clientWidth+1")
  shot(str(w))
 p.set_viewport_size(dict(width=1440,height=900))
 click('terrain:1')
 assert '43.93' in p.inner_text('.reading')
 p.mouse.click(665,450)
 p.wait_for_function("document.querySelector('.notice').textContent.includes('конец')")
 p.mouse.click(820,450)
 p.wait_for_selector('.plot svg')
 p.locator('.plot svg').hover()
 first=p.inner_text('.reading')
 print(first)
 shot('section')
 p.mouse.click(715,450)
 assert p.inner_text('.reading')!=first
 print(p.inner_text('.reading'))
 for label in ['CSV','SVG']:
  with p.expect_download() as ev:p.locator('.exports').get_by_text(label,exact=True).click()
  text=ev.value.path().read_text(encoding='utf8')
  assert 'adea28dfe0' in text and '6ebcc33532' in text
  ev.value.save_as(out/('section.'+label.lower()))
 p.click('.store')
 p.click('.draw')
 p.click('.reopen')
 p.wait_for_selector('.plot svg')
 click('terrain:2')
 assert 'не рассчитана' in p.inner_text('.native')
 shot('coverage')
 t=time.time()
 for i in range(12):click('terrain:'+str(i%3))
 mark('12 switches',t)
 assert len(p.workers)==1 and 'terrain-worker' in p.workers[0].url
 def probe():
  previous=p.inner_text('.reading')
  p.mouse.click(715,450)
  p.wait_for_function("old=>document.querySelector('.reading').textContent!==old",arg=previous)
  return p.inner_text('.reading')
 reference=probe()
 p.mouse.wheel(0,-360)
 p.wait_for_timeout(1200)
 changed=probe()
 assert changed!=reference
 p.click('.back')
 p.wait_for_timeout(800)
 assert probe()==reference
 print('camera round trip',reference)
 p.select_option('.native select','3')
 p.wait_for_function("document.querySelector('.source').textContent.includes('2097c3ab56')")
 p.select_option('.native select','4')
 p.wait_for_function("document.querySelector('.source').textContent.includes('1f5254169a')")
 p.select_option('.native select','2')
 p.wait_for_function("document.querySelector('.source').textContent.includes('42c098098d')")
 with p.workers[0].expect_event('close'):p.click('.dismiss')
 assert not p.workers
 shot('closed')
 assert not errors,errors
 print('PASS')
 b.close()
