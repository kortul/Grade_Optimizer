# Project annotations and resort analytics

## Purpose

The WebGPU scene editor has a project-specific **Annotations** tab with two default queue markers: one for Queue 1 and one for Queue 2. Each marker can be renamed, moved, assigned a saved camera view, or transferred to the other queue.

Each annotation stores a world-space marker position (`anchor`), camera position (`eye`), camera focus point (`target`), title, body text, visibility, and automatic-placement flags. Clicking a marker in Overview opens its information card and smoothly transitions the camera to its Eye / Target pose.

The `SCENE EDITOR → Annotations` panel has only two groups: Queue 1 and Queue 2. Their selectors activate the corresponding scene layer. Every selected annotation has a **Группа** selector, so it can be moved between queues without recreating its text, position, or saved camera pose. Queue-specific markers are visible only in their own active queue; Original Terrain shows no annotation markers. Queue numbering starts independently at 1 in each group. Existing Shared notes are migrated to Queue 1 to preserve their content and camera poses; new projects start with one default marker per queue. Rows can be dragged to reorder annotations; marker numbers are regenerated from list order. The camera button on each row captures the current camera Eye and Target for that annotation. Click `Указать точку в сцене` to place it on the model, or drag its marker directly in the viewport. XYZ values, auto-placement flags, and manual camera coordinates remain available in a collapsed Advanced section. Analytics and the geotechnical input list are collapsed by default. Settings are persisted into the client project manifest. Configuration is persisted as `projectAnnotations` in `clients/<client>/scene.json`; browser local storage is a fallback and draft layer.

## Automatic analytics currently implemented

The browser calculates these values from the loaded project geometry and exporter data:

- Queue 1 / Queue 2 mesh surface area: sum of world-space triangle areas.
- Queue 1 / Queue 2 horizontal projection area: sum of absolute triangle projections onto the XZ plane. This is **not** a unique footprint and must not be interpreted as the toe/clearing area.
- Mesh vertex elevation bounds (minimum and maximum Y).
- For each lift route, horizontal projected length of the exported `lower_to_upper` cable polyline, vertical difference and lower / upper controller elevations.
- Exported chair count and cable-point count, where available.

Calculations are cached under a content fingerprint. On the first load (or after a detected model revision), the full content fingerprint includes all Queue 1 / Queue 2 vertex and index bytes, world transforms, and lift route/station data. For repeated card/tab opens within the same scene session, a lightweight revision signature checks asset and geometry IDs, BufferAttribute versions/counts, world transforms, and the lift export data; if that signature is unchanged, the full vertex-byte scan and area calculation are both skipped. Changed transforms, geometry buffers, assets, or lift paths invalidate the signature and trigger one new full fingerprint + calculation. After a page reload, the full fingerprint is rebuilt once to safely validate the persistent cache. The manual **Refresh calculations** control is available in the editor.

### Important area distinction

The project reference slope area is the sum of piste areas excluding the summit and baseline. The automatic mesh area is the surface area of all eligible triangles in each queue asset. They are deliberately displayed separately: they do not have matching inclusion rules until explicit surface roles or selection boundaries are supplied.

## Project reference values supplied on 2026-12-16

These are preserved as **reference / control values**, not falsely labelled as results from the new geometry algorithm.

### Piste areas

| Area | Reference |
| --- | ---: |
| Queue 1 | 169,000 m² |
| Queue 2 | 210,000 m² |
| Total (excluding summit and baseline) | 379,000 m² |

### Embankments

| Embankment | Queue | Reference volume | Reference footprint |
| --- | --- | ---: | ---: |
| Central | Queue 1 | 1,818,900 m³ | 104,000 m² |
| Left | Queue 2 | 1,056,225 m³ | 39,500 m² |
| Right | Queue 2 | 762,185 m³ | 27,000 m² |
| **Total** | | **3,637,310 m³** | **170,500 m²** |

Back-lake clearing footprint: **149,000 m²**.

Derived control-only average thickness (volume divided by the supplied footprint):

| Embankment | Derived average |
| --- | ---: |
| Central Queue 1 | 17.49 m |
| Left Queue 2 | 26.74 m |
| Right Queue 2 | 28.23 m |
| Total | 21.33 m |

These are arithmetic averages only. They are not maximum / minimum thickness, settlement, compaction, or geotechnical design values.

### Ski lift reference schedule

