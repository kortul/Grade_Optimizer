# Checkpoint — Low-poly lift chair replacement

Date: 2026-12-14
Baseline: `app.webgpu.v44.js` / `ski-lifts.webgpu.v6.js`
Target: `app.webgpu.v45.js` / `ski-lifts.webgpu.v7.js`

## Request
Create a lighter chairlift bench while keeping the original chair's proportions, local transforms, anchors and movement. Keep the original model available for rollback.

## Implementation
- The original `clients/alpine-resort/models/lift_chair.fbx` remains unchanged.
- The active WebGPU lift runtime creates a per-template low-poly chair geometry from the imported source meshes using Three.js Meshopt Simplifier.
- The complete chair template is allocated a strict budget of 2,800 triangles. Small/unsupported parts are counted first; the remaining budget is distributed across the larger meshes.
- The low-poly version preserves original vertex-space transforms, materials, attachment/front/rear anchors, and instanced chair motion.
- Original high-detail InstancedMesh batches are retained but hidden, providing a runtime rollback path. A lower far-distance variant is generated as an additional LOD.
- If the simplifier cannot meet the total budget, the runtime keeps the original chair instead of activating a model above the limit.

## Validation
- Added a regression test that verifies the complete chair template remains at or below 2,800 triangles.
- The test also verifies that the source geometry is unchanged and the original high-detail batch remains available.
