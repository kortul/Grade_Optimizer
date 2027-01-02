"""Run with Playwright and CHROMIUM set to the local executable. No network."""
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

html = (Path(__file__).parents[1] / 'index.html').read_text()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page = browser.new_page()
    page.route('**/*', lambda route: route.abort())
    page.set_content(re.sub(r'<script\b[^>]*>.*?</script>', '', html, flags=re.S | re.I))
    page.evaluate("""() => {
      document.querySelector('#app').classList.add('skier-mode')
      document.querySelector('#sceneLoading').remove()
      document.querySelector('#nextSlope').hidden=false
      document.querySelector('#skierViewStatus').textContent='3-Е ЛИЦО'
      document.querySelector('#groundState').textContent='Скоростная стойка'
    }""")
    for width in [568, 640, 720, 721, 820, 1000, 1024, 1120, 1152, 1280, 1440, 1920]:
        page.set_viewport_size({'width':width, 'height':min(480,width*2//3) if width<=720 else 640})
        hud = page.locator('#skierHud')
        right = hud.evaluate('e=>e.getBoundingClientRect().right')
        print(width, right)
        assert 0 < right <= width * .42, 'HUD encroaches on skier and poles'
        prompt = page.locator('#nextSlope').bounding_box()
        assert 90 < prompt['width'] < 180 and prompt['x'] > right
        assert prompt['x'] + prompt['width'] <= width
        buttons = hud.locator('[data-skier-camera]')
        assert buttons.count() == 4
        for button in buttons.all():
            assert button.is_visible()
            assert button.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), button.inner_text()
    page.set_viewport_size({'width':390, 'height':844})
    page.evaluate("document.getElementById('app').classList.add('mobile-mode')")
    assert page.locator('#nextSlope').bounding_box()['width'] < 180
    page.evaluate("document.getElementById('app').classList.remove('skier-mode')")
    assert not page.locator('#nextSlope').is_visible()
    browser.close()
