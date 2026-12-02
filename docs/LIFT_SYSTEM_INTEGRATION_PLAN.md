# Grade Optimizer — Ski Lift Integration Plan

Status: **Phase 0 diagnostics confirmed READY on the production Maya scene (Builder 1.5.38). First integration code is committed: Maya Exporter 0.11.1, browser app v284 and ski-lifts.v1.js. The exporter and web runtime are connected in code; actual Maya FBX export and browser matrix / pivot round-trip are still pending.**

## Goal

Transfer the ski-lift routes authored with Maya Toolkit's Lift Station Builder into the Grade Optimizer browser scene. Maya remains the source of truth for model geometry, station placement, House side, support placement and cable route. The integration must work with any number of routes; the first validation target is the four Stage 1 lift pairs.

## 1. Authoring model and reusable assets

Export one reusable source model for each repeated asset type:

- **Station** — one base terminal model, preserving its child hierarchy and transforms. Each route has LOWER and UPPER station placements.
- **Support** — one reusable tower/support model. Normal intermediate supports and station-lead / approach supports are separate placement roles, not separate model assets unless diagnostics show that their geometry actually differs.
- **Chair** — one reusable chair model with its cable attachment / forward anchor metadata.
- **Cable** — one final closed cable route per lift route, exported as sampled world-space points in metres. The browser creates the visible cable from these points.

Do not export every generated duplicate from Maya as a unique FBX. They are instances/placements of the reusable templates.

### House side is per station, not per route

Each station's House child can be mirrored independently by Lift Station Builder. The Builder toggles only the local House.scaleX sign; it does not rotate the whole station.

The diagnostic compares the instance's local House.scaleX sign with the original Station template's House.scaleX sign. The resulting per-instance boolean is the export contract:

~~~json
{
  "stations": {
    "lower": { "houseMirrored": false },
    "upper": { "houseMirrored": true }
  }
}
~~~

The eventual browser loader must load the station model once and apply the flag to the House child only, using its centered pivot. Do not infer House side from LOWER / UPPER, cable direction or station yaw. Keep the rest of the station transform unchanged.

## 2. Phase 0 — Maya scene diagnostics

The first implementation is the **GO DIAGNOSTICS** tab inside the existing Lift Station Builder (Maya_Toolkit, version 1.5.38). It is a preflight tool, not the exporter.

The read-only JSON report records:

- Station, Support and Chair template mesh count, vertices, polygons, triangles, materials, visibility and source metadata.
- Required template anchors, with template-local positions converted to metres.
- Every managed pair and its LOWER / UPPER controllers, station transforms and station mesh statistics.
- House transform and houseMirrored for each station independently, relative to the original template House state.
- Regular supports and station-lead / approach supports as distinct placement lists, each with world transforms and metre distances where available.
- The final cable curve's world-space sampled points in metres, length, degree, sample count and endpoint-closure checks.
- Chair distribution (mode, count, spacing_m, end_offset_m, phase_m) and support layout settings.
- Terrain Stage/Profile assignment and compatibility issues.
- A concise READY / NEEDS_ATTENTION status plus structured errors and warnings.

The diagnostic must not alter the Maya scene, rebuild lift geometry, reduce polygons or write to the Grade Optimizer manifest. It may save the JSON report to a user-selected path.

### Production-scene diagnostics — 2026-12-01 (Lift Station Builder 1.5.38)

The corrected diagnostic report generated at 2026-12-01 20:22:36 UTC returned **READY**: 4 complete pairs, 4 final cable routes, 25 regular supports, 8 station-lead supports, zero errors and zero warnings. All four pairs are assigned to the same Stage 1 Terrain Profile (three terrain meshes).

| Pair | Cable length | Cable samples | Chairs | Regular supports | House LOWER / UPPER |
|---|---:|---:|---:|---:|---|
| Stage1_Center_Left | 1,315.6 m | 1,569 | 26 | 6 | false / false |
| Stage1_Center_Right | 1,319.7 m | 1,569 | 28 | 6 | true / false |
| Stage1_Right | 1,518.7 m | 1,729 | 32 | 7 | true / true |
| Stage1_Left | 1,382.9 m | 1,569 | 28 | 6 | false / false |

The corrected report reads each chair count from the Builder's authoritative `lsbChairInstanceCount` attribute. The independently reported nested transform count matches it for all four routes. **Total: 114 chair placements.** The previous report happened to show the same counts, but it had derived them from the transform hierarchy rather than the authoritative metadata.

All eight station-lead supports are marked as using the regular Support model. Each route has one lower and one upper approach support, at 10 m from its station.

