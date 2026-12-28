# Светлое · snow and atmosphere review · #179

Isolated on main 9ca624b. Adapted from the r188 terrain lab at 929cff1. Run `python3 -m http.server 8112 --bind 127.0.0.1` from repository root, open [the lab](http://127.0.0.1:8112/experiments/snow179/?gl). Remove ?gl for automatic negotiation. Only the lab uses Three 0.188.0. Production remains on r187.

| Standard, flat material | Standard, procedural snow |
|---|---|
| ![Plain](plain.jpg) | ![Snow](day.jpg) |
| **Low sun** | **Overcast** |
| ![Low](low.jpg) | ![Cloud](cloud.jpg) |
| **Stage 1 texture off** | **Stage 1 texture on** |
| ![Off](ungroomed.jpg) | ![On](groomed.jpg) |

All images are browser captures of this experiment, 960 × 540. The flat control uses identical lighting and smoothed normals. No production speed or image comparison is implied.

## Review sequence

Use Фактура снега to change shading, Вблизи to inspect at ground level, Трасса to load the real Stage 1 mesh, Камера ↺ to restore the natural terrain. Drag to orbit and zoom. Profiles change illustrative trees and shading. Base disables atmosphere. Compatible uses macro shading, Standard adds near grain and Presentation adds a 2048² shadow pass. Weather presets share the same sun vector between SkyMesh and direct light using the repository solar direction helper. Angles are artistic, with no geographic or time claims. AgX limits highlight clipping. Coverage, fog and hemisphere fill are approximations.

- Natural terrain uses the real FBX and unchanged position bytes. A repeatable 256² single-channel mipmapped tile (~85 KiB) drives 337 m and 79 m variations and a 3.2 m near bump fading between 8 and 85 m. No displacement. Normals average only exact duplicate positions on the natural surface. Do not copy this smoothing onto engineering edges. The bump fade suppresses visible detail but does not guarantee fewer texture reads.
- Stage 1 uses the manifest, single bridge restoration and asset transform including the display-only lift. The independent camera targets a broad classified triangle. Geometry is visual only, without editor visibility or analysis state. Existing material and fall-line helpers assign a filtered 7.8125 cm rib pattern to Slopes. AngledSlopes receives none. Strict classification leaves one generic FBX material neutral. It needs owner confirmation before any production change. The 20 reported assignments include repeated references to shared materials.
- Static illustrative trees are hidden on the piste. No claim of accurate planting, full resort assembly, skiing collision, weather simulation or engineering quantities. No verified lake footprint plus level identified. Keep speculative reflections off the site.
- For production review compare with existing r187 corduroy, test subpixel shimmer in motion, noon clipping, visible seams and shadows on physical devices, retain separate analytical colors and inspect both queues. Do not enable a second sky alongside the existing weather system. Rollback by returning to the unchanged root page.

## Checks

From a second terminal run `python3 experiments/snow179/smoke.py` with Python Playwright and its Chromium installed. CHROME may point at an executable, THREE188 at an unpacked official package for local module routing. Tested on Linux Chromium 143 software WebGL 2 with local r188 modules. The test checks profile and weather transitions against the natural position digest, camera and world matrices, exercises Stage 1 material selection and exact screenshot crop restoration, then hides WebGPU at 390 × 844 and checks automatic fallback and width. No native hardware certification.

Also passed 67 targeted Node tests using Three 0.187.0 (stage-one-materials, stage-one-snow-materials, optimizer-sky-presentation, webgpu-terrain-compute, slope-difficulty, optimizer-existing-fill-mask, optimizer-soil-balance-objective, webgpu-preview) and the project validator.

## Reflection cost on a synthetic shoreline

[Open separate water test](http://127.0.0.1:8112/experiments/snow179/water.html?gl). No project surface or water level is used. This is a material test with 540 atlas cards on an arbitrary bank and static camera. No season, ice thickness or geographic implications.

| Ice | Fresnel approximation |
|---|---|
| ![Ice](wice.jpg) | ![Sky tint](wsky.jpg) |
| **Half dimensions** | **Full dimensions** |
| ![Half resolution](whalf.jpg) | ![Full resolution](wfull.jpg) |

After warm-up on Chromium software WebGL 2 at 960 × 540, ice and the inexpensive sky tint each submitted 5 calls / 1,107 triangles. Both WaterMesh planar options submitted 8 calls / 2,211 triangles. Initial ice frame included one extra draw. The half-size target has one quarter of the pixels, with the same geometry submission count as full. These counters do not measure shader time or actual GPU memory. The cheap surface interpolates a sky color at grazing angles without sampling scene geometry. The mirror uses periodic normals, with time advancing only when the viewer redraws. Both mirror targets remain cached after visiting each option in this lab. Use only one at a time for any production candidate.

Prefer the inexpensive path on constrained devices, no wave pass on ice, and trial half dimensions on high-end hardware before full resolution. Revisit only with a verified local shoreline, vertical reference and approved water level. Check thin cable aliasing and clipped banks at grazing angles, camera transitions, target lifetime and frame times on physical devices first.
