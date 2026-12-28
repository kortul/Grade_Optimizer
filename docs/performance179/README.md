# Светлое · CPU review for #196

**Hold release.** Review wind and lift work independently. Skier CPU medians fell in both orders. The first combined run had a 44.4 ms outlier. Tail latency and actual presentation still require hardware traces.

## Scope and reproduction

Main 9ca624b selected v78. The PR targets #193 at 20ccb1e, which selects v79. Both bootstrap URLs and the module attribute now use v80. Compare versions directly with git diff --no-index. Only the two HUD writes, overlay reference and lift import change in the app. Three.js remains r187 with the native WebGPU gate, velocity MRT and eight-sample motion blur. No changes to the data, analysis, terrain, hidden annotations, weather, forest or network logic.

Use the [original CPU lab](https://github.com/kortul/Grade_Optimizer/tree/8f1742e08e7a876f392306a148641fd251a514e8/experiments/performance179) in a disposable checkout. Chromium 141, 800×450, device DPR 1 (skier render ratio 0.72), Queue 1. WebGL initialization only, main optics submission omitted. Use ?perf179&flush179. The v78 control used the original overlay. For the other runs retarget launch.py to v79 and its bootstrap, recheck patch anchors and omit the experimental wind and lift substitutions. Apply only the indicated production diffs before appending probe.js. Full is v79, css changes wind only, chair imports v15 only, combined is v80. Droneguard runs the lab clearance switch alone, excluded from v80.

Call bench.run(mode, key, n, reference) in a fresh page per trial, with key full except clearance for droneguard. Each run has n warmup and n measured ticks with fixed input and 1/60 s simulation steps. Replay the first path for each mode in the second and subsequent trials. The lab applies camera poses after controller updates. This matches presentation paths, without forcing individual physics inputs to recorded collision positions. The v78 control used a separate path. Live multiplayer was unreachable. The shorter drone series follows a stalled long run. Concurrent work and software initialization contribute noise.

## Measurements

[Samples](samples.json) use milliseconds and nearest ranks. Lift and annotation columns are medians. The latter includes deferred layout. Layout and style are cumulative Chromium Performance domain durations in ms from enabling metrics after probe initialization through trial completion, including readiness and warmup. Heap is a single end reading in decimal MB. No GPU timing, allocation or FPS inference. For n below 100 the p99 is the maximum.

|Trial|n|CPU p50|p95|p99|Lift|Annotations|Layout|Style|Heap MB|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|base|60|7.7|11.7|15.1|0.5|6.2|217|952|438|
|full1|60|7.7|17.4|36.1|0.4|6.5|173|924|436|
|css1|60|3.8|5|5.7|0.4|2.7|155|399|441|
|chair1|60|6.8|11.7|15.8|0.3|5.8|166|899|429|
|combined1|60|4|7.4|44.4|0.3|2.9|192|418|437|
|combined2|60|3.7|5.4|9.9|0.3|2.7|138|384|435|
|chair2|60|6.2|10.9|15.7|0.3|5.1|155|914|435|
|css2|60|4.8|9.5|37.3|0.4|3.3|188|566|439|
|full2|60|6.5|13.1|21.8|0.4|5.5|169|857|436|
|drone1|60|19.9|41|56.6|0.6|1.6|84|197|271|
|dronex|20|17|18.1|18.4|0.5|1.2|52|83|304|
|droneguardx|20|4.4|9.1|20.9|0.6|1.3|38|68|271|
|dronecombinedx|20|17.8|28.9|31.2|0.5|1.6|136|106|300|
|dronecombinedy|20|16.4|59|142.6|0.5|1.4|40|91|312|
|droneguardy|20|3.7|6.3|9.4|0.5|1.3|34|89|294|
|droney|20|16.7|17.9|19.8|0.5|1.3|31|67|382|

The baseline drone trials are dronex and droney. Dronecombined retains the original ray. No drone improvement is established. A 142.6 ms candidate outlier included 63.7 ms in drone update and 32.4 ms in labels. Some callback intervals exceeded three seconds during the short series. Treat the tails as diagnostic samples only. The 44.4 ms skier outlier included 14.1 ms in forest and 0.5 ms in lift updates.

## Wind

Only #skiWindFx reads opacity. Its 14 streak descendants read duration. The HUD still sets tuck-mode on #app. Scoping the two properties removes inheritance through unrelated controls. The app overlay persists across terrain reloads. No changes to intensity, direction, mobile CSS, reduced motion or transition rules.

Frozen CSS fixture at speed 30, tuck engaged, 325 ms on a solid backdrop. Both versions computed opacity 0.805 and 0.51 s duration, then opacity zero after leaving tuck. Matching PNG bytes at [800 before](wind-800-v79.png) / [after](wind-800-v80.png) and [390 before](wind-390-v79.png) / [after](wind-390-v80.png). This isolates the actual overlay markup, CSS and HUD statements. Full-scene WebGPU images remain outstanding.

## Lifts

On a disposable loaded scene, call [compare](check-lifts.js) with skiLiftSystem and camera from the lab scope. Direct v14/v15 update comparison on four published routes, eight batches and 80 chairs matched active matrix values, counts and visibility across 100 camera samples including a pause and all timed endpoints. Twelve alternating 100-update pairs gave median block means 0.281 and 0.183 ms. The candidate adds one transient Set per visible camera update to identify exact batches. It avoids partitioning and staging stale poses before the final write. No persistent buffers added. The camera, station and support updates remain active. Hidden root, paused speed, zero delta, incomplete route and absent camera behavior follow the old path. Route membership is rebuilt each tick so queue, analysis visibility, passenger and reload changes need no cache invalidation.

## Drone exclusion

The controller casts recursively against the current terrain root and accepts the first finite mesh hit, including child meshes regardless of name. Spawn checks use a separate ray. The high path had 40/40 unnecessary clearance calls including warmup, with median paired block cost 14.651 ms per original call and guard below resolution. The candidate keeps one ray per active update with valid terrain.

The static maximum is unsafe. With an unchanged root and a box summit at 1 m, translating its parent by 8 m leaves the cached maximum at 1. At y=10 the proposed guard skips a required correction to 11.5 and fails to arrest descent. Translating geometry another 2 m reproduces the failure at y=12. Same-root early return and direct attribute edits prevent relying on root identity or a geometry version alone. No new cache or guard ships. Revisit only with bounds provenance covering every recursive target, deformation, edit and world transform. The regression exercises high, low, exact threshold, rapid descent, outside edge, transformed parent, edited geometry, empty and replaced roots. Real Queue 2 flight still needs hardware review.

## Verification and release

Run node --test scripts/test-runtime-performance.mjs with r187 and node scripts/validate-project.mjs. Both passed. Broad r187 sweep passed 545/548. Queue 2 ground and WebGPU lift grounding passed with the repository's r160 geometry dependency. All 27 real boundary checks passed. The archived forest v17 test expects a stale standalone page reference. Its inputs are unchanged. Startup, skier, lift, ownership, analysis, fill, soil, difficulty, explicit save and multiplayer protocol tests passed. The three initial Actions jobs failed at validate-maya-exporter.mjs line 561, also reproduced on untouched #193. A separate local check with #194 validator files passed. Keep the validator fix separate.

Before approval, reconcile #194 and #193, rerun CI, then verify native startup and recovery on MacBook, office Windows and mobile, repeat 1080p sustained frame and memory captures, review wind transitions, touch and keyboard handoffs, live multiplayer, lift LOD and passenger views, weather, scene reloads, real queue switching and analysis quantities. Queue 2 skier restrictions remain in place. Keep #179 open.

For immediate rollback restore all three index.html v79 references from 20ccb1e. That app imports lift v14. For selective rollback reverse the lift commit or restore just the v79 HUD writes and remove the v80 overlay reference in a new revision. For full rollback revert the PR commits newest first, retaining startup work.
