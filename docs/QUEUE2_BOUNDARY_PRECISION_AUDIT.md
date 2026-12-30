# Queue 2 boundary precision at 5421f328c691a10b20fb2be20da40e34ad585923

## Decision

Keep the published sidecar and its strict absolute error < 1e-6 m. Pin only the offline boundary FBX decoder to three 0.160.0, using an npm alias when the host uses r187. Keep the native r187 audit separate so CI detects changes to either interpretation. No production, optimizer, mask, exporter or asset edits. Review independently before merging. No deployment.

## Experiment

Windows x64, Node 22.24.0, npm 9.5.1. CI uses Ubuntu and Node 22. The static site has no root package installation. index.html imports app.webgpu.v78.js?v=7 via import(appUrl.href), with jsDelivr three.webgpu.js and addons at 0.187.0. scene.json selects both FBXs. The app builds the detached Stage 1 lookup with safety-fences.v9, the offline generator uses v10 and the real-ground check samples with v9. The Queue 2 workflow installed 0.160.0, while quality and lift jobs switch versions for different checks. A green legacy job cannot establish production mesh equality.

| Host three | Stage FBX path | Own failures / 8,182 | Result |
|---|---|---:|---|
| 0.160.0 | native | 0 | Exact, full precompute check passed |
| 0.187.0 | native before fix | 3 | First failure real-ground line 34 |
| 0.187.0 | native with only ShapeUtils.triangulateShape from r160 | 0 | All 13,722 point and triangle records matched r160 in the isolation run |
| 0.187.0 | three-boundary 0.160.0 after fix | 0 | Real-ground and full precompute check passed |

The FBX loaders triangulate projected polygon faces using ShapeUtils. The bundled Earcut implementation changed from 2.2.4 to 3.0.2. Swapping the triangulator alone recovered the old surface. Stage 1 indexed triangle count rose from 28,262 to 28,263 (slopes 24,385 to 24,386), while Stage 2 stayed at 18,413. The selected triangles below share an edge but use different third vertices. This changes the interpolated plane. Reordering the same triangles cannot explain those vertex sets. This is a geometric dependency change, not a justification for relaxing precision.

Both paths use Float32 position attributes, JS number arithmetic and Float32 writes during bridge restoration. Stage 1 alone normalizes ToSketchfab offset and descendant scales. Both use the manifest inverse bridge (subtract original offset, multiply by original scale), then 0.01 m/unit. Stage 1 adds 0.10 m for display, removed once before comparison. Root bounds and logged Stage 2 transforms matched. No change of origin, parent, precision, asset revision, spatial index implementation or interpolation rule was needed. Direct XZ barycentric sampling takes the highest hit across regular and large triangles. No raycast participates. Same Node, assets and inputs isolate the loader effect without claiming parity on every runtime or WebGPU device.

Stage 2 defines new piste coverage with Stage 1 fallback. For physical Y the existing composite takes the higher normalized surface across slopes and angled faces. Of 963 overlapping points, 20 have higher Stage 1. Forcing Stage 2 unconditionally would change the established rule. 1,681 points have Stage 1 alone. B1 and B2 retain 152 and 189 Stage 1 stations. Queue selection tests verify 22 and 44 routes (27 own plus 17 shared).

## Reproduce from a clean LF checkout

Use Node 22 and run from repository root. The diagnostic deliberately selects the native host loader. JSON contains all points, zero-based indices, both stages, terrain, active fraction, signed and absolute errors, signed mm, vertices and weights. Keep reports outside the publication.

```sh
npm install --no-save --no-package-lock three@0.160.0
node scripts/audit-queue2-boundaries.mjs ../r160.json
node scripts/test-queue2-real-ground.mjs
node scripts/precompute-queue2-slope-boundaries.mjs --check
npm install --no-save --no-package-lock three@0.187.0 three-boundary@npm:three@0.160.0
node scripts/audit-queue2-boundaries.mjs ../r187.json
node scripts/check-queue2-precision.mjs ../r160.json ../r187.json
node scripts/test-queue2-real-ground.mjs
node scripts/precompute-queue2-slope-boundaries.mjs --check
node scripts/validate-project.mjs
```

