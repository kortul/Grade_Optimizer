# Светлое · #205 review protocol

Source #201 fc4100086f3e8ec34635684a3fa15f1ea918bf55. Profile reference #202 f3070c3c1484610ebacb9e81e01564be2d304641. The isolated analysis entry uses native WebGPU. Compatible caps existing DPR at 1 and disables shadows. Standard and Presentation retain scene shadows and cap at 1.35 and 1.75. Existing lower caps (including skier) win. Equal effective settings are controls, never evidence of a speedup. No replacement materials, lake reflection or forest changes from the WebGL study.

## Reproduce

Serve the checkout with python -m http.server 8179 --bind 127.0.0.1 and open
`http://127.0.0.1:8179/analysis-integration.html?graphics205&rev=SHA&env=DEVICE`.
Use the actual git rev-parse HEAD and URL-encoded hardware/OS or software/emulation label. Both labels are operator supplied. Remove the query and reload for an uninstrumented control. Use localhost or secure HTTPS on each device.

1. Clean temporary browser profile, no saved project, Queue 1, same weather/time, stationary overview. Record browser version, power state, refresh rate and device. Wait for loading to finish. Run profiles, keep the page foreground and avoid input, tool changes or resize until rollback finishes. Download JSON after each matrix. Reload after an interruption. Repeat three times.
2. Repeat at the same skier spawn at rest, drone at rest, then АНАЛИЗ on F2 and comparison wipe centered. Alternate route and terrain tools ten times, return to wipe and repeat. Keep moving runs separate. Require equal camera matrices, mode, route ID, stage, center hit and viewport. Null hits need manual picks. Capture each profile in a separate untimed pass at identical framing, naming files by SHA, device, route, mode and profile.
3. For F2 and shared H1 record source IDs, station and section endpoints, distance, height and difficulty. Repeat identical screen picks and reconcile PDF and workbook numeric cells against Original after each switch and rollback. Check H4 warnings. Keep provisional #167 fixtures tagged and separate. Stop on any discrepancy, stale overlay or changed controls.
4. On MacBook record chip and Safari/Chrome WebGPU availability on AC. On office PC record integrated/discrete adapter, drivers and Chrome/Edge at fixed scale. On physical mobile record model, OS, browser, orientation and thermal throttling. Unsupported startup is a failure record. Viewport emulation cannot stand in for mobile.
5. For #207 pin #204 plus the graphics patch and record both SHAs. Repeat above alongside clean #204 with identical browser flags. Log device loss reason, time and last action separately. Reload without query and verify first frame, picks and camera before recording recovery. Never combine failed or interrupted runs with valid intervals.

Frame intervals measure submitted scene cadence including application pacing, not GPU completion. Default warmup 2 s then ≥8 s per profile. Median averages central observations, p95 uses nearest rank. Three memory counts are objects, heap is approximate bytes, VRAM unavailable. Inspect sample counts and outliers before comparing. Reject moving cameras, errors and missing parity evidence. Keep visual approval and performance decisions independent.

## 30 December 2026 · software smoke

[Candidate JSON](../experiments/graphics205/overview.json) at a750e1645e7aad7544de63a757d922d50fddd690 and [integrated JSON](../experiments/graphics205/integrated.json) at preview/web-204 b68219d5c506a582740719a560ae209f980a2d4a plus the same graphics diff. Local static files, Three r187, HeadlessChrome 158 SwiftShader, Queue 1 real assets. [Candidate after rollback](../experiments/graphics205/overview.jpg). The integrated receiver was present without a package. No Maya conclusions.

All ten overview records have identical camera matrices, center terrain hit, buffer size and DPR. Both sequences recorded median calls 814 / 500 / 814 / 814 / 814. Short diagnostic windows (0.5 s warmup, 2 s target) yielded only 1–3 intervals per pass with long stalls. Reject timings for performance comparisons. No confirmed device loss. Initial 960×640 paired attempts on the same instrumented checkout with flag off/on timed out taking screenshots during startup (12 s). No inference of clean-base recovery. Live multiplayer unavailable.

Run node experiments/graphics205/test.mjs for simulated statistics, profile changes, hidden-tab interruption and restoration. For separate browser runs use Python Playwright, a clean checkout and the local server above. Run timeout 480 python experiments/graphics205/smoke.py overview --chromium PATH --three PATH_TO_THREE_PACKAGE. Repeat with base, drone, skier and wipe. This follow-up driver uses normal windows and one process per scenario. For a pristine base serve #201 on a second port and run the driver there with matching checkout metadata. Preserve console output on timeout. Smoke measurements alone do not accept #205.

### Additional evidence and decision

[Original](../experiments/graphics205/Original.jpg) · [Compatible](../experiments/graphics205/Compatible.jpg) · [Standard](../experiments/graphics205/Standard.jpg) · [Presentation](../experiments/graphics205/Presentation.jpg) · [Rollback](../experiments/graphics205/Rollback.jpg). These are canvas captures from a separate overview pass on the #204 pin plus graphics patch at profile entry. They omit DOM controls and do not establish settled image or pixel parity. Final #204 dfb5f07f88e21b4d8ae12e7cf26908b235e14a68 changes only tests, screenshots and documentation from the tested pin.

[Stationary drone and comparison wipe](../experiments/graphics205/tools.json) on the graphics candidate used 300 ms warmup and 1000 ms target intervals. Switched tabs 0→1→0→1→3 before wipe. Camera and center hit matched within each matrix. Median call sequences were 740/427/740/740/740 and 1092/786/1092/1092/1092. [Skier and subsequent drone](../experiments/graphics205/moving.json) moved across all passes. Reject both for viewpoint comparisons. No speed inference from these short, concurrent software runs.

Hold for #207. Repeat clean base and integrated build with fixed route and stationary skier, full-length isolated samples, settled screenshots, route measurement and PDF/XLSX parity per profile. Investigate #204's reported SwiftShader device loss independently, including clean restart. Physical hardware and live multiplayer remain open.
