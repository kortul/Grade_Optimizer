# Grade Optimizer — AI Start Here

**Проверено:** 22 декабря 2026  
**Репозиторий:** https://github.com/kortul/Grade_Optimizer  
**Production:** https://kortul.github.io/Grade_Optimizer/

Этот файл — короткая карта входа для GPT/Codex и других AI-агентов. Он специально не дублирует всю историю checkpoint-файлов. Перед каждой задачей повторно проверь текущие версии по index.html: номера ниже — состояние, зафиксированное при последней проверке, а не вечная константа.

## 1. Какой код реально работает

В index.html есть module bootstrap с id gradeOptimizerAppModuleBootstrap. На момент проверки:

- data-module-url="./app.webgpu.v65.js?v=1";
- внутри bootstrap динамически импортируется ./app.webgpu.v65.js?v=1;
- import map загружает Three.js **0.187.0 WebGPU** и TSL;
- production не использует WebGL fallback.

**Не путать:**

- app.webgpu.v65.js — активное production-приложение на момент этой проверки.
- app.v295.js — архивная WebGL parity/reference-версия. Некоторые проверки используют её как сравнительный источник общих возможностей; это не значит, что она запускается на сайте.
- webgpu-test.html / app.webgpu.v6.js — отдельная тестовая копия со своими историческими версиями.
- В scripts/test-webgpu-preview.mjs часть тестовых фикстур и ссылок относится к старой preview-копии, но production HTML и active app этот тест читает отдельно, динамически. При анализе всегда смотри, какой именно файл проверяется.

**Правило:** если версия в этом документе расходится с index.html, верен index.html. Найди активный модуль, затем открой его импорты и следуй по ним.

## 2. Активные runtime-модули на дату проверки

Текущий app.webgpu.v65.js непосредственно импортирует:

| Зона | Активный модуль |
|---|---|
| Основное приложение | app.webgpu.v65.js |
| Маршруты и владение кривыми очередей | skier-route-queue.v3.js |
| Лыжник | skier-controller.v123.js |
| Дрон | drone-controller.v79.js |
| Погода / облака / снег | weather-system.webgpu.v8.js |
| Подъёмники | ski-lifts.webgpu.v10.js |
| Камера и оптика | camera-optics.webgpu.v7.js |
| Угловые подписи склонов | slope-angle-mesh-labels.v1.js |
| LOD линий анализа склонов | slope-line-lod.v1.js |
| Индекс подписей | slope-label-index.v1.js |
| Сложность склонов | slope-difficulty.v1.js |
| Анализ поверхности / ограждения | safety-fences.v1.js, safety-fences.v9.js |
| Расчёт высот на GPU | terrain-height-compute.webgpu.v1.js |
| Приоритет материалов Stage 1 | stage-one-materials.v1.js, stage-one-surface-priority.v2.js |
| Оптимизация грунта | optimizer-existing-fill-mask.v1.js, optimizer-soil-balance.v1.js, optimizer-earthwork-volumes.v2.js, optimizer-zone-geometry.v1.js, optimizer-boundary-resampling.v1.js |
| Multiplayer | multiplayer.v22.js |
| Аннотации проекта | project-annotations.v2.js |

Смотри точные query-string версии импортов в самом app.webgpu.v65.js: cache token (?v=...) тоже часть фактической ссылки.

## 3. Архитектура

Это статическое браузерное приложение:

- index.html — production HTML, import map, bootstrap, интерфейс и стили.
- app.webgpu.vNN.js — versioned runtime приложения. Он связывает сцену, UI, загрузку данных, режимы, оптимизатор и специализированные модули.
- *.*.vN.js — специализированные системы, контроллеры, геометрические функции и рендеринг.
- clients/alpine-resort/ — данные конкретного курорта: manifest, модели и sidecar JSON.
- maya/grade_optimizer_exporter.py — Maya Exporter; он формирует модели/данные для клиента.
- scripts/ — проверки, тесты, инспекторы и precompute-инструменты.
- .github/workflows/ — автоматические проверки и договоры интеграции.
- server/ — отдельный необязательный multiplayer relay; не является сервером основного сайта.

В проекте нет стандартного frontend bundler pipeline. Не предполагай наличие package.json, Vite, Webpack или команды npm run build, пока не проверишь файлы на текущей ветке.

## 4. Главные данные Alpine Resort

| Путь | Назначение |
|---|---|
| clients/alpine-resort/scene.json | Manifest сцены: assets, пути моделей, очередь/фаза, transforms, Maya metadata, ссылки на sidecar |
| clients/alpine-resort/data/slope-curves.json | Центральные линии трасс, точки, stable IDs, очередь и Maya source path |
| clients/alpine-resort/slope-optimization.json | Предрассчитанные Left/Right границы склонов для оптимизатора |
| clients/alpine-resort/data/parking-curves.json | CAD-контуры парковок |
| clients/alpine-resort/data/cadastral-boundary.json | Кадастровые границы |
| clients/alpine-resort/data/ski-lifts.json | Маршруты, опоры, станции, кресла и данные подъёмников |
| clients/alpine-resort/data/slope-analysis.json | Данные анализа склонов |