Template geometry baseline, before optimization:

| Template | Meshes | Materials | Polygons | Triangles |
|---|---:|---:|---:|---:|
| Station | 7 | 7 | 56,161 | 103,321 |
| Support | 1 | 1 | 17,611 | 33,142 |
| Chair | 1 | 1 | 16,452 | 16,452 |

The saved chair configuration is **spacing mode, 45 m interval, 15 m end offset, 0 m phase**. The stored count value is 24 but is inactive while spacing mode is selected. Use the saved 45 m setting; do not substitute the old 12 m default. Support layout is 100 m spacing, 100 m station clearance, 0 m regular-support lift, 10 m station-lead distance and 0 m station-lead height trim.

Each cable is a degree-1 sampled route. Maya reports the NURBS form as open, but its first and last samples coincide exactly and the Builder metadata says closed=true; it is therefore a geometrically closed polyline represented with a repeated endpoint, not a periodic NURBS curve. The exporter should preserve this point sequence and its closure semantics.

**Transform / pivot caution:** the Station template has a non-identity root transform (scale approximately 100 and a nonzero world position). Support and Chair templates have identity root transforms, while their stored root-local anchors are far from the origin (around X=399 m, Z=-998 to -1004 m). Some transformed child nodes also have different xform translation values and matrix translation components because of their pivot compensation. The exporter must preserve the full hierarchy and matrix/pivot behavior; do not reconstruct placements from translation + Euler rotation alone or assume every model pivot is at the geometry origin. Verify the Maya matrix layout and FBX root transform convention with one lift before processing all four.

**Chair-count validation complete:** Lift Station Builder 1.5.38 writes the authoritative `lsbChairInstanceCount` value into the report. Use the confirmed route counts above for the initial browser performance budget.

This report validates the four route records, House state and cable/support structure. The route branch reconstruction was checked against the report: the saved 45 m spacing and 15 m end offset reproduce the authoritative chair counts 26 / 28 / 32 / 28. This does not validate FBX round-tripping or browser matrix conversion.

## 3. Geometry policy — no reduction yet

Do not reduce, retopologize or replace any source geometry during the first integration pass.

Use the diagnostic's polygon / triangle counts as the baseline, export the current models unchanged and run a browser performance test. Decide on geometry optimization only from measured loading time, frame rate, draw calls and GPU memory. If performance requires it later, prioritize repeated Chair and Support assets first; keep the original Maya sources non-destructive and introduce optimized export variants / LODs separately.

## 4. Export pipeline

Extend the existing Grade Optimizer Maya Exporter (maya/grade_optimizer_exporter.py); do not create a second general-purpose exporter. **Implemented and size-guarded in Exporter 0.11.1**:

1. The new **05 · SKI LIFTS** section reads the saved GO DIAGNOSTICS JSON and requires a READY report, all three template roots and authoritative `lsbChairInstanceCount` metadata.
2. It exports reusable `lift_station.fbx`, `lift_support.fbx` and `lift_chair.fbx` models into `clients/<slug>/models/`. Their scene asset entries are marked `templateOnly` and hidden from the normal Web Editor asset list.
3. It writes one `skiLifts.routes[]` record per station pair: lower / upper world matrices and independent House flags, regular and station-lead support placements, final cable points, exact two-branch distance ranges, chair count at export and saved distribution settings.
4. The exporter validates that branch ranges and current chair distribution reproduce Maya's authoritative chair counts before it writes anything. The current production report resolves to 26 / 28 / 32 / 28 (114 total).
5. The three FBX files, sidecar JSON files and client `scene.json` index are staged as temporary files and replaced with rollback backups. Existing non-lift assets and manifest records are preserved.

The top-level manifest schema defines `dataFiles`, `skiLifts` and the `templateOnly` flag. Lift route data is stored in `data/ski-lifts.json`; `scene.json` contains only the `dataFiles` reference. The exporter reports Git changes but does not Commit / Push automatically. The browser's scene loader reads this block and uses the shared models for station clones and InstancedMesh support / chair batches. For Station, the exporter also records the source root node name and Maya unit scale; the browser resolves that node in the imported FBX hierarchy and computes each placement from its actual loaded matrix, preserving the template's pivot and root scale.

Draft data shape (subject to the real diagnostic report):

