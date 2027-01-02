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
 p=b.new_page(viewport={'width':1060,'height':720})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('pageerror',lambda e:print(str(e)[:150]))
 p.set_default_timeout(60000)
 def serve(r):
  url=r.request.url
  prefix='https://cdn.jsdelivr.net/npm/three@0.187.0/'
  if url.startswith(prefix):
   return r.fulfill(path=Path(os.environ['THREE_DIR'])/url[len(prefix):],headers={'Access-Control-Allow-Origin':'*'})
  if url.startswith(base+'preview/analysis-workspace/scene.mjs'):
   src=Path('preview/analysis-workspace/scene.mjs').read_text().replace('const pose = () =>','const pose = window.testPose = () =>')
   return r.fulfill(content_type='text/javascript',body=src)
  if url.startswith(base):return r.continue_()
  r.abort()
 p.route('**/*',serve)
 p.on('response', lambda r: print(r.status,r.url[:135]) if r.status>=400 else None)
 p.set_default_timeout(45000)
 if os.getenv('FULL_SCENE'):
  p.set_viewport_size({'width':800,'height':520})
  p.goto(base+'preview/',wait_until='domcontentloaded')
  p.locator('#sceneLoading').wait_for(state='hidden',timeout=240000)
  print('overview ready')
  p.locator('#moundAnalysisToggle').evaluate('(e)=>e.click()',timeout=90000)
  p.mouse.move(550,360)
  p.mouse.wheel(0,-260)
  p.wait_for_timeout(1200)
  before=p.evaluate('testPose().map(v=>v.toArray())')
  p.locator('#aw a[href="./design/"]').evaluate('(e)=>e.click()',timeout=90000)
  p.wait_for_url('**/preview/design/',timeout=90000)
  p.wait_for_selector('canvas',timeout=65000)
  assert p.url.endswith('/preview/design/')
 else:
  p.goto(base+'preview/design/')
 p.wait_for_selector('canvas')
 p.wait_for_timeout(600)
 p.screenshot(path='/tmp/demo.jpg',quality=84)
 slider=p.get_by_role('slider')
 slider.press('ArrowRight')
 assert int(slider.get_attribute('aria-valuenow'))>50
 p.click('#overlay')
 assert slider.is_hidden()
 p.select_option('#right','sim-E')
 assert 'н/д' in p.inner_text('#panel')
 p.click('tbody tr:nth-child(3) button')
 p.click('#runs')
 p.wait_for_timeout(300)
 p.screenshot(path="/tmp/passport.jpg",quality=82)
 for i in range(4):
  p.locator('.goRun nav button').nth(i).click()
  p.click('.locate')
 for tab in ['terraces','base']:
  p.click('#'+tab)
  if tab=='terraces':
   p.locator('.gt-row').filter(has_text='G1').first.click()
   p.wait_for_selector('#scene [role=img]')
   p.screenshot(path='/tmp/conflict.jpg',quality=84)
  else:p.locator('.gt-row').first.click()
  print(tab,p.inner_text('#panel')[:95])
 p.wait_for_timeout(350)
 p.screenshot(path="/tmp/base.jpg",quality=82)
 p.click('#split')
 p.set_viewport_size({'width':390,'height':844})
 for tab in ['compare','runs','terraces','base']:
  p.click('#'+tab)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),tab
 if os.getenv('FULL_SCENE'):
  p.set_viewport_size({'width':800,'height':520})
  p.click('header a',timeout=65000)
  p.locator('#sceneLoading').wait_for(state='hidden',timeout=240000)
  p.wait_for_timeout(900)
  after=p.evaluate('testPose().map(v=>v.toArray())')
  assert max(abs(x-y) for a,b in zip(before,after) for x,y in zip(a,b))<0.001,(before,after)
  print('camera roundtrip OK')
 assert not errors,errors
 print('passed')
 b.close()
