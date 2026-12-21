# Техническое задание: полноценная оптимизация Queue 2 для всех трасс

**Приоритет:** P0  
**Цель:** при выборе Queue 2 в режиме «Оптимизация склонов» должны быть доступны все собственные трассы второй очереди и все общие трассы. Целевой список Queue 2 — **44 трассы: 27 собственных + 17 shared**.

Это задание предназначено AI-агенту с доступом к GitHub-репозиторию. Прочитай полностью. Не ограничивайся планом: выполняй реализацию, тестирование и проверку публикации, кроме случаев, когда обнаружен реальный технический блокер.

## 1. Пользовательское поведение

- Queue 1: 5 собственных трасс + 17 общих = 22.
- Queue 2: 27 собственных трасс + те же 17 общих = 44.
- Переключение очереди меняет не только список, но и фактическую центральную линию, Left/Right и корректную модель поверхности для расчёта.
- Каждая кнопка должна строить именно свой склон. Нельзя использовать одноимённую кривую другой очереди.
- Не должно быть серых заглушек, внутренних счётчиков или раздела «ожидают границы». Показываем только реальные готовые действия.

## 2. Подтверждённая структура данных на 21.12.2026

### 2.1 Все 49 центральных линий

Файл: clients/alpine-resort/data/slope-curves.json

Разделение по явному полю queue:

| Владение | Количество | Идентичность |
|---|---:|---|
| queue1 | 5 | A1, A2, B1, B2, C |
| queue2 | 27 | список ниже |
| shared | 17 | A3–A6, B3, G1–G4, H1–H5, T1, U1, U2 |
| Всего | **49** | |

### 2.2 Точные 27 собственных кривых Queue 2

Это реальные записи из slope-curves.json. Имена в UI без префикса S2_, а Maya sourcePath указывает на Queue_2/S2_*. Поле queue=queue2 — основной признак владения.

| UI name | Точный centerline id | Последний Maya source-path token |
|---|---|---|
| A1 | a1_queue1 | S2_A1 |
| A2 | a2_queue1 | S2_A2 |
| B0 | b0 | S2_B |
| B1 | b1_queue1 | S2_B1 |
| B2 | b2 | S2_B2 |
| C | c_queue1 | S2_C |
| D | d | S2_D |
| E | e | S2_E |
| E1 | e1 | S2_E1 |
| E2 | e2 | S2_E2 |
| E3 | e3 | S2_E3 |
| E4 | e4 | S2_E4 |
| E5 | e5 | S2_E5 |
| E6 | e6 | S2_E6 |
| F | f | S2_F |
| F1 | f1 | S2_F1 |
| F2 | f2 | S2_F2 |
| F3 | f3 | S2_F3 |
| F4 | f4 | S2_F4 |
| F5 | f5 | S2_F5 |
| F6 | f6 | S2_F6 |
| K | k | S2_K |
| L | l | S2_L |
| N1 | n1 | S2_N1 |
| N2 | n2 | S2_N2 |
| S1 | s1 | S2_S1 |
| S2 | s2 | S2_S2 |

**Критически важно:** ID A1/A2/B1/C у Queue 2 оканчиваются на _queue1 — это исторические стабильные ID, а не указание на владение Queue 1. У этих записей явное queue=queue2 и Maya path Queue_2/S2_*; не выводи очередь только из id или display name.

27 Queue 2 линий имеют очень плотные исходные выборки (примерно 10–33 тыс. точек на линию). Для измерения станций используй горизонтальную длину трассы, а не количество исходных вершин.

### 2.3 Уже подготовленные 22 записи границ

Файл: clients/alpine-resort/slope-optimization.json

Текущее содержимое:
- 5 границ собственных Queue 1: A1, A2, B1, B2, C.
- 17 границ shared: A3–A6, B3, G1–G4, H1–H5, T1, U1, U2.
- У каждой записи есть left.points / right.points, centerlineRange и boundaryGeneration со stageOneSource.