~~~json
{
  "schemaVersion": 1,
  "routes": [
    {
      "id": 1,
      "name": "Lift A",
      "terrainProfileId": 1,
      "stations": {
        "lower": {
          "model": "lift_station",
          "transform": {},
          "houseMirrored": false
        },
        "upper": {
          "model": "lift_station",
          "transform": {},
          "houseMirrored": true
        }
      },
      "supports": {
        "regular": [],
        "stationLead": []
      },
      "cable": {
        "closed": true,
        "pointsMeters": []
      },
      "chairDistribution": {
        "mode": "spacing",
        "spacingMeters": 45,
        "endOffsetMeters": 15,
        "phaseMeters": 0
      }
    }
  ]
}
~~~

The exported field names and matrix representation are now defined in `scene-manifest.schema.json`. The exporter preserves the Maya scene's saved distribution (currently 45 m interval, 15 m end offset, 0 m phase). The web panel may override it after loading; the values are saved back into `skiLifts.settings` in `clients/<project>/data/ski-lifts.json`, referenced from the root `scene.json`. The count control is explicitly **per branch**, matching Lift Station Builder semantics.

## 5. Browser implementation — first code pass committed

The browser integration is present in `app.v283.js` and `ski-lifts.v1.js`:

1. Client scene loading imports the three hidden template-only assets, then loads `manifest.skiLifts` into `SkiLiftSystem`.
2. The cable is built from the sampled closed route polyline. The exporter preserves two branch distance ranges so chair placement uses the same branch/end-offset logic as Maya.
3. Lower / upper station hierarchies are cloned per route; House is mirrored independently per station. Support placements are built from the shared Support template with InstancedMesh.
4. Chairs are InstancedMesh batches and move continuously around the closed cable. The panel provides master visibility, per-route visibility, speed, interval / count-per-branch mode, end offset and phase.
5. Panel settings update `state.skiLiftsData` and are included in the same client manifest autosave / publish flow.
6. `SkiLiftSystem.diagnostics()` is exposed through the application diagnostics bridge for the first runtime check.

**Remaining validation:** run the new Maya export locally, Push the client manifest and three FBX files, open the published project and inspect one route before enabling the other three. Verify station scale / pivot, House side, support base placement, cable continuity, chair orientation and direction of travel. Then profile frame rate, draw calls and GPU memory. Add LOD / optimized geometry only if measurements require it.

For repeated chairs and regular supports, use Three.js InstancedMesh with shared geometry and materials. Station terminals can initially remain ordinary hierarchical scene objects. Generate the cable from the route points; a separate polygon cable asset is not required for the first version. Defer textures until material/color rendering is validated.

## 6. Acceptance criteria

**Current implementation state:** code-level wiring and manifest schema are committed. Acceptance criteria below are not yet marked complete because the three FBX files have not yet been exported from the user's live Maya scene and inspected in the browser. Do not treat READY diagnostics as proof of a correct FBX round-trip.

- All four initial Stage 1 routes load from the client manifest without manual browser placement.
- Each route has one correctly oriented LOWER and UPPER station.
- LOWER and UPPER House sides match their independently authored Maya states.
- Regular and station-lead supports appear in their correct positions and roles.
- Every route has one continuous cable loop.
- Chairs follow the complete loop with spacing / count / end offset / phase consistent with the Maya Builder settings.
- Repeated chairs and supports share GPU geometry through instancing.
- The original terrain and existing slope / optimization systems remain unaffected.
- Export validation fails safely and does not modify the source Maya scene or leave a partially updated client manifest.


## 7. Client manifest size and sidecar data files

The first exporter pass kept every dataset inline in `scene.json`. That is not a scalable storage layout: the current committed Alpine Resort manifest is already approximately 34.7 MB, dominated by `slopeCurves` and `slopeAnalysis`, before additional lift route data is included.

Exporter 0.11.1 and browser app v284 move these payloads into compact files under `clients/<project>/data/`:

- `slope-curves.json` — shared piste centerlines.
- `slope-analysis.json` — precomputed fallback analysis.
- `ski-lifts.json` — lift templates metadata, routes, support transforms and cable points.

The root `scene.json` keeps only a small `dataFiles` index. The browser resolves those references on load and writes sidecars before replacing the index. The Maya exporter stages sidecars and the manifest together with rollback backups. Existing inline manifests remain readable and are migrated the next time the lift exporter runs. Maya slope tools load the `slopeCurves` sidecar when browsing or editing curves and write changes back to the sidecar rather than re-expanding the root manifest.

Keep 3D geometry in individual FBX/GLB files under `models/`; do not put geometry arrays or base64 model payloads in `scene.json`. Both the browser writer and Maya exporter limit the main manifest to 10 MiB and each individual data sidecar to 90 MiB. The Maya lift export aborts before replacing any files if the root manifest exceeds the limit.
