import os
from playwright.sync_api import sync_playwright
from pathlib import Path
import time,threading,http.server,functools
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory='../..'))
threading.Thread(target=server.serve_forever,daemon=True).start()
Path('captures').mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
 p=b.new_page()
 errors=[]
 p.on('pageerror',lambda e: errors.append(str(e)))
 p.on('console',lambda msg: print(msg.text[:130]))
 start=time.monotonic()
 p.goto(f'http://127.0.0.1:{server.server_port}/experiments/concerns181/')
 p.wait_for_selector('#foot:not(:empty)',timeout=90000)
 print('ready',time.monotonic()-start,p.inner_text('#stats'),errors,flush=True)
 for w,kind,file in [(1920,'','overview'),(1440,'Уклон · максимум','grade'),(1280,'Обратный','uphill'),(1024,'Поперечный','cross'),(768,'Сужение','width'),(1440,'Перелом','transition'),(1280,'Нет данных','missing'),(390,'Пологий','mobile')]:
  p.set_viewport_size(dict(width=w,height=1050))
  p.select_option('#kind',label=kind or 'Все категории')
  p.wait_for_function("!document.querySelector('#title').textContent.startsWith('Открываем')")
  p.wait_for_timeout(150)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
  print(w,p.inner_text('#title'),errors,flush=True)
  p.screenshot(path='captures/'+file+'.jpg',full_page=True)
 p.set_viewport_size(dict(width=1280,height=1000))
 p.locator('main>details>summary').click()
 p.screenshot(path='captures/criteria.jpg',full_page=True)
 p.fill('[name=flat]','4')
 start=time.monotonic()
 p.click('form button:first-of-type')
 p.wait_for_function("document.querySelector('#stats').textContent.includes('49')")
 print('change',time.monotonic()-start)
 p.select_option('#kind',label='Уклон · максимум')
 p.wait_for_timeout(400)
 p.click('#rotate')
 before=p.evaluate("[document.querySelector('#title').textContent,document.querySelector('#map').toDataURL()]")
 p.locator('nav button').nth(3).click()
 p.wait_for_timeout(400)
 p.click('#back')
 p.wait_for_timeout(400)
 assert before==p.evaluate("[document.querySelector('#title').textContent,document.querySelector('#map').toDataURL()]")
 start=time.monotonic()
 p.locator('#chart').click()
 print('profile click',time.monotonic()-start)
 p.locator('#map').click()
 assert not errors,errors