Эти 22 записи нельзя потерять, перезаписать или ошибочно классифицировать как Queue 2. Это готовая рабочая геометрия Queue 1 + shared.

**Ожидаемый sidecar после успешной генерации:** 49 записей = исходные 22 без изменения + 27 новых Queue 2. Queue 2 должен показывать 44 трассы (27+17), Queue 1 — 22 трассы (5+17).

## 3. Реальная геометрия Queue 2

Основной источник геометрии: clients/alpine-resort/models/stage_2.fbx  
Asset в manifest: clients/alpine-resort/scene.json, id=stage_2, name=STAGE_2.

Подтверждённые manifest metadata:
- phase: stage_2; category: slope; visible=false по умолчанию в manifest.
- Один mesh component; размер модели около 1.7 MB, экспортированная геометрия около 18.5 тыс. треугольников по предыдущему аудиту.
- Maya source scene: Slope_ToGaea_Land_344_CADScale.ma.
- linearUnit=cm, metersPerUnit=0.01.
- geometryBakedToMayaWorld=true.
- stageOneHierarchyNormalizedAtExport=false.
- CAD Bridge: inverseApplied=true, workingTransformPreserved=false.
- workingGroups: originalOffset [218704.14299926758, 0, -50152.88024902344], originalScale 1000.
- asset transform: position [0,0,0], rotation [0,0,0], scale [0.01,0.01,0.01].
- DAG path: |MAYA_WORKING_SCENE_001|ToSketchfab|Stage3|STAGE_2.
- materials: zzMainlandscape_Slopes, zzShapka_Angled, openPBR_shader1.

### Нельзя копировать Stage 1 precompute вслепую

Существующий scripts/precompute-slope-boundaries.mjs создан под Stage 1:
- читает slopes_stage1.fbx;
- применяет normalizeStageOneMayaHierarchy(), которая обнуляет ToSketchfab position и сбрасывает scale потомков;
- восстанавливает CAD Bridge координаты;
- применяет asset transform;
- классифицирует slopes/angled surfaces;
- строит ownership index по централинам;
- генерирует границы по измеренным треугольникам.

Важное отличие Stage 2: manifest явно говорит stageOneHierarchyNormalizedAtExport=false. У Stage 2 другая структура DAG (Stage3/STAGE_2) и один mesh. Не запускай Stage 1 normalizer на Stage 2, пока не проверены матрицы и реальные bounding boxes до и после каждого шага. geometryBakedToMayaWorld=true также надо учитывать: нельзя случайно применить трансформ дважды.

**Перед первым precompute обязательно сделай геометрический аудит Stage 2:**
1. Разобрать FBX реальным FBXLoader версии Three.js, используемой текущим precompute workflow, и посчитать mesh / group / material / triangle counts.
2. Вывести hierarchy с local position/rotation/scale и matrixWorld для root, ToSketchfab, Stage3, STAGE_2 и mesh.
3. Вывести bounding box исходного FBX, после CAD Bridge restoration и после manifest transform.
4. Сравнить world-space envelope модели с диапазонами X/Z и Y центральных линий Queue 2. Координаты должны совпасть в project-world метрах с учётом точности экспорта.
5. Если трансформ неоднозначен — не генерировать границы. Добавь отдельную диагностику и разреши противоречие экспериментально. Не подгоняй точки руками и не сдвигай кривые ради «совпадения».

### Материалы

Stage 2 имеет материал slopes, angled и OpenPBR fallback. До построения индекса выведи количество треугольников по каждому материалу и проверь назначения. Angled caps / откосы не должны случайно попасть в лыжную ширину; неизвестные материалы не нужно автоматически считать slopes без аудита.

Можно переиспользовать spatial index и алгоритмы из safety-fences.v10.js / safety-fences.v9.js, но проверь, что они нейтральны к номеру очереди и не содержат предположений только о Stage 1. Не рефактори общий helper массово без необходимости.

