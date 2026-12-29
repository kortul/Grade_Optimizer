# Surface audit and method

Main 5421f328c691a10b20fb2be20da40e34ad585923. The bootstrap imports app.webgpu.v78.js?v=7 via appUrl.href, Three WebGPU/TSL, FBX/GLTF loaders, optimizer-queue2.v2, skier-route-queue.v3 and mound-analysis-tab.v5. Base 0b1142b9d82cfa90a12b5fd89060876a68c9a4b8 adds sections184. See its [transform audit](../sections184/AUDIT.md), [pinned decoder](../sections184/sources.mjs) and the first five [verification records](results.json) for exact file IDs, SHA-256 geometry and manifest revisions, extents, counts, skipped faces and timings. Stale bytes fail before use. All comparisons are local XZ, Y up in metres. Survey and Atlas registration remain unknown.

|Layer|Transform and interpretation|Use|
|---|---|---|
|real-terrain|Maya 341 baked cm × .01, 144657 faces|Natural reference with holes|
|slopes_stage1|Maya 344 CAD restoration (raw − originalOffset) × 1000 × .01, omit +0.10 display lift|27656 triangles, 225 rejected faces, partial slopes and intersections|
|stage_2|Same CAD chain, no lift|18306 triangles, 57 rejected faces, partial slopes only|
|analysis_h_variant_1 AA|Maya 345 GLB local plus node translation × .01|56702 triangles from summit, terraces and benches|
|analysis_h_variant_2 AB|Same working transform and publication, separate asset|53025 triangles with same selection policy|

Compare each with natural terrain. AB minus AA is a local historical study on shared support. Axes, station objects and unload helpers supply no fill. No synthetic patches or optimizer masks. Non-planar FBX polygon diagonals are provisional. A failed face contributes nothing, another valid face may still be present. Equal coincident layers count once. Ambiguity remains visible. Neither stage is a complete finished TIN. Do not subtract Stage 1 from Stage 2 to claim incremental work. Await explicit Maya baseline, construction alternative, revision, finished skins, coverage boundaries, accepted triangulation, semantic face/bench IDs and published sections. Keep verified quantities (#167) separate from the exploratory dashboard (#169), scenario revisions (#177), route concerns (#181) and design comparison (#186).

## Methods and references

* [Civil 3D composite volumes](https://help.autodesk.com/cloudhelp/2026/ENU/Civil3D-UserGuide/files/GUID-A3C76CEC-EE1F-45D4-8D34-E819EB51BD24.htm) uses vertices from both TINs and edge crossings. A true overlay should clip candidate triangle pairs, resolve coincident sheets, split polygons on D=0 and integrate linear height by area times mean vertex depth on each triangle. This also captures extrema missed by either vertex set alone. Robust predicates, slivers and overlapping sheets make this a more complex and potentially much larger computation than a browser preview.
* [QGIS terrain analysis](https://docs.qgis.org/testing/en/docs/training_manual/rasters/terrain_analysis.html) motivates aligned raster arithmetic. [ArcGIS Cut Fill](https://pro.arcgis.com/en/pro-app/3.2/tool-reference/spatial-analyst/cut-fill.htm) uses positive for removal. Here positive is B above A. Label direction on exchange. Distinct warm and cool hues, near-zero neutral, separate invalid patterns and a blue/gold option keep uncertainty separate from sign.
* [GDAL contour algorithm](https://gdal.org/en/stable/api/gdal_alg.html) documents marching squares and NoData. We split each centre quad on a fixed diagonal for deterministic saddle topology. Intersect each valid sample triangle linearly, then check the whole candidate segment using #184 against both real TINs. Reject gaps and separated intervals. This conservative clipping can omit partial pieces. Zero is drawn heavier at transitions from negative to nonnegative. Flat zero patches have no unique isoline. No smoothing, stitching or labels. These are grid contours, not exact TIN intersections. Adaptive contours would need shared edge refinement to avoid cracks.

A regular grid costs 16 bytes per centre for two Float64 elevations. Rasterize within face bounds using local barycentrics. Count h² once per valid centre. Boundary error, narrow holes and benches below spacing can be missed. Compare resolutions rather than assigning confidence from colour. Adaptive subdivision could concentrate samples near boundaries, weighted by leaf area, at higher bookkeeping cost. Current refinement probes 3×3 around each signed grid extreme at h/2 through h/16. This can miss isolated peaks. No claim of global bounds. Geometric volume checks would sum positive and negative depths separately times h², then compare convergence or exact overlay on identical footprints. Only synthetic integration checks here. No verified complete earthwork volume or matching Maya budget.

Point lookup uses #184 64 m tiles and a short nonzero query segment to obtain candidates, then exact XZ barycentrics at the requested point. Projected determinants below 1e−10 m² are treated conservatively, collinearity tolerance 1e−8 m², barycentric slack 1e−10, shared heights must agree within 1e−6 m. Section clipping uses its own 1e−8 m tolerance. At a wall or endpoint the two methods can reject different cases. No topology repair. Raw finite D retains sign even within the visual band. Float32 at kilometre offsets loses fine precision. Keep CPU doubles for math and use relative display coordinates if porting to GPU. The current fixed orthographic software projection paints back to front and joins neighbouring sample spans for shading. It can show occlusions and cracks. Plan and exact probes take precedence. No orbit camera or production GPU overlay.

Project targets 35° face, ≤6 m rise, ≤10 m diagonal and 3 m bench require true face direction and semantic boundaries. A full 6 m rise at 35° implies about 10.46 m diagonal. Check both limits independently. An oblique ruler gives an apparent angle. Neither skiing difficulty nor geotechnical stability follows from Δ.

## Measurements

|B minus A|Spacing m|Valid rectangle %|Refined min / max m|
|---|---:|---:|---:|
|Stage 1 − natural|2|17.74|−17.37 / 43.93|
|Stage 2 − natural|2|25.63|−0.87 / 81.89|
|AA − natural|0.5|55.98|−2.21 / 40.40|
|AB − natural|0.5|58.90|−4.86 / 42.20|
|AB − AA|0.5|53.79|−12.34 / 11.30|

Stage 1's grid maximum changes from 43.11 m at 8 m to 43.67 m at 2 m. Its 2 m ambiguous area alone is 19748 m². Review extreme hits on partial meshes in Maya. In Node 24, load and decode took 59–678 ms per asset, indexing 6–69 ms, raster 16–154 ms, summary 4–109 ms, refinement 0.8–42 ms. The two grids used 0.43–13.23 MB, process RSS 192–318 MB retaining five indexed surfaces. Worker and UI copies, colour and picking buffers cost extra. Across 15 runs, 510 probe attempts took 114 ms and 240 valid sections 1434 ms. Maximum discrepancy 9.95e−14 m. Another 25 probes on transverse lines near H1–H5 axis centroids agreed within 7.11e−14 m. These are geometry checks, not survey accuracy. Headless browser switching took 1.01–1.70 s including 200 ms settling, AB 5 m contours about 0.87 s. Fine contours occupy the worker and may delay picks. Surface changes terminate it. No GPU timings.
