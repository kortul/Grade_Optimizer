# Светлое · native terrain review for #197

Use [analysis-integration.html](../analysis-integration.html) over HTTP localhost or HTTPS. Choose АНАЛИЗ → Рельеф. Production index, optimizer mathematics, Maya exporters and standalone experiments are unchanged.

## Implementation and limits

[Workspace](workspace.mjs) mounts a single [controller](terrain.mjs) with init, update, suspend, resume and dispose. Tool switches keep the selected source, point and completed section. Collapse detaches picking and releases overlay objects. Closing or changing source terminates the worker. A monotonically increasing request ID rejects stale results. One saved section per source can be reopened locally after revision and method validation. Route passport stations and custom sections have separate provenance. The existing section-reference hash checks remain in force for reports.

The [worker](terrain-worker.mjs) shares the pinned source decoder, indices and raster across the three views. It reuses the #173 grid, refinement and probe and #184 TIN intersection, comparison, chart and exports. The renderer retains its own display geometry. The analytical decoder needs the original checked bytes and cannot substitute visually transformed meshes. Two metadata paths require LF for byte identity on Windows. The [scene adapter](terrain-scene.mjs) raycasts the existing base terrain for X/Z and samples physical Y independently. Cell centres represent 4 m slope samples or 1 m historical H samples. These flat, transparent cells can overlap or show seams at low viewing angles. Gaps without either height cannot be placed in 3D. Missing pairs with a known height are grey.

Retention shows pair coverage only. No finished N/S1/S2 publication or terrace IDs and boundaries meet the [Maya requirements](../docs/MAYA_TERRACE_RETENTION_REQUIREMENTS.md). No project retention, excavation totals or synthetic terrace quantities are exported. Advanced contour settings, multi-pin inspection and illustrative retention examples remain in the standalone experiments. A selected historical grid does not switch the host's visible construction phase.

## Full-scene Chrome evidence

Headless Chrome on Windows loaded the actual integration entry with the application's Three.js renderer. WebGPU adapter inquiry reported NVIDIA Lovelace. Software fallback was allowed. Physical GPU execution and mobile hardware were not independently verified. One console 404 remained unclassified. Baseline images are from ddfeda2 after opening the frame tool, before correcting Windows metadata line endings. They compare layout only.

| CSS viewport | Before | Native heatmap |
|---|---|---|
| 390 × 844 | [Before](native-evidence/before/390.jpg) | [After](native-evidence/390.jpg) |
| 768 × 1024 | [Before](native-evidence/before/768.jpg) | [After](native-evidence/768.jpg) |
| 1280 × 800 | [Before](native-evidence/before/1280.jpg) | [After](native-evidence/1280.jpg) |
| 1440 × 900 | [Before](native-evidence/before/1440.jpg) | [After](native-evidence/1440.jpg) |
| 1920 × 1080 | [Before](native-evidence/before/1920.jpg) | [After](native-evidence/1920.jpg) |

| Exercise | Evidence |
|---|---|
| Dashboard, F2, H1 across queues, H4 missing pair | [Summary](native-evidence/summary.jpg), [F2](native-evidence/F2.jpg), [H4](native-evidence/H4.jpg) |
| Historical alternatives, local scenario copy/import/reset, reports | [Comparison](native-evidence/comparison.jpg), [Scenario](native-evidence/scenario.jpg), [Reports](native-evidence/reports.jpg) |
| Custom line, chart hover and scene pick, saved section reopen | [Profile](native-evidence/section.jpg), [CSV](native-evidence/section.csv), [SVG](native-evidence/section.svg) |
| Retention unavailable, repeated switches and shutdown | [Coverage](native-evidence/coverage.jpg), [Dismissal](native-evidence/closed.jpg) |
| Optimizer and mode transitions | browser.py confirmed skier → drone → overview via mode API. No downhill or flight simulation assessment. |

## Reproduction and measurements

Run from the repository root with Node 22, Three r187, Chrome and Python Playwright. Follow the [workspace tests](README.md) including export188/snapshot.mjs first. Run node --test analysis-workspace/test*.mjs and python -X utf8 analysis-workspace/native-browser.py. The latter writes the native screenshots and section samples. The separate terrain-browser.py uses the isolated fixture on port 8111. Its six desktop/mobile worker shutdown checks and simulated camera assertions passed independently.

The full workspace run reached overview in 11.0 s, summary in 7.60 s and warm summary in 0.17 s. F2 took 0.15 s. Workbook and PDF downloads took 0.42–1.07 s. After forced GC, dashboard/route switching showed 266.39 → 266.62 → 266.69 MB JS heap and 713 → 713 → 718 listeners over two batches of 20. Native heatmap readiness took 1.23 s in a separate run. Twelve terrain switches took 4.87 s with one terrain worker, zero after dismissal. A repeat took 1.26 s and 4.39 s respectively. After zooming and restoring the bookmark, the same screen pick again returned X 689.07, Z −1003.54 and ground Y 61.45 m. The two H grids and Queue 2 each loaded with their expected source revision. Short runs include automation overhead and do not establish a GPU memory bound.

Project validation passed. The LF checkout regression suite passed 69/70. The unchanged real-ground assertion failed with “A2 inconsistent boundary height” on both the branch and main 5421f32. All three terrain regressions, section worker integration and real-source verification scripts passed. Passport, mesh, concerns, workbook, report and workspace suites passed. reconcile.mjs checked F2 distances and revision, H4 omission, shared H1, local scenario and embedded camera image. Native checks compare export revisions and verify chart-to-scene and scene-to-chart movement. Hold for independent review.
