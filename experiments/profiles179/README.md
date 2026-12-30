# Светлое · rendering profiles · #179

From repository root run `python -m http.server 8179 --bind 127.0.0.1` and open [the viewer](http://127.0.0.1:8179/experiments/profiles179/). Three r187 loads from jsDelivr. Orbit, zoom, switch season, reset with Обзор. Select Compatible to drop reflections and shadows. К проекту exits to the untouched main entry. Missing float color targets or small texture limits select Compatible. Missing WebGL 2 shows a diagnostic. Restore after context loss requests Compatible.

This static WebGL 2 study extends experiment/svetloe-render-179, informed by forest179 and performance179. Main 5421f32 uses WebGPU v78. No dependency on #193 or #196. Before is a flatly lit local control with original normals and no trees. All profiles load the same natural FBX, 20 Stage 1 meshes with v78 CAD restoration, visible exported cable paths and 12 closed general-plan lake contours. CAD Y is illustrative for water. Only GP26_lake12 gets planar reflection in Presentation. The bright reflection needs tuning. Forest density uses deterministic distance thinning in one instanced draw, with approximate vertex-cell exclusions. Summer tints the winter atlas. No stations, moving chairs, precise clearing mask or full production environment. Survey edges remain visible.

## Matched winter overview · 30 December 2026

| Capture | Median synchronized ms | Final calls | Geometries / textures |
|---|---:|---:|---:|
| [Before](Before.jpg) |234.25|30|31 / 2|
| [Compatible](Compatible.jpg) |144.65|31|31 / 2|
| [Standard](Standard.jpg) |276.60|31|31 / 2|
| [Presentation](Presentation.jpg) |312.50|61|31 / 3|

Chromium 158.0.8127.0, Linux headless ANGLE SwiftShader software Vulkan, 800×450 DPR 1. [Samples](results.json) measure draw through blocking one-pixel readback on a scripted lateral path, three warmups then 12 frames each in table order. Readback stalls, shared caches and short runs preclude FPS or hardware speedup claims. Renderer counters include retained resources from earlier modes. Quantized JS heap read 76.6 MB throughout. VRAM unknown.

Run `CHROME=/path/to/chrome THREE=/path/to/unpacked-three-0.187.0 python check.py` here with Python Playwright and server running. THREE optionally substitutes local npm files as in this run. Regenerates captures and results. Checks identical SHA-256 across positions, indices, world matrices, lift data and lake paths after switches and summer, plus rollback and simulated missing WebGL. This checks input stability only. No optimizer or quantities executed. Before release compare production WebGPU and candidate on office PC and MacBook, repeat skier paths, measure hardware memory and verify engineering outputs, controls, saving and multiplayer separately. Keep #179 open.
