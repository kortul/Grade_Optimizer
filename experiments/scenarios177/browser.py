"""Run from this directory with Playwright and Chromium."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,os

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/'%server.server_port
Path('shots').mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    ctx=browser.new_context(viewport={'width':1440,'height':1000})
    ctx.add_init_script('window.writes=0; window.showDirectoryPicker=window.showSaveFilePicker=()=>{writes++;throw Error()}')
    errors=[]
    def page():
        t=ctx.new_page()
        t.set_default_timeout(3500)
        t.on('pageerror',lambda e: errors.append(str(e)))
        t.goto(url)
        t.wait_for_selector('#output')
        return t
    t=page()
    def click(k): t.locator('#'+k).click()
    def shot(k):
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
        t.screenshot(path='shots/'+k+'.png',full_page=not t.locator('dialog[open]').count())
    def name(n):
        t.fill('#name',n)
        click('ok')
        t.wait_for_selector('h1:text-is("'+n+'")')
    def edit(k,v):
        t.fill('#'+k,v)
        t.wait_for_selector('#save:enabled')
    def save():
        click('save')
        t.wait_for_selector('#save:disabled')
    shot('published')
    click('new')
    shot('create')
    name('Северный участок')
    edit('usable','75')
    shot('edit')
    save()
    t.reload()
    t.click('#list button')
    assert t.input_value('#usable')=='75'
    click('copy')
    name('Вариант 2')
    click('rename')
    name('Повторное использование')
    edit('usable','95')
    save()
    t.select_option('#against',index=1)
    shot('compare')
    for w in [1920,1440,1280,1024,768,390]:
        t.set_viewport_size({'width':w,'height':900})
        shot(str(w))
        assert t.evaluate('[...document.querySelectorAll("table,button,aside")].every(e=>e.scrollWidth<=e.clientWidth+1)')
    t.set_viewport_size({'width':1280,'height':900})
    edit('depth','7')
    shot('unsupported')
    click('resetdepth')
    assert t.input_value('#depth')=='8'
    click('reset')
    assert t.input_value('#usable')=='90'
    save()
    with t.expect_download() as dl: click('export')
    data=json.loads(dl.value.path().read_text())
    def upload():
        t.set_input_files('#file',dict(name='draft.json',mimeType='application/json',buffer=json.dumps(data).encode()))
        t.wait_for_selector('dialog[open]')
    upload()
    shot('import')
    click('ok')
    t.wait_for_selector("#list button:nth-child(3)")
    click('delete')
    click('cancel')
    click('delete')
    click('ok')
    t.wait_for_selector("#list button:nth-child(3)",state="detached")
    data['source']['geometryRevision']='old'
    upload()
    click('ok')
    t.wait_for_selector('text=Устаревшая версия проекта')
    shot('stale')
    assert not t.locator('#output').count()
    click('base')
    t.select_option('#site','2')
    assert 'Частичное' in t.inner_text('#output')
    t.select_option('#site','0')
    u=page()
    for tab in [t,u]:tab.locator('#list button').last.click()
    edit('usable','85')
    save()
    u.wait_for_selector('#notice:not(:empty)')
    u.fill('#usable','70')
    u.click('#save')
    u.wait_for_selector('text=Запись уже изменена',strict=False)
    assert t.evaluate('writes===0 && localStorage.length===0')
    print('Chromium',browser.version,t.evaluate("""async()=>{
      const {openStore}=await import('./store.mjs'),db=await openStore()
      const {create,examples}=await import('./model.mjs')
      let start=performance.now()
      const d=create(examples[0],'Тест')
      let token
      for(let i=0;i<100;i++) token=await db.save(d,token)
      const ms=performance.now()-start
      await db.remove(d.id,token)
      start=performance.now()
      for(let i=0;i<100;i++)await db.list()
      return {msWrite100:ms,msRead100:performance.now()-start,bytes:new Blob([JSON.stringify({d,token})]).size}
    }"""))
    t.evaluate("""async()=>new Promise(resolve=>{
      const r=indexedDB.open('svetloe-local-177')
      r.onsuccess=()=>{const tx=r.result.transaction('drafts','readwrite')
      tx.objectStore('drafts').put({d:null},'bad');tx.oncomplete=()=>resolve(true)}
    })""")
    t.reload()
    t.wait_for_selector('text=Повреждено записей')
    t.click('#list button:last-child')
    t.evaluate("""()=>{const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args){const result=put.apply(this,args);this.transaction.abort();return result}}""")
    edit('usable','55')
    click('save')
    t.wait_for_selector('text=Проверьте свободное место')
    t.on('dialog',lambda dialog:dialog.accept())
    t.reload()
    t.click('#list button:last-child')
    assert t.input_value('#usable')!='55'
    t.evaluate("""()=>{IDBObjectStore.prototype.put=()=>{throw new DOMException('quota','QuotaExceededError')}}""")
    edit('usable','65')
    click('save')
    t.wait_for_selector('text=Недостаточно места')
    assert t.is_enabled('#export')
    ctx.add_init_script("Object.defineProperty(window,'indexedDB',{get(){throw Error()}})")
    t=page()
    assert 'Только в памяти' in t.inner_text('#storage')
    click('new')
    name('Тест')
    assert not errors,errors
    browser.close()
