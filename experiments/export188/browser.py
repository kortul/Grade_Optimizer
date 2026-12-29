from playwright.sync_api import sync_playwright
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import threading,functools
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory='../..'))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome',args=['--enable-precise-memory-info'])
 page=b.new_page(viewport={'width':1360,'height':970})
 page.set_default_timeout(60000)
 page.on('pageerror',lambda e: print(e))
 import time
 start=time.monotonic()
 page.goto('http://127.0.0.1:%s/experiments/export188/'%server.server_port)
 page.wait_for_selector('#save:enabled')
 print('startup',time.monotonic()-start,flush=True)
 page.screenshot(path='shots/config.png',full_page=True)
 def run(name,button='#save'):
  page.evaluate('''()=>{window.gaps=[];let last=performance.now();window.timer=setInterval(()=>{let now=performance.now();gaps.push(now-last);last=now},16)}''')
  before=page.inner_text('output')
  with page.expect_download() as d:page.click(button)
  d.value.save_as('examples/'+name+'.xlsx')
  print(name,before,page.inner_text('output'),page.evaluate('()=>{clearInterval(timer);return [Math.max(...gaps),performance.memory.usedJSHeapSize]}'),flush=True)
  if button=='#save':
   import openpyxl
   wb=openpyxl.load_workbook('examples/'+name+'.xlsx',read_only=True)
   assert [s.max_row-2 for s in wb]==list(map(int,page.locator('#sheets b').all_text_contents()))
   assert wb.worksheets[0]['B9'].value==int(page.inner_text('strong').splitlines()[0])
   wb.close()
 page.select_option('#mode','summary')
 run('summary')
 for q,n in [('queue1','Stage1'),('queue2','Stage2'),('all','All_Routes')]:
  page.select_option('#stage',q)
  page.select_option('#mode','normal')
  run('Svetloe_'+n)
 page.select_option('#mode','full')
 page.wait_for_selector('#save:enabled')
 page.screenshot(path='shots/preview.png',full_page=True)
 run('Svetloe_Run_Concerns')
 run('Svetloe_Run_Concerns')
 page.click('article>details summary')
 run('DEMO_Svetloe_Comparison','#comparison')
 run('DEMO_Svetloe_Earthworks','#earth')
 page.click('article>details summary')
 page.set_viewport_size({'width':390,'height':844})
 page.screenshot(path='shots/mobile.png',full_page=True)
 b.close()
server.shutdown()
