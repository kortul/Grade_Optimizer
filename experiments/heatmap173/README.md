# Светлое · Карта разности · #173

Independent review tool. Serve the repository root with `python -m http.server 8311` and open [the inspector](http://127.0.0.1:8311/experiments/heatmap173/). Use localhost or HTTPS for digest verification. No production imports changed. Start with [the analytical sheet](sheet.png) or [the linked profile](section.jpg).

## Inspection

Select A → B and a grid size. The two numbers are locally refined signed samples in metres. Coverage refers to the full rectangular grid around B including marginal cells. Select План / 3D to remove foreshortening. Drag to pan, zoom with the wheel or buttons. Pale diagonal stripes mark absent pairs, purple indicates conflicting or degenerate geometry. Blank background can include locations with neither source. Surface-only views show relief shading, not a height scale. In signed views read each side of the key outwards from zero. Values saturate at the end colours. Set both limits, lock across cases or use the symmetric option. For absolute mode set the positive limit to cover both magnitudes. Visual classes use the 0/1/3/6/10/15/20/30/40/50 sequence scaled to each limit. Histogram bins stay in fixed metres. Its two bars are shares of all valid plan area. Zero and the overlapping display band are reported separately.

Hover for the rendered cell centre, click to confirm it by a separate triangle lookup and pin. For arbitrary local X,Z use the fields under Точки и разрезы. Centre a pin with its numbered button. The vertical segment appears obliquely. Назад restores one previous camera. Разрез через максимум targets the largest signed sample. For another section select a point, choose a second direction point or enter degrees from +X toward +Z. Length is in plan metres. +90° and Разворот replace the current section. The initial cursor is at half length. Hover on the chart to see the location on terrain. Map hover projects to the station on the line. Click twice on profiles to snap a ruler to the nearest A or B height. A ruler can span a gap and measures endpoints only. Close with ×.

[Overview AA](AA.jpg) · [AB](AB.jpg) · [Stage 1](stage1.jpg) · [Stage 2](stage2.jpg) · [Pins](pin.jpg) · [Peak](peak.jpg) · [Contours](contours.jpg) · [Coverage](coverage.jpg) · [Distribution](distribution.jpg) · [Phone](mobile.jpg)

## Evidence and limitations

[Audit and research](AUDIT.md) · [All 15 runs](results.json) · [H neighbourhoods](axes.json). Numerical agreement applies to these decoded triangles. It says nothing about survey accuracy, construction readiness or payment. There is no verified finished Stage 1, complete Stage 2, semantic terrace check, published section catalogue or certified volume here.

Run in this directory with Node 24:

```sh
node test.mjs
node verify.mjs > /tmp/depth-results.json
node axes.mjs > /tmp/h-checks.json
# With the static server running and Python Playwright installed
CHROME=/path/to/chromium python browser.py
```

Browser tests regenerate evidence in the working directory. Measured in headless Chromium 133, software Canvas2D, at widths 1920/1440/1280/1024/768/390. All five downloads exercised. The 2400 × 1697 PNG is A4 landscape proportioned. It renders a fresh fixed-aspect viewport centred on the current camera, so the crop can differ. SVG is a standalone colour key. CSV uses semicolons and UTF-8 BOM. Points begin with refined high and low followed by pins. Keep the JSON alongside both CSV files for provenance. No physical phone, Mac, native GPU, printing or deployed Pages checks.

## Integration and rollback

Mount as an isolated same-origin iframe under АНАЛИЗ with a feature flag. Preserve host camera, selection and outlet before mounting. Remove the iframe and restore that state on exit. No parent scene writes, material changes, persistence or shared renderer lifecycle. Disable the entry to roll back. Standalone only until integration review.

For a native adapter use the named functions in [engine.mjs](engine.mjs) inside a module worker. Load only pinned IDs via [#184](../sections184/sources.mjs). Match the ordered pair allowlist in worker.mjs, metres and local frame. Reject unknown pairings before calling the generic math functions. Validate saved.version against version, then status(A,B,saved) against current before reuse. Bind caches to BOTH ids, design, revision, publication, method, version and spacing. Copy typed arrays before transfer. Abandon superseded workers and drop replies by instance and section/contour sequence. Keep point state, not just d. Recalculate when changing source or spacing. No persistent geometry cache yet. Rendering options never trigger asset reloads.

For #188/#192 use export.mjs report fields project, ordered sources, method, version, direction, units, x/z (first centre), n/m (columns/rows), h, s (grid statistics), high/low (additional samples), pins, display and warning. Use s.area for exclusive states, s.near as an overlapping statistic, s.bins for absolute intervals [from,to) split by sign, null to for infinity. Retain null d as missing. s.absolute is the grid extreme. Compare absolute high/low for the refined equivalent. section() returns the #184 chart contract plus centre. Link future published profiles only after checking ordered coordinates, source digests, units, algorithm and station origin. No #188 or #192 runtime dependency.