For the causal control run this in a fresh process after the second install. Compare the points array with r160. Never patch the browser.

```sh
node --input-type=module -e "import {ShapeUtils as host} from 'three'; import {ShapeUtils as old} from 'three-boundary'; host.triangulateShape=old.triangulateShape; process.argv[2]='../control.json'; await import('./scripts/audit-queue2-boundaries.mjs')"
```

### SHA-256 of LF checkout inputs

```
dc28d51566261f4f402646823d4189e7aa8f9043b9a400e94f76c47b996b8fd3  clients/alpine-resort/scene.json
c88c6e89da0f5810597d149457aca79a1f3452b7b3ad208ddd6d1ec835d64df9  clients/alpine-resort/slope-optimization.json
96bf099b27addbfa18af1f13e2adae8dc22d45071966ea86af0a652f0c3bb5ce  clients/alpine-resort/data/slope-curves.json
6ebcc33532a4580d5dc056e370d40525e6ad8c46f4a2cab594c3cb76d30be9cb  clients/alpine-resort/models/slopes_stage1.fbx
42c098098dd7646fcda2508ba40e660f2d7ba583554cb39cd4bfb92e90093784  clients/alpine-resort/models/stage_2.fbx
15faae433937f90ff1022d01ab0c1bcbf0d00283047a2485424013872a6ad42b  assets/real-terrain.json
adea28dfe09dd7c762d57578b3b20f19d2cbb778acd47b5a1dccb3b56cdb57a1  assets/real-terrain.fbx
```

## All own mismatches

A2 (stage2_a2_queue1), left, Stage 1 slopes only. Signed change is native r187 minus stored physical Y. Triangle IDs are the first 16 hex digits of SHA-256 of JSON ordered world vertices including display lift. Weights follow that order.

| Index | X | Stored Y = r160 | Z | r187 Y | Δ m | Absolute m | Δ mm |
|---|---|---|---|---|---|---|---|
| 175 | 649.3931994752967 | 73.50063212649695 | -1067.4450540809955 | 73.5005939104424 | -0.00003821605454845667 | 0.00003821605454845667 | -0.03821605454845667 |
| 176 | 648.4919696240742 | 73.61840377575295 | -1065.5401909339785 | 73.61836570772695 | -0.000038068026000814825 | 0.000038068026000814825 | -0.038068026000814825 |
| 177 | 647.4807846907022 | 73.57734532654736 | -1064.0926602511338 | 73.57741337045549 | 0.0000680439081293116 | 0.0000680439081293116 | 0.0680439081293116 |

| Index | Version | Triangle | Barycentric weights |
|---|---|---|---|
| 175 | 160 | df6dfb25ace6e104 | 0.015281360190961412, 0.5823644439651913, 0.40235419584384735 |
| 176 | 160 | df6dfb25ace6e104 | 0.015222168385374718, 0.05796410086751526, 0.92681373074711 |
| 177 | 160 | b51aab52491fc895 | 0.0014268420882008733, 0.25380610782274027, 0.7447670500890589 |
| 175 | 187 | 66d2fcd9fe3f1a5b | 0.00017197029264887223, 0.5692987010330083, 0.4305293286743428 |
| 176 | 187 | 66d2fcd9fe3f1a5b | 0.0001713041718322724, 0.044948967626212144, 0.9548797282019555 |
| 177 | 187 | c8f420763951fb35 | 0.7471848369677686, 0.00018057545099637608, 0.252634587581235 |

## Own routes, native r187

Errors are absolute metres over covered samples, with nearest-rank percentiles. All corresponding r160 and corrected errors are exactly zero with identical counts. Two A1 differences of 1.42e-14 m are below threshold. No right edge fails.

