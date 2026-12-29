from playwright.sync_api import sync_playwright
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import threading,functools,time,os
from pathlib import Path
class Handler(SimpleHTTPRequestHandler):
 def end_headers(self):
  self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:")
  super().end_headers()
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory='../..'))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome',args=['--enable-precise-memory-info'])
 page=b.new_page(viewport={'width':1440,'height':1000})
 page.set_default_timeout(90000)
 page.on('pageerror',lambda e: print(e))
 page.on('console',lambda m: print(m.text[:180]) if m.type=='error' else None)
 # Serve the exact tracked HTML, avoiding local HTTP proxy script injection.
 page.route('**/experiments/reports192/',lambda r:r.fulfill(path='index.html',content_type='text/html; charset=utf-8'))
 writes=[]
 page.on('request',lambda r:writes.append(r.url) if r.method!='GET' or not r.url.startswith('http://127.0.0.1:') else None)
 t=time.monotonic()
 page.goto('http://127.0.0.1:%s/experiments/reports192/'%server.server_port)
 page.wait_for_selector('#make:enabled')
 print('startup',time.monotonic()-t)
 def shot(name):
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.screenshot(path='shots/'+name+'.png',full_page=True)
 def run(shotname=None,folder='examples'):
  page.evaluate('()=>{window.gaps=[];let last=performance.now();window.timer=setInterval(()=>{let now=performance.now();gaps.push(now-last);last=now},16)}')
  t=time.monotonic()
  estimate=page.inner_text('output')
  page.click('#make')
  page.locator('#save:visible,output:has-text("Ошибка")').first.wait_for()
  msg=page.inner_text('output')
  assert 'Ошибка' not in msg,msg
  if 'Оценка' in estimate:assert estimate.split()[2]==msg.split()[2],(estimate,msg)
  print(msg,time.monotonic()-t,page.evaluate('()=>{clearInterval(timer);return [Math.max(...gaps),performance.memory.usedJSHeapSize]}'))
  if shotname:shot(shotname)
  with page.expect_download() as d:page.click('#save')
  path=Path(folder)/d.value.suggested_filename
  d.value.save_as(path)
  print(path,path.stat().st_size)
  return path
 shot('configuration')
 page.focus('#type')
 shot('type')
 page.click('#make');page.click('#cancel')
 assert page.inner_text('output')=='Отменено'
 run('preview')
 shot('download')
 page.click('#next');page.locator('#page:has-text("2 /")').wait_for()
 page.select_option('#type','tech')
 page.set_viewport_size({'width':1280,'height':850})
 page.select_option('#count','custom')
 for ident in ['queue2-f2','shared-h1','shared-h4']:
  page.check('#custom [value="'+ident+'"]')
 shot('sections')
 run('technical')
 page.select_option('#type','pass')
 for name in ['queue2-f2','shared-h1','shared-h4']:
  page.check('#choices [value="'+name+'"]')
  run(name)
 page.set_viewport_size({'width':768,'height':1024});shot('tablet')
 page.set_viewport_size({'width':390,'height':844});shot('mobile')
 page.select_option('#type','demo');run('demo')
 if os.getenv('FULL'):
  page.set_viewport_size({'width':1366,'height':920})
  page.select_option('#type','tech')
  page.select_option('#count','all')
  page.check('#detail')
  run(folder='review')
  page.select_option('#type','pass')
  page.select_option('#stage','queue2')
  page.check('#choices [value="queue2-f2"]')
  page.select_option('#size','land')
  page.select_option('#view','start')
  page.uncheck('#cross')
  original=page.evaluate("()=>[...document.querySelectorAll('input,select')].map(i=>[i.value,i.checked])")
  for pattern in ['**/stage_2.fbx','**/400.ttf']:
   page.route(pattern,lambda r:r.fulfill(status=404,body='missing'))
   page.click('#make')
   page.locator('output:has-text("Ошибка")').wait_for(timeout=15000)
   assert page.is_hidden('#save')
   page.unroute(pattern)
  run('camera',folder='review')
  assert page.evaluate("()=>[...document.querySelectorAll('input,select')].map(i=>[i.value,i.checked])")==original
  page.select_option('#view','end')
  run(folder='review')
  page.select_option('#view','hit')
  run(folder='review')
 assert not writes,writes
 b.close()
server.shutdown()