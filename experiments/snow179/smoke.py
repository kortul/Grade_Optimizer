"""Run against the lab served on localhost:8112. No project writes."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

url = 'http://127.0.0.1:8112/experiments/snow179/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME'),
        args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
    page = browser.new_page(viewport=dict(width=960, height=540))
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    if os.getenv('THREE188'):
        package = Path(os.environ['THREE188']).resolve()
        def local(route):
            path = (package / route.request.url.split('0.188.0/')[1]).resolve()
            assert path.is_relative_to(package)
            route.fulfill(path=path, headers={'Access-Control-Allow-Origin': '*'})
        page.route('https://cdn.jsdelivr.net/npm/three@0.188.0/**', local)

    page.goto(url+'?gl&test')
    page.wait_for_function('window.done?.parity || window.done?.error', timeout=90000)
    assert page.evaluate('done.parity && done.backend==="WebGL 2"'), errors
    page.locator('#piste').click()
    page.wait_for_function('window.pisteStats', timeout=45000)
    stats = page.evaluate('pisteStats')
    assert stats['meshCount'] == 20 and stats['unclassified'] == 1, stats
    def capture(on):
        page.locator('#snow').set_checked(on)
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
        return page.screenshot(clip=dict(x=100,y=220,width=760,height=220))
    before = capture(True)
    assert before != capture(False)
    assert before == capture(True)
    page.locator('button').first.click()
    page.set_viewport_size(dict(width=390,height=844))
    page.add_init_script("Object.defineProperty(navigator,'gpu',{value:undefined})")
    page.goto(url)
    page.wait_for_function('window.done')
    assert page.evaluate('done.backend==="WebGL 2" && document.body.scrollWidth<=innerWidth')
    assert not errors, errors
    print('PASS', stats)

    page.goto(url+'water.html?gl')
    first = None
    samples = {}
    for mode in ('ice', 'sky', 'half', 'full', 'ice'):
        page.locator('select').select_option(mode)
        page.wait_for_function('m=>window.stats?.mode===m', arg=mode)
        samples[mode] = page.evaluate('window.stats')
        if mode == 'ice':
            crop = page.screenshot(clip=dict(x=100,y=320,width=760,height=110))
            if first is not None:
                assert crop == first
            first = crop
    assert samples['half']['triangles'] == samples['full']['triangles']
    assert samples['half']['triangles'] > samples['sky']['triangles']
    assert samples['ice']['calls'] == samples['sky']['calls']
    assert not errors, errors
    print(samples)
    browser.close()