| Route or source | n | Missing | ≥1e-6 | Max | Mean | Median | p95 | p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A1 | 518 | 0 | 0 | 1.42109e-14 | 5.48682e-17 | 0 | 0 | 0 |
| A2 | 518 | 0 | 3 | 0.0000680439 | 2.78625e-7 | 0 | 0 | 0 |
| B0 | 178 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| B1 | 304 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| B2 | 378 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| C | 516 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| D | 326 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E | 140 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E1 | 566 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E2 | 210 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E3 | 160 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E4 | 132 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E5 | 126 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| E6 | 338 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F | 152 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F1 | 436 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F2 | 220 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F3 | 616 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F4 | 134 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F5 | 122 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| F6 | 402 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| K | 352 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| L | 290 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| N1 | 262 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| N2 | 264 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S1 | 262 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S2 | 260 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2/slopes | 6273 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2/angled | 208 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1/slopes | 1699 | 0 | 3 | 0.0000680439 | 8.49488e-8 | 0 | 0 | 0 |
| 1/angled | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| total | 8182 | 0 | 3 | 0.0000680439 | 1.76397e-8 | 0 | 0 | 0 |

## Shared routes, separate Stage 1 diagnostic

Shared records retain historical Stage 1 edge conventions. Compare highest Stage 1 against stored Y with the same 10 cm lift removed from both. This probes coverage and surface selection, not the Queue 2 generation contract. Three B3 left points (56–58) have no hit under either version. H3 right 44 selects an angled face 2.266431 m above the reference under both. Investigate legacy edge provenance separately before using these residuals to infer design errors. No shared records were regenerated.

Only 15 shared samples change by ≥1e-6 m **between loaders**, on G3, H1 and H2. Peak 14.092807 mm at H2 left 15. Two additional changes are below threshold. These differ from the stored-reference residuals tabulated here.

### r160

| Route or source | n | Missing | ≥1e-6 | Max | Mean | Median | p95 | p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A3 | 182 | 0 | 23 | 0.0201837 | 0.000777803 | 0 | 0.00505024 | 0.016914 |
| A4 | 90 | 0 | 14 | 0.0536011 | 0.00124099 | 0 | 0.00535079 | 0.0536011 |
| A5 | 176 | 0 | 60 | 0.0807188 | 0.00786932 | 0 | 0.0609765 | 0.0800301 |
| A6 | 106 | 0 | 38 | 0.029933 | 0.00274743 | 0 | 0.0128181 | 0.0226739 |
| B3 | 120 | 3 | 39 | 0.0522896 | 0.00330572 | 0 | 0.0186974 | 0.0441389 |
| H1 | 914 | 0 | 35 | 0.942666 | 0.00919555 | 0 | 0 | 0.4251 |
| H2 | 200 | 0 | 17 | 2.19662 | 0.0543653 | 0 | 0.0171397 | 1.85402 |
| H3 | 220 | 0 | 11 | 2.26643 | 0.0307276 | 0 | 0 | 0.906991 |
| H4 | 548 | 0 | 27 | 0.357304 | 0.00109585 | 0 | 0 | 0.0136898 |
| H5 | 298 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| G1 | 660 | 0 | 25 | 0.187985 | 0.000559618 | 0 | 0 | 0.00973644 |
| G2 | 448 | 0 | 10 | 0.00865027 | 0.0000749755 | 0 | 0 | 0.0028565 |
| G3 | 446 | 0 | 6 | 0.0869584 | 0.000218459 | 0 | 0 | 0.000511549 |
| G4 | 754 | 0 | 7 | 0.0192655 | 0.0000566815 | 0 | 0 | 0 |
| T1 | 126 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| U1 | 106 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| U2 | 146 | 0 | 3 | 0.0987235 | 0.000884714 | 0 | 0 | 0.0286204 |
| 1/slopes | 5513 | 0 | 291 | 1.45748 | 0.00130845 | 0 | 0.000476578 | 0.0171397 |
| none | 3 | 3 | 0 | — | — | — | — | — |
| 1/angled | 24 | 0 | 24 | 2.26643 | 0.933892 | 0.869117 | 2.19662 | 2.26643 |
| total | 5540 | 3 | 315 | 2.26643 | 0.00535071 | 0 | 0.00101749 | 0.029933 |

