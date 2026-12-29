# Evidence, method and limitations · 184

## Runtime and data boundary

Baseline 5421f328c691a10b20fb2be20da40e34ad585923. The production bootstrap in index.html resolves app.webgpu.v78.js?v=7 via appUrl. It uses Three r187 WebGPU/TSL, OrbitControls, FBXLoader, GLTFLoader, optimizer-queue2.v2, skier-route-queue.v3 and mound-analysis-tab.v5. Production uses buildTerrainHeightLookup and sampleTerrainHeight from safety-fences.v1. ensureTerrainHeightLookup shares a 12 m bucket cache. Generic slope analysis builds a 4 m lookup. Footprint bins and edge maps also serve tree placement. Camera and tree projection use THREE.Raycaster. These are useful for picking but a top-hit height loses conflicting sheets and vertical faces. GPU point lookup cannot by itself guarantee capture of narrow terraces.

Read alongside #165, #167, #170–173, #177, #181, #183–184, #186, #188 and #192. At ccd0ef8, passport170 normalizes lifted stage-one world heights, concerns181 works from that model, export188/source verifies catalog hashes and reports192/compose retains revision text. Keep concern stationing separate from arbitrary XZ stationing. dashboard169 distinguishes validity from formatting, scenarios177 binds publication and calculation identity, comparison186 treats H proposals as studies. No demonstration quantities, route labels or visual offsets enter this tool.

## Pinned source inventory

The full geometry and manifest SHA-256 values live in sources.mjs. They're the revision keys, not guesses based on timestamps. Natural manifest assets/real-terrain.json (24 Nov 2026), other files clients/alpine-resort/scene.json (25 Dec 2026). All five sources use working X,Z plan and Y up. Input centimetres convert once to local metres. Bounds below are X and Z ranges in metres, never promises of coverage inside the rectangle. Global survey/Atlas registration is unresolved and irrelevant to these local measurements.

|ID and file|Physical transformation|Coverage and allowed use|
|---|---|---|
|real-terrain · assets/real-terrain.fbx|Maya 341, baked Original_TopoGeo, workingTransformPreserved, inverseApplied false. Multiply by .01.|73,006 vertices, 144,657 source triangles. X −2657…1866, Z −3747…655. Natural reference, with holes.|
|slopes_stage1 · models/slopes_stage1.fbx|Maya 344, Stage1Geo, 20 baked components. Restore CAD then convert. Omit manifest position Y +0.10.|27,656 decoded triangles. X −59…1668, Z −2038…−124. Includes G1, H4, slope meshes and intersection pieces. Partial stage skin only.|
|stage_2 · models/stage_2.fbx|Maya 344, one STAGE_2 mesh, identical CAD restoration and zero display lift.|18,306 decoded triangles. X 112…1517, Z −1937…−424. No fall-through to Stage 1 even near incomplete runs.|
|analysis_h_variant_1 · models/analysis_aa.glb|Maya 345 AA, mesh translation plus local vertex, identity group, ×.01. No CAD inverse.|56,702 triangles, X 1345…1616, Z −1078…−672. Prior H design study.|
|analysis_h_variant_2 · models/analysis_ab.glb|Maya 345 AB, same translation chain, own nodes and digest.|53,025 triangles, X 1345…1620, Z −1082…−691. Separate H study.|

Model paths are relative to clients/alpine-resort. For each stage coordinate use (raw − originalOffset) × originalScale × .01. The shared offset is [218704.14299926758,0,−50152.88024902344] and scale 1000. This mirrors restoreCadBridgeWorkingCoordinates before root scale. Keep FBX doubles until the display pass. The current production loader may quantize large values earlier. No claim of bit parity with rendered pixels. The Stage 1 lift is never applied, so never subtract it a second time.

The binary readers deliberately support only pinned exports. FBX 7700 array blocks use little-endian doubles and signed polygon terminators, with zlib decompression. Stage 1 has 7,678 non-triangle faces and Stage 2 has 5,992. Project simple polygons onto XZ and clip ears. Reject 225 and 57 unsuccessful faces respectively. Non-planar diagonals and self-intersecting polygons lack a unique authoritative triangulation. All stage results are exploratory. A rejected face supplies no sample. Another actual triangle can still cover the same XZ. No sealing, resampling, extrapolation or generated terrain.

H studies include Summit, Horizontal_Terraces and Level_Benches only. Exclude Station_Volume, Clear_Unload and axes from the surface. Their centroids can locate a study. H alternatives are individually compared to ground and never added to each other. Neither a construction phase nor retention status can be inferred from their names. The optimization boundaries and curve sidecars are lines, not a graded TIN. No independently verified finished-stage composite, separate embankment solid, approved grading alternative or material classification was identified. A future publication needs stable IDs, baseline and design, immutable triangles and metric frame evidence, transforms, mask, class and downslope orientation. Re-audit parent matrices, rotation and units before allowing other files. No production geometry was changed.

## Design research

