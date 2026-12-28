# Светлое · rendering study #179

**Decision: hold production.** Retain r187 and the existing launch policy pending a separate compatibility decision. Trial r188 behind an isolated entry with a common WebGL 2 visual subset. The largest actionable opportunity is avoiding invisible forest work during movement. No measured evidence yet identifies the dominant production frame cost. A stronger winter image should come first from continuous snow shading, credible light and grounded trees.

Scope: [#165](https://github.com/kortul/Grade_Optimizer/issues/165), [#179](https://github.com/kortul/Grade_Optimizer/issues/179). Inspected main 9ca624bdc2194b6541a14c6430a53cd92e2514a7. No release, live-site edits, analytical package or generated survey data.

## Reproduce

From repository root run `python -m http.server 8000 --bind 127.0.0.1` and open [the lab](http://127.0.0.1:8000/experiments/render179/?standard&gl). Requires access to jsDelivr. Drag to orbit, wheel to zoom, right drag to pan. Change the dropdown in place. Camera ↺ resets framing. Авто reloads with backend detection. WebGL 2 forces a clean launch. Append &test to check the round trip (inspect window.done.parity on localhost), or &bench for 20 animation callback intervals after six warm-up frames. Intervals include queuing and can hide unfinished GPU work. Close the lab and open / for the unchanged application. No settings are shared.

Matched **lab** views, same FBX, camera and WebGL 2. Base is a neutral material control, not a production screenshot. The lab demonstrates shading, atmospheric depth, instance density and shadow tradeoffs. It does not reproduce the developed resort, production interactions or final visual quality.

| Original normals, neutral light | Smoothed snow lighting, Standard |
|---|---|
| ![Control](base.jpg) | ![Standard](standard.jpg) |
| **Compatible** | **Presentation** |
| ![Compatible](compatible.jpg) | ![Presentation](presentation.jpg) |

## Observed locally

Chromium headless 143.0.7499.0, Playwright, Linux software SwiftShader flags, 900 × 540 DPR 1. Three package URLs intercepted with matching unpacked npm modules (network delivery untested). Same browser, successive navigations. One wall-clock sample each from navigation through JPEG screenshot, including load, FBX parsing, CPU setup, rendering and encoding. Presentation retaken after adjusting shadow bias. Order/cache effects preclude ranking. No GPU timestamps, peak memory, production FPS or device comparison inferred.

| r188 forced WebGL 2 | Cards | renderer.info drawCalls at first check | seconds |
|---|---:|---:|---:|
| Base | 0 | 2 | 2.38 |
| Compatible | 3,020 | 3 | 2.29 |
| Standard | 6,039 | 3 | 1.78 |
| Presentation | 12,077 | 5 | 2.32 |

- All four rendered. A separate Standard probe hid navigator.gpu before import. Automatic WebGL 2 rendered with both r187 (1.86 s, substituted entire package in test harness) and r188 (1.41 s). This narrow comparison cannot establish a speedup. Automatic r188 WebGPU identified the backend then logged “Instance dropped in popErrorScope”. The capture did not establish a usable terrain frame. Local production r187 also logged scope failures and GPUDevice.createBuffer errors. Multiplayer socket unavailable. No valid production baseline. Do not attribute this to a particular GPU limit or a release regression.
- Browser profile cycle passed with forced r188 GL and automatic r187 GL. Compared SHA-256 of position bytes, world matrix, index count and camera matrix before/after each transition. Loaded 433,971 position entries, 144,657 non-indexed triangles, bounds about 4523 × 4402 m in plan, 119.44 m relief. These are local extents. FBX SHA-256 adea28dfe09dd7c762d57578b3b20f19d2cbb778acd47b5a1dccb3b56cdb57a1. Manifest says cm, 0.01 m/unit, inverseApplied false. No second bridge transform.
- 57/57 Node tests across scripts/test-{webgpu-preview,slope-difficulty,optimizer-existing-fill-mask,optimizer-soil-balance-objective}.mjs. node scripts/validate-project.mjs passed. These checks cover existing behavior. The lab never executes the optimizer. Cross-backend quantity equivalence remains unverified.
- Lab limits: same full terrain and preallocated tree buffer even on Compatible. Exact-position normal averaging is shading-only but can soften engineered edges. One cropped atlas cell, illustrative vertex sampling, shared yaw, no elevation/route exclusions, no LOD. Visible repetition, possible card clipping and limited shadow coverage. No water added in unknown areas. Render on demand approximates static review only.

## Production trace and risks

Read index.html:2737–2740 and bootstrap data attribute agree on app.webgpu.v78.js?v=7, ahead of the v70 guide. Import map pins Three WebGPU, TSL and addons to 0.187.0. Archive and preview are separate. Main references below are in v78.

| Path | Observed behavior | Consequence / next measurement |
|---|---|---|
| 565–610, 689, 3232 | Renderer init requires isWebGPUBackend. Viewport DPR policy and selectable 1024/2048/4096 shadows | Library fallback success still fails app startup. Trace adapter, device, pipeline, first terrain and first interactive frame separately |
| 8109–8154, 8041 | FBX plus manifest, conditional bridge restoration, root unit conversion | Decode and transient arrays may block input. Measure parse vs upload before changing loaders |
| 6979–7000, terrain-height-compute.webgpu.v1.js:158–211 | Native batch at ≥1024 with lookup, storage buffers, compute, async readback, up to 24 validation samples. First sample wins in cm-rounded cache | Readback can stall. Spot checks alone cannot prove parity. Instrument packing, validation, rejection and CPU fallback separately |
| 4549, 5350–5404, 5478–5504, 14880 | 4×2 atlas cropped before mip generation. Per-variant instances disable culling. When camera translates, CPU recalculates yaw and matrices for every tree at intervals (100 ms skier) | Moving camera can cause periodic CPU/upload spikes. Measure changed bytes and overdraw with identical path, forest on/off |
| 12920–12952, 14775–14906 | Skier reduces effects and shadow work. 60 Hz deadline, controls, weather, billboards, camera optics then CSS2D | Separate skipped callbacks from presented frames. Profile DOM occlusion/layout, lifts and input, especially in motion |
| weather-system.webgpu.v8.js, camera-optics.webgpu.v7.js:426–457 | SkyMesh, cloud sprites, volume integration, snow. Optics can render direct or via pipeline with bloom/flare/dirt options | Compare direct against each pass at fixed resolution. Keep effects out of measurement colors |

At 1920×1080 a single RGBA16F target costs 15.8 MiB, two plus a 32-bit depth surface cost 39.6 MiB, rising to 158.2 MiB at DPR 2 before MSAA, history or bloom. A 4096² four-byte shadow surface adds 64 MiB. The decoded atlas is 7.47 MiB RGBA8 before cropped copies and mipmaps. 100k mat4 instances are 6.1 MiB per full upload, about 61 MiB/s at 10 updates/s before driver copies. These are allocation models. Track render target dimensions, decoded image lifetime, buffer bytes and renderer.info across ten queue/profile changes. Dispose old targets, texture references and listeners. Require a plateau and one active loop. Avoid retaining two full scenes for A/B.

## Proposed separation and recovery

1. Keep authoritative geometry and quantity caches independent of the renderer. Preserve stage, alternative, baseline, source, geometry and calculation revisions, scope, validity and coverage per #165. Preserve optimizer masks, cache order, thresholds, queue ownership, exports and manual saves. Use a single validated numerical path across profiles. For review use CPU as the comparison oracle, compare native batch outputs including nulls and rounding boundaries before enabling acceleration. Never switch arithmetic with quality.
2. Build disposable visual proxies keyed by revision. Share read-only geometry where possible. Maintain full-resolution picking, collision, elevation queries, analysis overlays and route colors. Keep OrbitControls, skier, drone, labels and camera state in the existing application. Draw analysis colors after exposure effects with correct depth occlusion. No bloom, fog or tone mapping on classification colors.
3. Negotiate backend separately. Require secure context, successful init, actual backend identity, usable limits, small shaded terrain and line probe, resize and completed frame. Test TSL materials, WebGPU Line2, MRT, storage access, texture filtering, depth and readbacks independently. GL subset excludes compute, optional MRT and unqualified passes. If unsupported, use CPU analysis and direct rendering only after parity approval. When both APIs fail, give a Russian actionable message with retry and diagnostics.
4. Handle device loss and GL context restoration explicitly. Suspend frame submission, preserve unsaved edits and camera, dispose failed resources, recreate once on a fresh canvas, verify again, offer Compatible restart. No infinite retries or automatic writes. Lab only retries init and offers manual GL reload. Production rollback should atomically restore the previous versioned index/import map/module set, invalidate mixed caches and rerun startup, camera and export smoke checks.
5. Keep double precision local coordinates on CPU. Subtract a shared snapped camera origin in double precision before float32 upload, including lift cables, labels, light targets and reflection cameras. Reverse the display transform on pick. Preserve absolute tile IDs and stable noise coordinates. At 4 km float32 spacing is ~0.24 mm, at 6,000 km ~0.5 m. Tighten near/far per mode before testing reversed depth on supported backends. Test tile seams, parent transforms, axis signs, 100× errors, round trips, and 5/10 cm display lifts with unchanged fill. Independent horizontal, vertical and live Atlas evidence remains required. Unknown registration leaves valid local quantities available.

## Compatibility matrix and proposed budgets

Research-based starting points, no physical devices certified. Prefer capability probes over model names. Allow explicit downgrade. For adaptive quality use rolling frame percentiles, reduce pixel count before removing effects, wait for sustained recovery and freeze changes during comparisons/captures.

| Audience | First choice / recovery | Proposed visual budget | Motion gate |
|---|---|---|---|
| Office Windows, older Intel Mac, managed Chrome/Edge/Firefox/Safari | Compatible GL2 or proven WebGPU subset | DPR ≤1 and ≤1.5 MP, baked contact shading, fog, far cards, direct color, no planar pass | p95 ≤33 ms |
| Modern Apple silicon Safari/Chrome and mainstream desktop | Standard WebGPU, GL2 Compatible recovery | DPR ≤1.35 and ≤2.5 MP, 1–2k local shadows, layered snow, sparse cloud sprites, environment reflection | p95 ≤22 ms |
| Discrete high-end GPU | Presentation validated WebGPU, then Standard | DPR ≤1.75 and ≤5 MP, bounded shadows, near meshes, half-resolution water, optional AO and restrained bloom | p95 ≤16.7 ms at 1080p |
| iOS/iPadOS, Android, thermally constrained | Compatible first, GL2 if available | Start ≤1 MP, touch-safe labels, no history buffers, lower after sustained heat | p95 ≤33 ms for 10 min |
| Remote desktop, blocked GPU, old drivers | Probe both, explicit unavailable state if neither works | No silent software-performance promise | No retry loop |

WebGPU has shipped in major browsers, including Safari 26, Firefox Windows 141 and selected Chromium Android 121+ configurations. OS, GPU, drivers, policies and app webviews matter. WebGL 1 is outside this candidate. Lab implements DPR caps only, no MP governor. Validate Safari and Chromium separately on Apple silicon and Intel, Windows iGPU and dGPU, iPhone and Android. Include hardware acceleration disabled, restricted CDN, denied adapter, loss after start, narrow viewport, sleep/wake and offline reload.

## Visual roadmap and proposed tickets

| ID / priority | Depends on | Work and review gate |
|---|---|---|
| R1 P0 | Current main | Record reference overview, skier and drone paths, queue switches, ruler picks, H1–H5, analysis/export and saved state. Record exact package IDs, warm/cold timing, browser, GPU, viewport, DPR, power mode |
| R2 P0 | R1 | Compare r187/r188 in separate full-app test harnesses. Test fallback, missing adapter and rollback. Diff source geometry, camera targets, cut/fill, soil balance, route classes, lengths, coverage and exported values for both queues. Block any unexplained delta |
| R3 P1 | R1 | Partition forest into 128–256 m cells, conservative bounds and per-cell instancing. Compare draw overhead vs rejected instances. Move yaw to vertex stage, keep stable seeded transforms. Test near low-poly spruce above 80 px, multi-angle impostors 20–80 px, atlas billboards 3–20 px, canopy tint below. Add 15% hysteresis and short dither transitions. Alpha-test with coverage-preserving mips. Avoid transparent sorting. Keep route, lift and building clearances and surveyed layer separate |
| R4 P1 | R2 | Preserve stage-one corduroy direction. Blend rough dielectric snow, compact pistes and exposed faces by approved masks, slope and aspect. Use world-scale macro tint and grazing micro-normal detail fading with distance. Protect terrace creases, no displacement. Review noon and low sun for clipping and shimmer |
| R5 P1 | R2, R4 | Drive analytic SkyMesh scattering, sun, exposure and sky fill from the existing solar-position direction. Link turbidity, visibility and snow to presets. Height-dependent aerial perspective, stable near shadows with snapped bounds and simplified casters. Compare overcast and winter dusk. Rate-limit sky probes. Use local snowfall volume and sparse clouds before testing reduced-resolution cloud integration |
| R6 P2 | R3, R5, verified shoreline and level | Use rough Fresnel sky reflection and wind normals. Test WaterMesh only in bounded visible lake views. Half resolution per dimension still requires another scene traversal. Cull reflection layers, skip recursive effects. SSR loses offscreen objects. Prefer sky fallback. Disable waves on ice |
| R7 P2 | R2, R5 | Linear lighting, one exposure/output transform, lightweight edge AA first. Test half-res AO for contact, minimal bloom for emissive lights. Reject halos, ghosting on lifts and text, or doubled output conversion. Disable temporal history on camera cuts |
| R8 release gate | R2–R5, any enabled optional tickets | Physical device matrix, loss/recovery, owner review, rollback rehearsal. No integration before approval |

For each hardware run use three cold starts and three 60 s warm repeats per path. Log first terrain, controls ready, tools ready, CPU/GPU timings where supported, p50/p95/p99 intervals, long tasks, memory trend and dropped callbacks. Change one variable at a time. Repeat on battery and inspect identical synchronized screenshots. Keep heavy optional layers lazy. No implied acceptance of #179 until hardware and quantities pass.

## Upstream evidence

- [Latest stable redirect at review](https://github.com/mrdoob/three.js/releases/latest) resolved to [r188](https://github.com/mrdoob/three.js/releases/tag/r188). Relevant changes include MRT format caching, resize handling and timestamp fixes. Revalidate each before relying on it. Pin the whole module graph together.
- [Three WebGPURenderer and TSL](https://threejs.org/manual/pages/webgpurenderer), [InstancedMesh bounds](https://threejs.org/docs/pages/InstancedMesh.html), [WaterMesh](https://threejs.org/docs/pages/WaterMesh.html), [SkyMesh source](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/objects/SkyMesh.js).
- [Browser rollout](https://web.dev/blog/webgpu-supported-major-browsers), [device loss](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/lost). Availability is distinct from a successful full-scene test.
