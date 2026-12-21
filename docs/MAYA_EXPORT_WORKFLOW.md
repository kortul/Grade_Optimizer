# Maya → Grade Optimizer → GitHub Desktop

## Навигация Maya Exporter

Экспортёр сгруппирован по шести вкладкам. При открытии активна **Здания**; содержимое остальных вкладок скрыто до выбора.

| Вкладка | Назначение |
|---|---|
| **Здания** | Одна общая Maya-коллекция `BUILDINGS_GRP`; каждый child `BUILDING_*` — отдельный stable-ID asset (Ski Center, SPA и следующие здания). Здесь же свёрнутый список опубликованных моделей |
| **Склоны** | Центральные линии трасс и пары границ Left / Right для оптимизатора |
| **CAD / Генплан** | Контуры парковок и кадастровые границы |
| **Модели** | Экспорт произвольных FBX / GLB-объектов сцены, не относящихся к отдельному workflow зданий |
| **Лес** | Маркеры размещения деревьев из Toro / QGIS |
| **Подъёмники** | Lift Station Builder diagnostics, FBX-шаблоны и данные маршрутов |

Настройки локального Git-репозитория и кнопка проверки Git общие и остаются над вкладками. Внизу окна всегда показано напоминание о Commit → Push.

The exporter detects the only `clients/<slug>/scene.json` in the local repository automatically. No Project ID is requested. If the repository contains more than one client scene, export stops rather than choosing a destination silently.

Only the selected Maya hierarchy and its child meshes are exported. The exporter snapshots the DAG roots, normalizes component selections to their owning transforms, and reselects those roots immediately before FBXExport so temporary material nodes cannot replace the intended export selection. The selected root becomes a separate scene asset:

- `clients/<slug>/models/<asset-id>.fbx`
- `clients/<slug>/scene.json` (the asset is added to or updated in the `assets` array)

## Общая система Buildings · Maya Outliner → Grade Optimizer → Unreal

Все здания курорта должны жить в одной семантической группе Maya:

\`\`\`text
MAYA_WORKING_SCENE_001
└── BUILDINGS_GRP
    ├── BUILDING_SKICENTER
    │   └── SkiCenter
    ├── BUILDING_SPA
    │   └── SPA_AR03
    └── BUILDING_...
        └── ...
\`\`\`

\`BUILDINGS_GRP\` — только контейнер и точка организации. Он **не экспортируется одним общим FBX**. Каждый дочерний \`BUILDING_*\` — самостоятельный asset с собственным постоянным ID и отдельным FBX. Благодаря этому здания можно независимо обновлять, размещать и в перспективе импортировать как отдельные Actors/Assets в Unreal. Геометрия остаётся в исходной Maya-иерархии; Exporter записывает служебные атрибуты на root здания.

### Первый запуск для каждого здания

1. Сделай Pull в GitHub Desktop и перезапусти Maya Exporter.
2. Убедись, что здание расположено внутри того же \`MAYA_WORKING_SCENE...\` с CAD Bridge, где находится остальная сцена. Не применяй Bridge inverse вручную.
3. Выдели в Outliner **полную корневую группу одного здания**, а не отдельный mesh и не весь курорт.
4. На вкладке **Здания** нажми **ДОБАВИТЬ ВЫДЕЛЕННУЮ МОДЕЛЬ В BUILDINGS**. Exporter создаст \`BUILDINGS_GRP\` при первом добавлении, затем поместит внутрь новый \`BUILDING_<ID>\` и сохранит исходный world transform. Старые технические имена с префиксом GO_ автоматически нормализуются при регистрации.
5. В диалоге задай постоянный ID: для ски-центра используй \`skicenter\`, для термо-спа — \`spa\`. Эти ID останутся неизменными при переименовании Maya-узлов.
6. Выдели созданный \`BUILDING_*\` и нажми **ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВЫБРАННОЕ ЗДАНИЕ**.

### Уже существующие объекты

- **Ski Center:** выдели полный root ски-центра и зарегистрируй его с ID \`skicenter\`. Если этот ID уже есть в \`scene.json\`, первый экспорт заменит геометрию существующего asset, сохранив его placement, transform, visibility и flags.
- **SPA:** если в сцене уже есть зарегистрированный SPA-root с атрибутом `goAssetId=spa`, выдели его и нажми **ДОБАВИТЬ В BUILDINGS**. Exporter перенесёт существующий root внутрь общей коллекции, приведёт служебные имена к новому шаблону и сохранит world transform. Новый SPA-root создавать не нужно. Если старого root нет, импортируй [Spa/Spa-AR03.fbx](../Spa/Spa-AR03.fbx), размести его, выдели импортированную группу и зарегистрируй с ID `spa`.

### Повторные обновления

Правь геометрию внутри нужного \`BUILDING_*\`, выдели его root и нажми **ЭКСПОРТИРОВАТЬ / ОБНОВИТЬ ВЫБРАННОЕ ЗДАНИЕ**. Меняется только FBX выбранного здания. ID, категория \`building\`, фаза \`always\`, размещение и настройки опубликованного asset сохраняются. Несколько зданий не объединяются в один FBX.

На каждом building root хранятся стабильные атрибуты \`goAssetId\`, \`goAssetCategory\`, \`goAssetDisplayName\`, \`goAssetPhase\`, \`goCollision\` и \`goForestBlocker\`. У коллекции хранится \`goCollectionType=buildings\` и режим индивидуального экспорта. Эта структура независима от конкретного движка; текущий адаптер пишет отдельные assets в \`scene.json\` Grade Optimizer, а позднее такую же иерархию можно использовать для Unreal pipeline.

CAD Bridge inverse применяется только к временным экспортным копиям. Оригинальные Maya-объекты и их размещение не перемещаются. Если экспорт остановился из-за CAD Bridge, проверь, что все mesh одного здания находятся в одной \`MAYA_WORKING_SCENE...\` и у неё присутствуют \`bridgeOriginalOffsetX/Y/Z\` и \`bridgeOriginalScale\`.

## Экспорт CAD-контуров парковок в Overview

В Maya Exporter раскрой **CAD PARKING · ПАРКОВКИ**. Выдели все NURBS-кривые, которыми CAD обозначает парковочные площадки, или общую группу, содержащую эти кривые, и нажми **ЭКСПОРТИРОВАТЬ КОНТУРЫ ПАРКОВОК**. Открытые и замкнутые NURBS-кривые поддерживаются. Выбранный набор полностью заменяет предыдущий — перед экспортом выделяй весь актуальный набор парковок, а не только одну изменённую кривую.

Maya записывает `clients/<slug>/data/parking-curves.json`, а `scene.json` хранит ссылку `dataFiles.parkingCurves`. Точки берутся в `MSpace.kWorld` после всех Maya / CAD Bridge parent transforms, конвертируются в метры и остаются в `maya-working-world`, как и основной рельеф. В браузере контуры собираются в один `LineSegments` draw call и отображаются отдельным слоем **Парковки** в Overview. Видимость запоминается в браузере; слой скрывается в Skier, Drone и Slope Optimization и не участвует в физике или геометрии оптимизатора. Sidecar хранит повторяющиеся `sourcePath` и `workingGroup` в общих таблицах `metadataEncoding` (`path-table-v1`), а в каждой кривой — числовые ссылки и короткое имя shape. Исходные DAG-пути восстанавливаются без потерь; координаты, их порядок, `sourceUuid` и `sourceDigest` не меняются. Это только уплотнение JSON, а не упрощение или сглаживание геометрии.

## Удаление ошибочно добавленной модели

В блоке **03 · МОДЕЛИ СЦЕНЫ** выбери запись модели в дереве и нажми **УДАЛИТЬ ВЫБРАННУЮ МОДЕЛЬ**. После отдельного подтверждения Exporter удаляет файл FBX / GLB из `clients/<slug>/models/` и запись с тем же ID из `scene.json`. Операция проверяет ID и путь повторно, использует временную пару файлов и откатывает оба изменения при ошибке. Основной рельеф, Stage 1, активный terrain, и шаблоны / модели подъёмников защищены. Изменения остаются локальными до Commit → Push в GitHub Desktop.

The replacement list accepts published FBX and GLB files. GLB is converted to a same-stem FBX on replacement because Maya's exporter writes FBX; the manifest switches to the new FBX only after a successful export.

Re-exporting a model with the same root name updates that model's FBX only. The base surface pair `assets/real-terrain.fbx` / `assets/real-terrain.json` is never touched by this exporter. Replacing the base terrain must be an explicit, separate action.

Maya linear units are converted to metres through the imported asset's root transform in `scene.json`. For example, a centimetre-based FBX is registered with a scale of `[0.01, 0.01, 0.01]`.

For `Slopes_Stage1`, the manifest may currently point to `models/slopes_stage1.glb`. The Maya replacement tree includes both FBX and GLB assets. When replacing a GLB, Maya writes a same-stem FBX (for example `models/slopes_stage1.fbx`) and changes only the asset's `file` in `scene.json` after the export succeeds. The original GLB is left on disk as a rollback copy; it is not deleted. The asset keeps its ID, category `slope`, phase `stage_1`, `activeTerrain: false`, placement, visibility and Web Editor flags. This leaves the original surface visible and lets the skier controller select this piste as its dedicated physics surface.

## Replacing exported slope centerlines in batches

The **ЭКСПОРТ ЦЕНТРАЛЬНЫХ ЛИНИЙ СКЛОНОВ** panel keeps the single-record replacement action and also provides **ЗАМЕНИТЬ ВСЕ ВЫДЕЛЕННЫЕ КРИВЫЕ ПО ИМЕНИ**. Select the generated NURBS curve transforms in Maya, or select their parent `Projected_Slope_Curves_GRP`, then run the batch action. The exporter matches each selected curve's unique short name against the existing `slopeCurves.curves` entries in `clients/<slug>/data/slope-curves.json`, referenced by `dataFiles` in `scene.json`.

The operation preserves each matched record's stable ID while updating its Maya path, UUID, geometry digest and sampled world-space points. For generated curves under `Projected_Slope_Curves_GRP`, the Outliner queue parent is authoritative: the exporter reads the `Queue_1` / `Queue_2` hierarchy and the generated curve's `pcmQueue` / `pcmGroup` attributes. It writes the queue to `queue` and the category name (for example `Mound 1 Center`) to `outlinerGroup` in `slopeCurves.curves[]`. The exporter tree displays Queue → Outliner group → curve.

The regular **ЭКСПОРТИРОВАТЬ КРИВЫЕ СКЛОНОВ** action also reads this hierarchy for new and changed curves. If the projected-output hierarchy is flat, the transform's stored Maya queue/group attributes are used; an existing manifest queue remains the fallback for ordinary curves with no projection metadata. All curves are prepared before the manifest is written once atomically. A missing name, duplicate selected name, ambiguous manifest name, or sampling error aborts batch replacement without a partial manifest update. It does not create new slope records; it replaces existing entries only.


The Maya Exporter UI is organized into six tabs: Buildings, Slopes, CAD / General Plan, Models, Forest, and Ski Lifts. The former object-metadata panel has been removed; existing scene metadata is still preserved by the scene manifest and can be managed in the Web Editor.

The FBX contains hierarchy, transforms, geometry and supported material assignments. Semantic metadata is written to the client scene manifest rather than relying on arbitrary custom Maya attributes to survive FBX export.

Open GitHub Desktop, review the changed FBX and `scene.json`, then Commit and Push. This local exporter workflow does not need a browser GitHub token.


## Очередь 2 · первый экспорт только геометрии

Для первого прохода второй очереди не нужны центральные линии, границы оптимизации, sidecar-файлы или данные подъёмников.

1. Выдели в Maya общий root **только геометрии склонов Queue 2**. Не включай Original Terrain, Queue 1, здание ски-центра или лифтовые шаблоки.
2. В Maya Exporter → **03 · МОДЕЛИ СЦЕНЫ** выбери **Очередь 2** в поле «Очередь новой модели» и нажми **ДОБАВИТЬ НОВУЮ МОДЕЛЬ**. В `scene.json` новая запись должна получить `category: "slope"`, `phase: "stage_2"`, `visible: true`, `activeTerrain: false` и отдельный `models/<asset-id>.fbx`.
3. Если оставить «Авто по имени Maya», root должен содержать `Stage2`, `Queue2` или `Q2` отдельным токеном (например `Slopes_Stage2`). Неоднозначное имя с двумя номерами стадий Exporter отклонит.
4. Проверь GitHub Desktop: новый FBX и `scene.json` должны быть изменены вместе. Commit → Push.
5. После публикации открой клиентскую сцену и нажми кнопку **2**. Сайт автоматически разблокирует Queue 2 по наличию asset с `phase: "stage_2"`.

Queue 2 — накопительный вид: показывает геометрию Queue 1 и поверх неё геометрию Queue 2, а также общие модели `phase: "always"` (например, Ski Center). Так насыпь Queue 1 остаётся под перекрывающим её склоном Queue 2, а будущая центральная линия Queue 2 может идти по полному спуску через обе очереди. Подъёмники Queue 1 в этом виде скрыты. Пока это режим просмотра: Skier и Slope Optimization включатся после экспорта центральных линий / физики и границ. Для первого экспорта не требуются sidecar `slopeCurves`, `slopeAnalysis` или `skiLifts`.

## Ski Lifts · Lift Station Builder → Grade Optimizer

The dedicated **05 · SKI LIFTS** section is available in Maya Exporter **0.12.3**. It consumes a JSON report saved by Lift Station Builder **1.5.49+***; it does not attempt to inspect or reconstruct the generated duplicate hierarchy directly.

1. In Maya, finish the station pairs, final cable curves and chair generation. Open **GO DIAGNOSTICS** and save a report. Export is blocked unless the report is **READY**, includes all complete pairs, three template roots and authoritative `lsbChairInstanceCount` values.
2. In Maya Exporter, select the same JSON file. The status line previews route, chair and support counts before export.
3. Click **ЭКСПОРТИРОВАТЬ ПОДЪЁМНИКИ В GRADE OPTIMIZER**. The exporter writes three reusable FBX templates to `clients/<slug>/models/`: `lift_station.fbx`, `lift_support.fbx`, and `lift_chair.fbx`.
4. The sidecar `clients/<slug>/data/ski-lifts.json` stores station matrices and per-station House flags, support placements, closed cable samples, exact branch ranges, the saved Maya chair distribution and diagnostic counts. The root `scene.json` stores only the `dataFiles.skiLifts` reference. The three model entries are marked `templateOnly`; the web editor does not show them as ordinary editable scene assets.
5. The three FBX files, generated sidecar JSON files and root `scene.json` index are replaced as one recoverable file transaction. Existing non-lift assets and other manifest records are preserved. Review the changed files in GitHub Desktop, then Commit and Push.

The browser loads the reusable templates once. Chairs and supports are rendered through Three.js `InstancedMesh`; station terminals keep their hierarchy so the lower and upper `House` child can be mirrored independently. The cable is built from the final sampled route.

The browser's **SKI LIFTS** panel has a global chair speed control, **По интервалу / По количеству**, spacing (metres), count **per branch**, end offset, initial phase, master visibility and per-route visibility. Lift data and settings are saved in `clients/<slug>/data/ski-lifts.json`; `scene.json` contains the `dataFiles.skiLifts` reference. Speed defaults to 18 km/h because Maya's diagnostic report does not define a runtime speed.

**First-export validation is still required:** inspect one route in the browser before considering the FBX matrix / pivot round-trip accepted. Check station size and position, House side, support alignment, cable continuity and chair orientation / motion. No polygon reduction is applied in this first pass.

## Проверка Maya FBX перед рабочей сценой

После загрузки plug-in выбери **Grade Optimizer → Create FBX Test Scene…**. Это создаст контрольную сцену только после подтверждения замены текущей сцены. Для экспорта теста используй отдельную копию репозитория с единственным `clients/maya-fbx-test/scene.json`: обычный Exporter автоматически находит единственную клиентскую сцену и не принимает Project ID. Затем проверь вложенную иерархию, повторяющиеся имена, общие материалы, два material slots на Station_Building, скрытый узел и nodeMetadata. Этот fixture проверяет обычный Lambert FBX workflow; он не доказывает поддержку сложных Arnold/custom shader networks.

## Запуск без установки Maya plug-in

Пользователь может запускать exporter прямо из Maya Script Editor / Shelf через импорт `grade_optimizer_exporter`; для этого достаточно добавить локальную папку `C:\zGit\GradeOptimizer\Grade_Optimizer\maya` в `sys.path`. Plug-in Manager, `MAYA_MODULE_PATH` и запуск установщика не требуются. Полный Python snippet и Shelf instructions находятся в `maya/README.md`.


## Общие настройки Scene Editor — хранение в проекте

Открой нужную клиентскую сцену по Project ID и подключи GitHub Publisher. Кнопка **SAVE ALL PROJECT CHANGES TO GITHUB** создаёт commit непосредственно в `kortul/Grade_Optimizer`; промежуточный JSON вручную скачивать или копировать не нужно.

В `clients/<slug>/scene.json` хранятся:
- клиентские модели и их категории, фазы, root transforms, видимость, collision / forest flags;
- nested node visibility и Role / Tags / Collision / Forest blocker каждого узла;
- настройки встроенной сцены приложения в `editorSettings.assets`: трансформации, видимость, node metadata, PBR-параметры и пользовательские карты текстур;
- параметры материалов и загруженные пользователем текстуры.

После commit данные становятся частью проекта в GitHub и загружаются при открытии той же клиентской ссылки в другом браузере / на другом устройстве. Кнопка сохранения требует активного GitHub Publisher token с Contents: Read and write; token хранится только в памяти текущей вкладки. Без нажатия Save/Publish изменения текущего сеанса остаются черновиком браузера.