- [Civil 3D profiles](https://help.autodesk.com/view/CIV3D/2026/ENU/index.html?guid=GUID-F1C4C2F3-3B0A-40AC-8B92-2D670D3A50E9) informed the alignment plus elevation model and separate reference and design traces.
- [QGIS elevation view](https://docs.qgis.org/3.44/en/docs/user_manual/map_views/elevation_profile.html) informed the linked chart below the map, station navigation, measurement and axis control.
- [Trimble Business Center corridor surfaces](https://help.fieldsystems.trimble.com/tbc/7137.htm) distinguishes alignment, templates and surfaces. Here one cut supports area only. Longitudinal spacing and compatible sections would be required for end-area volume.
- [CGAL polygon mesh processing](https://doc.cgal.org/4.11.3/Polygon_mesh_processing/index.html) describes accelerated plane slicing. A BVH/AABB tree is attractive for mixed-scale triangles and arbitrary planes. This straight vertical cut can instead traverse a 2D index of immutable plan bounds.

Fixed spacing can skip a narrow bench completely. Adaptive midpoint refinement can still miss a short feature when the endpoints and midpoint agree. Neither determines coverage from the mesh boundary. Work in signed perpendicular distance and along-line station for each triangle vertex. Intersect edges at zero distance, preserve vertices on the plane, and clip linear spans to [0,L]. Isolated tangencies have no measurable length. On-plane faces and vertical spans are reported as ambiguous envelopes, not unique elevations. Source walls with zero station width have zero area. Coincident duplicate traces agree within 1e−6 m, other overlaps become unknown. Geometric zero tolerance is 1e−8 m. These numerical tolerances are not survey accuracy.

Sweep the union of station events. Use one-sided limits at jumps. Split a continuous span with endpoint differences d,D at fraction d/(d−D) when signs differ. Integrate each piece as length × (d+D)/2. Positive and negative contributions retain their signs. Extrema are endpoint limits over common coverage. Mark isolated zeros and contact endpoints, not a continuum of coincident points. CSV leaves ambiguous station values empty. No smoothing, no volumes, no billable inference. Tiny signed residuals near zero may round to 0.00.

A 35° face with rise 6 m needs horizontal run 8.569 m and diagonal 10.461 m. At diagonal 10 m the rise is 5.736 m. Both maxima are compatible only if the full 6 m rise is not required at 35°. The synthetic fixture uses a separate 3 m platform. An oblique profile of that bench can read 4.243 m at 45°. Section angles are apparent. No compliance or stability conclusion follows. Reliable perpendicular cuts need a classified breakline, local tangent and a side selection rule. Multi-leg alignment would require cumulative offsets and explicit corner de-duplication. Reversible overlays were preferred to mutating clipping planes.

## Measured evidence

[Raw run](measurements.txt) uses Node 24 in this workspace. Stage cuts span each decoded footprint at the midpoint of its Z range. Other cuts use X bounds and mean vertex Z of the specified GLB node. Axis cuts are nearby horizontal transects, not centreline or guaranteed normal sections. Ground plus one named study only.

|Transect|Length m|Common m|Gap count|Positive m²|Negative m²|
|---|---:|---:|---:|---:|---:|
|Stage 1|1727.81|445.86|14|40.71|−102.89|
|Stage 2|1405.47|445.44|6|5426.18|0.00|
|AA H1|270.83|35.08|3|51.68|≈0|
|AA H2|270.83|243.57|3|5704.25|−0.52|
|AA H3|270.83|206.37|3|3919.14|≈0|
|AA H4|270.83|158.28|3|1539.90|≈0|
|AA H5|270.83|158.21|3|1500.02|≈0|
|AA horizontal terraces|270.83|225.93|4|3778.12|0.00|
|AB summit and runs|274.97|237.66|9|4649.29|≈0|

331 unique-height station checks against full-scan barycentric rays on decoded triangles, largest absolute difference 8.53e−14 m. This validates numerical consistency only. No missing unique ray was reported on those probes.

- Local file read, hashing and decode 50–569 ms per asset. Index build 12–121 ms. First pair 1.1–16.7 ms. Event comparison 0.31–5.67 ms. Forty single-layer repeats averaged 0.55–3.65 ms per line depending on case. Moving one end by 0.1 m increments averaged 0.34–4.32 ms per extraction. These exclude paint and worker transfer.
- 64 m tile build cost O(N + R) with R total triangle-cell postings. Query visits line-length / tile bins and touched candidates, deduplicated before plane tests. Sorting K spans costs O(K log K), sweep cost grows with active overlap depth. Worst-case dense overlaps can be quadratic. Pathological large triangles can expand postings. Worker coalescing limits queue growth. Terrain rendering still traverses the mesh on camera changes, while cursor movement updates overlays only.
- Node process after all assets and probes used 257,544,192 bytes RSS including 21,837,315 bytes of array buffers. Separate integration run measured worker termination at 13 ms with process RSS changing from 231,727,104 to 209,149,952 bytes. These are snapshots, not peak GPU memory or leak proof.
- Qt WebEngine desktop, software rendering, synthetic pointer events in a fresh browser profile. Sixty chart moves took 132.42 ms total in one run including overlay updates, excluding asynchronous compositor work. Reviewed widths [1920](width1920.jpg), [1440](desktop.jpg), [1280](width1280.jpg), [1024](width1024.jpg), [768](width768.jpg), [390](width390.jpg). Corrected resize clipping. Narrow screens use horizontal toolbar scrolling. Manual finger targeting, print margins, Safari, large-scene camera latency and production WebGPU coexistence still require device review.
