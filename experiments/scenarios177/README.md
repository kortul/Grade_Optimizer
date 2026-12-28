# Светлое · Сценарии · #177

**Демонстрационные данные. Все объёмы и участки условные. Для проектных решений не использовать.** Ветка для проверки. Основное приложение и сцена работают без изменений.

В корне ветки запустите `python3 -m http.server 8177 --bind 127.0.0.1`. Откройте [Сценарии](http://127.0.0.1:8177/experiments/scenarios177/) в современном браузере. Для повторного открытия используйте тот же браузер, профиль, адрес и порт.

1. Выберите участок первой очереди и создайте сценарий. Измените долю пригодной выемки. Сравните с исходными значениями, затем сохраните локально.
2. Создайте копию, измените долю и выберите первый сценарий в поле А. Б — открытый вариант. Разность равна Б минус А. Относительное изменение делится на модуль А. При нулевой базе процент не определён.
3. Измените глубину срезки. Объёмы будут скрыты до пересчёта. Верните глубину кнопкой ↺. Для проверки неполных данных выберите вторую очередь.
4. Экспортируйте JSON и импортируйте его обратно. Совпадающий ID требует создания копии. Для проверки архива измените source.geometryRevision в копии файла на old и импортируйте её. Это не меняет исходный сценарий.
5. Нажмите «Опубликованный проект» для выхода. При перезагрузке всегда открывается исходный проект. Сохранённые варианты доступны слева. Очистка данных сайта удалит их. Не вводите личные данные в название.

[Аудит и план подключения](AUDIT.md) · [Интерфейс](app.mjs) · [Модель](model.mjs) · [Хранилище](store.mjs)

## Снимки Chromium

[Исходный проект](shots/published.png) · [Создание](shots/create.png) · [Редактирование и сравнение с проектом](shots/edit.png) · [Список и сравнение двух сценариев](shots/compare.png) · [Нужен пересчёт](shots/unsupported.png) · [Экспорт и повторный импорт](shots/import.png) · [Архив](shots/stale.png)

[1920](shots/1920.png) · [1440](shots/1440.png) · [1280](shots/1280.png) · [1024](shots/1024.png) · [768](shots/768.png) · [390](shots/390.png)

## Review contract

The only publication inputs are three isolated fixtures in model.mjs. They assume a verified metric frame. No real asset verification, 3D view, optimizer rerun or Maya integration is performed. A new accepted engineering publication is required for changed geometry. No inferred reuse, prices or capacities. The fixed candidate arithmetic follows v78 with usable fraction applied to cut, balance equal to usable volume minus fill, and its two nonnegative transport estimates. Re-evaluating the small projection leaves the source volumes immutable. Partial coverage suppresses totals. No historical results are cached.

Version 1 UTF-8 JSON uses a 16 KiB limit, local-draft status, UUID, restricted display name, ISO creation and modification times, an exact source selection including method and asset references, units and sparse overrides. Only usable (integer 10–100 percent) and depth (0–10 metres in half steps) are accepted. Unknown properties, invalid units and invalid values are rejected. Only code-owned defaults and quantities are used. Mismatches retain original references for inspection and export. No automatic migration across revisions. Duplicate only against a matching source. Independent object revisions are isolated. A real package must replace demo IDs and supply verified dependencies through #167.

IndexedDB provides atomic per-record read/check/write transactions with a random version token separate from the portable file. BroadcastChannel refreshes other tabs where available. A stale writer must reopen or copy. No last-writer-wins merge. Malformed records are counted and skipped. A failed write leaves edits in memory for export. If opening storage fails, the page uses a volatile per-tab map. No localStorage preferences or background uploads. Same-origin scripts can access IndexedDB, so this is not a security boundary. Scenario files are untrusted drafts, never evidence of authority.

## Verification

Run from the repository root with Node 22+ and Python Playwright with Chromium installed. Set CHROMIUM to override the browser executable.

```sh
node experiments/scenarios177/test.mjs
(cd experiments/scenarios177 && python3 browser.py)
node scripts/test-explicit-project-save.mjs
node scripts/test-analysis-startup.mjs
node scripts/test-analysis-mode.mjs
node scripts/validate-project.mjs
```

All six commands passed locally against the retrieved base sources and required assets. [Model checks](test.mjs) cover strict import, identity fields, stale geometry, sibling isolation, unaffected presentation, zero and partial coverage, calculations, units, Russian formatting, fallback, production arithmetic and write boundaries. [Browser checks](browser.py) regenerate screenshots and exercise draft lifecycle, reload, duplicate import, stale import, two tabs, simulated quota exception, aborted transaction, corruption, denial of IndexedDB and layout. Browser checks use local fixtures and picker spies. The existing separate explicit-save test uses a mock folder.

Chromium 143.0.7499.0 headless, one local run with three listed records. 100 sequential writes of one draft took 86.6 ms and 100 list reads took 56.5 ms. JSON representation of one empty record with token was 634 UTF-8 bytes before database overhead. These timings do not predict device performance. No physical phone, Safari, production save integration or real-world storage pressure tested.
