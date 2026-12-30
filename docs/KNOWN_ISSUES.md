# Светлое · #206 · 30 December 2026

Review only on main 5421f328c691a10b20fb2be20da40e34ad585923. [Input Git blobs](../diagnostics/206/blobs.txt) and [full CPU replay](../diagnostics/206/results.json). No production import changes. index.html resolves app.webgpu.v78.js?v=7 via import(appUrl.href), then ski-lifts.webgpu.v14.js?v=1. The published grounding test uses v5.

## Station placement · high · lift runtime owner / #204

Under r187 a manually copied local matrix on the new static placement group leaves the world matrix at identity during initial sampling. See three/src/core/Object3D.js updateWorldMatrix (dirty or force gate). This can corrupt pre-render House fit and anchors even if a later forced render updates the group. Recheck those separately. [Review patch](../diagnostics/206/placement.patch) explicitly invalidates the wrapper before cloning children into the scene. No change to the authored matrix, controller correction, terrain or tolerance. Omit the patch to roll back.

Stage1_Center_Left LOWER controller XYZ in metres is (419.2404687500023, 25.761947311887734, -1025.5657812500062). Stage 1 restores the CAD Bridge per scene.json and excludes display Y lift. The downward ray sees only GO_EXPORT_Original_TopoGeo_001 face 95991 at 25.541457016595523 m on r187. Target +0.05 m gives 25.591457016595523 m. Correction −0.17049029529214366 m yields 25.59145701659559 m, residual +6.75e−11 mm. This controller arithmetic alone cannot validate a mesh.

v14 wrapper scale 0.01 with translation (−0.000436139, 1.057492173, −0.000178289) m. See JSON for column-major matrices and all ray candidates [mesh, face, metres]. r160 sampled body minimum 25.479575856 m vs r187 2442.208368357 m before (+2416728.793 mm relative to r160), 25.479575856 m after. All eight r187 wrappers lacked sampled coverage before and pass after. r160 passes both. All 21 regular bases and eight authored buried leads unchanged within each version. Largest absolute regular residual 91.314 mm or less. Lead mm is signed burial relative to surface, never a requested snap.

v5 has an extra scaled parent. Its r187 minimum 24.422083684 m misses r160 by −1057.492 mm. P10/P90 −0.909723/−0.767907 m recover to +0.147769/+0.289586 m with the same invalidation. The original test body passes in an isolated copy on both versions. Production v14 renames the station and mirrored House, so this is not v14 House certification.

#199 c903b14f0690f6230e392c257a9a81fae7ab87d4 pins offline triangulation. #200 4b6274746ee7b4d0be3ebb5f62893e674b56f8c8 finds real competing faces elsewhere. Neither explains this single-hit failure. #201 fc4100086f3e8ec34635684a3fa15f1ea918bf55 reports the v5 failure independently. No sidecar changes imported.

## Reproduction

Node 24.24.0, Python 3.12.16. Use separate clean checkouts with npm install --no-save --no-package-lock three@0.160.0 or three@0.187.0. From repo root run

```sh
node --test scripts/test-webgpu-lift-grounding.mjs
node diagnostics/206/run.mjs --before
node diagnostics/206/run.mjs
node diagnostics/206/run.mjs --legacy
node scripts/test-forest-spruce-v17.mjs
node --test scripts/test-*.mjs
node scripts/validate-project.mjs
```

The runner uses temporary modules and prints REPORT206 before assertions. Real published FBX, CPU only. Second test uses synthetic overlapping planes, changing stage membership and rebuilding the sampler, including off-mesh null. No Maya export, GPU or UI stage-switch claim.

| Check | main | draft, patch kept separate |
|---|---|---|
| r160 broad | 532/539 | 533/539 |
| r187 broad | 536/539 | 537/539 |
| unmodified v5 grounding | r160 pass, r187 fail | same |
| v14 replay including synthetic case | r160 2/2, r187 1/2 | isolated patch 2/2 both |
| validate-project and mixed lift contract tests | pass | pass |

Remaining r160 failures involve LOD, published chair and WebGPU station-side imports. r187 retains Queue 2 real ground and v5. Follow .github/workflows/ski-lifts-contract.yml commands in order, r187 for pipeline, LOD, chair and runtime, r160 for exporter, Python contract, passenger, wiring and preview. Local executions are separate from Actions. See #206 for SHA-specific CI.

## Forest lab · low · archive test owner

scripts/test-forest-spruce-v17.mjs passed generator and standalone checks but expected v21 on webgpu-forest-lab.html. Now verify that exact reference on webgpu-forest-lab-v21.html and independently require v22?v=20261127d on the current lab. Fails before and passes after on both versions. No forest asset changes.

## HTTP · preview host owner / #207

Serve root with python -m http.server 8206 --bind 127.0.0.1 and inspect /index.html with cache disabled. Direct curl -i http://127.0.0.1:8206/favicon.ico returns 404 (cosmetic, explicit probe only). No other local 404 observed. Chromium 131 SwiftShader initially received ERR_EMPTY_RESPONSE for jsDelivr three@0.187.0/build/three.webgpu.js, three.tsl.js and addon imports (startup blocker in this environment, no HTTP status). Routing that npm prefix to identical local package paths reached 98% in a 24 s probe, including HTTP 200 on lift_station, lift_support and lift_chair FBX. Original reported console URLs remain unidentified. No evidence that favicon accounts for them.

## Independent retest

Pin #204 SHA and actual imported lift blob. Retest before/after invalidation on native hardware, inspect first load and forced redraw, both stage directions, visibility, all eight station bodies, mirrored Houses, anchors, boarding and 29 bases. Check missing coverage and ambiguous hits. Capture cold/warm HAR with initiators through overview, drone and skier. Treat any missing required asset as blocking. Repeat both loaders, unchanged broad tests and mixed contract. Keep release on hold.
