"""Run one isolated SwiftShader scenario per process from repository root."""
import argparse
import json
from pathlib import Path
from subprocess import check_output
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("scenario", choices=["base", "overview", "drone", "skier", "wipe"])
parser.add_argument("--chromium", required=True)
parser.add_argument("--three", type=Path, help="Local three@0.187.0 package")
parser.add_argument("--port", type=int, default=8179)
args = parser.parse_args()
rev = check_output(["git", "rev-parse", "HEAD"], text=True).strip()
if check_output(["git", "status", "--porcelain", "--untracked-files=no"]).strip():
    raise SystemExit("Use a clean checkout for revision labels")
prefix = Path(f"{rev}-{args.scenario}")
query = "" if args.scenario == "base" else f"?graphics205&env=SwiftShader&rev={rev}"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=[
        "--enable-unsafe-webgpu", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        "--enable-features=Vulkan", "--use-vulkan=swiftshader"])
    page = browser.new_page(viewport={"width": 640, "height": 480})
    page.set_default_timeout(180000)
    page.on("pageerror", lambda e: print("error", e, flush=True))
    page.on("console", lambda m: print(m.text, flush=True) if m.type == "error" else None)
    if args.three:
        page.route("https://cdn.jsdelivr.net/npm/three@0.187.0/**",
                   lambda r: r.fulfill(path=args.three / r.request.url.split("0.187.0/")[1]))
    page.goto(f"http://127.0.0.1:{args.port}/analysis-integration.html{query}",
              wait_until="domcontentloaded")
    page.locator("#sceneLoading").wait_for(state="hidden")
    if args.scenario in ("drone", "skier"):
        page.evaluate("m=>__GRADE_OPTIMIZER_MODE_API.set(m)", args.scenario)
        page.wait_for_function("m=>__GRADE_OPTIMIZER_MODE_API.diagnostics().mode===m",
                               arg=args.scenario)
    if args.scenario == "wipe":
        page.click("#moundAnalysisToggle")
        page.wait_for_selector('#aw [data-act="checks"]')
        for tab in [0, 1] * 5 + [3]:
            page.click(f'#aw [data-act="tab:{tab}"]')
        page.click("#aw [data-mode=wipe]")
        page.wait_for_selector("#hud186 .divider")
    if query:
        page.wait_for_function("!!window.graphics205")
        page.evaluate("graphics205.suite()")
        report = page.evaluate("graphics205.report")
        prefix.with_suffix(".json").write_text(json.dumps(report, indent=2))
        if report["failures"] or len(report["samples"]) != 5:
            raise SystemExit("Incomplete matrix")
    page.screenshot(path=prefix.with_suffix(".jpg"))
