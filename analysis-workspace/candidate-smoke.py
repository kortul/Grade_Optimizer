"""Run from repo root with Playwright and local three@0.187.0."""
import os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Quiet)
Thread(target=server.serve_forever, daemon=True).start()
three = next(p for p in (Path('node_modules/three'), Path('../node_modules/three'))
             if (p / 'build/three.webgpu.js').exists())
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME'),
                                 args=['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport=dict(width=960, height=600))
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route_web_socket('**/*', lambda ws: None)
    page.route('https://cdn.jsdelivr.net/npm/three@0.187.0/**',
               lambda r: r.fulfill(path=three / r.request.url.split('0.187.0/')[1]))
    page.goto(f'http://127.0.0.1:{server.server_port}/analysis-integration.html',
              wait_until='domcontentloaded')
    print("DOM loaded", flush=True)
    page.wait_for_function('window.__GRADE_OPTIMIZER_MODE_API && document.getElementById("sceneLoading").getClientRects().length===0', timeout=120000)
    cdp = page.context.new_cdp_session(page)
    cdp.send('Performance.enable')
    for mode in ['drone', 'skier', 'overview']:
        print(mode, page.evaluate('m=>window.__GRADE_OPTIMIZER_MODE_API.set(m)', mode), flush=True)
        page.wait_for_function('m=>window.__GRADE_OPTIMIZER_MODE_API.get()===m', arg=mode)
        for i in range(4):
            page.wait_for_timeout(5000)
            assert not errors and not page.is_visible('#webgpuPreviewError'), errors[:2]
            metrics = {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}
            print(mode, metrics['TaskDuration'], metrics['JSHeapUsedSize'],
                  page.evaluate('window.__GRADE_OPTIMIZER_MODE_API.diagnostics().frameTimingSummary'), flush=True)
    page.click('#moundAnalysisToggle')
    for _ in range(3):
        page.click('#aw [data-act="tab:3"]')
        page.wait_for_selector('#view186:enabled')
        page.click('#aw [data-act="tab:0"]')
        assert page.locator('#hud186').count() == 0
    page.click('#aw [data-act=close]')
    page.wait_for_timeout(1000)
    assert not errors and not page.workers, (errors[:2], page.workers)
    browser.close()
