from capture import launch,sync_playwright
with sync_playwright() as p:
    page=launch(p)
    page.add_init_script("Object.defineProperty(navigator,'gpu',{value:undefined})")
    page.goto('http://127.0.0.1:8179/experiments/forest179/?timer&w=640')
    page.wait_for_function('window.lab!==undefined')
    assert page.evaluate('lab.meta.backend')=='WebGL2'
    row=page.evaluate("lab.bench({...lab.config(),mode:'single'},6)")
    print(row)
    assert row['submitted']==620 and row['bytes']==0
    page.locator('canvas').screenshot(path='gpu-fallback.jpg')