## 4. Реализация precompute границ

Создай отдельный скрипт, например scripts/precompute-queue2-slope-boundaries.mjs. Не ломай существующий Stage 1 generator и workflow precompute-c-u-t-boundaries.yml: они обслуживают Queue 1 C и shared T/U.

### Входные линии и ownership

- Сгенерируй границы для всех 27 записей queue=queue2 из списка выше.
- Строй ownership index как минимум по Queue 2 + shared трассам, исключив Queue 1-exclusive A1, A2, B1, B2, C. Это предотвращает влияние старых Queue 1 централинов на границы новой очереди.
- Shared 17 уже имеют готовые границы Stage 1: сохраняй их и не генерируй поверх них Stage 2 границы в рамках этого задания.
- Используй точный объект централайна и его id. Текущий pisteIdentity() распознаёт только старые группы [ABCGUTH] с номерами и не поддерживает D/E/F/K/L/N/S/B0.
- Не используй поиск по display name как единственный критерий. Для любого ID/name collision должны существовать тесты.

### Алгоритм

В основе должны лежать реальные поперечные сечения по surface triangles вдоль centerline. Подходящий существующий путь:
- buildStageOneSlopeSurfaceLookup(THREE, root, ...)
- buildPisteCenterlineOwnershipIndex(curves, ...)
- findCenterlineSlopeBoundariesByOwnership(centerline, surface, ownershipIndex, options)
- findCenterlineSlopeBoundaries(...) — только при обоснованной необходимости и при строгом ограничении одной поверхности.

В Stage 1 генератор использует начальные параметры: stationSpacing около 3 м, crossSectionStep около 0.5 м, maxHalfWidth около 64 м, maximumCenterOffset около 12 м, minimumPisteWidth около 8 м, maximumPisteWidth около 85 м, tangentWindow около 4.5 м, maximumWidthJump около 35 м. Это стартовые значения для диагностики, а не безусловно правильные настройки Stage 2. Сравни реальные измерения Stage 2 и при необходимости подбери параметры без расширения границ на соседние склоны.

Каждая станция должна давать пару точек Left/Right на правильной поверхности:
- одинаковое количество левых и правых точек;
- одинаковая станция на каждом индексе обеих сторон;
- пара действительно находится на одной измеренной поверхности поперечного сечения;
- ширина физически правдоподобна для этой трассы;
- стороны не перепутаны локальной ориентацией;
- нет самопересечений, скачков, дублирующихся/нулевых станций или пересечений Left/Right;
- нет внутренних дырок, закрытых искусственной интерполяцией или экстраполяцией;
- centerlineRange точно описывает фактический рабочий диапазон.

Конечные станции допустимо обрезать только по реальному началу/концу поверхности, и это должно быть явно отражено через centerlineRange + diagnostics. Внутренние пропуски нельзя скрывать. Если трасса не проходит проверки, скрипт должен завершиться ошибкой и сообщить конкретное имя, диапазон и причину. Не создавай фиктивную ширину или границы из соседней трассы.

### Формат записи sidecar

Для каждой новой трассы добавляй отдельную запись:
- уникальный record id, не конфликтующий с существующими Queue 1 record IDs;
- centerlineId — точный curve.id из slope-curves.json;
- centerlineName — точное UI name без S2_ префикса;
- явное queue: "queue2";
- centerlineRange с startFraction/endFraction и расстояниями в метрах;
- left.points и right.points в project-world metres;
- boundaryGeneration.stageTwoSource = "clients/alpine-resort/models/stage_2.fbx";
- boundaryGeneration.method, generatedAt, materialKind="slopes";
- diagnostics: sampledStations, validStations, surfaceHitRatio, start/end station, min/mean/max measured width, widthJumps, invalid/internal missing station count, ownership/surface stops и другие метрики QA.

