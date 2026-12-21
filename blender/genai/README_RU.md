# Blender GenAI staging kit

This folder builds a **geometry-faithful, clay-only Blender scene** from the published Maya exports used by Grade Optimizer.

It is intended for AI image generation and quick visual studies: choose a camera, create a neutral geometry reference, then give that image to the image-generation model together with a prompt. It is **not** a production visualization project.

## Source of truth

**Maya remains the only modelling source of truth.** The script reads the published Maya exports and their manifests:

- **assets/real-terrain.fbx** + **assets/real-terrain.json**
- **clients/alpine-resort/models/slopes_stage1.fbx**
- **clients/alpine-resort/models/stage_2.fbx**
- other non-template FBX scene assets listed in **clients/alpine-resort/scene.json**
- cable route polylines from **clients/alpine-resort/data/ski-lifts.json**

It does not edit Maya files, change source FBXs, or write modified geometry back into the project. After a Maya change is exported through the existing Grade Optimizer Maya workflow, rebuild this disposable Blender staging scene.

Do not use the generated .blend as a replacement for the Maya scene.

## What the Blender scene contains

- Original terrain and the exported Stage 1 / Stage 2 surfaces.
- Current non-template scene assets such as the Ski Center.
- The four exported lift cable paths as thin guide curves.
- Saved Overview camera poses A1 and A3, plus generated full-terrain and stage-focus cameras.
- Neutral clay materials only. Source textures, PBR looks, snow materials, lighting design, procedural forest, atmospheric effects and final presentation materials are intentionally not recreated.

The cable curves are exact route guides, but the file does **not** fabricate chairlifts, towers or terminal buildings. Lift template FBXs are deliberately not scattered into the scene because they are source templates, not placed instances.

## Build

Run from the repository root with Blender installed:

```powershell
blender --background --python .\blender\genai\build_genai_scene.py -- --stage both
```

This creates:

```text
blender/genai/output/GradeOptimizer_GenAI.blend
```

Open the .blend in Blender and choose a camera from the 90_AI_CAMERAS collection.

### Choose a design phase

Build a scene with both phases available:

```powershell
blender --background --python .\blender\genai\build_genai_scene.py -- --stage both
```

Show only Queue 1 / Stage 1 in the initial viewport and render:

```powershell
blender --background --python .\blender\genai\build_genai_scene.py -- --stage stage1 --render
```

Show only Queue 2 / Stage 2:

```powershell
blender --background --python .\blender\genai\build_genai_scene.py -- --stage stage2 --render
```

The --render flag writes simple 1920×1080 clay references for every camera into blender/genai/output/renders/. It uses Blender Workbench shading, not Cycles/Eevee material look development.

Use --output <path> to choose another .blend destination. The script can also be run from Blender's Text Editor; it resolves the repository root from its own file path.

## Coordinate handling

The build script follows the same published scene contract as the browser viewer:

- Canonical Original Terrain: restore CAD Bridge only if the terrain sidecar requests it, then convert the declared Maya linear unit to metres.
- Client FBX assets: apply the exact CAD Bridge vertex restoration declared in their mayaExport metadata, then apply their scene.json root transform.
- Camera poses and lift cable points are converted from the viewer's Y-up world to Blender's Z-up world.

The script fails rather than silently inventing missing Maya transforms or missing FBX inputs.

## GenAI workflow

1. Re-export changed geometry from the authoritative Maya scene using the existing Maya Exporter.
2. Run the Blender build command again.
3. Choose CAM_AI_OVERVIEW_A1, CAM_AI_OVERVIEW_A3, CAM_AI_STAGE_FOCUS or CAM_AI_FULL_TERRAIN.
4. Render a clay reference with --render or render the selected camera from Blender.
5. Give that image to the image-generation model with PROMPT_TEMPLATE_RU.md as a starting point.

The clay image is the camera/composition/geometry reference. The image model creates the visual treatment; it should not be asked to replace the underlying project geometry with a newly invented layout.

## Generated files and Git

The output/ directory is ignored by Git. Keep generated .blend files and rendered images local unless a particular reference image is intentionally selected for version control. The tracked Python script and this documentation are the reproducible build recipe.
