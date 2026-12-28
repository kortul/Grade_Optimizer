"""Run from this directory. Requires Python Playwright with Chromium."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from os import getenv
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
server = ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/experiments/dashboard169/'
Path('shots').mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=getenv('CHROMIUM'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page()
    page.set_default_timeout(6500)
    errors, requests=[], []
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('request',lambda r: requests.append((r.method,r.url)))
    def shoot(name):
        page.evaluate('() => new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
        page.screenshot(path='shots/'+name+'.png')
    def size(w,h):
        page.set_viewport_size(dict(width=w,height=h))
    def ready():
        page.get_by_text('Рельеф загружен').wait_for()
        page.get_by_text('Оси трасс',exact=True).wait_for()
    def checklayout():
        assert page.evaluate("""() => {
         const box=id=>document.getElementById(id).getBoundingClientRect();
         return document.body.scrollWidth<=innerWidth && box('warning').bottom<=innerHeight &&
          box('map').height>=200 && box('list').height>55 && box('warning').top>=0
        }""")
    # Keep overview usable when an optional asset fails.
    page.route('**/centerlines-v75.bin',lambda route:route.abort())
    page.goto(url)
    page.get_by_text('Оси не загружены',exact=False).wait_for()
    page.click('#mode')
    page.click('#plus')
    page.unroute('**/centerlines-v75.bin')
    size(1440,900)
    page.goto(url)
    ready()
    assert not any('fixtures.mjs' in r for _,r in requests)
    shoot('summary')
    page.click('#toggle')
    page.click('#plus')
    page.mouse.move(1,1)
    before=page.locator('#map').screenshot()
    page.select_option('details select',label='A1')
    page.get_by_text('Очередь 1 · A1').wait_for()
    shoot('focus')
    page.click('#back')
    assert page.inner_text('#toggle')=='Показать оси'
    page.mouse.move(1,1)
    assert page.locator('#map').screenshot()==before
    page.select_option('details select',label='A2')
    page.click('#mode')
    assert page.locator('#back').is_hidden()
    assert page.inner_text('#toggle')=='Скрыть оси'
    page.click('#mode')
    page.click('#history')
    page.select_option('#list select','AB')
    assert '881' in page.inner_text('#list')
    shoot('archive')
    size(1920,1080)
    page.goto(url+'demo.html')
    ready()
    page.locator('details summary').nth(1).click()
    shoot('details')
    count=len(requests)
    for i,n in [(1,27),(2,44),(0,22),(2,44)]:
        page.select_option('#stage',str(i))
        assert str(n) in page.locator('summary strong').first.inner_text()
    page.get_by_text('Рельеф загружен').wait_for()
    shoot('final')
    assert not any(r.endswith('.glb') for _,r in requests[count:])
    size(1280,720)
    page.select_option('#sample','2')
    shoot('missing')
    page.select_option('#sample','4')
    page.get_by_text('Несовместимая база',exact=False).last.wait_for()
    shoot('laptop')
    for w,h in [(1024,768),(768,1024),(844,390),(390,844)]:
        size(w,h)
        page.select_option('#sample','3')
        page.locator('#warning').get_by_text('Требуется обновление',exact=False).wait_for()
        checklayout()
        shoot('width-'+str(w))
    assert not errors,errors
    assert all(method=='GET' for method,_ in requests)
    assert page.evaluate('localStorage.length+sessionStorage.length')==0
    print('Browser checks passed',browser.version)
    browser.close()
server.shutdown()