Новые ID должны быть уникальны во всём sidecar. Не используй только имя трассы как primary key.

### Безопасное объединение sidecar

- Сохрани исходные 22 Queue 1/shared записи без изменения координат, границ и metadata.
- Добавь 27 Queue 2 records. Не удаляй старую запись из-за совпадения имени.
- Не меняй schemaVersion, coordinateFrame или units без необходимости.
- Сохрани root metadata Stage 1 и добавь отдельное указание Stage 2, не подменяя source старых записей.
- Итоговая проверка обязана подтвердить точные множества ID: исходные 22 сохранены, новые 27 существуют и принадлежат queue2; дубликатов ключей нет.

## 5. Интеграция в браузерный оптимизатор

Активный production entrypoint определяется только index.html. На 21.12.2026 он загружает app.webgpu.v60.js?v=1 на Three.js r187 WebGPU.

Активные точки, которые необходимо проследить:
- skier-route-queue.v3.js: getSkierRouteCurveQueue(), findSlopeOptimizationCenterlineForQueue(), explicit queue and stage source logic.
- app.webgpu.v60.js: loadSlopeList() — список только при наличии centerline и двух корректных сторон Left/Right.
- app.webgpu.v60.js: loadOptimizerData() — точное сопоставление record → centerline и загрузка Left/Right.
- app.webgpu.v60.js: selectSlope(), switchSlopeWithoutReload(), переключение сцены и сборка оптимизационной геометрии.

Требования:
1. Новые записи с queue="queue2" и boundaryGeneration.stageTwoSource должны разрешаться для соответствующей Queue 2 кривой.
2. Queue 1 записи A1/A2/B1/B2/C остаются Queue 1, даже при одноимённом Queue 2 duplicate.
3. При Queue 2 список содержит 44 уникальных имени: 27 собственных + 17 shared. При Queue 1 — 22 уникальных имени: 5 собственных + 17 shared.
4. Для каждой из 27 новых трасс загружается соответствующий centerlineId, а не одноимённая Queue 1 кривая.
5. Если загрузить нельзя, кнопка не должна притворяться рабочей; выдай конкретную диагностику.
6. В сообщениях об ошибке не должно быть неверного текста «Queue 1», когда выбрана Queue 2.
7. Изменение не должно сломать переключение очередей и сохранённую видимость слоёв.

### Особо важный вопрос: поверхность, относительно которой считается оптимизация

Сейчас optimizer height lookup берёт canonical Original Terrain; getOptimizerStageOneAsset() / ensureSlopeOptimizerStageOneSurfaceLookup() строит отдельный Stage 1 surface lookup для existing-fill mask.

Для Queue 2 нельзя автоматически предполагать, что Stage 1-only mask остаётся верным. По данным сцены Queue 2 — накопительный слой поверх Queue 1, а Stage 2 asset существует отдельно. Необходимо проследить весь pipeline cut/fill и доказать, какая поверхность считается существующим грунтом:
- только Stage 1;
- Stage 1 + Stage 2;
- единая геометрия Stage 2, если она фактически содержит обе стадии;
- другой обоснованный вариант.

Сначала проверь фактическую геометрию и смысл Stage 2 FBX, затем реши. Не складывай Stage 1 и Stage 2 вслепую: если Stage 2 уже включает геометрию Stage 1, двойной учёт будет ошибкой. Если в Queue 2 нужна другая existing-fill mask, реализуй выбор по queue аккуратно, сохранив текущую Queue 1 логику. Добавь regression tests на обоих режимах.

## 6. Обязательные тесты и проверки

