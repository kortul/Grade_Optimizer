# Grade Optimizer · Web 3D

Interactive 3D ski-resort viewer with terrain optimization tools, terrain-following skier simulation, drone flight mode, and a winter forest.

**Live site:** https://kortul.github.io/Grade_Optimizer/

**WebGPU test copy:** https://kortul.github.io/Grade_Optimizer/webgpu-test.html (isolated copy of the current viewer on Three.js r187; does not replace the production WebGL site).


## Описание платформы

**Grade Optimizer — интерактивная 3D-платформа вместо Sketchfab.**

Сайт: https://kortul.github.io/Grade_Optimizer/

Платформа предназначена для просмотра горнолыжного курорта, изучения склонов и работы с их геометрией. Это не просто 3D-модель для вращения: здесь можно виртуально кататься, осматривать территорию с воздуха, оптимизировать склоны и совместно изучать проект с другими участниками.

### 1. Режим обзора (Overview)

По основным возможностям просмотра режим похож на Sketchfab, но дополнен инструментами анализа:

- Свободное вращение модели, изменение масштаба и ракурса.
- Отображение склонов, их названий, категорий сложности и углов.
- Включение и выключение отдельных слоёв.
- Настройка освещения, времени суток и погоды.
- Измерение расстояний и углов с помощью инструментов в левом нижнем углу.
- Определение высоты в любой точке поверхности кликом по ней.
- Создание скриншотов.

### 2. Режим лыжника (Skier)

Позволяет виртуально прокатиться по курорту:

- Вид от первого или третьего лица.
- Симуляция взаимодействия лыж со снегом и трения.
- Проверка скорости на разных участках трасс.
- Возможность сесть на подъёмник и подняться наверх.
- Перемещение на одну из четырёх вершин с помощью клавиш **1–4**.

### 3. Режим дрона (Drone)

Позволяет быстро осмотреть любую часть курорта с воздуха:

- Переключение на дрон прямо во время катания: дрон вылетает из рюкзака лыжника.
- Свободный полёт над всей территорией.
- Ускорение полёта при удержании **Shift**.

В режимах лыжника и дрона подсказку по управлению можно открыть клавишей **H** — она находится в левом нижнем углу.

### 4. Режим оптимизации склонов (Slope Optimization)

Режим для работы с вертикальной планировкой и геометрией трасс:

- Подготовлены варианты оптимизации грунта для каждого склона первой очереди.
- Можно изучать изменения рельефа и геометрию оптимизированных склонов.
- Доступна работа с отдельными участками и сравнение исходной и оптимизированной геометрии.

### 5. Совместный режим (Multiplayer)

В общей онлайн-сессии могут одновременно находиться до **4 участников**. Это позволяет изучать курорт и обсуждать проект вместе, находясь в одной 3D-среде:

- Участники видят друг друга в реальном времени.
- Можно видеть, где находится другой участник и куда направлена его камера.
- В режиме лыжника можно наблюдать за другими участниками и совместно кататься по склонам.
- В режиме дрона видны другие дроны и участники на территории.
- В режиме обзора двойной клик по поверхности ставит общий пронумерованный флажок, чтобы указать коллегам место, на которое нужно обратить внимание.
- Флажки видны всем участникам; свои флажки можно удалять.
- Измерения линейкой синхронизируются между участниками — результат виден всем.

