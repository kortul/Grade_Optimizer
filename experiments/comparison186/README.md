# Светлое · Сравнение / #186

Review experiment based on main 9ca624bdc2194b6541a14c6430a53cd92e2514a7. No production imports point here. Serve the repository root with `python -m http.server 8186`, then open [the lab](http://localhost:8186/experiments/comparison186/). Use localhost or HTTPS for Web Crypto. Requires WebGL 2 and access to the pinned Three r187 CDN modules. No write to the project or browser storage.

Choose А or Б for a low-draw presentation. Drag either side to orbit, wheel or pinch to zoom, right-drag or use two fingers to pan. Рядом links the views. Шторка accepts mouse, touch and arrow keys on its handle. Сохранить ракурс adds a session-only pose to the list. Reset returns to the overview. Разница высот **switches datasets** to an isolated teaching example. Click a triangle to read local A, B, signed metres and percent. The threshold affects colour only.

| [AA](A.jpg) | [AB](B.jpg) |
|---|---|
| ![AA](A.jpg) | ![AB](B.jpg) |
| ![Linked](split.jpg) | ![Swipe](wipe.jpg) |
| ![Synthetic example only](map.jpg) | [Touch viewport capture](mobile.jpg) |

## Production audit and decisions

* index.html:2664 and 2736–40 resolve app.webgpu.v78.js?v=7. Its imports include WebGPU/TSL, OrbitControls, FBX/GLTF, CSS2D, drone v79, skier v123, weather WebGPU v8, optics v7, lifts v14, annotations v2 and mound analysis v5. Native backend gate around 565–610. This standalone WebGL 2 probe uses the same Three version. The r188 profile study on experiment/svetloe-render-179 is context only. No fallback change or forest dependency.
* v78:8041–8160 restores an inverse-applied CAD bridge before unit conversion. Original_TopoGeo in assets/real-terrain.fbx already preserves working coordinates. Check the manifest and byte digest before applying 0.01 once. The H lookup follows clients/alpine-resort/scene.json IDs analysis_h_variant_1/2 to analysis_aa.glb and analysis_ab.glb, checked separately by SHA-256 and scale. Loose FBXs contain X and AA names inconsistent with a filename-based mapping. Render the GLBs as prior-study visuals only. The palette highlights summit/runs, benches and station. No historical quantities are carried forward.
* mound-analysis-tab.v5.js:18–40,273,507–585 combines fixed study figures, tagged AA/AB axes, shared H45 approaches and asynchronous choices including Stage 1. v78:859,5577,9116–9155 gates terrain, queues, shared components and analytical layers by mode. A visible layer is insufficient evidence of baseline, area or coverage. Keep the existing selector and legacy publications functional without any new package.
* v78:2345–46 owns perspective and orbit target. Drone writes YXZ rotation and uses pointer lock. Skier owns ground contact, view and FOV. Enter comparison from overview only. Snapshot optics, layer flags and target, suspend incompatible interaction, restore on exit. Never tick two simulation controllers. v78:5767–5884 measures path segments and total with labels. For production route picking through the active half and its viewport transform, clip CSS labels and angle overlays per pass, and tag measurement anchors with surface identity. Exclude presentation lifts, forest, vehicles and labels from samples.
* Viewpoint directions use union bounds of both H designs, AA station centre and the bounding centre of GP26_lake* plan curves in parking-curves.json. Distances are framing choices proportional to model extent. Valley and lake views indicate direction. No shoreline or survey accuracy is implied.

## Interaction research

[ArcGIS Pro Compare](https://pro.arcgis.com/en/pro-app/3.4/help/mapping/layer-properties/change-the-appearance-of-a-feature-layer.htm) motivates a clipped reveal for checking plan alignment. [Autodesk BIM 360 Compare](https://help.autodesk.com/view/BIM360D/ENU/?contextId=DOCUMENT_MANAGEMENT_COMPARE_DOCUMENTS) motivates explicit version pairing and side-by-side presentation. [Civil 3D TIN volume surfaces](https://help.autodesk.com/view/CIV3D/2025/ENU/?guid=GUID-34F74D97-A43A-4710-940B-6A9FE8A78E3E) informs the base/comparison order. This experiment performs no TIN intersection or volume integration.

[Three WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html), [Renderer](https://threejs.org/docs/pages/Renderer.html) and [OrbitControls](https://threejs.org/docs/pages/OrbitControls.html) support a one-canvas design. Clear once, use disjoint scissors with autoClear off and reset info once per frame. Equal-width split viewports change aspect, leaving one separator pixel at odd widths. The wipe keeps the full viewport and projection for both draws. No pose copies, synchronization loop, render textures or post chain. One controls instance sees the whole canvas. Production must separately validate WebGPU viewport state, render graph clears, shadows and temporal effects before using this pattern.

## Evidence boundary and remaining tickets

1. **#167 / #165**. Only two pinned in-memory descriptors are allowed by contract.mjs. A single verified terrain stream supplies the identical triangle index, XZ centre and metric basis on both sides. A is centre Y relative to H framing centre, B adds a synthetic damped wave with an explicit missing sector. No real H subtraction. Orange exceeds +t, blue falls below −t, pale includes both endpoints, purple lacks a pair. Blank background lies outside the window. Samples represent triangle centres, without interpolation. Percent is 100 × (B−A)/A, undefined at zero and sensitive to the local reference. No aggregate quantities. Absent, invalid or stale metadata rejects comparison. Partial coverage is evaluated per sample. Illustrative results cannot enter a verified publication.
2. Build an optional read-only adapter for signed-off results. Match publication, loaded byte identity, geometry and reference revisions, object, stage, design, alternative, grading, baseline, scope, calculation revision, unit, validity, frame, scale and coverage independently against trusted selection. Require common support, vertical origin, axis orientation and explicit pairing authorization. Keep unknown, stale, unsupported and partial states visible. Discard late responses by selection generation. Add optional length-weighted difficulty shares only with matching run identity, method and coverage. None are consumed here.
3. **#171 / #172**. Register natural, finished Stage 1, Stage 2, ungraded 40 m corridor and selected grading separately. Require a named parent and verified boundaries. Keep prior-fill masking and crossfall unchanged. Test 2→5, simultaneous cut/fill, parent invalidation and sibling independence. For unlike TINs require an approved common grid or intersection with explicit holes, error and coverage masks. Reject multi-valued station/terrace geometry. Never infer handling from net elevation.
4. **#177 / #178**. Bind saved drafts to source revision, separate reset/export from explicit project saves. Local comparisons can proceed with unknown horizontal survey, datum and Atlas status. Require independent controls before any geographic claims. Do not persist these demo poses as project data.
5. **#179 / #186**. Review Russian UX and integration under АНАЛИЗ, restore previous state on failure, test on physical office PC, MacBook, phone and native WebGPU. Validate against the same publication in Maya before release. Defer production integration for review.

## Measurements and reproduction

Chromium 143.0.7499.0, ANGLE Vulkan SwiftShader software, 1200×760 DPR 1, no MSAA. Central preset and small alternating camera movements. Three warm-ups, twelve samples per mode. Each interval includes animation scheduling, controls update, rendering and a blocking single-pixel readback. Median column uses upper middle sample. These short sequential runs are noisy and cannot predict hardware FPS.

| Mode | Calls | Submitted triangles | Upper median ms | Worst ms |
|---|---:|---:|---:|---:|
| A |12|323968|170.4|273.0|
| B |12|320291|177.3|521.9|
| Split |24|644259|132.4|163.0|
| Wipe |24|644259|103.1|183.7|
| Demo map |1|42057|24.0|43.6|

Both dual modes repeat vertex work even when scissors reduce fragments. The timings do not establish a speed advantage. A/B keeps both GLBs decoded for fast switching. First use may upload buffers. Renderer geometry counts progress from 12 to 23 to 24 after map creation. Unique attribute/index array bytes across loaded meshes give a GPU buffer estimate of 16.72 MiB before the map and 19.61 MiB after. One renderer-reported texture, no variant texture copies. Default RGBA8 plus 4-byte depth estimates another 6.96 MiB per full-size pair, excluding swapchain, driver overhead, CPU sample objects and transient parsing. Actual VRAM unmeasured. No duplicated terrain per viewport. The map adds a cropped nonindexed colour mesh. Threshold edits repaint its colour buffer. Frames are demand-driven. Prefer A/B and capped DPR on weak devices. Next test deferred proposal loading, eviction under memory pressure and moving map preparation off the main thread.

Run from repository root with Node 22+ and Three 0.187.0 available for repository tests.

```sh
node --test experiments/comparison186/test.mjs
node --test scripts/test-{slope-difficulty,slope-queue-ownership,optimizer-earthwork-volumes,optimizer-existing-fill-mask,optimizer-soil-balance-objective,webgpu-preview}.mjs
node --test scripts/test-{analysis-mode,stage-one-materials,stage-one-snow-materials,optimizer-slope-switch,optimizer-sky-presentation,webgpu-terrain-compute}.mjs
node scripts/validate-project.mjs
# With the local server running, Python Playwright and Chromium installed
cd experiments/comparison186
CHROME=/path/to/chromium THREE_DIR=/path/to/unpacked/three-0.187.0 python browser.py
```

Local results: 22 fixture tests, 77 + 12 repository tests and project validator passed. Browser checks cover exact camera/projection preservation, both split halves, zoom, saved pose, 20 switches, mouse and emulated touch wipe, portrait/landscape, map picking and geometry disposal. THREE_DIR intercepts CDN URLs with local package files during testing. The suite regenerates JPEGs. No real mobile or GPU measurements, production scene parity, CDN availability test or deployment.