| Lift | Description | Plan length | Height difference | Lower elevation | Upper elevation | Direction |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| PПКД 1 | Central left | 587 m | 134.9 m | 25.8 m | 160.7 m | Right / counter-clockwise |
| PПКД 2 | Central right | 614 m | 133.8 m | 28.0 m | 161.8 m | Right / counter-clockwise |
| PПКД 3 | Far left | 645 m | 127.6 m | 25.1 m | 152.7 m | Right / counter-clockwise |
| PПКД 4 | Far right | 697 m | 131.1 m | 31.0 m | 162.1 m | Left / clockwise |
| **Total** | | **2,543 m** | | | | |

## Comparison with the currently committed Lift Builder export

The repository's committed `clients/alpine-resort/data/ski-lifts.json` was generated at **2026-12-09**. It contains four route polylines. The current algorithm measures the horizontal projection of each `lower_to_upper` branch; those results are intentionally displayed separately from the supplied reference schedule.

| Export route | Computed horizontal branch length | Computed ΔY | Controller lower / upper Y | Chairs | Cable points |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stage1_Center_Left | 568.5 m | 134.9 m | 25.8 / 160.7 m | 20 | 1,633 |
| Stage1_Center_Right | 596.4 m | 133.6 m | 28.2 / 161.8 m | 20 | 1,633 |
| Stage1_Right | 694.6 m | 129.7 m | 32.4 / 162.1 m | 20 | 1,825 |
| Stage1_Left | 629.6 m | 127.7 m | 24.9 / 152.6 m | 20 | 1,633 |
| **Total** | **2,489.0 m** | | | **80** | **6,724** |

The far-left / far-right reference elevations appear closer to `Stage1_Left` / `Stage1_Right` respectively, but the model does not yet export a stable project lift label mapping. The route names and data therefore remain visible instead of silently assigning PПКД IDs by array index.

The current lift JSON does not contain a dedicated side-of-travel / clockwise-versus-counter-clockwise field. The directional descriptions above remain control metadata until Lift Builder exports that property. The data also carries station controller matrices; controller Y is used for the automatic table and may differ slightly from an authored ground-contact point.

## What remains deliberately unclaimed

The current branch does **not** yet publish automatic whole-mountain earthwork volume, toe footprint, Queue 2 left/right volume split, or maximum / average / minimum height above Original Terrain. The existing `optimizer-earthwork-volumes.v2.js` integrates earthwork over optimizer design quads and strips; it is not, by itself, a validated whole-resort volume engine.

To calculate those engineering values defensibly, the project still needs:

- An agreed Original Terrain source surface and a fixed project datum / vertical-unit transform.
- Explicit closed toe / clearing boundaries for Queue 1, Queue 2 left, Queue 2 right, and the back lake.
- An explicit partition boundary between the left and right Queue 2 embankments.
- A defined overlap policy for Queue 2 over Queue 1, so incremental Queue 2 material is not double-counted.
- Validation profiles and spot checks against surveyed / independently modelled sections.
- A decision on whether volumes include the constructed slope shell, internal voids, cut-outs, or only material above the natural ground.

Until these are supplied and validated, the reference volumes remain clearly marked as reference values.

## Engineering handoff for Philip Nikolaevich

The model and report should be accompanied by:

- Natural ground and each queue's design surface, plus toe boundaries and cross-sections.
- Soil strata and weak-layer boundaries below each embankment.
- Observed / design groundwater levels and filtration conditions.
- For each foundation soil and fill material: unit weight γ, friction angle φ, cohesion c, plus deformation parameters such as E as requested by the geotechnical engineer.
- Fill material grading, moisture, density and compaction acceptance criteria.
- Construction staging, temporary loads, equipment routes, and the sequence in which Queue 1 / Queue 2 are built.

Grade Optimizer prepares geometry and quantity take-offs; it does **not** calculate a geotechnical factor of safety or certify slope stability.


## Queue-specific annotations and Local Sync

Annotations are stored with a `scope` of `queue1`, `queue2`, or `shared`. The Scene Editor shows separate Queue 1 / Queue 2 tabs; each queue keeps independent marker positions, text, numbering, visibility, and camera Eye / Target. Shared notes (for example, lift-wide information) remain in the **Общие** tab. Older annotation records are migrated as shared notes, and queue-specific starter notes are added.

`projectAnnotationSystem.exportConfig()` is included in `collectClientManifest()` as `projectAnnotations`, then written into `clients/<project>/scene.json`. The existing LOCAL SYNC / CONNECT FOLDER workflow writes that manifest directly to the selected repository root after model/data files; GitHub Desktop detects the working-tree change. Browser IndexedDB/localStorage remain recovery fallbacks. Initial folder selection and renewed write permission still require Chrome/Edge interaction; GitHub Desktop still performs the user's commit and push.