**Unified Forest + Atmosphere:** [Open Alpine Lab](https://kortul.github.io/Grade_Optimizer/alpine-lab.html)

## Active runtime

- `index.html` loads the current versioned browser entrypoint.
- Current app: `app.v293.js` (Overview ruler picking covers all visible imported geometry, including Stage 1 Geo; the legacy Maya +21.21 m elevation offset is removed from ruler and optimizer height labels, ruler labels retain fixed 95% opacity, and piste difficulty uses the unified 8.5° / 14° / 21.8° scale).
- Skier physics: `skier-controller.v110.js` resolves swept, height-aware X/Z obstacle collisions and slides along cube edges instead of passing through lift supports. Horizontal mouse look while riding a lift now follows the normal skier left/right direction; vertical pitch is unchanged.
- Multiplayer: `multiplayer.v19.js` keeps shared ruler labels at the same fixed 95% opacity and displays raw point heights without the legacy Maya offset.
- Weather: `weather-system.v9.js`; layered procedural clouds, directional horizon scattering, a color-varied star field, snowfall and wind streaks render through the scene weather layers.
- Camera optics: `camera-optics.v2.js` with GLSL regression checks and direct-render fallback.
- Scene Look is part of the Scene Editor and uses six category-card tabs: General, Environment, Camera, Color, Materials, and Render. Camera includes lens character and optical processing. Depth of field starts disabled.
- Skier: `skier-controller.v98.js`, with a 75 kg skier-equipment point-mass reference, mass-scaled pole / jump impulses, 3D ballistic take-off inheriting slope velocity and terrain-aware landing, grounded ski-snow friction, speed-limited edge force, calculated inside / outside ski loads, load-aware stance animation and first / third-person cameras. Third-person camera orbit is independent of physical skier / ski heading; switching from the drone starts the first-person view aligned with the skis. When an imported `Slopes_Stage1` asset is present, skier physics uses that group and selects the highest skiable point with downhill clearance, including when switching from drone. Skier-mode preparation is non-modal and keeps the current view interactive. Forest placement uses cached terrain vertices to avoid large synchronous raycast batches. Terrain contact queries use a 192×192 triangle lookup with a Raycaster fallback; live counters and timings are available through `window.__GRADE_OPTIMIZER_MODE_API.diagnostics().terrainPerformance`.
- Drone: `drone-controller.v76.js`.
- Three.js 0.160.0 is loaded through the import map. The site is static; there is no bundler or server runtime for the viewer. The optional public multiplayer relay lives in `server/` and uses one shared Cloudflare Durable Object. Imported client models support binary GLB and FBX files. FBX materials are consolidated by their source Maya shader name; the Stage 1 Maya export maps copied Slopes aliases and its technical OpenPBR fallback into two scene-wide material instances shared by all 22 mesh components. The Scene Editor Materials tab lists unique asset-wide materials, so editing Slopes or Angled changes every corresponding material group across the FBX.

For a new release, create new versioned app / controller files, update `index.html`, and keep the previous files for rollback.

## Slope analysis overlays

Maya exports only dense samples of central NURBS curve geometry in project-world metres to `slopeCurves` in the client `scene.json`; it does not calculate grades, difficulty, labels or colors. The browser derives 20 m section angles and classifies them with one shared scale: green through 8.5°, blue through 14°, red through 21.8°, and black above 21.8°. Angle labels use the local section category. The overall piste centerline uses the weighted mean grade converted to degrees and the existing rule that tolerates at most 20% of harder sections before promoting the route color. This logic is shared by raw and precomputed curve payloads. The browser-side calculation is separate from the Maya exporter. The three overlays have independent switches in the **Layers** panel and are hidden in skier and drone modes. The viewer uses Three.js line segments and CSS2D labels rather than mesh geometry. Maya reuses unchanged raw curve samples by geometry / transform fingerprint.

## Multiplayer

All visitors automatically join one public resort session when `multiplayer-config.v1.js` contains the deployed WebSocket URL. There are no rooms, invitations or accounts. Skier and drone physics remain local to each browser; player transforms and the skier's articulated pose are relayed at 30 Hz with stale WebSocket state frames dropped under backpressure. Each browser tab has a unique session identity, so reconnects replace the stale socket instead of appearing as a second skier. Each browser keeps its own camera and may switch modes independently. Shared flags are numbered 1–10 per participant and can be cleared locally with a server-authoritative update. Ruler placements retry after reconnect and are acknowledged by the relay. See [server/README.md](server/README.md) for one-time relay deployment.

## Modes and controls

The in-mode help cards explain the controls in Russian and are visible while skiing or flying.

- **Skier:** W / ↑ tuck, S / ↓ brake, A / D or arrows turn, Shift pole push, Space jump.
- **Drone:** W / S forward and backward, A / D strafe, Space up, Ctrl down, Shift boost up to 200 km/h.
- **Mouse:** click the scene to capture the mouse; move it to look around. Esc releases the cursor; click the scene to capture it again.
- **Switch skier ↔ drone:** V. The HUD also has a clickable switch button.
- **Overview:** Q returns to the general scene view.

WASD controls use physical key codes, so they also work with a Russian keyboard layout.

## Forest

The standalone Alpine Spruce Forest Lab is currently V21 (`webgpu-forest-lab-v21.html`). Its hierarchical spruce skeleton uses irregular phyllotactic whorls, hanging secondary branchlets and tertiary terminal shoots. V21 broadens and enriches the procedural needle-shoot texture, gives foliage cards dome-shaped vertex normals, and distributes apex sprays along the leader instead of forming a compact top cap. Tree placement count and spacing are unchanged. Static snow terrain remains a receiver of tree shadows but no longer casts its own shadow-map geometry; the near / shadow LOD ranges are tighter, and dynamic render resolution adjusts toward a 40 FPS frame budget. V20 and earlier remain available for rollback and comparison. The procedural tree structure is an original implementation informed by the MIT-licensed SeedThree, threejs-nanites and Inkwell WebGPU Trees projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

`assets/trees/snowy_conifer_atlas.webp` is an RGBA atlas with winter conifer cutouts. Each tree uses one camera-facing instanced plane; the atlas billboards use a texture-matched emissive fill linked to daylight, keeping trees readable before sunset while fading naturally at dusk and night. Crossed planes are avoided because they caused z-fighting.

## Quality checks

GitHub Actions runs `scripts/validate-project.mjs` on pushes and pull requests. It checks the active entrypoint, local imports, JavaScript syntax, HTML IDs and DOM references, Scene Look tab panels / keyboard behavior / gear icon, 75 kg skier force / impulse calculations and load transfer, terrain-aware jump landing, skier equipment and articulated animation, camera-optics GLSL declarations and render fallback, the tree atlas, forest safeguards, slope GLTF buffers and profile curves, the scene manifest, Maya exporter and project-save wiring.

Run locally with Node.js 22 or later:

```bash
node scripts/validate-project.mjs
```

## Maya terrain export

Use `maya/grade_optimizer_exporter.py` from Maya's Python Script Editor, or open it from the Grade Optimizer Maya plug-in.

1. In GitHub Desktop, pull the latest repository before opening the exporter. The Maya tree reads the local clone.
2. The replacement tree contains both client-scene FBXs and a separate **Основной рельеф** entry for the canonical global asset.
3. To replace the main terrain, select only the `terrainShape` mesh / its dedicated group inside the CAD-synchronized Maya working scene. Do not select the whole `MAYA_WORKING_SCENE` if it also contains Stage 1 or other geometry. In the Maya tree choose **Основной рельеф** (`real-terrain`) and click **ЗАМЕНИТЬ ВЫБРАННЫЙ ОБЪЕКТ**.
4. To replace Stage 1, select the `Slopes_Stage1` branch (or an object inside it) in Maya. In the Maya tree choose `Slopes_Stage1` and use the replacement button. The exporter resolves the `Slopes_Stage1` DAG branch from the selected geometry and excludes sibling `Stage2_40M` / `Slopes_Stage2` branches, even if the initial Maya selection is broader. Every mesh inside the Stage 1 branch remains a separate FBX object; do not combine them.
5. Review the changed files in GitHub Desktop, then commit and push. Replacing the main terrain changes `assets/real-terrain.fbx` and `assets/real-terrain.json`; replacing Stage 1 changes the FBX and `clients/alpine-resort/scene.json`.

The canonical base Terrain currently uses exporter 0.8.7 metadata with `cadBridge.inverseApplied=false`: its FBX already contains the CAD working-world coordinates, so the browser leaves its vertices unchanged and converts Maya centimetres to metres. Stage 1 was re-exported with exporter 0.8.8 and `cadBridge.inverseApplied=true`: its FBX has the CAD Bridge wrapper removed before the world-space vertex bake. The browser restores that asset to the shared working-world frame using the saved `originalOffset` and `originalScale` before applying the same centimetre-to-metre conversion. This keeps Stage 1 aligned with the existing canonical Terrain without re-exporting or modifying Terrain. The correction applies only to source FBX files; GLB browser backups are already in the restored frame and are not transformed twice. **The original Maya objects are never moved, rescaled, frozen or deleted.** Hierarchy and individual mesh shapes remain separate, and material assignments are retained.

The exporter refuses a mixed base-terrain selection containing Stage / slope or unrelated mesh components. Select a dedicated terrain branch for the base terrain and a dedicated Stage 1 branch for the client asset. It also verifies the temporary FBX size before replacing either published file.

The base-terrain export is written to the canonical pair:

- `assets/real-terrain.fbx`
- `assets/real-terrain.json`

The JSON sidecar records the source scene, Maya version, units, bounds, components, materials and the CAD Bridge working-world metadata. The viewer uses `inverseApplied` to determine whether the exported FBX vertices need to be restored to the shared working-world frame. Keep the FBX below 90 MiB for the current regular-Git workflow.

**Runtime:** for the primary A1 slot, the app prefers `assets/real-terrain.fbx` + `assets/real-terrain.json`, resolves the terrain mesh by its manifest name, converts Maya source units to metres and applies snow materials. If either canonical file is missing or invalid, it falls back to the original `assets/A1.gltf`. The A1 optimizer profiles remain loaded from `A1.curves.json`.

## Scene Editor: browser autosave and direct local repository sync

You are the only Scene Editor administrator. Viewers only need the generated viewer link; no client accounts or editing workflow are required.

- The primary Project ID is `alpine-resort` and opens automatically. The Maya Exporter uses the same default.
- Scene Editor changes are automatically backed up in this browser's IndexedDB. This includes built-in scene settings, transforms, visibility, Role / Tags, Collision / Forest blocker, PBR values, custom textures, imported model binaries, and per-node settings.
- In Chrome or Edge, select the local Git repository root once with **CONNECT LOCAL PROJECT FOLDER**. The folder handle is stored in IndexedDB. After write access is granted, project autosave writes changed model files and `clients/<project-id>/scene.json` directly into that folder.
- The chosen folder must be the local `Grade_Optimizer` repository root (the folder containing `index.html`, `README.md`, and `maya/`). GitHub Desktop then detects the changed files; commit and push as usual.
- On subsequent browser launches Chrome may ask for renewed permission to the stored folder. Click **CONNECT LOCAL PROJECT FOLDER** to re-authorize the saved handle; you normally do not need to browse for the folder again.
- Browser IndexedDB remains a fallback backup. It is local to that browser and can be lost if site data is cleared; it is not cross-device sync.
- The runtime needs `scene.json` plus separate binary GLB model files under `clients/<project-id>/models/`. The app writes them automatically; you do not manage them manually.
- Keep individual model files below 90 MiB for the current regular-Git workflow. Larger assets require Git LFS or another storage strategy.

## WebGPU test copy (isolated)

`webgpu-test.html` is a separate copy of the full current viewer UI, based on `app.v295.js`, using Three.js r187 `WebGPURenderer`. It requires an actual WebGPU backend and reports an error instead of silently accepting the renderer's WebGL fallback. It reuses production terrain, slope, skier, drone, multiplayer, optimizer and editor modules; WebGPU-specific copies replace the renderer, weather materials, camera pipeline and lift-cable geometry. The original `index.html` and WebGL production entrypoint remain unchanged. The WebGPU preview uses native cloud/fog atlas sprites instead of the legacy GLSL volumetric passes; snow/star effects use native point materials. Camera optics run through TSL `RenderPipeline` with bloom and velocity-based motion blur.

## Alpine Lab (isolated)

An experimental snow-rendering lab is available at [webgpu-snow-lab.html](https://kortul.github.io/Grade_Optimizer/webgpu-snow-lab.html) on the published site. It uses a separately pinned Three.js r187 WebGPU build and TSL-driven vertex animation for a configurable 10k–100k particle field. `WebGPURenderer` selects its WebGPU backend when available and otherwise uses its WebGL 2 fallback.

The single [Alpine Lab](https://kortul.github.io/Grade_Optimizer/alpine-lab.html) combines the canonical `assets/real-terrain.fbx` + `assets/real-terrain.json` terrain, a terrain-wide procedural spruce forest, and the existing production `WeatherSystem v9`. It intentionally uses the same stable Three.js 0.160.0 / WebGL stack as the main viewer instead of the experimental WebGPU / TSL path. The sky, cloud volumes, solar day cycle, wind, moon / stars and optional ground fog are driven by the same weather implementation already used by the main app. Tree placement samples a cached triangle-height lookup over the entire base terrain, filters steep slopes and the upper tree line, and draws the forest with `InstancedMesh`. It does not load `Slopes_Stage1`, inspect piste boundaries, or apply any CAD Bridge / slope transform. If the base FBX cannot be loaded, the page builds a procedural fallback terrain from the sidecar bounds. The previous `webgpu-forest-lab.html` and `webgpu-atmosphere-lab.html` links redirect to this unified page.




### WebGPU Alpine Spruce Forest Lab V17

[Open the V17 standalone forest lab](https://kortul.github.io/Grade_Optimizer/webgpu-forest-lab-v17.html) — denser whorls, more irregular two-sided hanging branchlets, tertiary sprays and three crossed foliage-card planes in the near LOD. The canonical [Forest Lab page](https://kortul.github.io/Grade_Optimizer/webgpu-forest-lab.html) now loads V17; V13–V16 remain available for rollback and comparison.

### Ponlai rendering reference

[Ponlai](https://github.com/HuberyLL/ponlai) remains a visual architecture reference only. The unified Alpine Lab deliberately prioritizes the proven project weather renderer and a straightforward terrain-wide forest before any deeper WebGPU renderer work. No Ponlai game, island or non-MIT creative content is copied into this repository.

The Alpine Lab is a separate look-development page and is not imported by `index.html`; it shares the stable Three.js / WeatherSystem implementation but has its own camera, terrain materials, forest instances and controls. The main resort viewer and its saved scene remain unchanged.


## Sky and atmosphere v7

- Directional horizon scatter follows the sun azimuth and warms naturally around sunrise / sunset.
- The volumetric cloud field combines broad cloud masses, mid-scale structure, fine erosion and thin upper cirrus, with six vertical integration samples instead of eight.
- Night stars have subtle warm / cool color variation and twinkle in one point draw call.
- Snowfall motion is computed from static instance attributes in the vertex shader, removing the per-flake CPU matrix-update loop. Hidden volumetric clouds no longer receive per-frame camera / time uniform updates; scene matrices are left to the renderer's normal update pass.
- The previous `app.v154.js` and `weather-system.v6.js` remain in the repository for rollback.


## Public multiplayer ruler and flags

Overview double-click places a shared flag on the same visible geometry used by camera focus; the camera focus keeps its current distance. Each participant may keep three flags, with the new flag broadcast before older flags are removed. The Overview ruler broadcasts its selected point and completed measurement line / distance / angle to everyone in the shared session. Active measurements are included for new joiners and are cleared when the owner turns the ruler off or disconnects. These are relayed by the existing Cloudflare Worker; no separate service is required.
