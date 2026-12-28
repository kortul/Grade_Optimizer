# Светлое · forest experiment #179

**Hold integration.** With 620 trees, one GPU batch removes CPU yaw work and seven forest draws. The hybrid reduces submitted instances but fragments draws. Both candidates were slower on the software skier path. The data do not establish the cause of the reported 20 FPS or support a hardware speedup claim.

## Run locally

Serve the repository root with `python -m http.server 8179 --bind 127.0.0.1`. Visit [the lab](http://127.0.0.1:8179/experiments/forest179/?gl) or [1080p automatic backend with GPU queries](http://127.0.0.1:8179/experiments/forest179/?w=1920&timer). Three r188 loads from jsDelivr. The default 960×540 buffer is CSS-scaled. Use a fresh browser context.

Choose a path and drag the slider for a fixed pose. Orbit and zoom for inspection. Changing settings restores the slider pose. Existing always uses CPU yaw. Single uses one array batch without LOD. Optimized uses cells, profile LOD and manual frustum tests. CPU/GPU selects far-card yaw on the two candidates. Blue, green and orange identify far, medium and near. Cell boxes show frustum intersections in green and rejected cells in red (mostly outside the viewport). Debug views add draws. The benchmark disables them, runs off/existing/single/optimized for each path, and exports JSON. Cell sweep runs Optimized at all three sizes. Select each profile in turn.

## Production audit and fidelity

Base [9ca624b](https://github.com/kortul/Grade_Optimizer/tree/9ca624bdc2194b6541a14c6430a53cd92e2514a7). index.html 2736–2754 loads app.webgpu.v78.js?v=7, Three r187, weather v8, optics v7 and lifts v14. PR #193 is separate. The native-only gate remains unchanged. Prior [render study](https://github.com/kortul/Grade_Optimizer/tree/929cff10963bc271f7c5cc2957f27de3bb5aa086/experiments/render179) informed FBX units and backend selection.

- v78 5115–5404 seeds placement at 0x51A1, samples terrain above 15 m, respects Tree Areas when present, visible slope footprints, hidden Stage 2, lift clearances, ski-center bounds, lane and spacing rules. Edge bands span 4–85 m. The 100 background and 1,100 per 100% edge targets are caps. The first 100-tree load is incomplete. The settled saved scene has density 300%, no explicit Tree Areas and 100 + 520 trees. Snapshot diagnostics include 22,692 candidates, 4 lifts, 12 m corridor and 28 m station clearances, 20 m center clearance and two Stage 2 mesh-bound fallbacks. No additional road, building or survey rules inferred.
- capture.py intercepts only a local browser response for the pinned v78 hash, selects WebGL and skips the frame loop while allowing scene loading. It waits for seven assets and repeated stable output, checks byte equality with snapshot.json and times the original function. Multiple clean runs agreed on every [x,y,z,height,variant]. These are illustrative trees in local coordinates. No edited or regenerated distribution. Re-capture and review on scene changes.
- Both lab paths use the actual 433,971-position terrain FBX with its captured 0.01 matrix, unchanged triangles, same seeded tree records, fixed sun, fog, AA, viewport, projection and transforms. The rendering comparison isolates terrain and forest on r188. It omits slope overlays, structures, lifts, postprocessing, weather passes and moving actors. Overview is a traverse, skier follows a short ground raycast track at 1.75 m, drone flies a diagonal. These are repeatable camera proxies, not recordings of live controllers. No analytical calculations run in the lab. Full-scene parity is pending.
- v78 4549–4585 crops eight 408×600 canvases before mip generation. The resident atlas path uses eight uncullable InstancedMeshes, 620 double-sided cards, 1,240 triangles per scene pass, no cast or receive shadows. Opaque depth writes, alpha test .10 and alpha-to-coverage can still shade empty texels and overlapping branches. Production caps anisotropy at 8. The lab uses default anisotropy on both paths. Daylight drives production emissive intensity .035–.275. Lab fixes daylight at .275. The temporary procedural fallback is excluded.
- v78 2720, 5478–5504, 12920–12952 and 14880 gate visibility and update separately. Even hidden groups can incur yaw work. Camera XZ movement of at least 1 cm triggers at most one update per 66 ms in overview/drone or 100 ms in skier. Skier also disables shadows and volumetric clouds, simplifies optics and caps DPR. Off in this lab removes the forest and its yaw work entirely.

## Measurements

Linux Chromium 143, ANGLE Vulkan SwiftShader Subzero, forced WebGL 2, 640×360. Local official packages served through Playwright. [Raw runs](results.json) include one 2,029 ms navigation-to-first-submit sample. Six warmup frames per configuration then 24 samples per main path. Times are requestAnimationFrame wall intervals including JS, diagnostics and scheduling. CPU is only forest update time. Draws and triangles are renderer totals including the background and terrain. In-view counts test conservative tree spheres before LOD, without occlusion. Submitted counts include whole visible cells. Samples follow identical normalized poses within each comparison. Group allocation is lazy. Warming does not guarantee every LOD has been compiled.

|Path|Mode|Mean ms|p50|p95|p99|CPU ms|In view|Submitted|Draws|Triangles|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|skier|off|136.1|126.8|180.7|187.8|0.03|350.8|0|2|144658|
|skier|existing|193.8|173.3|287.9|291.5|0.15|350.8|620|10|145898|
|skier|single|339.9|297.4|513.7|560.7|0.05|350.8|620|3|145898|
|skier|optimized|354.0|342.6|526.8|692.2|0.23|350.8|376.8|38.3|156942.4|
|overview|off|232.8|199.1|407.5|442.3|0.01|363.8|0|2|144658|
|overview|existing|124.2|107.8|162.9|246.9|0.2|363.8|620|10|145898|
|overview|single|118.9|112.5|163.9|214|0.03|363.8|620|3|145898|
|overview|optimized|119.1|111.1|160.9|181.7|0.1|363.8|314.0|27.1|145286.1|
|drone|off|149.7|138.1|212.2|217.5|0.01|333.8|0|2|144658|
|drone|existing|192.4|187.3|277.9|279.2|0.1|333.8|620|10|145898|
|drone|single|213.4|197.5|340.2|583.6|0.05|333.8|620|3|145898|
|drone|optimized|249.7|236.7|312.4|315.8|0.14|333.8|355.8|34.2|145396.7|

Standard, 128 m, GPU orientation for candidates. Skier existing minus off was +57.7 ms, drone +42.8 ms, overview −108.6 ms. The inverted overview result signals large scheduling/order effects. No causal savings inferred. Short traces make p99 essentially the maximum. WebGL lacked EXT_disjoint_timer_query_webgl2. No valid GPU timing. Optional timer queries in the current runner return null when unavailable.

|Path|64 m draws / trees|128 m draws / trees|256 m draws / trees|Compatible ms / trees|Presentation ms / trees|
|---|---:|---:|---:|---:|---:|
|Overview|57 / 287|27 / 314|18 / 322|177 / 288|235 / 354|
|Skier|78 / 339|38 / 377|23 / 384|253 / 371|392 / 392|
|Drone|67 / 307|34 / 356|21 / 398|203 / 341|314 / 370|

Standard sizes give 202, 113 and 68 occupied cells. Extra configurations used ten frames each, profiles at 128 m. Original Compatible at 4 px removed all overview trees here. [Revised Compatible](compatible.json) supersedes those three rows with 2.25 px and includes tracked memory. Do not rank devices from these traces.

### Matched views

|Path|Existing|Single GPU|Hybrid GPU|
|---|---|---|---|
|Overview|![existing](overview-existing.jpg)|![single](overview-single.jpg)|![hybrid](overview-optimized.jpg)|
|Skier|![existing](skier-existing.jpg)|![single](skier-single.jpg)|![hybrid](skier-optimized.jpg)|
|Drone|![existing](drone-existing.jpg)|![single](drone-single.jpg)|![hybrid](drone-optimized.jpg)|

Single retains the skier silhouette best. Folded near cards show visible seams and darker overlapping branches. Flat contact discs can separate from inclined ground. Neither is presentation-ready.

### CPU, memory and bandwidth

[Original v78](production-cpu.json) forced 11 blocks of 100 moving updates by clearing the throttle timestamp. Median block divided by 100 was 0.615 ms per full rebuild, including the harness loop. This measures CPU work without submission. [Isolated replay](cpu.json) ran 600 steps at simulated 60 Hz with real JS timing after warmup. Existing marked eight matrix buffers dirty per update, 620 × 16 × 4 = 39,680 bytes. Overview/drone marked 150 updates (5,952,000 bytes each), skier 100 (3,968,000). Both GPU paths marked zero dynamic matrix bytes. These are logical full-buffer writes, not bus counters. Initial uploads, uniforms and new LOD allocations remain.

Eight RGBA8 cells occupy 7.47 MiB before mips, about 9.96 MiB with a full chain. The lab holds both the original and array versions plus CPU canvases and array pixels. Do not ship both permanently. Single retains 39,680 matrix bytes plus 12,400 bytes for static base/height and variant. Hybrid can retain several geometries per cell until reset. Mean live geometries rose from 3 existing to 41 hybrid on skier and 83 at 64 m. The rounded JS heap remained 76.6 MB across the original sweep, insufficient to exclude leaks. Three tracked about 34.14 MB existing and 34.16 MB hybrid at the skier screenshot in the warmed lab. Test repeated rebuild/disposal over 30 minutes on devices.

## Design and recommendation

[Three r188](https://github.com/mrdoob/three.js/releases/tag/r188) supports [WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html), [node vertex overrides](https://threejs.org/docs/pages/NodeMaterial.html), [texture arrays](https://threejs.org/docs/pages/DataArrayTexture.html) and [GPUTimer](https://threejs.org/docs/pages/GPUTimer.html). See the [instancing example](https://threejs.org/examples/webgpu_instance_mesh.html). TSL computes cylindrical right vectors from camera and static bases. Per-layer mipmaps preserve all eight variants without atlas bleed. Independent cell AABBs include crown width and full height. Projected height uses maximum tree height, physical viewport height, focal scale and closest box distance. This proxy can over-promote entire cells near the camera.

|Profile|Target|Cull below px|Crossed from px|Folded spruce from px|Shadow policy|
|---|---|---:|---:|---:|---|
|Compatible|30 FPS|2.25|—|—|None|
|Standard|45 FPS|2|56|180|Near contact only, three folded planes|
|Presentation|60 FPS at 1080p|1|36|128|Near contact only, five folded planes|

Use single as the next hardware comparison. Keep 128 m for LOD research and 256 m as a draw-budget alternative. Avoid 64 m at this density. The ±12% hysteresis suppresses reversals but does not hide simultaneous switches. Test stable per-tree threshold offsets and short screen-door fades before accepting transitions. Blended dual LOD raises overdraw. Snow is baked into imagery, with directional and ambient shading. No physical accumulation. Near spruce is nonplanar textured geometry, not a botanical mesh. Try a compact trunk and tiered branch asset with a terrain-aligned contact decal, then a short list of simplified near casters in an existing local shadow pass. Keep distant cards out of all shadow maps. No shadow map cost or improvement was measured here.

## Compatibility and next tickets

|Environment|Evidence|Open gate|
|---|---|---|
|Chromium SwiftShader WebGL 2|All profiles, debug switches, snapshots and sweep rendered|Software only|
|Automatic fallback with navigator.gpu hidden|Single batch rendered, timer null|Production rejects fallback|
|Forced software WebGPU|Backend selected, blank images and Instance dropped in popErrorScope|Failed, exclude timings|
|MacBook Safari/Chrome, Windows office iGPU, high-end 1080p, mobile Safari/Chrome|Untested|Native and fallback, image parity, memory and sustained pacing|

1. **Hardware and full-scene baseline.** Log model, OS, driver, browser, power, DPR, backend and refresh. Run five warmed 600-frame repetitions per profile, alternating order via lab.bench, at fixed resolution with and without timer. Repeat in live overview/skier/drone, recording exact poses, GPU traces, off/hidden distinction, weather, daylight, optics and 30-minute memory trends. Report medians and tails. Require usable first frames and device-loss recovery.
2. **Static GPU cards pilot.** After approval, consume live v78-equivalent placement sets behind a default-off versioned renderer switch. Preserve density changes, queue reload, lighting, visibility, controls and texture fallback. Compare area, cut/fill and route outputs against the same saved inputs for both queues. Revert on any discrepancy, startup failure, visual loss or regression by disabling the switch and restoring the original sets and update function. Dispose candidate resources. Keep the prior bootstrap for rollback.
3. **Hybrid visual review.** Validate silhouettes, mip coverage, mask edges, lift/road/building clearances, occlusion, transition stability and local shadows at noon, dusk, snowfall and motion. Evaluate grouped visible-cell draws only after profiling. Review #179 before integration.

## Reproduction checks

From this directory with the server running, Python Playwright, CHROME set to Chromium and optionally THREE set to a local package path pattern such as /tmp/tREV/package (REV expands to 187 or 188), run capture.py, smoke.py, measure.py, measure.py compatible and fallback.py with Python. The scripts write results and images locally. Preserve the historical results before rerunning. smoke.py gpu is a separate software probe. The latest runner records extra memory/timer fields and uses the corrected Compatible threshold. Use an unpacked official Three r188 package for `THREE188=/path/to/package node --loader ./imports.mjs --test check.mjs`. From root run `node --test scripts/test-forest-{clearances,pbr-materials}.mjs scripts/test-webgpu-preview.mjs scripts/test-analysis-startup.mjs scripts/test-slope-queue-ownership.mjs` and `node scripts/validate-project.mjs`.
