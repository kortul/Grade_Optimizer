import { format as f, metrics } from "../experiments/dashboard169/adapter.mjs";
import {
  available,
  prepare,
  stages,
} from "../experiments/export188/report.mjs";
import { colors, names } from "../experiments/passport170/model.js";
import {
  flags,
  kind,
  storage,
  validate,
  scoped,
  signed,
  runWorker,
} from "./model.mjs";
const tabs = ["Сводка", "Насыпи", "Трассы", "Сравнение", "Сценарии", "Отчёты", "Рельеф"];
const opts = (obj, v) =>
  Object.entries(obj)
    .map(
      ([id, label]) =>
        `<option value="${id}" ${v === id ? "selected" : ""}>${label}</option>`,
    )
    .join("");
const btn = (a, t, c = "") =>
  `<button type="button" class="${c}" data-act="${a}">${t}</button>`;
function save(bytes, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function preserveInspector(root, tab, collapsed) {
  if (tab !== 6 || !root.querySelector("#aw-terrain iframe")) return false;
  for (const child of root.children)
    if (child.tagName !== "HEADER") child.hidden = collapsed;
  root.querySelector('[data-act="collapse"]').textContent = collapsed ? "+" : "−";
  return true;
}
function samePublication(a, b) {
  if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
      Array.isArray(a) || Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length > 0 && keys.length === Object.keys(b).length &&
    keys.every(k => k.trim() && Object.hasOwn(b, k) &&
      typeof a[k] === "string" && a[k].trim() && a[k] === b[k]);
}

export function sectionReference(data, detail, r, station) {
  const rows = detail?.sections?.[r.id];
  if (!data?.revision || !samePublication(data.hashes, detail?.hashes) ||
      !Number.isFinite(station) || station < 0 || !Number.isFinite(r.length) ||
      station > r.length || !Array.isArray(rows) || !rows.length ||
      rows.length !== r.coverage?.width ||
      rows.some(x => !Number.isFinite(x?.[0]) || x[0] < 0 || x[0] > r.length))
    return null;
  const row = rows.reduce((a, b) =>
    Math.abs(b[0] - station) < Math.abs(a[0] - station) ? b : a);
  if (!Number.isFinite(row[1]) || !Number.isFinite(row[5])) return null;
  return [
    ["Трасса", r.name],
    ["Выбранная станция, м", station],
    ["Ближайшее парное сечение, м", row[0]],
    ["Ширина сечения, м", row[1]],
    ["Поперечный уклон, %", row[5]],
    ["Ревизия осей", data.revision],
    ["Независимые расчёты", "Не включены"],
  ];
}

export function mount(scene, host) {
  const panel = document.querySelector("#moundAnalysisPanel");
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("./workspace.css", import.meta.url);
  document.head.append(css);
  const root = document.createElement("section");
  root.id = "aw";
  panel.prepend(root);
  const $ = (s) => root.querySelector(s.replace(/^#/, "#aw-"));
  const state = {
    tab: 0,
    stage: "queue1",
    route: null,
    station: 0,
    interval: null,
    checks: false,
    scope: "one",
    evidence: "flag",
    type: "",
    min: 0,
    scenario: null,
    collapsed: false,
    missing: false,
  };
  let source,
    loading,
    error,
    db,
    drafts = [],
    job,
    epoch = 0,
    previous,
    pose;
  const rows = () => available(source.data, state.stage);
  const selected = () => rows().find((r) => r.id === state.route);
  function select(id) {
    state.route = id;
    state.station = 0;
    state.interval = null;
    previous = null;
  }
  function notify(t) {
    if ($("output")) $("output").textContent = t;
  }
  async function acquire() {
    if (loading || source) return;
    if (host && host.project() !== "alpine-resort") {
      error = "Другая ревизия проекта";
      draw();
      return;
    }
    const token = ++epoch;
    loading = new AbortController();
    error = null;
    draw();
    try {
      const result = await runWorker("./load.mjs", null, loading.signal);
      if (token !== epoch) return;
      source = result;
      if (!selected()) select(rows()[0].id);
    } catch (e) {
      if (token === epoch) error = e.message;
    } finally {
      if (token === epoch) {
        loading = null;
        draw();
      }
    }
  }
  const tools = [
    ["heatmap173", "Толщина насыпи"],
    ["sections184", "Поперечные сечения"],
    ["retention183", "Сохранность насыпи"],
  ];
  function terrain(r) {
    const linked = r
      ? `<h3>Сечение трассы · ${r.name} · ${stages[state.stage]}</h3>
         <small>Публикация ${source.data.revision.slice(0, 12)} · выбор сохраняется во вкладке «Трассы»</small>
         ${profile(r)}`
      : "<p>Сечение трассы недоступно до проверки публикации.</p>";
    return `${linked}<h3>Независимые расчёты</h3><p>Инструменты ниже не получают данные выбранной трассы. При смене вкладки или инструмента несохранённые данные сбрасываются.</p>
    ${tools.map(([, label], i) => btn("terrain:" + i, label)).join("")}
    <div id="aw-terrain"></div>`;
  }
  function go(tab) {
    const historical = (i) => i === 1 || i === 3;
    if (host && historical(tab) !== historical(state.tab)) {
      if (historical(tab)) {
        scene.restore();
        host.mounds().open();
      } else {
        host.mounds().close();
        panel.hidden = false;
        active(true);
      }
    }
    if ([2, 5, 6].includes(state.tab) && ![2, 5, 6].includes(tab)) scene.restore();
    if (tab === 3) pose = scene.pose();
    state.tab = tab;
    state.collapsed = false;
    panel.scrollTop = 0;
    draw();
  }
  function metric(action, title, value) {
    return btn(action, title + "<b>" + value + "</b>", "metric");
  }
  function summary(rs) {
    const paired = rs.filter((r) => r.minimum).length;
    return (
      `<h3>Светлое · ${stages[state.stage]}</h3>` +
      metric("routes", "Уникальные трассы", rs.length) +
      metric(
        "routes",
        metrics.length[0],
        f(rs.reduce((a, r) => a + r.ski, 0) / 1000) + " км",
      ) +
      metric(
        "routes",
        "Общие для двух очередей",
        rs.filter((r) => r.queues.length > 1).length,
      ) +
      metric("missing", "Без парных сечений", rs.length - paired) +
      metric(
        "checks",
        "Участки для проверки",
        flags(rs, state.scenario?.min).length,
      ) +
      `<p>Парные сечения · ${paired} из ${rs.length}. Общие трассы учтены один раз.</p><p class="warn">Земляные работы · нет проверенной публикации Maya.</p><small>Ревизия ${source.data.revision.slice(0, 10)} · предварительная проверка, без сертификации безопасности.</small>`
    );
  }
  function profile(r) {
    const path = source.paths[r.id],
      ys = path.map((p) => p[1]),
      lo = Math.min(...ys),
      range = Math.max(...ys) - lo || 1;
    const x = (s) => (320 * s) / r.length;
    const points = path
      .map((p) => x(p[3]) + "," + (106 - (95 * (p[1] - lo)) / range))
      .join(" ");
    const h = state.interval;
    return `<div class="row"><b>Продольный профиль</b> · ${f(r.drop)} м перепада</div>
 <svg id="aw-profile" viewBox="0 0 320 118" preserveAspectRatio="none" aria-label="Высота по длине в плане">
 <polygon points="0,118 ${points} 320,118" fill="#183c50"/>
 ${h ? `<rect x="${x(h.a)}" width="${Math.max(2, x(h.b - h.a))}" height="118" fill="#dd944d" opacity=".45"/>` : ""}
 <polyline points="${points}" fill="none" stroke="#77deeb" stroke-width="2"/>
 <line x1="${x(state.station)}" x2="${x(state.station)}" y2="118" stroke="#ffda87" stroke-width="2"/></svg>
 <input aria-label="Станция" type="range" min="0" max="${r.length}" step="any" value="${state.station}" id="aw-station">
 <div id="aw-reading"></div><div class="row">${btn("focus", "К трассе")}${btn("station", "К точке")}${btn("restore", "Вернуть вид")}</div>`;
  }
  function inspect(focus) {
    const r = selected(),
      s = state.station,
      sections = source.detail.sections[r.id] || [];
    const i = sections.reduce(
        (j, row, k) =>
          Math.abs(row[0] - s) < Math.abs(sections[j][0] - s) ? k : j,
        0,
      ),
      row = sections[i];
    $("#reading").innerHTML =
      `Станция <b>${f(s)} м</b> из ${f(r.length)} м` +
      (row
        ? `<p>Ближайшее сечение · ${f(row[0])} м</p>Ширина <b>${f(row[1])} м</b> · Поперечный уклон <b>${f(row[5])} %</b>`
        : '<p class="warn">Нет подтверждённой пары границ. Ширина и поперечный уклон недоступны.</p>');
    const line = $("#profile line");
    for (const k of ["x1", "x2"]) line.setAttribute(k, (320 * s) / r.length);
    scene.show(
      source.axes[r.id],
      s,
      state.interval,
      row && source.edges[r.id][i],
      focus,
    );
  }
  function checks(rs) {
    const pool = state.scope === "one" ? [selected()] : rs;
    const all = pool
      .flatMap((r) => r.hits.map((h, i) => ({ r, h, i })))
      .filter(
        ({ h }) =>
          kind(h) === state.evidence &&
          (kind(h) !== "flag" || h.length >= (state.scenario?.min || 0)),
      );
    const types = Object.fromEntries(all.map(({ h }) => [h.type, h.type]));
    if (!types[state.type]) state.type = "";
    const list = all.filter(
      ({ h }) =>
        (!state.type || h.type === state.type) &&
        (h.reason || Math.abs(h.value) >= state.min),
    );
    return `<div class="row"><select id="aw-scope">${opts({ one: "Эта трасса", all: "Вся выборка" }, state.scope)}</select><select id="aw-evidence">${opts({ flag: "Участки", extreme: "Экстремумы", missing: "Нет данных" }, state.evidence)}</select></div>
 <select id="aw-type">${opts({ "": "Все типы", ...types }, state.type)}</select>
 ${state.evidence === "missing" ? "" : `<label>Модуль значения от <input type="number" min="0" id="aw-min" value="${state.min}" style="width:80px"></label>`}
 <small>Найдено · ${list.length}. Предварительный отбор, без сертификации.</small>
 <div class="list">${list.map(({ r, h, i }) => btn("hit:" + r.id + ":" + i, r.name + " · " + (h.reason || h.type + " · " + f(h.a) + "–" + f(h.b) + " м"))).join("")}</div>`;
  }
  function passport(rs, r) {
    const h = state.interval;
    const rule = {
      Сужение: "ширина ≤ 25 м или потеря ≥ 20 %",
      Пологий: "0–2 %, от 10 м",
      Обратный: "ниже 0 %, от 10 м",
      Перелом: "изменение ≥ 5°",
      Поперечный: "модуль ≥ 8 %",
    };
    return `<div class="row"><select id="aw-route">${opts(Object.fromEntries(rs.filter((a) => !state.missing || !a.minimum).map((a) => [a.id, a.name + (a.queues.length > 1 ? " · общая" : "")])), r.id)}</select>
 <span style="border-left:6px solid ${colors[r.difficulty]};padding-left:6px">${names[r.difficulty] || "—"}</span></div>
 ${state.missing ? btn("routes", "Все трассы") : ""}
 <b>Паспорт трассы ${r.name} · ${f(r.ski)} м спуска</b>
 ${h ? `<div class="warn">${h.reason || h.type + " · " + f(h.value) + (h.type === "Сужение" ? " м" : h.type === "Перелом" ? "°" : " %") + " · " + (rule[h.type] || "окно " + h.d + " м")}<br>${f(h.a)}–${f(h.b)} м</div>${btn("back", "Назад к списку")}` : ""}
 ${profile(r)}
 <details><summary>Устойчивые уклоны · минимум / максимум</summary>${r.grades.map((g) => `<p>${g.d} м · ${f(g.min?.g)} / ${f(g.max?.g)} %</p>`).join("")}</details>
 ${btn("toggle", "Участки для проверки")}${state.checks ? checks(rs) : ""}`;
  }
  function scenarios(rs) {
    const d = state.scenario,
      n = flags(rs).length,
      m = flags(rs, d?.min).length;
    return `<h3>Локальный отбор</h3><p>Публикация · ${n} / выбор · ${m} / разница · ${signed(n, m)}</p><p>Минимальная длина участка меняет список проверок и отчёты. Геометрия и критерии не меняются.</p>
 <select id="aw-draft">${opts({ "": "Публикация", ...Object.fromEntries(drafts.map(({ d }) => [d.id, d.name + (d.revision === source.data.revision ? "" : " · другая ревизия")])) }, d?.id)}</select>
 <input id="aw-title" aria-label="Название" maxlength="48" value="${d?.name || "Вариант 1"}">
 <label>Длина от, м <input id="aw-limit" type="number" min="0" max="2000" value="${d?.min ?? 0}"></label>
 <div class="row">${btn("save", "Сохранить", "primary")}${d ? btn("copy", "Копия") + btn("json", "Экспорт JSON") + btn("reset", "К публикации") : ""}</div>
 ${btn("import", "Импорт JSON")}<input type="file" id="aw-import" hidden accept=".json">
 ${db && !db.persistent ? '<p class="warn">Хранение только в памяти</p>' : ""}`;
  }
  function reports(r) {
    return `<h3>Отчёты · ${r.name}</h3>
 <select id="aw-selection"><option value="one">Только ${r.name}</option><option value="all">${stages[state.stage]}</option></select>
 <label><input id="aw-detail" type="checkbox" checked> Сечения и проверки</label>
 <label><input id="aw-reference" type="checkbox" ${sectionReference(source.data, source.detail, r, state.station) ? "" : "disabled"}> Приложить ближайшее парное сечение · ${r.name} · станция ${f(state.station)} м</label>
 <small>Независимые расчёты из «Рельефа» в отчёт не входят.</small>
 ${!r.minimum ? '<p class="warn">Парные сечения не подтверждены</p>' : ""}
 ${btn("xlsx", "Экспорт Excel", "primary")}
 <select id="aw-view"><option value="none">PDF · без карты</option><option value="plan">Аналитическая схема · план</option><option value="camera">Текущий вид сцены</option></select>
 ${btn("exec", "Презентация проекта")}${btn("tech", "Инженерный отчёт")}${btn("pass", "Паспорт трассы PDF · " + r.name)}
 <small>Публикация · ${source.data.revision.slice(0, 12)}. Исторические насыпи не входят в расчёт.</small>`;
  }
  async function exportFile(type) {
    if (job) return;
    job = new AbortController();
    try {
      const r = selected(),
        ids =
          type === "pass" || $("#selection").value === "one"
            ? [r.id]
            : rows().map((a) => a.id);
      const stage = state.stage,
        detail = $("#detail").checked,
        view = $("#view").value;
      const d = state.scenario,
        data = scoped(source.data, d),
        label = d
          ? "Локальный сценарий · " + d.name + " · от " + f(d.min) + " м"
          : "";
      let reference = null;
      if ($("#reference").checked) {
        reference = sectionReference(data, source.detail, r, state.station);
        if (!reference || !ids.includes(r.id)) throw Error("Сечение недоступно");
      }
      // Legacy exporters compare serialized maps. Align key order only after verification.
      const published = source.detail;
      const verified = samePublication(data.hashes, published?.hashes);
      if (detail && !verified) throw Error("Источники сечений не подтверждены");
      const sections = verified ? { ...published, hashes: data.hashes } : published;
      notify("Подготовка…");
      let result;
      if (type === "xlsx") {
        const tables = prepare(data, {
          stage,
          ids,
          detail: sections,
          include: [
            "routes",
            "grades",
            "sources",
            "methods",
            ...(detail ? ["hits", "width"] : []),
          ],
        });
        if (reference) tables[0].values.push(...reference);
        if (label) tables[0].values.push(["Отбор", label]);
        result = await runWorker(
          "../experiments/export188/worker.mjs",
          tables,
          job.signal,
        );
      } else {
        const opt = {
          type,
          stage,
          ids,
          focus: [r.id],
          view,
          size: type === "exec" ? "slides" : "a4",
          checks: detail,
          profiles: true,
          cross: detail,
          tables: true,
          methods: type === "tech",
          classes: true,
          label,
          reference,
        };
        if (view === "camera") {
          host.render();
          opt.photo = scene.capture();
        }
        result = await runWorker(
          "../experiments/reports192/compose.mjs",
          { data, detail: sections, paths: source.paths, opt },
          job.signal,
        );
      }
      if (!result.bytes?.byteLength) throw Error("Пустой файл отчёта");
      save(
        result.bytes,
        "Светлое_" +
          (d ? "локальный_" : "") +
          (ids.length === 1 ? r.name : stage) +
          "_" +
          type +
          (type === "xlsx" ? ".xlsx" : ".pdf"),
      );
      notify("Файл подготовлен");
    } finally {
      job = null;
    }
  }
  function draw(focus) {
    if (panel.hidden) return;
    const { tab, stage, scenario, collapsed } = state;
    // Rebuilding innerHTML destroys the inspector browsing context and worker.
    if (preserveInspector(root, tab, collapsed)) return;
    const rs = source && rows(),
      r = source && selected();
    const body =
      tab === 6 ? terrain(r) : tab === 1
        ? ""
        : tab === 3
          ? `<h3>Исторические насыпи</h3><p>Один ракурс · варианты H. Для углов и исходных данных откройте «Насыпи».</p><div class="row">${btn("variant:0", "Этап 1")}${btn("variant:1", "А · 1")}${btn("variant:2", "Б · 2")}</div>${btn("pose", "Запомнить ракурс")}${rs ? metric("routes", "Трассы · очередь 1 → 2", signed(available(source.data, "queue1").length, available(source.data, "queue2").length)) : ""}`
          : !source
            ? error
              ? btn("retry", "Повторить загрузку")
              : "Проверяем оси и сечения…"
            : tab === 0
              ? summary(rs)
              : tab === 2
                ? passport(rs, r)
                : tab === 4
                  ? scenarios(rs)
                  : reports(r);
    panel.classList.toggle("aw-mounds", tab === 1 && !collapsed);
    root.innerHTML = `<header><strong>АНАЛИЗ · ${tabs[tab]}</strong><span>${btn("collapse", collapsed ? "+" : "−")} ${btn("close", "×")}</span></header>
 ${scenario ? `<b>Локально · ${scenario.name} · от ${f(scenario.min)} м</b>` : ""}
 ${
   collapsed
     ? ""
     : `<nav>${tabs.map((t, i) => `<button data-act="tab:${i}" aria-pressed="${tab === i}">${t}</button>`).join("")}</nav>
 ${tab !== 1 && tab !== 3 && tab !== 6 ? `<div class="row"><select id="aw-stage">${opts(stages, stage)}</select>${r ? btn("routes", r.name) : ""}</div>` : ""}
 <main>${body}</main><output></output>`
 }`;
    if (error)
      notify(
        "Не удалось проверить публикацию. " +
          (error.includes("ревизи")
            ? error
            : "Проверьте доступность и версию данных."),
      );
    if ((tab === 2 || tab === 6) && r && !collapsed) inspect(focus);
  }
  async function act(action) {
    const [a, k, i] = action.split(":");
    if (a === "terrain") {
      const area = root.querySelector("#aw-terrain");
      if (!area || !tools[k] || area.dataset.tool === k) return;
      const [path, title] = tools[k];
      const frame = document.createElement("iframe");
      frame.title = title;
      frame.src = new URL("../experiments/" + path + "/index.html", import.meta.url);
      frame.style.cssText = "width:100%;height:65dvh;border:0";
      for (const button of root.querySelectorAll('[data-act^="terrain:"]'))
        button.setAttribute("aria-pressed", String(button.dataset.act === action));
      area.dataset.tool = k;
      const stop = document.createElement("button");
      stop.type = "button";
      stop.textContent = "Закрыть инструмент и сбросить данные";
      stop.addEventListener("click", () => {
        if (area.querySelector("iframe") !== frame) return;
        // Removing the browsing context triggers the inspectors' pagehide cleanup.
        area.replaceChildren();
        delete area.dataset.tool;
        const opener = root.querySelector('[data-act="terrain:' + k + '"]');
        opener?.setAttribute("aria-pressed", "false");
        opener?.focus();
      }, { once: true });
      // Keep the bookmark local to this inspector. Never move the camera on mode exit.
      const entry = scene.pose?.();
      area.replaceChildren(stop, frame);
      if (entry && scene.apply) {
        const back = document.createElement("button");
        back.type = "button";
        back.textContent = "Вернуть ракурс при открытии инструмента";
        back.addEventListener("click", () => {
          if (!panel.hidden && frame.isConnected && area.querySelector("iframe") === frame)
            scene.apply(entry);
        });
        frame.before(back);
      }
      return;
    }
    if (a === "tab") return go(+k);
    if (a === "close") return close();
    if (a === "retry") return acquire();
    if (a === "collapse") state.collapsed = !state.collapsed;
    if (a === "pose") {
      pose = scene.pose();
      return notify("Ракурс сохранён");
    }
    if (a === "variant") {
      const b = document.querySelector('[data-mound-variant="' + k + '"]');
      if (b.disabled) return notify("Вариант пока недоступен");
      b.click();
      scene.apply(pose);
      return notify("Выбран вариант · " + b.textContent.trim());
    }
    if (["checks", "routes", "missing"].includes(a)) {
      state.missing = a === "missing";
      state.checks = a === "checks";
      state.scope = state.checks ? "all" : "one";
      state.evidence = "flag";
      state.type = "";
      state.min = 0;
      if (state.missing) {
        const r = rows().find((r) => !r.minimum);
        if (!r) return notify("Все пары подтверждены");
        select(r.id);
      }
      return go(2);
    }
    if (a === "toggle") state.checks = !state.checks;
    if (a === "hit") {
      const prior = { ...state },
        h = rows().find((r) => r.id === k).hits[i];
      if (state.stage === "all") {
        const r = rows().find((r) => r.id === k);
        state.stage = r.queues.includes(host?.current())
          ? host.current()
          : r.queues[0];
        if (host) {
          await host.layer(state.stage);
          active(true);
        }
      }
      select(k);
      previous = {
        stage: prior.stage,
        route: prior.route,
        station: prior.station,
        interval: null,
        checks: true,
        scope: prior.scope,
        evidence: prior.evidence,
        type: prior.type,
        min: prior.min,
      };
      state.interval = h;
      state.station = h.s ?? (h.a + h.b) / 2;
      panel.scrollTop = 0;
      return draw(true);
    }
    if (a === "back" && previous) {
      Object.assign(state, previous);
      previous = null;
      scene.restore();
    }
    if (a === "restore") return scene.restore();
    if (a === "focus" || a === "station") return inspect(a);
    if (a === "reset") state.scenario = null;
    if (a === "import") return $("#import").click();
    if (a === "json")
      return save(JSON.stringify(state.scenario), "Сценарий.json");
    if (a === "save" || a === "copy") {
      if (!db) throw Error("Хранилище ещё не готово");
      const d = validate({
        version: 1,
        id:
          a === "copy"
            ? crypto.randomUUID()
            : state.scenario?.id || crypto.randomUUID(),
        revision: source.data.revision,
        name: $("#title").value.trim() + (a === "copy" ? " копия" : ""),
        min: $("#limit").valueAsNumber,
      });
      await persist(d);
    }
    if (["pass", "tech", "exec", "xlsx"].includes(a)) return exportFile(a);
    draw();
  }
  async function persist(d) {
    if (d.revision !== source.data.revision) throw Error("Другая ревизия");
    await db.save(d, drafts.find((row) => row.d.id === d.id)?.token);
    drafts = (await db.list()).rows;
    state.scenario = d;
  }
  async function change(t) {
    const v = t.value;
    switch (t.id.slice(3)) {
      case "stage":
        if (state.tab === 5) scene.restore();
        if (host && v.startsWith("queue")) {
          if (!(await host.layer(v))) throw Error("Очередь недоступна");
          active(true);
        }
        state.stage = v;
        state.missing = false;
        if (source && !selected()) select(rows()[0].id);
        previous = null;
        state.interval = null;
        break;
      case "route":
        select(v);
        return draw(true);
      case "scope":
      case "type":
      case "evidence":
        state[t.id.slice(3)] = v;
        break;
      case "min":
        state.min = Math.max(0, +v);
        break;
      case "draft": {
        const d = drafts.find((row) => row.d.id === v)?.d;
        if (d && d.revision !== source.data.revision)
          throw Error("Другая ревизия сценария");
        state.scenario = d;
        break;
      }
      case "import": {
        const file = t.files[0];
        if (!file || file.size > 16384) throw Error("Проверьте размер JSON");
        const d = validate(JSON.parse(await file.text()));
        await persist({ ...d, id: crypto.randomUUID() });
        break;
      }
      default:
        return;
    }
    draw();
  }
  root.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (b) act(b.dataset.act).catch((e) => notify(e.message));
    if (e.target.closest("#aw-profile")) {
      const rect = $("#profile").getBoundingClientRect();
      $("#station").value =
        (selected().length * (e.clientX - rect.left)) / rect.width;
      root.oninput({ target: $("#station") });
    }
  };
  root.oninput = ({ target: t }) => {
    if (t.id === "aw-station") {
      state.station = +t.value;
      inspect();
    }
  };
  root.onchange = (e) => change(e.target).catch((e) => notify(e.message));
  const lifetime = new AbortController(),
    signal = lifetime.signal;
  let initial;
  const toggle = document.querySelector("#moundAnalysisToggle");
  function active(on) {
    toggle.classList.toggle("active", on);
    toggle.setAttribute("aria-expanded", String(on));
    document.querySelector("#overviewMode")?.classList.toggle("active", !on);
  }
  function close() {
    root.querySelector("#aw-terrain")?.remove();
    if (!host) return document.querySelector("#moundAnalysisClose").click();
    if (!initial) return;
    const before = initial;
    initial = null;
    host.mounds().close();
    panel.hidden = true;
    active(false);
    scene.forget();
    if (host.current() !== before.layer) host.layer(before.layer);
    scene.apply(before.pose);
    state.tab = 0;
    state.collapsed = false;
    state.interval = null;
    previous = null;
    state.missing = false;
  }
  if (host) {
    for (const [id, stage] of [
      ["sceneLayerQueue1", "queue1"],
      ["sceneLayerQueue2", "queue2"],
    ]) {
      document.getElementById(id)?.addEventListener(
        "click",
        (e) => {
          if (!initial || e.ctrlKey || host.mounds().isOpen()) return;
          e.stopImmediatePropagation();
          change({ id: "aw-stage", value: stage }).catch((e) =>
            notify(e.message),
          );
        },
        { capture: true, signal },
      );
    }
    toggle.addEventListener(
      "click",
      async (e) => {
        e.stopImmediatePropagation();
        if (initial) return close();
        await host.overview();
        initial = { layer: host.current(), pose: scene.pose() };
        state.stage = initial.layer === "queue2" ? "queue2" : "queue1";
        if (source && !selected()) select(rows()[0].id);
        panel.hidden = false;
        active(true);
      },
      { capture: true, signal },
    );
    for (const id of [
      "overviewMode",
      "optimizerToggle",
      "skierMode",
      "droneModeButton",
      "moundAnalysisClose",
      "sceneLayerOriginal",
    ])
      document
        .getElementById(id)
        ?.addEventListener("click", close, { capture: true, signal });
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") close();
      },
      { signal },
    );
    scene.pick((find) => {
      if (!initial || ![2, 6].includes(state.tab) || !source) return;
      if (state.tab === 6 && (state.collapsed || root.querySelector("#aw-terrain iframe"))) return;
      const hit = find(rows(), source.paths);
      if (hit) {
        select(hit.id);
        state.missing = false;
        state.station = hit.s;
        draw();
      }
    }, signal);
  }
  const observer = new MutationObserver(sync);
  function sync() {
    if (panel.hidden) {
      root.querySelector("#aw-terrain")?.remove();
      if (host && initial) close();
      epoch++;
      loading?.abort();
      loading = null;
      job?.abort();
      scene.forget();
      return;
    }
    draw();
    acquire();
    if (!db)
      storage()
        .then(async (store) => {
          db = store;
          drafts = (await db.list()).rows;
          if (state.tab === 4) draw();
        })
        .catch(() => notify("Хранилище недоступно"));
  }
  observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  if (!panel.hidden) sync();
  function invalidate() {
    root.querySelector("#aw-terrain")?.remove();
    if (initial) close();
    epoch++;
    loading?.abort();
    job?.abort();
    source = loading = error = null;
    state.scenario = null;
    select(null);
  }
  return {
    invalidate,
    dispose() {
      invalidate();
      lifetime.abort();
      observer.disconnect();
      loading?.abort();
      job?.abort();
      scene.restore();
      root.remove();
      css.remove();
    },
  };
}
