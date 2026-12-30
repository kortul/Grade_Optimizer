import { column, benches } from "./engine.mjs";
import { xy } from "../heatmap173/engine.mjs";
import { measure, point } from "../sections184/core.mjs";
const $ = (id) => document.getElementById(id),
  canvas = $("map"),
  ctx = canvas.getContext("2d");
const fmt = (x) =>
  Number.isFinite(x)
    ? x.toLocaleString("ru", { maximumFractionDigits: 2 })
    : "—";
const row = (name, x) =>
  '<div class="row"><span>' + name + "</span><b>" + x + "</b></div>";
const labels = [
  "Открыто",
  "Перекрыто",
  "Частично снято",
  "Снято полностью",
  "Выемка грунта",
  "Снятие и выемка",
  "Неоднозначно",
  "Нет данных",
];
const colors = [
  "#6ebbb4",
  "#eeb65d",
  "#df84b8",
  "#9859cc",
  "#70a5ed",
  "#f37765",
  "#fff1bb",
  "#34485c",
];
const names = {
  F1: "Исходная насыпь",
  F2: "Итоговая насыпь",
  K: "Сохранено",
  E: "Повторная разработка",
  A: "Добавлено",
  C: "Выемка грунта",
  R: "Всего снято",
  D: "Разность",
  B: "Засыпка старой выемки",
  U: "Добавлено выше рельефа",
  Q1: "Исходная выемка",
  Q2: "Итоговая выемка",
};
let worker,
  g,
  t,
  real,
  selected,
  profile,
  line,
  manual,
  filter = -1,
  tilted = false,
  focus,
  screen = [],
  other;
