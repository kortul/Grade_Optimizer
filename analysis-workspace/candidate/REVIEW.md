# Светлое web candidate · 30 December 2026

Base #198 at 9e0ae75 (includes #197). From analysis-integration.html the bootstrap, dynamic URL and retry target app.analysis.v78.1.js?v=2. Production index.html still targets app.webgpu.v78.js?v=7. Roll back by switching the review URL back to the base checkout, or reverting the candidate commits newest first.

#196 at 5d3d300 already carries #193 startup. Applied the v78 → v80 runtime delta once to the analysis module, including the native-only gate, timeout recovery, first-frame guard, wind CSS scope and lift v15 import. All 14 hunks applied without rejects, with offsets for the analysis bridge. Kept the #198 scene and comparison hooks. Startup and CPU tests follow the candidate bootstrap. Wind reference uses the unchanged v78 setters since v79 is absent here. Restored #195 tests verbatim for production. Extended the folder snapshot test to the candidate with a simulated directory and readback. No live folder or server writes tested.

## Reproduction

From the repository root with Node 24 and three@0.187.0 installed in the parent directory:

    (cd experiments/export188 && node snapshot.mjs)
    node --test scripts/test-{runtime-performance,startup-reliability,slope-difficulty,explicit-project-save}.mjs analysis-workspace/test*.mjs server/test/*mjs
    node scripts/validate-project.mjs
    CHROME=/path/to/chrome python analysis-workspace/candidate-smoke.py

49/49 and project validator passed. Snapshot prepares ignored local fixtures. Offline protocol, synthetic lift, camera and worker cancellation checks do not certify a live session. Smoke uses Playwright, intercepts WebSockets and samples cumulative renderer task time, JS heap and rolling frame stats every five seconds. Require actual GPU confirmation.

## Browser evidence

Isolated browser.py with ISOLATED=1 and local headless Chromium. Panel only, scene bridge simulated. 40 tab changes in two batches took 1.001 and 1.449 s. Post-GC JS heap 9,809,768 → 9,817,836 → 9,849,196 bytes, 31 listeners throughout. Cold summary 7.52 s, warm 0.06 s. Rejected missing, partial and stale data. Downloaded two PDFs and three XLSX files, all three ZIP integrity checks passed. Width checks 390–1920 CSS px. [Desktop](panel-1280.jpg) · [Mobile width](panel-390.jpg).

Full comparison-browser.py with local Three and SwiftShader lost the device (Instance dropped in popErrorScope). The error overlay intercepted wipe dragging. Zero draw calls invalidate timing samples. No claim of rendered parity, hardware FPS, sustained GPU stability, live worker disposal, comparison export or physical mobile approval.

## Unchanged baseline and candidate

Run scripts/precompute-queue2-slope-boundaries.mjs --check, scripts/test-webgpu-lift-grounding.mjs and scripts/test-forest-spruce-v17.mjs with Node under each Three version. Identical results in both trees.

* r160 passes boundaries and grounding. r187 strict deep equality first fails at A1 (107.86756909142538 vs 107.86756909142537). A read-only probe before the assertion compared Euclidean left point differences to the sidecar for A2. Zero-based 175/176/177 differ by 0.038216/0.038068/0.068044 mm in both trees. Consistent with #199 triangulation audit. #200 historical coverage is separate. Neither PR imported.
* r187 Stage1_Center_Left LOWER p10 −0.90972345 m fails. Same on base, version-sensitive. No adjustment of anchors or tolerance.
* Both versions fail archived spruce v17 expecting lab v21 query 20261127a while HTML imports v22 query 20261127d. No assertions relaxed.

The offline mode smoke reached drone, then failed the WebGPU error guard before a valid five-second sample. Skier and return to overview remain unverified.
