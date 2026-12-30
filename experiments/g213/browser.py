"""Run against localhost with #214 copied under experiments/g214."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'), args=[
        '--enable-unsafe-webgpu', '--disable-gpu-watchdog', '--use-angle=swiftshader', '--use-vulkan=swiftshader',
        '--enable-features=Vulkan', '--disable-vulkan-surface'])
    page = browser.new_page()
    page.set_default_timeout(60000)
    page.goto('http://127.0.0.1:8112/analysis-integration.html', wait_until='domcontentloaded')
    page.get_by_text('G · Сверка 0.1', exact=True).click()
    root = page.locator('details:has([data-pass])')
    source = root.get_by_label('Источник')
    for mode in ('full', 'stale', 'partial', 'missing', 'full'):
        source.select_option(mode)
        root.locator(f'[data-pass="{mode}"]').wait_for()
        assert 'mock-G4' in root.locator('output').inner_text()
        assert root.locator('canvas').is_visible()
        assert root.get_by_label('Станция').count() == int(mode != 'stale')
        print(mode)
    root.get_by_label('Станция').select_option('40')
    assert '28 м' in root.locator('option:checked').all_text_contents()[-1]
    for slot in ('B', 'A'):
        root.get_by_label('Ревизия').select_option(slot)
        root.locator('[data-pass="empty"]').wait_for()
        assert not root.locator('canvas').is_visible()
        assert not root.get_by_label('Станция').count()
    browser.close()