### Тесты данных / алгоритма
- Тест точного списка 27 Queue 2 centerlines и их ID/queue.
- Тест всех 17 shared трасс и сохранения имеющихся границ.
- Тест границ Stage 2 на синтетических поверхностях: обычное сечение, отверстие, широкая объединённая поверхность, резкий скачок ширины, неверная ориентация, отсутствующий сегмент.
- Тест того, что каждое generated boundary record имеет queue2 + stageTwoSource.
- Тест, что границы Stage 1 не изменяются после precompute Queue 2.
- Тест collision: A1/A2/B1/B2/C queue1 и queue2 разрешаются отдельно.
- Тест loadSlopeList/loadOptimizerData: Queue 1 = 22 названия, Queue 2 = 44 названия; каждое Queue 2 имя maps to exact centerlineId.
- Тест surface lookup / existing fill mask для каждого queue, согласно принятому и документированному Stage 2 ground model.

### Команды CI / локально

Node.js 22+:
- профильные тесты нового precompute;
- node --test scripts/test-slope-queue-ownership.mjs;
- node --test scripts/test-optimizer-slope-switch.mjs;
- node --test scripts/test-optimizer-existing-fill-mask.mjs;
- node --test scripts/test-optimizer-earthwork-volumes.mjs;
- node scripts/validate-maya-exporter.mjs;
- node scripts/validate-project.mjs.

Создай отдельный GitHub Actions workflow для Queue 2 precompute или явно расширь существующий без изменения его поведения по умолчанию. Workflow должен запускать все 27 Queue 2 target IDs, требовать прохождения геометрической валидации для каждого и публиковать summary-таблицу по всем трассам. Не допускается тихо commit-ить частичный sidecar.

Проверяй workflow по актуальному HEAD SHA. Отмена run на старом SHA не означает прохождение. Для production дождись успешного Pages deployment.

### Браузерная QA

На опубликованном production:
1. Выбрать Queue 1 и убедиться, что доступны 22 трассы и старые границы работают.
2. Выбрать Queue 2 и убедиться, что есть 44 трассы.
3. Отдельно открыть все 27 Queue 2 собственных трасс.
4. Для каждой убедиться, что границы Left/Right идут по реальной геометрии STAGE_2, оптимизационная сетка создаётся, высоты и зоны cut/neutral/fill не пустые и нет явного смещения/обрезания.
5. Проверить 17 shared slopes в Queue 2.
6. Вернуться в Queue 1 и проверить A1/A2/B1/B2/C, U1 и другие ранее рабочие трассы.
7. Проверить, что Stage 2 asset не становится принудительно видимым в Queue 1 и Queue 1 геометрия не повреждена.

Если невозможно реально выполнить браузерную проверку, перечисли это как оставшийся ручной шаг. Не выдавай строковые assertions за visual QA.

## 7. Что считать окончательной готовностью

Функция готова только когда одновременно выполнено всё:
- sidecar содержит исходные 22 и новые 27 валидных records (итого 49);
- все 27 собственных трасс Queue 2 имеют реальные пары Left/Right по STAGE_2;
- Queue 2 UI содержит 44 трассы (27+17), Queue 1 UI — 22 (5+17);
- каждая кнопка ведёт к правильной кривой и корректному оптимизационному расчёту;
- surface ground / existing-fill semantics проверены для Queue 2;
- целевые тесты, project validator, CI и Pages deployment завершились успешно;
- браузерная QA выполнена либо оставшиеся пункты честно отмечены.

Не называй задачу завершённой, если сгенерированы только центральные линии, только кнопки UI, только 26/27 границ или только синтетические тесты.

## 8. Отчёт пользователю

В финале сообщи:
- сколько из 27 Queue 2 boundaries реально сгенерировано и сколько прошло validation;
- какие трассы не прошли и точную причину;
- сколько кнопок показывает Queue 1 и Queue 2;
- как решён Stage 2 transform/material classification и surface existing-fill mask;
- какие файлы изменены;
- какие тесты реально запускались;
- ссылки на commit, GitHub Actions и production deployment;
- что осталось проверить вручную.

Приступай с короткого плана и аудита Stage 2 FBX. Не меняй UI до того, как реальные Stage 2 boundaries и queue-safe ID matching подготовлены.