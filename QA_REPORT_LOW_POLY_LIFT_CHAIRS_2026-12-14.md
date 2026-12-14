# QA — Low-poly lift chair replacement

Date: 2026-12-14

- [x] New production entrypoint points to `app.webgpu.v45.js`.
- [x] Existing `lift_chair.fbx` remains unchanged.
- [x] Chair low-poly geometry is generated from the existing imported model; transforms, materials and attachment anchors are preserved.
- [x] The active near/mid chair template is limited to 2,800 triangles total.
- [x] Far-distance chair geometry is reduced further.
- [x] Original high-detail instanced chair batches remain available but hidden.
- [x] Regression test covers the global per-chair triangle budget and source-geometry preservation.
- [ ] Live visual comparison on the published resort scene.
