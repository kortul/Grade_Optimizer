# Grade Optimizer — Ski Lift Integration Plan

Status: planned; Maya scene diagnostics are the first implementation step.

## Goal

Transfer the four Stage 1 chairlift pairs authored with Maya Toolkit's Lift Station Builder into the Grade Optimizer browser scene. Keep the Maya scene as the source of geometry and placement data; do not export the generated repeated chair copies as separate assets.

## Agreed asset model

Each lift route contains:
- One reusable chair model/template.
- One reusable support/tower model/template.
- Station model groups for the LOWER and UPPER terminals, preserving their child-mesh hierarchy and transforms.
- One closed cable-route curve. Export sampled world-space points in metres; the browser builds a visible cable from the route.
- Per-route placement records for stations and supports.

Stage 1 starts with four independent lift routes. The system should support more routes without hard-coded four-route assumptions.

## Runtime decisions

- Use Three.js `InstancedMesh` for repeated chairs and supports, sharing geometry/material resources.
- Keep station terminals as ordinary hierarchical scene objects initially; optimize repeated subassemblies later only if profiling justifies it.
- Generate chair positions procedurally along the closed cable route. Default spacing: 45 metres measured along route length.
- Use one configurable speed and phase per route. Each chair follows the route tangent while remaining upright.
- Generate the visible cable from the exported curve; do not require a polygon cable model in the first version.
- Textures are deferred. The first integration should work with the current material/color assignments and allow textures to be added later.
- Keep visibility and motion settings independent for each route.

## Polygon optimization targets

Current approximate Maya counts supplied by the artist:
- Chair: 16k polygons.
- Support: 15k polygons.
- Station: 56k polygons.

Initial reduction target is 30–50%, subject to visual comparison. The diagnostic must report both Maya polygon counts and export/runtime triangle counts. Optimize chair and support first because they repeat; preserve station detail where close-up viewing requires it. Do not destructively change source models during export.

## Maya Exporter work

Add a dedicated Ski Lifts section to the existing Grade Optimizer Maya Exporter rather than creating a second exporter.

First implement a read-only **Analyze Ski Lifts** diagnostic that:
- Finds the Lift Station Builder roots and identifies managed nodes by metadata/UUID, not names alone.
- Enumerates LOWER/UPPER station pairs and checks that each side has station geometry.
- Finds support templates and generated supports per pair, reporting counts and world transforms.
- Finds each final closed cable curve and reports sampled point count, curve length and Maya linear units.
- Finds the reusable chair template and validates its attach/front/rear metadata.
- Reports mesh count, vertices, polygons, triangles, materials, visibility, transforms and unit conversions for each exported model.
- Reports errors and warnings without modifying the Maya scene or the client manifest.
- Can save a JSON report to accompany the integration work.

After diagnostics pass, implement an atomic export package for the source models, station/support placement data, route samples and per-route settings. Reuse the existing FBX/scene-manifest workflow where appropriate.

## Grade Optimizer implementation sequence

1. Maya diagnostics and scene-structure verification.
2. Dedicated Maya lift export and a versioned lift data block in the client scene manifest/schema.
3. Browser loading and rendering for one lift: stations, supports, cable and procedural chair instances.
4. Expand to all four Stage 1 routes; validate motion, orientation, station transitions and visibility.
5. Profile performance and add LOD/geometry optimizations only where needed.
6. Add optional textures and per-route controls.

## Acceptance criteria

- Four Stage 1 routes load from the client manifest without manual browser placement.
- Every route has two correctly oriented stations, its supports and one continuous cable loop.
- Chairs are evenly spaced at 45 m by default and move continuously in the correct direction around the complete loop.
- Repeated chairs/supports share GPU geometry through instancing.
- The base terrain and existing slope/optimization systems remain unaffected.
- Export diagnostics fail safely and do not modify the Maya source scene or manifest on errors.
