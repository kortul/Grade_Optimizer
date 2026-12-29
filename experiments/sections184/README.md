# Светлое · Поперечный разрез · #184

Review branch only. Serve repository root with `python3 -m http.server 8194 --bind 127.0.0.1` and open [the inspector](http://127.0.0.1:8194/experiments/sections184/). Requires localhost or HTTPS, module workers, Web Crypto and DecompressionStream. No build, telemetry, project writes, production imports or external services.

[Desktop](desktop.jpg) · [390 px](width390.jpg) · [Drawing](drawing.jpg) · [Endpoint drag](drag.jpg) · [Measurements](measure.jpg) · [Natural](natural.jpg) · [Stage 1](stage1.jpg) · [Stage 2](stage2.jpg) · [Local records](saved.jpg) · [Stale fixture](stale.jpg) · [Print preview](sheet.jpg)

[H sheet](sample3.svg) · [H stations](sample3.csv) · [First stage sheet](sample1.svg) · [First stage stations](sample1.csv) · [Source audit and methods](AUDIT.md) · [Measurements](measurements.txt)

![Section on H](desktop.jpg)

## Работа с инструментом

1. Выберите источник. Пример проходит через центр охвата по Z, а для H — через среднее Z вершин горизонтальных террас. Второй слой всегда сопоставляется с естественным рельефом. При смене источника сначала сохраните свою линию.
2. Нажмите «Новый разрез», затем коснитесь поверхности в точках А и Б. Перемещение фона сдвигает камеру, колесо меняет масштаб. «Вид сверху» удобен для выбора концов. Перетащите маркер, чтобы изменить линию. «Развернуть направление» меняет начало отсчёта.
3. Белая линия на модели и штриховая на графике показывают рельеф. Жёлтая линия на модели и бирюзовая на графике показывают выбранную сетку. Тёмный пунктир между ручками служит ориентиром. Он может проходить через пустоты. Серый фон обозначает отсутствие однозначного сравнения. Оранжевая площадь выше рельефа, голубая ниже. «Ниже» учитывается со знаком минус.
4. Ведите указателем по графику или выберите линию на модели. Щелчок по графику приближает точку, «Назад» возвращает камеру. Перетаскивание графика смещает оси. X и Y меняют экранный масштаб. Для одинакового масштаба осей нажмите 1∶1. На телефоне панели инструментов прокручиваются вбок.
5. Нажмите «Измерить» и укажите две точки рядом с нужными линиями. Третий выбор начинает новую пару. Для измерения одной поверхности можно скрыть вторую. Перепад и угол зависят от порядка выбора. Косое сечение может завысить ширину полки и занизить крутизну откоса.
6. Измените название, сохраните и откройте через «Мои разрезы». Повторное сохранение текущей записи обновляет её. Данные хранятся только в этом браузере. «Выйти» убирает линию и возвращает камеру.
7. SVG, PNG и лист А4 строятся по полной линии со всеми источниками и собственным масштабом. CSV содержит станции изломов и пересечений в метрах. Пустые поля означают отсутствие однозначной отметки. Для PDF выберите печать листа в файл.

## АНАЛИЗ integration contract

Start with a lazy panel. Never install a global input handler. Existing OrbitControls keep pointer ownership unless a handle was hit or two deliberate taps are being collected. Convert the host pick to working XZ metres before passing it in. Never read Y from a lifted presentation mesh. The standalone view uses its own orthographic depth buffer and draws analytical paths as overlays. No main-scene clipping, state mutation, renderer change or automatic project save.

~~~js
import {inspector} from './integration.mjs'
import {chart,fit,read} from './chart.mjs'
const api = inspector({onCursor: host.markOrFocus, onExit: host.restore})
const section = await api.section([startXZ,endXZ], sourceIndex)
const plot = chart(section,width,height,fit(section,width,height))
host.showSVG(plot.svg)
api.select(plot.station(pointerX), false)
const files = api.export(title)
api.dispose()
~~~

The source indices are 0 natural, 1 first stage, 2 second stage, 3 H AA, 4 H AB. Bind host callbacks if they depend on this. Catch AbortError on superseded requests. Coalesce moves to one in flight and one latest endpoint like app.mjs. The inspector rejects outdated replies but does not preempt CPU work already running. Dispose terminates the worker and releases its per-instance index cache. A new instance rechecks bytes. Cache keys are safe only inside this immutable catalog.

[Typed section](model.d.ts) carries ordered coordinates, method, A reference, nullable B and signed result. Profile tuples contain station bounds and elevations. Result pieces append endpoint deltas. Wall tuples carry bounds and elevation range. For a single layer use known and gaps only. Use intervals for individual areas, never sum across alternatives. For #188 map CSV rows to a separate worksheet using numeric cells and missing values. For #192 embed the SVG or its rasterized sheet and retain source identity, calculation version, warnings and coverage. These are adapters for future consumption. No workbook or PDF pipeline has been patched.

Browser storage follows #177's revision separation. A record binds ordered endpoints, immutable asset digests, manifest digests, alternative, frame, method, UUID-equivalent random key, dates, pose, layers, view and prior comparison. On open, exact records are recomputed. Compatible revision changes require a new copy and preserve the previous key. Incompatible frames or design identities are refused. A changed file without a reviewed catalog entry fails closed until a new adapter is validated. The stale screenshot uses a changed stored hash in a temporary test browser. No production data changed.

## Verification and rollback

Run in this directory with Node 24:

~~~sh
node test.mjs
node verify.mjs
node integration.test.mjs
node samples.mjs
~~~

The first tests cover all 26 requested categories including an ordered-line mismatch, edge and vertex cases, no artificial gap filling, metric conversion and a translation parent. The independent ray test uses the same decoded triangles. It checks intersection arithmetic, not provenance or Maya tessellation. Integration tests use Node worker_threads with a local file reader to exercise cancellation, cursor callbacks, escaping, exports and disposal.

Review under a feature flag after validated Maya TINs, renderer pick tests and real touch-device testing. Roll back by unmounting and disposing the inspector, or remove this directory before integration. Leave local records intact unless the reviewer explicitly deletes them. No other branch or active page depends on these files.

### Browser regression

Open [review.html?test](http://127.0.0.1:8194/experiments/sections184/review.html?test) in an isolated test tab. The harness uses the review storage key only, captures download blobs in memory and drives the inspector with synthetic pointer events. Inspect console assertions and the final READY marker. The workflow exercises linked hover, equal axes, measurements, reopening, simulated old metadata, focus, drag, reverse and switching sources. Secondary browser capture evidence predates the final expandable interval row. The final smoke pass verified in-memory downloads of 105,208 SVG bytes, 31,387 CSV bytes and 440,554 PNG bytes. Print-to-PDF output depends on the browser. No separate PDF generator is required.
