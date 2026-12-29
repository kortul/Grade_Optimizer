# Светлое · Export #188

Serve the repository root with `python -m http.server 8181 --bind 127.0.0.1` and open [the export experiment](http://127.0.0.1:8181/experiments/export188/). Use HTTPS or localhost for Web Crypto. No build, CDN, storage writes, project save or production boot. All measurements and file generation stay in the browser.

Choose an availability queue, expand the route list to narrow it, then choose a preset or individual sheets. Summary and warnings stay attached. Preview counts exclude headings. The detailed preset includes section stations where verified. The optional JSON picker accepts one local #177 draft per separate training workbook. Real compatible design pairs, publications for earthmoving and independent absolute elevations are unavailable. The two [sample books](examples/) use synthetic quantities only.

[Configuration](shots/config.png) · [Preview](shots/preview.png) · [Mobile](shots/mobile.png) · [Summary](shots/summary.png) · [Routes](shots/routes.png) · [Concerns](shots/concerns.png) · [Missing coverage](shots/missing.png) · [Comparison](shots/comparison.png)

## Audit and boundaries

Reviewed #165, #167–172, #177, #180–181, #186, #188 and #192. Main 5421f328 is an ancestor of be8c82e (includes 9eafc22). index.html gradeOptimizerAppModuleBootstrap imports app.webgpu.v78.js?v=7, using skier-route-queue.v3, slope-difficulty.v1 and mound-analysis-tab.v5. Open PRs during review were #193 and #196 on startup/rendering, #195 on difficulty tests and #64 on sky changes. No production imports changed.

The active app downloads preset JSON, scene configuration and edited GLB and uses blob URLs for download fallback. Preserve the explicit project folder picker, snapshot handling for unloaded variants and deferred parking, and the historical ZIP workflow separately. No active CSV path was found that carries typed cells, validity and provenance together. Neither presets nor renderer snapshots constitute a verified earthwork publication. Reuse download semantics only. Do not mix historical AA/AB studies with current geometry.

* Dashboard 06cf9bf pairs units, method and Russian labels with coverage and validity. Keep unknowns blank. Source revisions belong to measurements, UTC preparation time to the report.
* Source-worker verifies both input digests before acquisition. source.mjs uses the corrected passport catalog, physical height normalization, profile and #181 screening, retaining one owner plus stable curve ID and checking collisions by object identity. Never serialize source paths or plan coordinates. Summary lengths count selected IDs once. Queue lists are membership views, not incremental construction quantities. Sampled minimum and maximum widths are reported. No authoritative mean width was supplied.
* report.mjs returns named tables of typed values shared by preview, Excel and a future #192 renderer. book.mjs owns styles, print areas, repeating headers, pagination and numeric formats. ExcelJS strings are literal, no formula or hyperlink objects accepted from drafts. No embedded charts pending print and cross-reader validation. Conditional scales highlight length and width. A difficulty-by-length plot needs an agreed choice of plan or ski length. Sustained extrema require equal windows. Real earthwork charts await compatible publications.
* draft177.mjs is the pinned consumer model from d0af075, formatted locally. Its only references are teaching fixtures. Do not import published results from draft JSON. For #186 comparisons use B minus A and divide by A only where defined. Reject unmatched baselines, revisions, geometry, scope, coverage, metric, method or units. extras.mjs demonstrates the future layout only. Before enabling real alternatives require verified publication, stage, design, alternative, grading, parent and reference IDs, common frame, calculation and geometry revisions, exclusions, material movements and coverage from Maya. Carry these through the publication adapter, including timestamps and assumptions. Never derive gross handling from net quantities.

## Writer choice

[ExcelJS 4.4.0](https://github.com/exceljs/exceljs/tree/v4.4.0) MIT, vendored dist/exceljs.min.js and LICENSE. SHA-256 7e49da68588e250dbb8bba190d2caa8ab3787cc0284bda1d8b2f805c4df742c9. Browser bundle 947702 bytes loaded only inside the export worker. Document model supports styles, filters, frozen panes, conditional rules and formulas without a calculation engine. Browser streaming writer unavailable. Mature but slow stable release cadence and transitive dependencies warrant renewed review before integration. No runtime package installation.

[SheetJS CE](https://docs.sheetjs.com/docs/miscellany/license/) Apache 2.0 offers broad format support, formulas, filtering and multiple browser builds. Advanced presentation and chart requirements need separate evaluation of commercial features. Track upstream distribution separately from npm. [write-excel-file](https://www.npmjs.com/package/write-excel-file) MIT is a narrower browser writer with styles and frozen rows. Conditional rules, charts and print parity were less certain. Native OOXML can minimize dependencies and stream ZIP entries but requires maintaining packaging, escaping, relationship and style compatibility. All can operate locally with bundled code and Unicode strings. Only ExcelJS was benchmarked and verified in desktop Excel here. No comparative bundle measurements or LibreOffice verification. Avoid any external conversion service.

## Reproduction and reconciliation

Run in this directory with Node 22, Python 3, openpyxl, Playwright and installed Chrome.

```
node snapshot.mjs
node test.mjs
python browser.py
python verify.py
```

The optional local snapshot asserts every unique route against #181 before writing ignored JSON caches. Use ?cache only for controlled local review after regenerating both files. The default browser path computes once per page in a disposable worker. browser.py writes Stage1, Stage2, All_Routes and Run_Concerns XLSX under examples plus two demos and a summary probe. Full analytical files stay local. verify.py opens each with an independent reader, checks data types, IDs, numeric values, filters, print area, freezes, links and separation. Floating-point comparisons of derived measurements allow browser math variation within 1e-10 absolute or 1e-12 relative.

| Check | Observed on this revision |
|---|---|
| Queue 1 / Queue 2 / Queue 2 own | 22 / 44 / 27 |
| Shared / resort unique | 17 / 49 |
| Sustained / paired / withheld | 49 / 35 / 14 |
| F2 / F3 paired stations | 110 / 308 including final station |
| Extrema / sections / screening rows | 294 / 5555 / 804 including unavailability |
| Selected all plan length | 23,618.83 m displayed |

Chrome localhost cold preparation 8.89 s. Summary preparation 1 ms, serialization 39 ms, 9555 bytes. Detailed preparation 3 ms, serialization 1059 then 1187 ms, 702023 bytes. A 16 ms interval saw gaps up to 32 ms during detailed export. Main-page JS heap samples after summary and both detailed downloads were 4.5, 6.3 and 7.2 MB. These exclude worker peaks and do not establish leak freedom. Workers terminate and URLs expire after download. Cancel stops serialization. Chunking was deferred because the largest tested book fits in memory. Prefer a reviewed precomputed publication over raw geometry for production.

Passport 13 tests and concerns 12 passed. Explicit save, difficulty, queue ownership and node scripts/validate-project.mjs passed with Node 22, LF checkout and Python 3 on PATH as python3. CRLF causes literal source checks to fail on Windows. Desktop Excel ranges inspected via CopyPicture. Print preview, mobile hardware, CI and production integration remain unverified.

## Integration and rollback

After engineering review, expose an opt-in link from АНАЛИЗ with a stable selection and verified publication identity. Reconcile against a disposable Maya scene before release. Do not preload the writer. Roll back by removing that future link or omitting the experiment directory. No saved state migration is needed.
