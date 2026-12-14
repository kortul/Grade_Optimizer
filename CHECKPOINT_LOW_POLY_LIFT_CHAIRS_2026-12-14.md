# Checkpoint — Low-poly-only lift chairs and Maya re-export pipeline

Date: 2026-12-14

Production: `app.webgpu.v46.js` / `ski-lifts.webgpu.v8.js` / `ski-lift-lod.v2.js`
Maya Exporter: `0.13.2`
Triangle budget: **2,800 triangles per complete chair template**

## Runtime contract
- The latest `lift_chair.fbx` remains the Maya-exported template input. It is not rendered as the chair model.
- Source chair batches are hidden from the first frame while low-poly geometry is prepared.
- The runtime uses generated low-poly geometry, or the source geometry directly only when the newly exported chair is already within the 2,800-triangle budget.
- After activation, imported source mesh nodes and staging batches are removed from the runtime scene. No high-poly instance is retained as a fallback.
- If any chair component cannot fit the aggregate budget, chairs are disabled rather than showing the original high-poly geometry. This also prevents boarding an invisible chair.
- Attachment/front/rear anchors, materials, transforms, chair spacing, cable animation and passenger pose are carried through from the current Maya template.
- A far-distance low-poly LOD is retained when Meshopt can generate one.

## Maya Lift Builder → Maya Exporter / Git → website
- Lift Builder's diagnostics JSON supplies the current chair template DAG path, transform, unit scale and anchors.
- Maya Exporter 0.13.2 validates the required `attach` and `front` anchors before export.
- `LIFT_TEMPLATE_ASSETS` keeps the stable `lift_chair` asset ID. The FBX is exported to `clients/alpine-resort/models/lift_chair.fbx`, while the updated `ski-lifts.json`, `scene.json` and all lift FBX files are replaced transactionally.
- The Exporter runs the Git status check over the three FBX outputs, sidecars and scene manifest. GitHub Desktop can then publish the modified project.
- On the next website load, the active WebGPU runtime picks up the newly exported chair template and runs the same low-poly-only conversion. No separate hand-edited website model is required.

## Regression coverage
- Tests the actual published `lift_chair.fbx` at the strict 2,800-triangle aggregate limit.
- Tests a future Maya-exported chair that is already under budget.
- Tests fail-closed behavior for an over-budget unsupported chair.
- Confirms the source/high-poly meshes are removed after activation and never used as runtime fallback.
- Confirms the Maya exporter preserves the chair template path and validates its required anchors.
