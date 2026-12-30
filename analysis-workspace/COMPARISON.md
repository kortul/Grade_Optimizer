# Светлое · native visual comparison · #186

**Draft for independent review. Hold production.** Serve the repository over localhost or HTTPS and open [analysis-integration.html](../analysis-integration.html) → АНАЛИЗ → Сравнение. The default pair is historical H. Choose the original ground on one side and a queue on the other to open Разница or Разрез. For the latter click two points and move over the profile. A ⇄ B reverses the order. Reopening a saved section checks the ordered source identities, method and publications.

## Source compatibility

| Source | Visual pass over shared context | Local calculations |
|---|---|---|
| Естественный рельеф | Existing base terrain without the queue slope roots | Reference or candidate against either pinned slope mesh |
| Очередь 1 | slopes_stage1 | Partial slope grid against ground |
| Очередь 2 | slopes_stage1 plus stage_2, following the host phase convention | Only the published stage_2 slope mesh against ground. This is not incremental work |
| Насыпь H · Вариант 1 / 2 | SHA-256 checked analysis_aa / analysis_ab GLBs at 0.01 scale, one per pass | Visual studies only |
| Same source | Supports visual parity checks | No inferred zero quantity |
| Future Maya | No automatic acceptance | Requires explicit validation and pairing |

Queue-to-queue statistics use verified route records by queue membership from the same #188 publication. Shared routes count once in each applicable queue. Changes are B − A and relative to A, with undefined percentages for zero A. Difficulty is a count by class. Maximum drop is per route. These figures describe published axes independently of cumulative display layers or user edits. No matched historical route inventory is assumed.

The #173 worker checks source and metadata hashes through #184, restores local metric XZ/Y and samples both meshes at identical XZ centres every 4 m within the design rectangle. No global registration claim. Reversal exchanges ordered arrays before statistics, probes and TIN cuts. The mesh remains the display anchor. White means within the selected ±0.1, 0.5 or 1 m tolerance. Blue is lower, warm is higher and grey indicates no reliable pair. Cells without either usable height cannot be drawn. The grid extrema and locally refined peak are distinct. Queue 1 coverage was 17.7% of the rectangle, −16.05 to +43.54 m, reversing to −43.54 to +16.05 m. Cross-section areas are planar profile areas only. No area extrapolation or construction estimate.

For finished-surface comparisons require immutable #167 manifest and geometry hashes, project, design, alternative, explicit parent Stage 1 and baseline revisions, local frame, datum, metres and transform, current calculation and sampling versions, domain and holes, agreed single-valued finished TINs, boundary and overlap rules, and #171/#172 treatment of existing fill, stripping, later grading and re-excavation. Require validated common coverage and quantity reconciliation before enabling volumes. A new named adapter and regression fixtures are required. No prototype synthetic map is imported.

## Architecture and evidence

[Controls](comparison.mjs) own the selection, presentation strip, bookmark and downloads. [Render adapter](comparison-renderer.mjs) reuses the app renderer, scene and navigation. The wipe uses the full projection with complementary scissors. Linked halves use a reused camera copy with half aspect. The one-pass switch is recommended on constrained devices. Each render restores visibility, viewport, scissor and clear settings in finally. Exit aborts H loading, releases owned models and materials, removes the HUD, restores the entry pose and disposes worker and overlays. Common surroundings such as vegetation, water, lifts, plan and buildings inherit the host context and are illustrative, not a phase inventory. Fences, queue overlays and CSS labels are suppressed. Comparison bypasses the optics post-process and its MRT-only annotations. Colours and contrast can differ, especially on dark benches. No second application or renderer.

[Original](visual-evidence/overview.jpg) · [Baseline](visual-evidence/baseline.jpg) · [AA](visual-evidence/a.jpg) · [AB](visual-evidence/b.jpg) · [Wipe](visual-evidence/wipe.jpg) · [Linked](visual-evidence/split.jpg) · [Presentation](visual-evidence/presentation.jpg) · [Stage](visual-evidence/stage.jpg) · [Map](visual-evidence/map.jpg) · [Profile](visual-evidence/section.jpg)

[390×844](visual-evidence/390.jpg) · [768×1024](visual-evidence/768.jpg) · [1280×800](visual-evidence/1280.jpg) · [1440×900](visual-evidence/1440.jpg) · [1920×1080](visual-evidence/1920.jpg) · [DPR 2](visual-evidence/dpr2.jpg)

[PNG](visual-evidence/Светлое-сравнение.png) and [JSON sidecar](visual-evidence/Светлое-сравнение.json) use the workspace download helper. Allow multiple downloads. Point CSV and section CSV/SVG remain separate. Comparison is not embedded into the existing PDF or workbook.

## Full-scene measurements

Headless Chrome on Windows reported NVIDIA Lovelace WebGPU. Ten or more warm frames per sample at 1280×800. Frame interval and CPU submission are milliseconds, not GPU timestamps. Counters are renderer.info samples, not GPU bytes. Baseline uses normal optics at the original camera, H modes focus the mound and partial-grid modes use ground and Queue 1. Frustum, effects and geometry vary. These are observations, not controlled speedups.

| Mode | Frame interval | CPU submission | Draw calls | Geometries | Textures |
|---|---:|---:|---:|---:|---:|
| Single baseline |16.92|13.47|796|104|39|
| AA |15.83|5.69|700|115|41|
| AB |15.80|5.59|700|126|41|
| Wipe |16.97|6.73|1094|126|41|
| Linked |16.89|5.16|448|126|41|
| Map |16.22|6.69|735|127|41|
| Section |16.67|6.11|737|129|41|

With Node 22, Three 0.187.0 in ../node_modules, Python Playwright and Chrome, run node --test analysis-workspace/test*.mjs and python -X utf8 analysis-workspace/comparison-browser.py from the repository root. The [harness](comparison-browser.py) reuses browser.py setup, redirects CDN Three to the local package and instruments CPU timings in memory. Mouse and emulated touch drag, projection parity, inversion, PNG/JSON, profile hover, DPR change, three reentries and zero workers on exit passed. No final shader validation or page errors. A console 404 and interrupted localhost transfers on cancellation remain. Physical mobile, Safari, MacBook, office hardware, sustained GPU memory, edited project parity, multiplayer and live flight/ski use require review. The previous #186 SwiftShader measurements were a separate standalone experiment.

15 workspace tests passed, including failure restoration and worker cancellation. #170, #181, #188, #192, #173, #183, #184 tests and three terrain verification scripts passed. 22 isolated #186 fixture tests passed at ffe9809. The existing browser suite exercised exports, skier, drone and overview transitions. Reconciliation passed. LF project validation passed. The selected startup, save, loading, optimizer, slope and Queue 2 regression set passed 58/59. The unmodified test-queue2-real-ground.mjs also fails on main 5421f328c691a10b20fb2be20da40e34ad585923 with “A2 inconsistent boundary height”.
