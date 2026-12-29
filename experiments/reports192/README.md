# Светлое · Отчёты / #192

Run `python -m http.server 8192 --bind 127.0.0.1` from the repository root and visit [Отчёты](http://127.0.0.1:8192/experiments/reports192/). Use a modern browser with module workers, Web Crypto, OffscreenCanvas and DecompressionStream. No build, external CDN, conversion service or production startup. Use LF checkout so digest and literal source checks match.

Выберите документ, формат и очередь. В списке трасс после названия указаны очереди. Для нескольких профилей выберите «Выбрать отдельно». Можно вывести профили перед ведомостью. Для старта, финиша или первого участка выберите одну трассу. Откройте «Предварительный просмотр», пролистайте страницы и нажмите «Скачать PDF». Изменение выборки сбрасывает просмотр. Настройки хранятся только в этом браузере. Для повторной проверки исходных файлов перезагрузите страницу.

[Презентация](examples/Svetloe_Executive_Presentation.pdf) · [Инженерный отчёт](examples/Svetloe_Technical_Report.pdf) · [F2](examples/Svetloe_Run_Passport_F2.pdf) · [H1](examples/Svetloe_Run_Passport_H1.pdf) · [H4](examples/Svetloe_Run_Passport_H4.pdf) · [ДЕМО](examples/DEMO_Svetloe_Comparison.pdf)

[Настройки](shots/configuration.png) · [Состав](shots/sections.png) · [Ракурс](shots/camera.png) · [Выбор трассы](shots/queue2-f2.png) · [Просмотр](shots/preview.png) · [Ограничения](shots/shared-h4.png) · [Планшет](shots/tablet.png) · [Телефон](shots/mobile.png) · [Скачивание](shots/download.png) · [Все листы](proofs/)

## Architecture and evidence

Main 5421f328 is an ancestor of #188 at 8127a269. The index.html gradeOptimizerAppModuleBootstrap data attribute and import(appUrl.href) use app.webgpu.v78.js?v=7, Three r187 WebGPU, PerspectiveCamera and versioned optics. Open PRs #193, #195, #196 and #64 cover startup, classification tests, lift/wind performance and sky. This experiment imports no production runtime. Reviewed #165, #167–172, #177, #180–181, #186, #188 and #192.

* source.mjs checks both #188 geometry digests and the expected #181 revision on load. It calls extract once per session, including ownership, physical elevations, corrected #170 endpoints and #181 screening. The second profile walk stores only drawing samples, retaining endpoints and missing regions. No simplification feeds measurements. No source path, plan coordinates or draft text is printed. Reload to see publication changes. Changed inputs require explicit review and repinning before export.
* ui.mjs stores selection and revision locally. compose.mjs uses #188 prepare and typed named tables for all figures. Counts are by availability, not additions or construction work. Route class shares weight the whole route by skiing length. Positive signed grades descend, positive transverse fall is to the skier's right. Only paired widths appear. Empty coverage never supplies a zero width. The first three screening items on passport covers follow source order, not severity. Use detailed engineering tables for the complete list.
* view.mjs reuses #170 terrain digest and transform validation and its depth buffer. Queue 1 uses slopes_stage1, the expanded context includes stage_2. Shared and all-queue selections use expanded context for the cover. The projected curves overlay the mesh even behind terrain. Axes use existing route-class colours. Orthographic cameras fit actual bounds without vertical exaggeration. Start, finish and first flag use a cropped view. No north claim or constant print scale. Only exported ski surfaces are shown. Lifts, buildings, surrounding land, weather and vegetation are absent. These are analytical drawings, not completed resort imagery.
* Production WebGPU target readback needs synchronized frame, texture format, resolution and async lifetime management. WebGL2 would require an independent compatible scene. #179 experiments show performance and renderer compatibility risks. This approach uses a disposable worker and offscreen JPEG at 2200 px wide. A worker-only temporary canvas adapter satisfies #170 relief. Mesh data are reused across sequential captures. No camera, optics, target, stage, overlay, light or renderer in the active app is acquired or mutated. No restoration callbacks or duplicate Three scene. Cancellation terminates the worker. Errors discard the document. Preview uses the downloaded bytes and renders one page at a time.
* #169 inspired explicit missing coverage and method labels. #177 drafts have no verified comparable publication here. #186 synchronized alternative views require matching geometry and registration. The only A/B example uses #188 demo and delta, including a zero base. It runs in a separate document. Archived studies, estimates and drafts are excluded. There is no live Maya quantity or alternative selector. Do not mix in historical AA/AB studies. Require published stage, grading, parent, baseline, design and alternative IDs, geometry and calculation revisions, scope, coverage, units, publication time, exclusions and matching reference before enabling comparisons. Require vertical and geographic registration separately. No procedural model generation here.

## Publication design and technology

The [Panorama development plan](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/all-seasons-resorts/panorama/panorama-1999-master-plan/panorama_cdp_vol_1.pdf) and [Ecosign Turufjell](https://www.ecosign.com/projects/turufjell) informed the progression from network to stages and route evidence. [SE Group](https://segroup.com/our-services) distinguishes mountain planning, base area and trail design. Keep the evidence boundary visible on every map. [Arup HS1](https://www.arup.com/insights/high-speed-1-laying-the-tracks-for-transformation/) and [World Bank feasibility guidance](https://ppp.worldbank.org/sites/default/files/2024-09/tors_feasibility_study_0.pdf) informed the separation of indicators, decisions and limits. [ASLA presentation criteria](https://www.asla.org/awards-events-main-landing/honors-awards/pro-student-awards/2026-professional-awards-call-for-entries) and [USGS relief](https://earthquake.usgs.gov/education/geologicmaps/hillshades.php) informed figure hierarchy and restrained shading. Use project geometry instead of stock photography. The 16:9 spread pairs plans with a class key. A4 gives station tables repeated headings, aligned numbers and a fixed evidence footer. Teal labels identify measurements, orange marks checks, and existing class colours identify routes.

* [jsPDF 4.2.1](https://github.com/parallax/jsPDF/releases) MIT, npm dist/jspdf.umd.min.js and LICENSE. Direct vector paths, searchable text, embedded TTF and compressed JPEG. Manual pagination makes groups predictable. In-memory serialization, no streaming. PDF.js pdfjs-dist 5.4.624 Apache 2.0 build/pdf.min.mjs and pdf.worker.min.mjs with PDFJS-LICENSE, lazy preview in modern browsers. Roboto OFL 1.1 from [Google Fonts](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/roboto), fontTools static instances wdth 100, wght 400 and 700. All dependencies served locally.
* [pdf-lib](https://pdf-lib.js.org/docs/api/) MIT supports custom fonts with fontkit and vector paths, still requires manual flow. [pdfmake](https://pdfmake.github.io/docs/0.1/) MIT supports repeating tables, SVG and virtual fonts but adds a layout model for fixed spreads. Browser print CSS supports selectable text but print margins, background settings, file destination and pagination depend on the browser. SVG conversion adds font and transformation mapping. All can work with local assets. Only the selected writer was benchmarked.

## Verification

Node 22 and Python 3 with Playwright, Chrome, PyMuPDF, Pillow and openpyxl. Run in a disposable checkout. #188 browser.py regenerates its tracked demos and screenshots. Its verify.py glob also picks up the unrelated tracked Selection_summary.xlsx without a Трассы sheet and fails. Run the unchanged verifier in a scratch directory with routes.json, sections.json and just the seven newly generated workbooks in examples/. All seven passed.

```
cd experiments/export188
node snapshot.mjs
node test.mjs
python browser.py
cd ../reports192
node test.mjs
# Set FULL=1 in the environment for reconciliation and failure probes
python browser.py
python reconcile.py
python review.py
cd ../..
node scripts/validate-project.mjs
```

Chrome tested at 1440, 1366, 1280, 768 and 390 CSS pixels. Playwright supplies the exact local index to avoid workstation HTTP proxy script injection. Other resources come from localhost. The test rejects nonlocal requests and writes. Cancellation, missing FBX and font, retry, repeated capture, camera selection, page estimate, navigation and downloads exercised. No hardware phone, Firefox, Safari, deployed Pages or live production integration test. #170 including mesh 14, #181 12, ownership 7, difficulty and explicit save 5 passed. Project validator passed with LF and python3 available.

49 unique axes, 22 and 44 available, 27 owned by queue 2, 17 shared. 35 paired, 14 withheld. 804 screening rows split into 447 flagged intervals, 294 grade extrema and 63 unavailable checks. Reconciliation checks the downloaded XLSX and PDF rows including all 5,555 station widths and crossfalls, grade windows and screening values at displayed precision. F2 has 110 paired stations through the endpoint. H1 is shared. H4 has no accepted pair. The 32 sample pages were rasterized with PyMuPDF, inspected as contact sheets and checked for embedded fonts, Cyrillic and text bounds. Revisions included more room below crossfall charts, explicit map keys, selected profile findings and corrected preview file sizes.

| Chrome localhost | Pages | Seconds through first preview | Bytes |
|---|---:|---:|---:|
| Initial acquisition | — | 9.81 | — |
| Executive | 8 | 2.45 | 973767 |
| Technical selection | 15 | 1.89 | 891967 |
| F2 | 3 | 1.88 | 358091 |
| H1 | 3 | 1.91 | 701760 |
| H4 | 2 | 1.91 | 627773 |
| All profiles and stations | 318 | 4.45 | 2302750 |

Single run, local Chrome. 16 ms interval gaps up to 69.1 ms including preview. Main-page JS heap samples about 10–14 MB after preview. Worker, browser and GPU peaks were not measured. The full-detail stress PDF stays local. Only the six meeting samples are committed.

## Review and rollback

After engineering and privacy review, consider an opt-in АНАЛИЗ link passing stable route IDs and a publication revision. Keep app startup independent. Recheck rendering on mobile hardware and reconcile the next Maya publication before release. Remove the future link or omit this directory to roll back. No shared project writes, deployment or migration.
