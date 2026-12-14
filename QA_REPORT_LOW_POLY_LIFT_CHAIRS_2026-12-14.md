# QA — Low-poly-only lift chair update pipeline

Date: 2026-12-14

- [x] Active production entrypoint: `app.webgpu.v46.js`.
- [x] Active lift runtime: `ski-lifts.webgpu.v8.js`; dedicated exact-target simplifier: `ski-lift-lod.v2.js`.
- [x] Per-chair template budget: 2,800 triangles total, with an aggregate count across all source meshes.
- [x] High-poly staging batches are invisible before low-poly conversion completes.
- [x] Imported source mesh nodes and high-poly batches are removed after successful activation.
- [x] No hidden high-poly fallback or legacy mesh references remain in the active runtime.
- [x] If low-poly conversion fails or the full chair exceeds budget, chair instances and boarding are disabled; high-poly geometry is not shown.
- [x] Under-budget Maya exports use their already-compliant geometry as the active low-poly chair.
- [x] Lift Station Builder diagnostics continue to supply the template root, transform and anchors.
- [x] Maya Exporter 0.13.2 validates `attach` / `front` anchors and replaces the same `lift_chair.fbx` asset path.
- [x] Exporter writes all three lift FBX files and scene manifests as one recoverable replacement set, then reports exact Git changes.
- [x] Regression coverage includes the published FBX, under-budget source, unsupported geometry and the Maya-to-Git-to-runtime integration.
- [ ] Visual inspection after a future new Maya chair FBX export.