Основные модели:

- clients/alpine-resort/models/slopes_stage1.fbx — экспорт Stage 1; manifest указывает 20 mesh components.
- clients/alpine-resort/models/stage_2.fbx — геометрия Stage 2; manifest указывает один mesh component, phase: "stage_2", visible: false по умолчанию.
- Для обеих моделей в manifest записан Maya export из Slope_ToGaea_Land_344_CADScale.ma; metersPerUnit равен 0.01.

**Координаты и transforms:** не применяй .01, CAD Bridge inverse или исходные offsets повторно «на глаз». Сначала проследи mayaExport, transform и существующие функции восстановления координат. Одинаковая единица измерения не гарантирует одинаковую иерархию FBX.

## 5. Очереди склонов и оптимизатор — важные факты

Состояние файлов данных при проверке 21.12.2026:

- slope-curves.json: **49** центральных линий всего.
- Из них **27** центральных линий Queue 2 (queue: "queue2" и/или источник под Projected_Slope_Curves_GRP/Queue_2, с Maya-именами S2_*).
- slope-optimization.json: **22** записи с границами, созданные в существующем Stage 1 workflow.
- Для приблизительно **17 общих по имени трасс** второй очереди есть сопоставляемые готовые границы. Это не означает, что 27 индивидуальных склонов Queue 2 готовы к оптимизации.

У Queue 2 есть собственные линии с повторяющимися display names (A1, A2, B1, C и т. п.). Поэтому сопоставление только по name опасно. Проверяй id, queue, sourcePath и S2_-метаданные. Для этого есть skier-route-queue.v3.js и scripts/test-slope-queue-ownership.mjs.

Текущая очистка UI убрала внутренние счётчики и серые placeholder-кнопки: оптимизатор должен показывать только склоны, у которых реально есть пригодные границы.

**Неизменяемые требования к следующим изменениям:**

- Не генерировать фиктивные постоянные Left/Right-отступы.
- Индивидуальные трассы Queue 2 нужно обрабатывать по реальной геометрии stage_2.fbx, а не автоматически проецировать их на Stage 1.
- Учитывать CAD Bridge transforms и материалы Stage 2; классификация склонов/angled surfaces должна быть подтверждена на реальной модели.
- Проверять station coverage, пропуски, пересечения Left/Right, непрерывность ширины и полное покрытие трассы.
- Сохранять общие трассы и уже работающие Queue 1 расчёты.

Подробная незавершённая работа записана в [AI_TASKS.md](AI_TASKS.md). Для полноценной реализации Queue 2 используй отдельное пошаговое задание [TASK_QUEUE2_OPTIMIZER_ALL_SLOPES.md](TASK_QUEUE2_OPTIMIZER_ALL_SLOPES.md): там зафиксированы точные 27 IDs Queue 2, 17 shared трасс, Stage 2 transform/material risks, критерии sidecar и browser QA.

## 6. С чего начинать исследование и тестирование

Сначала прочитай не весь проект, а следующие точечные файлы:

1. index.html — активный bootstrap и import map.
2. Активный app.webgpu.vNN.js — реальные импорты и точки входа.
3. Соответствующий helper/controller.
4. Данные, которые этот участок читает (scene.json + конкретный sidecar).
5. Ближайший тест в scripts/.

Полезные тесты и проверки:

- node scripts/validate-project.mjs — общая проверка проекта. Скрипт извлекает реальный active app из index.html и выполняет проверку его синтаксиса; это надёжнее, чем вручную угадывать номер версии.
- node --test scripts/test-webgpu-preview.mjs — WebGPU/production wiring и регрессии; читай тест внимательно, так как в нём есть и исторические preview fixtures.
- node --test scripts/test-slope-queue-ownership.mjs — разделение очередей и одноимённых трасс.
- node --test scripts/test-optimizer-slope-switch.mjs — смена склонов в оптимизаторе.
- node scripts/validate-maya-exporter.mjs — контракт Maya Exporter.
- node scripts/test-ski-lift-maya-export-pipeline.mjs — контракт экспорта подъёмников.

Node.js **22+**. GitHub Actions выполняет проверки отдельно; результат локальной проверки не равен успешному CI.

## 7. Рабочий цикл

1. Зафиксируй исходный commit и проверь чистоту/актуальность локальной ветки.
2. Подтверди активный app module через index.html.
3. Исследуй конкретный поток данных и сформулируй минимальный план.
4. Измени только связанные runtime/data/test файлы.
5. Добавь регрессионную проверку на исходный дефект.
6. Запусти целевой тест и node scripts/validate-project.mjs.
7. Проверь GitHub Actions на новом commit SHA.
8. Для визуальных задач открой production и воспроизведи сценарий в браузере.
9. Обнови AI_TASKS.md, если состояние задачи поменялось.

Не передавай модели весь scene.json, весь каталог версионных app.*.js или длинную историю checkpoint без необходимости. Дай ей точные файлы и один конкретный результат, которого нужно добиться.