### r187

| Route or source | n | Missing | ≥1e-6 | Max | Mean | Median | p95 | p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A3 | 182 | 0 | 23 | 0.0201837 | 0.000777803 | 0 | 0.00505024 | 0.016914 |
| A4 | 90 | 0 | 14 | 0.0536011 | 0.00124099 | 0 | 0.00535079 | 0.0536011 |
| A5 | 176 | 0 | 60 | 0.0807188 | 0.00786932 | 0 | 0.0609765 | 0.0800301 |
| A6 | 106 | 0 | 38 | 0.029933 | 0.00274743 | 0 | 0.0128181 | 0.0226739 |
| B3 | 120 | 3 | 39 | 0.0522896 | 0.00330572 | 0 | 0.0186974 | 0.0441389 |
| H1 | 914 | 0 | 39 | 0.942666 | 0.00919644 | 0 | 0 | 0.4251 |
| H2 | 200 | 0 | 18 | 2.19662 | 0.0544357 | 0 | 0.0171397 | 1.85402 |
| H3 | 220 | 0 | 11 | 2.26643 | 0.0307276 | 0 | 0 | 0.906991 |
| H4 | 548 | 0 | 27 | 0.357304 | 0.00109585 | 0 | 0 | 0.0136898 |
| H5 | 298 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| G1 | 660 | 0 | 25 | 0.187985 | 0.000559618 | 0 | 0 | 0.00973644 |
| G2 | 448 | 0 | 10 | 0.00865027 | 0.0000749755 | 0 | 0 | 0.0028565 |
| G3 | 446 | 0 | 16 | 0.0869584 | 0.000272178 | 0 | 0 | 0.00359832 |
| G4 | 754 | 0 | 7 | 0.0192655 | 0.0000566815 | 0 | 0 | 0 |
| T1 | 126 | 0 | 0 | 7.10543e-15 | 5.63923e-17 | 0 | 0 | 0 |
| U1 | 106 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| U2 | 146 | 0 | 3 | 0.0987235 | 0.000884714 | 0 | 0 | 0.0286204 |
| 1/slopes | 5513 | 0 | 306 | 1.45748 | 0.0013155 | 0 | 0.000637236 | 0.0171397 |
| none | 3 | 3 | 0 | — | — | — | — | — |
| 1/angled | 24 | 0 | 24 | 2.26643 | 0.933892 | 0.869117 | 2.19662 | 2.26643 |
| total | 5540 | 3 | 330 | 2.26643 | 0.00535773 | 0 | 0.00139594 | 0.029933 |

## Engineering impact and release checks

The correction changes no production code or published coordinates. Plan widths, visible edges, profile inputs, cross-section inputs, classification and heatmap inputs are unchanged by this PR. Native loader comparison at all 13,722 edge locations found zero original-terrain differences and zero changes in the 5 cm prior-fill decision. Route E retained 630 Stage 2 and 25 Stage 1 core hits, one fully masked Stage 1 cell versus 552 under the rejected composite mask. No evidence of changed production quantities here. Edge probes cannot bound interior cut/fill differences, other ray hits or threshold crossings. No new full-volume, GPU, classification or heatmap comparison was performed.

Repeated r187 JSON matched byte for byte. Local focused suite 112/112, project and Maya validators passed. Full r187 scripts/test-*.mjs run 537/539. Archived spruce v17 expects a v21 reference and fails under both versions. WebGPU lift grounding fails on r187 at Stage1_Center_Left and passes with its CI r160 dependency. Neither test imports the modified helper. PR #197 ad01712 and #198 9e0ae75 changed-file lists have no overlap with this patch or its source geometry. Compatibility review is static, without running their browser workspaces.

Long term, publish a versioned, explicitly triangulated indexed engineering mesh with stable face IDs, source hashes and transform metadata. Preserve local double precision through origin subtraction, derive display buffers separately and test terrain, overlap, masks and volumes against reviewed fixtures before changing triangulators. Rebaseline exact native fingerprints only with reviewed asset or dependency revisions.
