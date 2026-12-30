"""Run from repository root with a local HTTP server on port 8071."""
import json, re
from pathlib import Path
from playwright.sync_api import sync_playwright

workspace = Path('analysis-workspace/workspace.mjs').read_text()
markup = re.search(r'<details data-fill>.*?</details>', workspace).group()
save = re.search(r'function save\(bytes, name\).*?\n}', workspace, re.S).group()
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={'width':390,'height':844})
    requests = []
    page.on('request', lambda r: requests.append((r.method,r.url)))
    page.goto('http://127.0.0.1:8071/analysis-workspace/receiver.mjs')
    page.set_content(markup)
    page.evaluate("""async () => {
        const {attachReceiver} = await import('/analysis-workspace/receiver.mjs');
        """ + save + """
        attachReceiver(document.querySelector('details'),save);
    }""")
    assert page.evaluate("""async () => {
        const {storage} = await import('/analysis-workspace/model.mjs');
        const db = await storage();
        if (!db.persistent || (await db.list()).rows.length) return false;
        const legacy = {version:1,id:crypto.randomUUID(),name:'Тест',min:0,revision:'old'};
        await db.save(legacy);
        const reopened = await storage();
        const {rows} = await reopened.list();
        return rows.length === 1 && JSON.stringify(rows[0].d) === JSON.stringify(legacy);
    }""")
    page.click('summary')
    assert not any('fixtures167' in u for _,u in requests)
    page.click('[data-demo]')
    page.wait_for_selector('pre:has-text("ТОЛЬКО ТЕСТ")', timeout=4000)
    assert page.evaluate('document.body.scrollWidth <= innerWidth')
    with page.expect_download() as download:
        page.click('[data-json]')
    report = json.loads(download.value.path().read_text())
    assert report['fixture'] and report['value']==12.5 and report['registration']=='unknown'
    page.route('**/result.json', lambda route: route.fulfill(status=404))
    page.click('[data-demo]')
    page.wait_for_selector('pre:has-text("Ошибка")', timeout=4000)
    assert page.locator('[data-json]').is_hidden()
    assert all(m=='GET' for m,_ in requests)
    assert page.evaluate('localStorage.length + sessionStorage.length')==0
    print('PASS: opt-in, mobile width, demo download, error clears export, GET only')
    browser.close()
