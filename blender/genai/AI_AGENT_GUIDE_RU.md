# Astra / AI agent guide — пространственная работа с курортом

## Главное назначение

Blender здесь — **машиночитаемая 3D-модель для Astra**, а не программа, в которую пользователь должен заходить вручную.

Не проси пользователя открывать Blender, выбирать камеры, запускать скрипты или нажимать F12. Выполняй пространственные действия сам через Blender Python в background/headless режиме, когда твоя рабочая среда предоставляет Blender runtime.

Astra использует сцену, чтобы:
- понимать точные реальные размеры и пропорции объектов;
- измерять расстояния и свободные площадки;
- проверять отметки высот и уклоны рельефа;
- размещать запрошенные концептуальные объекты в масштабе;
- выбрать перспективу и получить spatial reference для GenAI.

## Где брать сцену

Актуальная производная Blender-сцена и её inventory хранятся прямо в репозитории:

- `blender/genai/scene/GradeOptimizer_AI_Scene.blend`
- `blender/genai/scene/scene_inventory.json`

GitHub Actions автоматически пересобирает их из Maya FBX после изменений исходной геометрии / manifest и коммитит обновлённые файлы в main. Перед импортом Node.js использует production Three.js r187 FBXLoader и GLTFExporter, а Blender импортирует временные GLB в уже корректной мировой системе координат. Запуск Actions также прикладывает .blend и inventory к workflow artifact.

Перед пространственной задачей:
1. Прочитай `scene_inventory.json`.
2. Убедись, что в assets присутствуют `real_terrain`, `slopes_stage1`, `stage_2` и другие требуемые объекты.
3. Поле `source_git_sha` показывает точную ревизию исходников, из которой построена сцена. Если последний commit HEAD имеет сообщение `chore: refresh Blender GenAI spatial scene`, сравни source_git_sha с его parent SHA; иначе сравни с HEAD.
4. Если inventory / .blend отсутствует или построен из более старых Maya FBX / manifest, сначала пересобери сцену в своей рабочей среде по инструкции ниже. Не используй старую сцену как актуальную.

## Источник геометрии — Maya

**Maya остаётся единственным источником истины.** Blender — производная копия, не master-файл.

Исходники истины:
- `assets/real-terrain.fbx` + `assets/real-terrain.json`;
- `clients/alpine-resort/models/slopes_stage1.fbx`;
- `clients/alpine-resort/models/stage_2.fbx`;
- другие не-шаблонные FBX из `clients/alpine-resort/scene.json`, например Ski Center;
- точные world-space кабельные полилинии из `clients/alpine-resort/data/ski-lifts.json`.

Точный порядок подготовки геометрии:
1. `scripts/build-genai-source-glbs.mjs` читает актуальные Maya FBX через тот же Three.js r187 `FBXLoader`, который использует браузерный Grade Optimizer.
2. К вершинам применяется тот же CAD Bridge restore: `(vertex - originalOffset) * originalScale`, если `inverseApplied=true`.
3. Для основного рельефа применяется `linearUnit -> metres`; для client assets — transform root из `scene.json`.
4. Three.js `GLTFExporter` записывает временные world-space GLB. Blender импортирует их без повторного CAD Bridge / unit conversion и сохраняет Z-up метры.

Эти GLB — только временный hand-off в CI, не новый источник истины и не пользовательские файлы. Не изменяй исходные Maya FBX / collections. Не применяй к уже импортированным Blender-объектам повторно коэффициент 0.01 или CAD Bridge transform.

## Координаты и единицы

- Blender: правосторонняя система, Z-up, единицы — метры.
- Grade Optimizer: правосторонняя система, Y-up.
- Преобразование исходных точек: `[x, y, z] -> [x, -z, y]`.
- Все координаты `*_m` в inventory — world-space метры уже в Blender Z-up.

Важно: если пользователь задаёт координаты из Grade Optimizer в виде X/Z, их Blender XY — это `(X, -Z)`. Предпочитай интерфейс `--sample-go-xz`: он сам выполняет это преобразование.

## Проверка размеров и габаритов

