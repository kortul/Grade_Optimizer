# Светлое · Stage 1 edge integrity

Independent review of c903b14 (#199), in local metres. **Keep the published sidecar.** The stored elevations reproduce the generation surface exactly. The current top envelope answers a different question. Its separation from a corridor point cannot establish construction error or actual finished grade.

## Publication chain and validation

- 6350a94 introduced static A1/B1 extraction. 5075334 published A/B, 1b71865 H, 3971ebb G. These 18 records still have identical left/right coordinates to the December 1 snapshot. That snapshot records Three r160, scene.json embedded curves and slopes_stage1.fbx (7785224). Commit 11765ac replaced the Stage 1 FBX on December 8. ca9c966 added C/T/U on December 21 using external data/slope-curves.json. 999a7ea changes U1 overlap handling. Keep queue2 records introduced by 443f77f separate even at identical display names.
- Authored route axes drive scripts/precompute-slope-boundaries.mjs and safety-fences.v10.js. The edges are discrete corridor samples. No evidence of manually edited edges, authored edge splines, constant-width construction or an exact breakline intersection. At 3 m horizontal stations a 4.5 m tangent window sets the cross-section. Scan at 0.5 m across ±64 m on **slopes**. Stop at lost support or a competing centreline. Use the last owned sample, with accepted width 8–85 m. The half-metre grid can leave supported material beyond a point.
- Component scans accept 8–45 m widths and up to 18 m centre offsets. Candidates need at least 25% coverage and are ranked by coverage then centring. Replace both edges at accepted component stations only. H5 explicitly retains ownership (1a6c150). Trim rejected ends. Validate by replaying the recorded component and ownership rules against the source revision. The old ownership index excluded unnumbered C until baa2476. The audit uses that historical exclusion. It checks the recorded component choice, without attempting to re-rank designs.
- PR #199 hierarchy normalization, inverse bridge, manifest 0.01 scale, scene lift +0.10 m. Remove the lift once from both raw Y and indexed Y. Absolute survey datum is unknown. Every source residual equals zero in JS arithmetic. A single highest-all-kinds assertion would misclassify legitimate overlaps. No validation tolerance or production selector changed.

## Complete inventory

S marks the 17 shared routes (5,540 points). 1 marks Stage 1 only. Component names before C omit GO_EXPORT_. Overrides count paired stations. Other counts are individual points. Bins use absolute r187 top minus physical edge in mm, lower endpoint included, excluding gaps. Peak in metres. Drift counts absolute loader changes ≥0.000001 m. These are reporting bins only.

|Route|Queue|Source component|Overrides|N|<1|1–10|10–100|100–500|500–1000|>1000|Gap|Peak|Drift|
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|A1|1|pasted__sweep54_Topo_Intersection_004|159|432|281|106|35|0|2|8|0|3.263991|0|
|A2|1|sweep45_Topo_Intersection_006|159|434|302|79|46|2|1|2|2|1.641014|3|
|A3|S|pasted__sweep46_Topo_Intersection_003|89|182|165|11|6|0|0|0|0|0.020184|0|
|A4|S|pasted__sweep44_Topo_Intersection_002|45|90|79|8|3|0|0|0|0|0.053601|0|
|A5|S|sweep47_Topo_Intersection_007|88|176|116|30|30|0|0|0|0|0.080719|0|
|A6|S|sweep43_Topo_Intersection_005|53|106|75|16|15|0|0|0|0|0.029933|0|
|B1|1|sweep56_Topo_Intersection_011|158|408|288|99|13|0|1|7|0|5.052299|3|
|B2|1|sweep55_Topo_Intersection_010|195|478|364|78|22|13|1|0|0|0.539001|0|
|B3|S|sweep48_Topo_Intersection_008|60|120|80|22|15|0|0|0|3|0.052290|0|
|H1|S|sweep52_Topo_Intersection_018|363|914|883|7|12|4|8|0|0|0.942666|4|
|H2|S|sweep57_Topo_Intersection_020|52|200|183|4|5|1|1|6|0|2.196624|1|
|H3|S|sweep53_Topo_Intersection_019|66|220|211|1|1|1|4|2|0|2.266431|0|
|H4|S|H4Slope_Mesh_30m_013|228|548|523|18|6|1|0|0|0|0.357304|0|
|H5|S|—|0|298|298|0|0|0|0|0|0|0.000000|0|
|G1|S|polySurface849_016|256|660|639|15|5|1|0|0|0|0.187985|0|
|G2|S|sweep51_Topo_Intersection_017|161|448|439|9|0|0|0|0|0|0.008650|0|
|G3|S|polySurface848_015|164|446|436|8|2|0|0|0|0|0.086958|10|
|G4|S|G1Slope_Mesh_30m_012|286|754|748|5|1|0|0|0|0|0.019265|0|
|C|1|sweep49_Topo_Intersection|164|386|375|5|2|1|1|2|0|3.214152|0|
|T1|S|Stage1_40M7|63|126|126|0|0|0|0|0|0|0.000000|0|
|U1|S|Stage1_40M7|47|106|106|0|0|0|0|0|0|0.000000|0|
|U2|S|Stage1_40M7|67|146|143|1|2|0|0|0|0|0.098724|0|

[Point inventory](stage1-outliers.csv) lists every ≥1 mm residual, gap or ≥1 µm loader change. Of 7,678 points, 818 on 19 routes meet the 1 mm or gap criterion (290 on 14 shared routes). 75 include gaps or ≥100 mm. At 468 of the 818, a current face still reproduces stored Y within 1 µm. Only 34 have an angled top. The largest separation, B1 right 157, is between two slope faces, Stage1_40M7 at 118.650995 m and sweep56_Topo_Intersection at 113.598697 m. Holding r160 fixed and comparing top against top where both revisions cover, the largest actual surface change sampled is +48.530 mm at B1 left 48. This comparison excludes the five lost hits.

## H3 right 44 · two interior hits

Zero-based index 44 is source station 46 at chainage 138 m after two rejected leading stations. X 1399.108915, Z −736.640679. Raw Y 120.445516, physical Y 120.345516. The edge lies 19.5 m from the axis, opposite left 44 at (1370.844493,118.121196,−763.513015), plan width 39 m. The closest sampled edge of another route is H4 right 234, 3.421 m away. That proximity does not attribute the upper mesh to H4.

|r187 mesh / face / vertex hash|Kind|Y m|World normal XYZ|Inclination|Weights ABC|
|---|---|---:|---|---:|---|
|Stage1_40mNew_Slopes3 / 4125 / 576998f482d4560a|angled|122.611947|−.544243, .821337, −.170892|34.7811°|.522185, .224597, .253218|
|sweep53_Topo_Intersection / 258 / 08961c3ab3f93940|slopes|120.345516|−.027565, .999422, .019911|1.9487°|.136534, .826606, .036859|

Both versions see the same overlap. December 1 already had these planes under GO_EXPORT_Stage2_40mNew_Slopes3_014 and GO_EXPORT_sweep53_Topo_Intersection_019 in the Stage 1 file. A mesh name alone cannot assign queue. At 43 only the broad slope hits (121.600963 m, offset 16 m). At 44 the preferred sweep supplies the edge, 4.587 m in plan from 43. At 45, 3.009 m farther, the sweep gives 120.242360 m under 121.693760 m. Positive weights exclude a seam tie. The 2.266431 m difference comes from selecting the overlying sloping flank. The FBX material and section cannot establish whether it represents a finished embankment, retaining structure or terrace. No coordinate shift is needed.

![Gold stored edge, white vertical to pink angled face, cyan piste and adjacent sections](boundary-h3.png)

## B3 left · change of footprint

All three are interior hits on December 1 sweep48 (minimum barycentric weight >0.025). In the current file both loaders miss all visible indexed surfaces. The nearest projected edge belongs to sweep48_Topo_Intersection triangle 705e614d7e723375. Exhaustive edge projection and closest-point-on-triangle distances are independent of the lookup grid.

|Index|X|Y physical|Z|Previous / next plan m|Plan gap m|3D gap m|
|---|---:|---:|---:|---|---:|---:|
|56|724.428056|54.427716|−922.113192|3.230 / 3.156|.002660|.005919|
|57|725.052693|55.034909|−925.206655|3.156 / 3.069|1.134089|1.150612|
|58|725.641556|55.695684|−928.218817|3.069 / 20.091|2.216696|2.263328|

55 and 59 retain hits. The final station contracts from about 19.5 m offset to 0.5 m. The current exterior edge cuts inside the historical footprint. Even 56 is millimetres outside, well beyond the 0.00001 m bounding-box padding. This is lost coverage after 11765ac, with no evidence of a uniform transform error, internal hole or missing authored point. Stage 1 A2 right 32 and 34 likewise lost coverage on Stage1_40M7 by 21.601 and 5.925 mm in plan. These are separate from Queue 2 A2 left in #199. Do not extrapolate or fill with terrain.

![Plan showing the original violet sweep, current cyan edge, white nearest distance and three transverse cuts](boundary-b3.png)

## Loader isolation and engineering impact

The native r187 and r160 paths share the current assets and transformation code. All 21 changes ≥1 µm have changed vertex hashes. Shared G3 L8–9,19,92–95,114,160 and R6 (peak −10.192685 mm at L114), H1 R272–275 (peak +0.312437 mm), H2 L15 (+14.092807 mm) retain their respective polySurface848, sweep52 and sweep57. Stage 1 A2 L132–134 and B1 L36–38 add six. B1 L37 peaks at +20.107719 mm. B1 L38 also switches highest mesh from sweep48 to sweep56. See [the triangulator control](QUEUE2_BOUNDARY_PRECISION_AUDIT.md). The historic publication mismatch and loader effects can coexist at one location.

- Production index.html imports app.webgpu.v78.js?v=7. Sidecar loading at 1328, selection at 7872–7918, corridor preparation at 7364–7395 and engine prepare at 6723 separate curve inputs from surface sampling. The straight slopes demo also consumes these records. The preview uses edge XYZ. Centreline comes from the curve and range. Width uses XZ. No coordinates change between loaders, so direct raw plan widths, centreline and station-index paired section endpoints in plan change by 0 m. Cropped records without full station alignment can use 3D length resampling. Editing their Y could move interpolated XZ.
- The optimizer samples ground, applies offset and crossfall, tests five cross probes and masks prior fill independently. No change in active fraction at any of 7,678 boundary probes with fixed real terrain. PR #199 also checks native terrain equality at all shared and Queue 2 points. Substituting historical edge Y for the current mask surface would flip 110 single-point decisions, including possible gaps. That hypothetical is **not** a proposed correction. Interior cells, corridor truncation, skirts and integrated cut/fill were not recomputed. No volume delta established.
- The curve/analysis paths (1350–1372, 2468, 13677 and 14328) supply navigation and H comparisons separately. No direct sidecar edge-Y input identified for longitudinal profile, local grade, class or skier routing. Surface-based readings could change with triangulation. No production passport or analytical heatmap dependency on these edge residuals was established. #197/#198 experiments use separate surfaces. No claim of zero change in derived maps, navigation grounding or future passport quantities.

## Reproduce locally

Node 22, full history, repository root, fresh scratch folder outside checkout. Keep #199 tests per its linked audit. This example uses a POSIX shell.

~~~sh
npm install --no-save --no-package-lock three@0.187.0 three-boundary@npm:three@0.160.0
d=$(mktemp -d)
git archive 3971ebb clients/alpine-resort/scene.json clients/alpine-resort/slope-optimization.json clients/alpine-resort/models/slopes_stage1.fbx | tar -xf - -C "$d"
node scripts/audit-stage1.mjs "$d/clients/alpine-resort" "$d/data.json"
node scripts/audit-stage1.mjs "$d/clients/alpine-resort" "$d/repeat.json"
node scripts/check-stage1.mjs "$d/data.json" "$d/repeat.json"
node scripts/validate-project.mjs
~~~

Open experiments/boundary-integrity/index.html directly and choose data.json. Drag to rotate the transparent orthographic mesh, toggle plan or layers, filter by minimum absolute residual (includes gaps), step or export filtered rows with the selected neighbourhood. Purple shows the December 1 mesh, gold the stored line. Cross-sections cut triangles toward the nearest sampled axis vertex, an approximate transverse direction. Indices start at zero. JSON faces, base and old store physical triangles for current r187, current r160 and earlier r160. Match by hash and mesh because coincident faces can share a vertex hash. Rows retain all hits, historical ref, vertical nearest for diagnosis only, per-step plan and height changes and gap distances. Missing coverage remains null.

The replay checks every XYZ against the derived scan within 1e-7 m and independently compares physical source heights exactly. Regression checks cover duplicate runs, edge interpolation, IDs, B3/A2 gaps, H3, drift, lift and masking. Local Chrome exercised both priority views, filters, navigation, layer visibility and export. Both project and Maya validators passed, as did the focused 58-test r160 set, both sidecar checks and #199 precision comparison. The broad r187 sweep passed 537/539 with the same archived spruce v17 and lift grounding failures recorded in #199.

## Review decision

Keep the historic edges versioned against their generating surfaces. Report current envelope and missing coverage separately. No evidence warrants a change to the #199 validator, optimizer or source geometry. For a replacement, ask Maya authors to confirm the B3 end taper and A2 edge revisions, identify the intended exposed layer at H3 and B1, and publish synchronized component IDs, centreline ranges, finished surface and breaklines with revision, scale and vertical reference. Re-run both histories before approving any replacement. The audit establishes reproducibility in the published local frame, not field verification or design intent. Hold for independent review under #165 and #167.