const pick = (i) => column(g.a[i], g.first?.[i], g.b[i]);
function start() {
  worker?.terminate();
  g = t = profile = manual = focus = null;
  filter = -1;
  tilted = false;
  const id = $("source").value;
  real = !!+id;
  for (const k of [
    "point",
    "summary",
    "profile",
    "station",
    "terrace",
    "cards",
    "stamp",
    "legend",
    "meta",
  ])
    $(k).innerHTML = "";
  $("tools").hidden = real;
  $("bench").value = "";
  $("draw").textContent = "Две точки";
  $("tilt").textContent = "3D";
  for (const k of ["json", "csv", "tcsv", "svg"]) $(k).hidden = real;
  $("note").textContent = "Расчёт…";
  ctx.clearRect(0, 0, 1100, 570);
  worker = new Worker("./worker.mjs", { type: "module" });
  worker.onmessage = ({ data: d }) => {
    if (d.error || d.progress)
      return ($("note").textContent = d.error || d.progress);
    if (d.profile) {
      profile = d.profile;
      return chart();
    }
    g = d.g;
    t = d.report;
    other = d.other;
    selected = Math.floor(g.m * 0.31) * g.n + Math.floor(g.n * 0.195);
    if (real) selected = g.b.findIndex((y, i) => Number.isFinite(y - g.a[i]));
    $("note").textContent = real
      ? (+id > 2
          ? "Историческое исследование H. AA и AB не являются этапами. "
          : "Частичное покрытие склонов. ") +
        "Сравнение только с рельефом. Объёмы строительства недоступны."
      : "Учебные данные " +
        id +
        " · Оценка по сетке " +
        fmt(g.h) +
        " м. Это не объёмы Светлого. Физическое сохранение материала не подтверждено.";
    $("view").innerHTML = (
      real
        ? ["Отклонение от рельефа", "Рельеф", "Модель"]
        : [
            "Переходы",
            "Рельеф",
            "Первая очередь",
            "Вторая очередь",
            "Сохранённая насыпь",
            "Перекрытие",
            "Повторная разработка",
            "Добавление",
            "Разность",
            "Террасы",
            "Охват",
          ]
    )
      .map((v) => "<option>" + v + "</option>")
      .join("");
    $("meta").innerHTML =
      "<code>" +
      g.sources
        .map((s) => s.id + " · " + s.revision + " / " + s.publication)
        .join("<br>") +
      "</code>";
    $("stamp").textContent =
      "XZ · Y ↑ / 183.1 · " +
      g.sources.map((s) => s.id + " " + s.revision.slice(0, 12)).join(" / ") +
      " · центры ячеек · только общая область · история работ неизвестна";
    if (t) {
      const v = t.volumes,
        p = t.percentages;
      $("cards").innerHTML = [
        ["Сохранено", v.K, p.retained],
        ["Повторная разработка", v.E, p.removed],
        ["Перекрыто", t.areas[1], p.covered],
        ["Общий охват", t.valid, p.coverage],
      ]
        .map(
          ([s, x, y], i) =>
            "<div>" +
            s +
            "<strong>" +
            fmt(x) +
            (i < 2 ? " м³" : " м²") +
            "</strong><small>" +
            fmt(y) +
            " %</small></div>",
        )
        .join("");
      $("summary").innerHTML =
        "<h2>Баланс · м³</h2>" +
        Object.entries(names)
          .map(([k, n]) => row(n, fmt(v[k])))
          .join("") +
        (other != null
          ? row("Разработка в " + (id === "A" ? "Б" : "А"), fmt(other))
          : "") +
        "<h2>Площадь · м²</h2>" +
        labels.map((s, i) => row(s, fmt(t.areas[i]))).join("") +
        row("Открыто, %", fmt(p.exposed));
      request([
        [19.5, 0],
        [19.5, 64],
      ]);
    }
    inspect();
    paint();
  };
  worker.postMessage({ id, h: 0.5 });
}
function inspect() {
  if (!g || selected < 0) return;
  const i = selected,
    [x, z] = xy(g, i),
    q = pick(i);
  const ys = real ? [g.a[i], g.b[i]] : [g.a[i], g.first[i], g.b[i]];
  const titles = real
    ? ["Рельеф", "Модель"]
    : ["Рельеф", "Очередь 1", "Очередь 2"];
  const finite = ys.filter(Number.isFinite),
    lo = Math.min(...finite) - 1,
    hi = Math.max(...finite);
  $("point").innerHTML =
    row("X / Z", fmt(x) + " / " + fmt(z)) +
    "<h2>" +
    (real ? g.sources[1].id : labels[q.state]) +
    '</h2><svg viewBox="0 0 282 120">' +
    ys
      .map((y, j) => {
        const h = Number.isFinite(y) ? (72 * (y - lo)) / (hi - lo) : 0;
        return (
          '<rect x="' +
          (j * 94 + 20) +
          '" y="' +
          (93 - h) +
          '" width="54" height="' +
          h +
          '" fill="' +
          ["#9aabba", "#78dace", "#ffc065"][j] +
          '"/><text text-anchor="middle" fill="white" font-size="13" x="' +
          (j * 94 + 47) +
          '" y="' +
          (88 - h) +
          '">' +
          fmt(y) +
          '</text><text x="' +
          (j * 94 + 47) +
          '" y="112" fill="white" text-anchor="middle" font-size="12">' +
          titles[j] +
          "</text>"
        );
      })
      .join("") +
    "</svg><small>" +
    g.sources.map((s) => s.id).join(" / ") +
    " · шаг " +
    fmt(g.h) +
    " м</small>" +
    (real
      ? row("Δ", fmt(ys[1] - ys[0]))
      : Object.keys(names)
          .slice(0, 9)
          .map((k) => row(names[k], fmt(q[k])))
          .join(""));
  const r = t?.terraces.find((r) => x >= r.x && x < r.x + 3);
  $("terrace").innerHTML = r
    ? "<h2>" +
      r.id +
      " · очередь 1</h2>" +
      row("Ширина / отметка, м", "3 / " + fmt(r.elevation)) +
      row("План / поверхность, м²", "192 / 192") +
      row("Открыто / перекрыто, м²", r.exposed + " / " + r.covered) +
      row("Снижено / пропуск, м²", r.reduced + " / " + r.unknown) +
      row("Засыпка, м", fmt(r.min) + " … " + fmt(r.max)) +
      row("Снято, м³", fmt(r.E)) +
      "<small>Функция требует подтверждения</small>"
    : "";
}
function paint() {
  if (!g) return;
  const mode = $("view").selectedIndex,
    legend = real
      ? ["Совпадает", "Выше", "", "", "Ниже", "", "Неоднозначно", "Нет данных"]
      : labels;
  const scalar = mode === 1 || mode === 2 || (!real && mode === 3);
  const arr =
    mode === 1
      ? g.a
      : mode === 2 && !real
        ? g.first
        : mode === 3 || real
          ? g.b
          : g.first;
  const scale =
    Math.min(970 / g.n, (tilted ? 620 : 485) / g.m) * (focus ? 2 : 1);
  let min = Infinity,
    max = -Infinity;
  for (const y of arr)
    if (Number.isFinite(y)) {
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  const pos = (i) => {
    const u = ((i % g.n) - (focus?.[0] ?? g.n / 2)) * scale,
      v = (Math.floor(i / g.n) - (focus?.[1] ?? g.m / 2)) * scale;
    const h = Number.isFinite(arr[i]) ? (arr[i] - min) / (max - min || 1) : 0;
    return [
      550 + u + (tilted ? v * 0.29 : 0),
      285 + (tilted ? v * 0.54 + 78 - h * 156 : v),
      h,
    ];
  };
  ctx.fillStyle = "#0e1d2b";
  ctx.fillRect(0, 0, 1100, 570);
  screen = [];
  const opacity = $("alpha").value / 100,
    pattern = $("pattern").checked;
  for (let i = 0; i < arr.length; i++) {
    const [x, y, h] = pos(i);
    if (x < 0 || x > 1100 || y < 0 || y > 570) continue;
    const a = g.a[i],
      b = g.b[i],
      q = real ? null : pick(i);
    const state = real
      ? [a, b].includes(Infinity)
        ? 6
        : !Number.isFinite(b - a)
          ? 7
          : b > a
            ? 1
            : b < a
              ? 4
              : 0
      : q.state;
    let c = colors[state],
      value = 1;
    if (real && !scalar && state < 6)
      value = 0.32 + 0.68 * Math.min(Math.abs(b - a) / 35, 1);
    if (scalar)
      c = Number.isFinite(arr[i])
        ? "hsl(189 36% " + (25 + h * 52) + "%)"
        : colors[arr[i] === Infinity ? 6 : 7];
    else if (state < 6 && !real) {
      if (mode >= 4 && mode <= 8) {
        value = [q.K, q.A, q.E, q.A, Math.abs(q.D)][mode - 4];
        if (mode === 4) c = colors[0];
        if (mode === 7) c = colors[1];
        if (mode !== 5 && value)
          value = 0.32 + 0.68 * Math.min(value / (mode === 4 ? 15 : 6), 1);
      }
      if (
        mode === 9 &&
        !benches.some((l) => xy(g, i)[0] >= l && xy(g, i)[0] < l + 3)
      )
        value = 0;
      if (mode === 10) c = colors[0];
    }
    ctx.globalAlpha =
      (filter < 0 || filter === state ? opacity : 0.08) * (value || 0.09);
    ctx.fillStyle = c;
    ctx.fillRect(x - scale / 2, y - scale / 2, scale + 1, scale + 1);
    if (
      (pattern || state >= 6) &&
      ((i % g.n) + (state + 1) * Math.floor(i / g.n)) % (3 + state) === 0
    ) {
      ctx.fillStyle = "#101c28";
      ctx.fillRect(x, y, scale * 0.65, scale * 0.65);
    }
    screen.push([i, x, y]);
  }
  ctx.globalAlpha = 1;
  const project = ([x, z]) =>
    pos(
      Math.max(0, Math.min(g.m - 1, Math.round((z - g.z) / g.h))) * g.n +
        Math.max(0, Math.min(g.n - 1, Math.round((x - g.x) / g.h))),
    );
  if (!real && line) {
    ctx.beginPath();
    for (let j = 0; j <= 200; j++)
      ctx.lineTo(
        ...project(line[0].map((x, i) => x + ((line[1][i] - x) * j) / 200)),
      );
    ctx.lineWidth = 3;
    ctx.strokeStyle = "white";
    ctx.stroke();
  }
  if (selected >= 0) {
    const [x, y] = pos(selected);
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.strokeStyle = "#08121f";
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.font = "17px system-ui";
  ctx.fillStyle = "white";
  ctx.fillText(
    $("source").selectedOptions[0].text +
      "   /   " +
      $("view").value +
      "   ·   " +
      g.h +
      " м   /   " +
      (real ? "без объёмов" : "условная геометрия"),
    18,
    24,
  );
  $("legend").innerHTML = scalar
    ? "Высота от " + fmt(min) + " до " + fmt(max) + " м"
    : legend
        .map((l, i) =>
          l
            ? '<button data-i="' +
              i +
              '" class="' +
              (filter === i ? "active" : "") +
              '"><i style="background:' +
              colors[i] +
              '"></i>' +
              l +
              "</button>"
            : "",
        )
        .join("");
}
function request(l) {
  if (real || !g || Math.hypot(...l[0].map((x, i) => x - l[1][i])) < 0.01)
    return;
  line = l;
  profile = null;
  $("profile").innerHTML = "";
  $("station").textContent = "";
  worker.postMessage({ line });
  paint();
}
function chart() {
  const { L, pieces, areas, known } = profile;
  const X = (s) => 30 + (840 * s) / L,
    Y = (y) => 195 - (y - 90) * 5;
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 245" style="background:#0e1d2b"><text x="20" y="19" fill="white">Учебный разрез ' +
    g.sources[2].id +
    " · N / S1 / S2 · 183.1 · м</text>";
  for (const [l, r] of pieces) {
    const ranges = ([s, n, a, b]) => [
      [n, Math.max(n, Math.min(a, b))],
      [Math.max(n, a), Math.max(n, a, b)],
      [Math.max(b, n), Math.max(a, b, n)],
      [b, Math.max(b, Math.min(a, n))],
      [a, Math.max(a, Math.min(n, b))],
    ];
    const A = ranges(l),
      B = ranges(r);
    for (let j = 0; j < 5; j++) {
      const points = [
        ...A[j].map((y) => [X(l[0]), Y(y)]),
        ...B[j].reverse().map((y) => [X(r[0]), Y(y)]),
      ];
      svg +=
        '<polygon points="' +
        points.join(" ") +
        '" fill="' +
        colors[[0, 1, 2, 4, 3][j]] +
        '"/>';
    }
  }
  for (const [l, r] of pieces)
    for (let j = 1; j <= 3; j++)
      svg +=
        '<line x1="' +
        X(l[0]) +
        '" y1="' +
        Y(l[j]) +
        '" x2="' +
        X(r[0]) +
        '" y2="' +
        Y(r[j]) +
        '" stroke="' +
        ["", "#a4b4c9", "#fff", "#ffcd74"][j] +
        '" stroke-width="2"/>';
  for (let j = 0; j <= 5; j++)
    svg +=
      '<text x="' +
      X((L * j) / 5) +
      '" y="191" fill="#bfd2df" text-anchor="middle">' +
      fmt((L * j) / 5) +
      "</text>";
  svg +=
    '<text x="30" y="215" fill="white">N серый · S1 белый · S2 золотой　 |　 Пробелы ' +
    fmt(L - known) +
    " м　 |　 Площади, м²</text>";
  const titles = ["Осталось", "Новое выше N", "Снято", "Грунт", "Засыпка"];
  ["K", "U", "E", "C", "B"].forEach(
    (k, i) =>
      (svg +=
        '<text font-size="14" x="' +
        (30 + i * 173) +
        '" y="237" fill="' +
        colors[[0, 1, 2, 4, 3][i]] +
        '">' +
        titles[i] +
        " " +
        fmt(areas?.[k]) +
        "</text>"),
  );
  $("profile").innerHTML = svg + "</svg>";
  $("station").textContent =
    "Нажмите на профиль для измерения от начала разреза по S1.";
  $("profile").firstChild.onclick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect(),
      s = Math.max(
        0,
        Math.min(
          L,
          ((((e.clientX - rect.left) * 900) / rect.width - 30) * L) / 840,
        ),
      );
    const pair = pieces.find(([a, b]) => a[0] <= s && b[0] >= s);
    select(point(line, s));
    if (!pair) return ($("station").textContent = "Нет данных");
    const [a, b] = pair,
      ys = a.map((v, i) => v + ((b[i] - v) * (s - a[0])) / (b[0] - a[0]));
    const m = measure([0, pieces[0][0][2]], [s, ys[2]]);
    $("station").textContent =
      "Станция / N / S1 / S2, м　" +
      ys.map(fmt).join(" / ") +
      (pieces[0][0][0] === 0
        ? "　Хорда S1 " + fmt(m.length) + " м · " + fmt(m.angle) + "°"
        : "");
  };
}
function select([x, z]) {
  selected =
    Math.min(g.m - 1, Math.max(0, Math.round((z - g.z) / g.h))) * g.n +
    Math.min(g.n - 1, Math.max(0, Math.round((x - g.x) / g.h)));
  inspect();
  paint();
}
canvas.onclick = (e) => {
  if (!g) return;
  let best = Infinity;
  for (const [i, x, y] of screen) {
    const d = Math.hypot(
      x - (e.offsetX * 1100) / canvas.clientWidth,
      y - (e.offsetY * 570) / canvas.clientHeight,
    );
    if (d <= best) {
      selected = i;
      best = d;
    }
  }
  if (selected < 0 || best > 22) return;
  inspect();
  paint();
  if (manual) {
    manual.push(xy(g, selected));
    $("draw").textContent = "Вторая точка…";
    if (manual.length === 2) {
      request(manual);
      manual = null;
      $("draw").textContent = "Две точки";
    }
  }
};
$("draw").onclick = () => {
  manual = [];
  $("draw").textContent = "Первая точка…";
};
$("reverse").onclick = () => line && request([...line].reverse());
for (const [k, id] of [
  ["A", "bury"],
  ["E", "exc"],
])
  $(id).onclick = () => {
    if (!g) return;
    let best = -1;
    for (let i = 0; i < g.a.length; i++)
      if (pick(i)[k] > best) {
        selected = i;
        best = pick(i)[k];
      }
    const [x] = xy(g, selected);
    inspect();
    request([
      [x, 0],
      [x, 64],
    ]);
  };
benches.forEach((x, i) =>
  $("bench").add(new Option("M1-T" + (i + 1), x + 1.5)),
);
$("bench").onchange = (e) => {
  const x = +e.target.value;
  if (!x || !g) return;
  select([x, 20]);
  request([
    [x, 0],
    [x, 64],
  ]);
};
$("legend").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) {
    filter = filter === +b.dataset.i ? -1 : +b.dataset.i;
    paint();
  }
};
$("alpha").oninput = $("pattern").onchange = paint;
$("view").onchange = () => {
  filter = -1;
  paint();
};
$("tilt").onclick = () => {
  tilted = !tilted;
  $("tilt").textContent = tilted ? "План" : "3D";
  paint();
};
$("zoom").onclick = () => {
  if (g) {
    focus = [selected % g.n, Math.floor(selected / g.n)];
    paint();
  }
};
$("reset").onclick = () => {
  tilted = false;
  focus = null;
  filter = -1;
  $("tilt").textContent = "3D";
  paint();
};
function save(ext, data) {
  if (!data) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
  a.download = "demo183-" + $("source").value + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function table(rows) {
  const data = rows.map((r) => ({
    method: t.method,
    source: t.sources.map((s) => s.revision).join("/"),
    step: t.h,
    valid_m2: t.valid,
    total_m2: t.total,
    ...r,
  }));
  return (
    "\ufeff" +
    [Object.keys(data[0]), ...data.map(Object.values)]
      .map((r) => r.join(";"))
      .join("\r\n")
  );
}
$("json").onclick = () =>
  t && save("json", JSON.stringify({ ...t, profile }, null, 2));
$("csv").onclick = () =>
  t &&
  save(
    "csv",
    table(
      Object.entries(t.volumes).map(([k, m3]) => ({
        key: k,
        name: names[k],
        m3,
      })),
    ),
  );
$("tcsv").onclick = () => t && save("terraces.csv", table(t.terraces));
$("svg").onclick = () => profile && save("svg", $("profile").innerHTML);
$("png").onclick = () => g && canvas.toBlob((b) => save("png", b));
$("source").onchange = start;
addEventListener("pagehide", () => worker?.terminate());
start();