Inventory JSON содержит:
- asset IDs, категории, Queue / phase, имя исходного Maya-файла;
- world-space bounds: `min_m`, `max_m`, `size_m`, `center_m`;
- число mesh objects, вершин, faces / triangles;
- камеры с позициями, направлением, вертикальным FOV и focal length;
- коллекции и текущую видимость.

Всегда используй эти реальные dimensions и bounds вместо оценки масштаба по скриншоту / изображению.

Если агенту нужно пересобрать сцену из актуального Git checkout, в его рабочей среде с Node.js 22+ и Blender:

```bash
npm install --no-save --package-lock=false --no-audit --no-fund three@0.187.0
node scripts/build-genai-source-glbs.mjs --repo-root . --output-dir blender/genai/scene/source_models
blender --background --python blender/genai/build_genai_scene.py -- --stage both
```

Если нужно только обновить inventory из существующей Blender-сцены:

```bash
blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --inventory
```

## Измерение рельефа

Высоту поверхности и normal можно получить raycast-запросом прямо в координатах Grade Optimizer. Например, для X=420 м, Z=-980 м:

```bash
blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --sample-go-xz 420 -980
```

Чтобы проверить только Stage 2:

```bash
blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --sample-go-xz 420 -980 --object-contains stage_2
```

Либо ограничь raycast точной Blender-коллекцией:

```bash
blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --sample-go-xz 420 -980 --collection 11_STAGE_2_MAYA_GEOMETRY
```

Результат включает hit position, реальную высотную отметку, нормаль поверхности, ID объекта и phase. По умолчанию поиск ограничен terrain / slope assets, чтобы случайно не измерить крышу здания или лифтовую станцию.

Для размещения здания на сложном рельефе измерь несколько точек по углам footprint и вдоль периметра. Не делай вывод о пригодности площадки по одной высотной точке.

## Как создавать концептуальные объекты

В сцене есть отдельная пустая коллекция `99_AI_CONCEPT_WORKSPACE`.

Правила:
1. Все новые объекты создавай только в `99_AI_CONCEPT_WORKSPACE`, с префиксом имени `AI_`.
2. У каждого объекта сохраняй custom properties: `ai_request`, `ai_dimensions_m`, `ai_anchor_go_xz_m`, `ai_source_prompt`.
3. Размеры задавай в метрах и проверяй итоговые world-space dimensions через evaluated depsgraph.
4. Сначала проверь габариты footprint, затем измерь высоту / нормаль земли минимум в четырёх углах.
5. Если место занято или склон слишком крут, сообщи об ограничении вместо перемещения горы, склона или существующего здания.
6. Не перемещай / не редактируй исходные terrain, Stage 1, Stage 2, CAD parking / cadastral lines, slope curves и lift geometry.
7. Временная концепция не должна экспортироваться обратно в Maya автоматически. Maya остаётся master scene.

## Подъёмники и ограничения исходной сцены

Четыре маршрута представлены экспортированными точными guide-полилиниями тросов. FBX станции, опоры и кресла в manifest зарегистрированы как reusable templates, а не размещённые экземпляры. Не придумывай точные позиции этих элементов и не выдавай шаблоны за реальную расстановку.

## Получение perspective reference для GenAI

Когда пользователь просит представить, как будет выглядеть конкретное сооружение / объект:
1. Сначала проверь реальные размеры и место в Blender.
2. Создай временный AI_CONCEPT объект с согласованным масштабом либо измерь объект относительно существующего окружения.
3. Используй указанный ракурс Grade Optimizer / сохранённую камеру или создай отдельную камеру из заданной перспективы.
4. Получи clay, depth или mask reference только если это улучшает генерацию.
5. Попроси GenAI визуально разработать материалы / освещение / архитектурный вид, сохранив точную пространственную композицию и размеры.

Clay reference — это пространственная опора, не финальный production render. Реальные PBR-материалы, текстуры, снег, лес, облака и look development не восстанавливаются.

## Если Blender runtime недоступен

Используй `scene_inventory.json` для подтверждённых габаритов, координат, bounds и камер. Но не утверждай, что выполнил raycast, пространственную посадку или построил .blend изменения, если Blender runtime не запускался. Не проси пользователя вручную открывать Blender вместо этого.
