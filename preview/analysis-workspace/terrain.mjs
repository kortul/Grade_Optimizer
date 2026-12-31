import {
  point,
  at,
  len,
  method,
  reopen,
} from "../experiments/sections184/core.mjs";
import {
  chart,
  fit,
  summary,
  warning,
  read,
  sheet,
  csv,
  fmt,
} from "../experiments/sections184/chart.mjs";

export function projectStation([a, b], p) {
  const distance = len([a, b]);
  return Math.max(
    0,
    Math.min(
      distance,
      ((b[0] - a[0]) * (p[0] - a[0]) + (b[1] - a[1]) * (p[1] - a[1])) /
        distance,
    ),
  );
}
export function calculations(create) {
  let worker,
    seq = 0;
  return {
    run(input, receive) {
      worker ??= create();
      const token = ++seq;
      worker.onmessage = ({ data }) => {
        if (data.seq === seq && token === seq) receive(data);
      };
      worker.onerror = () => {
        if (token === seq) receive({ error: "Ошибка вычисления" });
      };
      worker.postMessage({ ...input, seq });
    },
    invalidate() {
      seq++;
    },
    cancel() {
      seq++;
      worker?.terminate();
      worker = null;
    },
  };
}

export function terrainTools(scene, save) {
  const view = scene.terrain;
  const jobs = calculations(
    () =>
      new Worker(new URL("./terrain-worker.mjs", import.meta.url), {
        type: "module",
      }),
  );
  let controller,
    root,
    tool,
    pair,
    tolerance = 0.1,
    id = 1,
    map,
    pick,
    profile,
    station = 0,
    start,
    drawing = false,
    entry,
    enabled;
  const $ = (s) => root.querySelector(s);
  function suspend() {
    controller?.abort();
    view?.clear();
    enabled = false;
  }
  function dispose() {
    suspend();
    jobs.cancel();
    root = null;
    map = pick = profile = start = null;
    drawing = false;
  }
  function request(input, done) {
    jobs.run({ id, reverse: pair?.reverse, ...input }, (data) => {
      if (!root) return;
      if (data.error) {
        $(".notice").textContent = data.error;
        return;
      }
      done(data);
    });
  }
  function cursor(s) {
    station = Math.max(0, Math.min(profile.a.L, s));
    const { a, b, line } = profile;
    const [x, z] = point(line, station),
      y = at(b, station) ?? at(a, station);
    $(".reading").textContent = read(profile, station);
    $(".plot #cursor").setAttribute("d", "M" + plot.X(station) + " 15V164");
    if (enabled) view?.mark(y === null ? null : [x, y, z]);
  }
  let plot;
  function renderProfile() {
    const div = $(".plot");
    plot = chart(profile, 500, 190, fit(profile, 500, 190));
    div.innerHTML = plot.svg;
    const svg = div.firstElementChild;
    svg.setAttribute("viewBox", "0 0 500 190");
    svg.onpointermove = (e) => {
      const rect = svg.getBoundingClientRect();
      cursor(plot.station((500 * (e.clientX - rect.left)) / rect.width));
    };
    $(".details").textContent = summary(profile) + " " + warning(profile);
    $(".exports").hidden = !profile.r.known;
    if (enabled) view?.section(profile);
    cursor(station);
  }
  function showPick() {
    const { x, z, a, b, d } = pick;
    $(".reading").textContent =
      "X " +
      fmt(x) +
      " · Z " +
      fmt(z) +
      " м · A " +
      fmt(a) +
      " м · B " +
      fmt(b) +
      " м · Δ " +
      fmt(d) +
      " м" +
      (d == null ? " · Нет однозначной пары" : "");
    if (tool === 0) {
      $(".pointCSV").hidden = false;
      $(".pointCSV").onclick = () =>
        save(
          "\ufeff" +
            [
              ...map.sources.map((m) => [m.label, m.revision, m.publication]),
              ["X, м", "Z, м", "A, м", "B, м", "Δ, м", "Статус"],
              [x, z, a, b, d, pick.state],
            ]
              .map((row) => row.join(";"))
              .join("\r\n"),
          "Светлое-точка.csv",
        );
    }
    if (enabled) view?.mark((b ?? a) == null ? null : [x, b ?? a, z]);
  }
  function select(p) {
    if (tool === 1 && !drawing && !profile) return;
    if (tool === 1 && drawing && start) {
      if (len([start, p]) < 0.1) return;
      const line = [start, p];
      drawing = false;
      start = null;
      $(".notice").textContent = "Расчёт…";
      request({ type: "cut", line }, (data) => {
        profile = data.profile;
        station = 0;
        $(".notice").textContent =
          "Щелчок по рельефу выбирает ближайшую станцию";
        renderProfile();
      });
    } else if (tool === 1 && profile && !drawing)
      cursor(projectStation(profile.line, p));
    else
      request({ type: "probe", p }, (data) => {
        pick = data.pick;
        showPick();
        if (tool === 1 && drawing) {
          if (pick.a == null && pick.b == null) return;
          start = p;
          $(".notice").textContent = "Выберите конец разреза";
        }
      });
  }
  function update() {
    if (!map) return;
    $(".source").dataset.revisions = JSON.stringify(map.sources);
    $(".source").textContent =
      map.sources
        .map((m) => m.label + " · " + m.revision.slice(0, 10))
        .join(" / ") +
      " · Шаг " +
      map.h +
      " м · Совместное покрытие прямоугольника " +
      fmt(map.percent, 1) +
      " %" +
      (tool === 0 && map.minimum != null
        ? " · Δ по сетке от " +
          fmt(map.minimum) +
          " до " +
          fmt(map.maximum) +
          " м"
        : "");
    $(".notice").textContent =
      tool === 1
        ? drawing
          ? start
            ? "Выберите конец разреза"
            : "Выберите начало разреза"
          : "Щелчок по рельефу выбирает ближайшую станцию"
        : "Щёлкните по рельефу для измерения";
    if (tool === 1 && profile) return renderProfile();
    if (enabled && tool !== 1) view?.paint(map, tool === 2, tolerance);
    if (pick) showPick();
    if (tool === 0 && map.peak) {
      $(".peak").hidden = false;
      $(".peak").textContent =
        "Уточнённый максимум Δ ≈ " + fmt(map.peak.d) + " м";
      $(".peak").onclick = () => {
        jobs.invalidate();
        pick = map.peak;
        showPick();
      };
    }
  }
  function resume() {
    if (enabled) return;
    enabled = true;
    controller = new AbortController();
    view?.listen((p) => {
      if (map) select(p);
    }, controller.signal);
    update();
  }
  function init(
    container,
    index,
    close,
    bookmark = scene.pose?.(),
    selection = null,
  ) {
    pair = selection;
    if (pair) id = pair.id;
    tolerance = 0.1;
    suspend();
    jobs.invalidate();
    tool = index;
    root = container;
    entry = bookmark;
    start = null;
    drawing = tool === 1 && !profile;
    root.innerHTML = `<div class="row"><button class="dismiss">Закрыть инструмент</button><button class="back">Вернуть ракурс</button></div>
 <select aria-label="Сетка сравнения"><option value="1">Склоны · очередь 1</option><option value="2">Склоны · очередь 2</option><option value="3">Исторический H · А</option><option value="4">Исторический H · Б</option></select>
 <small class="source"></small>
 ${tool === 2 ? "<b>Сохранность не рассчитана</b><span>Нет согласованных законченных поверхностей обеих очередей и границ террас. Бирюзовый — пара отметок, серый — нет пары. Это охват, а не сохранённая насыпь.</span>" : tool === 0 ? '<span>Δ = B − A, м · не объём работ</span><span class="key"><i>Минус</i><i class="neutral">±0,1</i><i>до 10</i><i>≥10</i><i>Нет пары</i></span><label>Допуск, м <select class="tol"><option>0.1</option><option>0.5</option><option>1</option></select></label><button hidden class="peak"></button>' : '<button class="draw">Новый разрез · две точки</button><button class="reopen">Открыть сохранённый разрез</button>'}
 <b class="notice">Проверка источников…</b><div class="plot"></div><span class="reading"></span><button hidden class="pointCSV">Точка · CSV</button><small class="details"></small>
 <div hidden class="exports"><button>CSV</button> <button>SVG</button> <button class="store">Сохранить</button></div>`;
    $(".dismiss").onclick = close;
    $(".back").onclick = () => {
      if (container.isConnected && root === container && entry)
        scene.apply(entry);
    };
    $("select").hidden = !!pair;
    if (tool === 0)
      $(".tol").onchange = (e) => {
        e.stopPropagation();
        tolerance = +e.target.value;
        $(".neutral").textContent = "±" + fmt(tolerance, 1);
        update();
      };
    $("select").value = id;
    $("select").onchange = (e) => {
      e.stopPropagation();
      id = +e.target.value;
      dispose();
      init(container, index, close, bookmark, pair);
    };
    if (tool === 1) {
      $(".draw").onclick = () => {
        profile = pick = null;
        view?.clear();
        init(container, index, close, bookmark, pair);
      };
      const key =
        "svetloe.native.section." + id + (pair?.reverse ? ".reverse" : "");
      $(".store").onclick = (e) => {
        e.stopPropagation();
        try {
          localStorage.setItem('preview219:' + 
            key,
            JSON.stringify({
              sources: map.sources,
              method,
              line: profile.line,
            }),
          );
          $(".notice").textContent =
            "Разрез сохранён на устройстве для этой сетки";
        } catch {
          $(".notice").textContent = "Хранилище недоступно";
        }
      };
      $(".reopen").onclick = () => {
        if (!map) return;
        try {
          const saved = JSON.parse(localStorage.getItem('preview219:' + key));
          if (!saved) {
            $(".notice").textContent = "Нет разреза для этой сетки";
            return;
          }
          if (
            saved.sources.length !== 2 ||
            reopen(saved, map.sources) !== "current" ||
            saved.line.length !== 2 ||
            !saved.line.every(
              (p) =>
                Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
            ) ||
            len(saved.line) < 0.1
          )
            throw Error();
          profile = pick = null;
          view?.clear();
          init(container, index, close, bookmark, pair);
          start = saved.line[0];
          select(saved.line[1]);
        } catch {
          $(".notice").textContent = "Несовместимый разрез или редакция";
        }
      };
      $(".exports").onclick = (e) => {
        if (!profile || e.target.tagName !== "BUTTON") return;
        const svg = e.target.textContent === "SVG";
        save(
          (svg ? sheet : csv)(profile, "Светлое · " + profile.b.meta.label),
          "Разрез." + (svg ? "svg" : "csv"),
        );
      };
    }
    resume();
    if (!map)
      request({ type: "load" }, (data) => {
        map = data.map;
        update();
      });
  }
  return { init, update, resume, suspend, dispose };
}
