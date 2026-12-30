"""Run with python + Playwright against a local static server on port 8111.
Pass a Chromium executable as argv[1] if needed. Screenshots go to cwd.
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = "http://127.0.0.1:8111/analysis-workspace/test-terrain.html"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[1] if len(sys.argv)>1 else None)
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    expect(page.locator("body")).to_have_text("PASS")
    # Pause the existing fixture immediately after opening the terrain tab.
    source = Path(__file__).with_name("test-terrain.html").read_text(encoding='utf-8')
    prefix, marker, _ = source.partition('click("terrain:0");')
    assert marker
    page.route(url, lambda route: route.fulfill(
        content_type="text/html", body=prefix + "</script>"))
    for width in (1440, 390):
        page.set_viewport_size({"width": width, "height": 844})
        page.goto(url)
        for i, tool in enumerate(("heatmap173", "sections184", "retention183")):
            opener = page.locator(f'[data-act="terrain:{i}"]')
            opener.click()
            for _ in range(100):
                if page.workers:
                    break
                page.wait_for_timeout(50)
            assert len(page.workers) == 1 and "terrain-worker.mjs" in page.workers[0].url
            page.locator("#aw-terrain .native").scroll_into_view_if_needed()
            page.screenshot(path=f"{tool}-{width}.png")
            with page.workers[0].expect_event("close", timeout=5000):
                page.locator("#aw-terrain button").first.click()
            expect(opener).to_be_focused()
            assert not page.workers
            print(width, tool, "PASS")
    assert not errors, errors
    browser.close()
