# Светлое · проверка скорости сцены

Скачайте всю [ветку ZIP](https://github.com/kortul/Grade_Optimizer/archive/refs/heads/experiment/full-scene-performance-179.zip), распакуйте и откройте терминал в корне. Нужны Python 3.9+, браузер с WebGPU и интернет для загрузки Three.js с jsDelivr. Сборка и npm не нужны.

- macOS или Linux — `python3 experiments/performance179/launch.py`
- Windows — `py -3 experiments/performance179/launch.py`

Откроется локальная страница. Если браузер не открылся, скопируйте адрес из терминала. Выберите **Лыжник → Локальные стили ветра → 180 → Запустить**. Затем сравните **Цвет без размытия**, **80% разрешения** и **Без оптики**. Для дрона выберите **Проверка высоты дрона**. Быстрый набор по умолчанию проводит 12 заездов. Полный набор перезагружает проект более ста раз. Не сворачивайте и не меняйте размер окна. Esc останавливает серию. Нажмите **Скачать JSON**. Завершите сервер через Ctrl+C. Данные не отправляются автоматически.

![Панель измерений](panel.png)

## Review decision

Hold production. The browser test uncovered two substantial CPU costs. Neither establishes the cause of the owner's 20 FPS. No hardware frame-rate claim, release, renderer upgrade or analytical change. The [pipeline audit](AUDIT.md) covers mode gates, measurements and next steps.

## Method and controls

The launcher serves the checked-out project on a fresh loopback port. In-memory edits instrument the actual v78 loop, lift, optics and annotation modules. Index and disk assets stay unchanged. Keep this checkout isolated. The default retains the WebGPU gate. CSP blocks the external multiplayer connection, so the network switch measures only the local client tick without peers. No personal identifiers or survey files are requested. JSON contains camera positions and browser information. Review it before sharing.

Each mode uses a new iframe per run, waits for seven imported assets, four chair routes and the loading screen, then calls setSceneMode. Simulation advances 1/60 s per accepted frame. Overview rotates around the loaded target. Skier tucks and drone flies forward with their real controllers. The first run records position, quaternion and FOV including warm-up. Subsequent runs replay those samples after controller updates. This fixes view samples within the series. Time-driven effects, spawn timing, asset scheduling, forest throttles and terrain contacts can vary. Separate series may start at different poses. Discard comparisons with different features, viewport, missing assets or failed optics. Use constant power mode and repeat after cooling.

Each series runs base → selected variants → reverse order → base. Warm-up is min(90, selected count), followed by 60, 180 or 600 samples. Δ p50 compares the interval median with the first base. Inspect both bases for drift. A single toggle isolates one subsystem, including its downstream effects. A switch may do nothing if already disabled. Physics skips controller.update with the camera replayed, including downstream HUD effects. Chair pause keeps camera LOD. Forest hides atlas instances. Labels skip annotation tick, angle updates and CSS2D. Terrain substitutes a basic material on state.terrain meshes only. Weather hides sky, moon, glow, clouds and snow and skips update, retaining fog and daylight. Separate cloud and snow controls preserve other weather. The light combination uses 80% DPR, cloud suppression, one chair write and skier color grading without velocity. Other experiments include a .65 DPR ceiling, .8 scene pass, four-frame shadow refresh and a bounded adaptive DPR (70–100%, every 60 frames, p90 above 26 ms reduces by 10 points, below 18 restores five). These are diagnostic variants, not recommended defaults.

## Interpreting JSON

- Times in ms, memory in bytes. Nearest-rank percentiles. interval spans accepted callback starts including stalls. callbacks records raw loop spacing. submissionHz = 1000 / mean interval. CPU ends before sample storage and query resolution. submit surrounds CameraOptics.render and can include driver waits. presentedHz stays null. No browser compositor proof.
- On supported devices r187 resolves pending render timestamp queries periodically without blocking the loop. GPU samples are the latest resolved render-pass total, potentially delayed or reused by Three. They exclude presentation and separate compute. No unsupported zero substitution. Compare with timestamps off before release.
- passes counts backend beginRender calls. shadow uses sun camera or target identity. fullscreen uses orthographic cameras as a proxy and can include output conversion. Counts are not an exact post graph. pipelines and pipelineMs cover synchronous backend pipeline setup only. Long tasks depend on browser support and may include warm-up. Record a browser trace for shader stalls, GC, allocations and presentation.
- alloc counts selected backend creation calls, not JS objects. writeBytes covers queue.writeBuffer requests only. first/last and per-frame bytes use renderer.info, including attribute/index, program, texture and uniform estimates. targetBytes counts unique tracked pass attachments still registered at the end, a subset of textures. Driver residency, transient MSAA, internal depth and swapchain costs may be missing. Heap readings can be coarsened. Removing iframes releases references but device reclamation can lag.
- For CPU reproduction only, append `--cpu` to the launch command. WebGL initializes the scene and the main optics submission is omitted. Never use these intervals, zero draw counts or memory counters as GPU evidence. Add `&flush179` to the CPU panel URL to force a final layout read. Use the same switch for both halves. In the loaded frame console, bench.liftCheck() and bench.clearanceCheck() run intrusive isolated tests on a settled scene and recorded drone path respectively. Use a disposable session.
- Regression checks from root — `node --test experiments/performance179/check.mjs`, then `node scripts/validate-project.mjs`. The overlay checks the v78 digest and patch anchors. Re-audit on revision change.
