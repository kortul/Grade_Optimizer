import "./jspdf.umd.min.js";
import { prepare, stages } from "../export188/report.mjs";
import { demo } from "../export188/extras.mjs";
import { colors, names, fmt } from "../passport170/model.js";
import { capture } from "./view.mjs";
const ink = "#123446",
  sea = "#006e70",
  muted = "#506878",
  rule = "#c8d8dc",
  rust = "#aa461c",
  paper = "#edf4f4";
const n = (x) => (typeof x === "number" ? fmt(x, 2) : (x ?? "—"));
async function compose({ data, detail, paths, opt: o }) {
  const teaching = o.type === "demo",
    pass = o.type === "pass",
    wide = o.size !== "a4",
    slides = o.size === "slides";
  const tables = teaching
    ? demo("comparison")
    : prepare(data, {
        ...o,
        detail,
        include: ["routes", "grades", "width", "hits", "methods", "sources"],
      });
  const rows = (name) => tables.find((t) => t.name === name)?.values || [];
  const summary = rows("Сводка").map((r) => r[1]),
    runs = rows("Трассы"),
    hits = rows("Участки для проверки");
  const flags = hits.filter((r) => r[6] != null && !r[2].startsWith("Уклон"));
  const selected = runs.map((r) => data.routes.find((a) => a.id === r[0]));
  const doc = new self.jspdf.jsPDF({
    unit: "pt",
    orientation: wide ? "landscape" : "portrait",
    format: slides ? [960, 540] : "a4",
    compress: true,
    floatPrecision: 3,
    putOnlyUsedFonts: true,
  });
  for (const weight of [400, 700]) {
    const response = await fetch(weight + ".ttf");
    if (!response.ok) throw Error("Нет шрифта");
    const bytes = new Uint8Array(await response.arrayBuffer());
    let str = "";
    for (let i = 0; i < bytes.length; i += 16000)
      str += String.fromCharCode(...bytes.slice(i, i + 16000));
    doc.addFileToVFS(weight + ".ttf", btoa(str));
    doc.addFont(weight + ".ttf", "Roboto", weight === 400 ? "normal" : "bold");
  }
  const W = doc.internal.pageSize.width,
    H = doc.internal.pageSize.height,
    M = 36,
    L = W - 2 * M,
    F = slides ? 14 : 11,
    B = H - 82,
    D = B - 106;
  const font = (size, bold) =>
    doc.setFont("Roboto", bold ? "bold" : "normal").setFontSize(size);
  function txt(
    x,
    y,
    v,
    size = F,
    color = ink,
    bold = false,
    align = "left",
    max = L,
  ) {
    font(size, bold);
    const str = String(v ?? "—"),
      w = doc.getTextWidth(str);
    if (w > max) doc.setFontSize((size * max) / w);
    doc.setTextColor(color).text(str, M + x, y, { align });
  }
  function line(x, y, a, b, color = rule, width = 0.6) {
    doc
      .setLineWidth(width)
      .setDrawColor(color)
      .line(M + x, y, M + a, b);
  }
  function rect(x, y, w, h, color) {
    doc.setFillColor(color).rect(M + x, y, w, h, "F");
  }
  let page = 0,
    section = 0;
  function start(title, kicker, continuation = false) {
    if (page++) doc.addPage();
    if (!continuation) section++;
    postMessage({ progress: "Вёрстка · лист " + page });
    txt(
      0,
      29,
      "С В Е Т Л О Е     /     " +
        (teaching ? "ДЕМО" : stages[o.stage].toUpperCase()),
      10,
      sea,
      true,
    );
    txt(
      L,
      29,
      String(section).padStart(2, "0") + "    /    " + kicker.toUpperCase(),
      10,
      muted,
      true,
      "right",
    );
    line(0, 40, L, 40, sea, 1);
    txt(0, 80, title, slides ? 31 : 25, ink, true);
  }
  function metrics(y, list) {
    const w = L / list.length;
    list.forEach(([label, value], i) => {
      txt(w * i, y, label, F - 1, muted, false, "left", w - 5);
      txt(w * i, y + 30, value, slides ? 26 : 21, ink, true, "left", w - 8);
    });
  }
  const palette = (label) =>
    colors[Object.keys(names).find((k) => names[k] === label)] || muted;
  async function image(group, y, height, view, stage = o.stage) {
    const sidebar = wide && group.length > 1,
      w = sidebar ? L * 0.66 : L;
    const jpg = await capture(group, paths, stage, view, w / height);
    doc.addImage(jpg, "JPEG", M, y, w, height);
    if (sidebar) {
      const x = w + 24;
      txt(x, y + 21, "Трассы по сложности", F + 1, ink, true);
      Object.entries(names).forEach(([k, label], i) => {
        const yy = y + height * (0.22 + i * 0.14);
        rect(x, yy - 9, 10, 10, colors[k]);
        txt(x + 20, yy, label);
        txt(
          L,
          yy,
          group.filter((r) => r.difficulty === k).length,
          F,
          ink,
          true,
          "right",
        );
      });
      line(x, y + 0.73 * height, L, y + 0.73 * height);
      txt(x, y + 0.84 * height, "Общие для очередей", F - 1, muted);
      txt(
        L,
        y + 0.84 * height,
        group.filter((r) => r.queues.length === 2).length,
        F,
        ink,
        true,
        "right",
      );
      txt(
        x,
        y + 0.96 * height,
        "Показаны только поверхности склонов",
        F - 2,
        muted,
        false,
        "left",
        L - x,
      );
    }
    txt(
      0,
      y + height + 17,
      {
        plan: "План",
        start: "Старт",
        end: "Финиш",
        hit: "Первый участок проверки",
        overview: "Обзор",
      }[view] +
        "   /   3D-модель склонов · оси по классу сложности · без масштаба",
      F - 2,
      muted,
    );
  }
  function chart(series, y, height, color, marks = []) {
    const values = series.map((x) => x[1]).filter(Number.isFinite),
      lo = Math.floor(Math.min(...values)),
      hi = Math.max(lo + 1, Math.ceil(Math.max(...values)));
    const length = series.at(-1)[0],
      X = (s) => 40 + (s / length) * (L - 61),
      Y = (v) => y + (height * (hi - v)) / (hi - lo);
    for (let i = 0; i <= 2; i++) {
      const val = lo + ((hi - lo) * i) / 2;
      line(40, Y(val), L - 21, Y(val));
      txt(33, Y(val) + 3, fmt(val), F - 2, muted, false, "right", 33);
    }
    if (lo < 0 && hi > 0) line(40, Y(0), L - 21, Y(0), muted);
    for (let i = 0; i <= 4; i++)
      txt(
        X((length * i) / 4),
        y + height + 16,
        fmt((length * i) / 4),
        F - 2,
        muted,
        false,
        "center",
      );
    for (const s of marks) line(X(s), y, X(s), y + height, "#da7c3d", 1);
    for (let i = 1; i < series.length; i++) {
      const [a, b] = series[i - 1],
        [u, v] = series[i];
      if ([b, v].every(Number.isFinite))
        line(X(a), Y(b), X(u), Y(v), color, 1.65);
      else rect(X(a), y, X(u) - X(a), height, "#ffd9bc");
    }
  }
  function table(title, sub, headers, values, widths, notes) {
    const step = slides ? 27 : 21,
      cap = Math.floor((D - 45) / step);
    for (let j = 0; j < values.length; j += cap) {
      start(title, sub, j > 0);
      const group = values.slice(j, j + cap);
      [headers, ...group].forEach((row, i) => {
        const y = 102 + i * step;
        if (!i || i % 2 === 0) rect(0, y, L, step, i ? paper : ink);
        let x = 0;
        row.forEach((v, k) => {
          let w = (L * widths[k]) / 100;
          txt(
            x + (k ? w - 6 : 6),
            y + step * 0.69,
            v,
            F - 1,
            i ? ink : "#ffffff",
            !i || !k,
            k ? "right" : "left",
            w - 10,
          );
          x += w;
        });
      });
      txt(0, B, notes, F - 1, muted);
    }
  }
  function profilePage(r) {
    const id = r[0],
      local = flags.filter((a) => a[0] === id);
    start("Трасса " + r[1] + "   /   " + r[5], id);
    metrics(108, [
      ["План, м", n(r[6])],
      ["Спуск, м", n(r[7])],
      ["Перепад, м", n(r[8])],
      ["Средний уклон", n(r[11]) + " %"],
    ]);
    txt(0, 170, "Отметка, м    /    расстояние от старта, м", F, sea, true);
    const h = (B - 316) * 0.86;
    chart(
      paths[id].map((p) => [p[3], p[1]]),
      185,
      h,
      palette(r[5]),
      local.map((x) => x[3]),
    );
    txt(
      0,
      185 + h + 37,
      "Старт " +
        n(r[9]) +
        " м     /     Финиш " +
        n(r[10]) +
        " м     /     Оранжевые линии показывают начало участков для проверки.",
      F - 2,
      muted,
    );
    const grades = rows("Продольные уклоны").filter((a) => a[0] === id);
    const lim = Math.max(1, ...grades.map((a) => Math.abs(a[7] || 0)));
    txt(
      0,
      B - 85,
      "Уклон, %    /    минимум и максимум по длине окна · плюс означает спуск",
      F,
      sea,
      true,
    );
    grades.forEach((g, i) => {
      const x = (Math.floor(i / 2) * L) / 3,
        y = B - 59 + 24 * (i % 2),
        zero = x + L * 0.16;
      txt(x, y, i % 2 ? "макс." : g[2] + " м · мин.", F - 1, muted);
      line(zero, y - 11, zero, y + 3, muted);
      if (Number.isFinite(g[7]))
        line(
          zero,
          y - 4,
          zero + (L * 0.052 * g[7]) / lim,
          y - 4,
          i % 2 ? sea : ink,
          5,
        );
      txt(x + L * 0.305, y, n(g[7]), F - 1, ink, true, "right");
    });
    txt(
      0,
      B,
      (r[4] === "Да" ? "Общая трасса · очереди 1 и 2" : r[2]) +
        "   /   Покрытие оси: " +
        r[16] +
        "   /   " +
        (r[13] == null
          ? "Ширина не подтверждена"
          : "Мин. ширина " + n(r[13]) + " м"),
      F - 1,
      r[13] == null ? rust : muted,
    );
  }
  function crossPage(r) {
    const sec = rows("Ширина и поперечный уклон").filter((a) => a[0] === r[0]);
    if (!sec.length) return;
    start("Поперечные сечения   /   " + r[1], r[0]);
    const low = sec.reduce((a, b) => (a[3] < b[3] ? a : b));
    metrics(110, [
      ["Минимум, м", n(r[13])],
      ["Станция минимума, м", n(low[2])],
      ["Максимум, м", n(r[14])],
      ["Пар сечений", sec.length],
    ]);
    const h = (B - 288) / 2;
    for (const [i, col] of [3, 7].entries()) {
      let y = 172 + i * (h + 55);
      txt(
        0,
        y,
        i
          ? "Поперечный уклон, %    /    плюс означает падение вправо"
          : "Ширина, м    /    оранжевая линия отмечает минимум",
        F,
        sea,
        true,
      );
      chart(
        sec.map((a) => [a[2], a[col]]),
        y + 16,
        h,
        i ? ink : sea,
        [low[2]],
      );
    }
    txt(
      0,
      B,
      "Расстояние от старта, м. Падение измерено между границами по ходу спуска.",
      F - 1,
      muted,
    );
  }
  if (teaching) {
    start("Сравнение вариантов А и Б", "Учебный пример");
    txt(
      0,
      115,
      "Синтетические объёмы · очередь 1 · эти значения не относятся к проекту «Светлое».",
      F,
      rust,
      true,
    );
    tables[0].values.forEach(([label, a, b, d, p, unit], i) => {
      const y = 159 + (i * D) / 3;
      txt(0, y, label, F + 3, ink, true);
      for (const [j, value] of [a, b].entries()) {
        txt(0, y + 24 + j * 20, (j ? "Б    " : "А    ") + value + " " + unit);
        rect(85, y + 14 + j * 20, value * L * 0.0032, 10, j ? sea : muted);
      }
      txt(
        L,
        y + 29,
        (d > 0 ? "+" : "") +
          d +
          " " +
          unit +
          "    /    " +
          (p == null
            ? "База 0 · процент не определён"
            : (p > 0 ? "+" : "") + n(p) + " %"),
        F,
        ink,
        true,
        "right",
      );
    });
  } else {
    const first = runs[0],
      hero = selected;
    start(
      pass
        ? "Паспорт трассы " + first[1]
        : o.type === "exec"
          ? "Светлое   /   Горнолыжные трассы"
          : "Светлое   /   Инженерный отчёт",
      pass ? first[0] : "Ленинградская область",
    );
    const brief = pass
      ? first[5] +
        "   /   " +
        (first[4] === "Да" ? "Общая трасса · очереди 1 и 2" : first[2]) +
        "   /   " +
        (first[13] == null
          ? "Нет подтверждённой пары границ по всей оси"
          : "Парные сечения: " + first[15])
      : summary[2] + "   /   Уникальные трассы: " + summary[6];
    txt(0, 109, brief, F, pass && first[13] == null ? rust : sea, true);
    if (o.photo) { const props=doc.getImageProperties(o.photo), scale=Math.min(L/props.width,(B-170)/props.height); doc.addImage(o.photo,"JPEG",M,128,props.width*scale,props.height*scale); }
    else if (o.view !== "none") await image(hero, 128, B - 170, o.view);
    else
      metrics(180, [
        ["Длина в плане, м", n(summary[11])],
        ["Длина спуска, м", n(summary[12])],
      ]);
    const groups = [...new Set(flags.map((a) => a[2]))]
      .map((type) => flags.filter((a) => a[2] === type))
      .sort((a, b) => b.length - a.length);
    if (pass) {
      const listed = flags.slice(0, 3);
      txt(
        0,
        B - 1,
        "Участки для проверки: " +
          flags.length +
          "    /    Первые в перечне: " +
          listed.map((a) => a[2] + " с " + fmt(a[3]) + " м").join("   ·   "),
        F - 1,
        ink,
        true,
      );
    } else {
      start("Состав выбранной сети", "Показатели");
      metrics(120, [
        ["Уникальные трассы", summary[6]],
        ["В плане, м", n(summary[11])],
        ["Длина спуска, м", n(summary[12])],
      ]);
      txt(0, 198, "Доступность по очередям", F + 2, sea, true);
      [
        [8, "Первая очередь"],
        [9, "Вторая очередь"],
        [10, "В обеих очередях"],
      ].forEach(([k, label], i) => {
        const y = 237 + (i * (D - 152)) / 3;
        txt(0, y, label);
        rect(L * 0.28, y - 12, L * 0.59, 14, paper);
        rect(
          L * 0.28,
          y - 12,
          (L * 0.59 * summary[k]) / summary[6],
          14,
          i === 2 ? rust : sea,
        );
        txt(L, y, summary[k], F + 3, ink, true, "right");
      });
      txt(
        0,
        B,
        "Общие трассы входят в обе очереди. В суммарной длине каждая ось учтена один раз.",
        F,
        muted,
      );
      if (o.maps)
        for (const [q, label] of [
          ["queue1", "Первая очередь"],
          ["queue2", "Вторая очередь"],
        ]) {
          if (!["all", q, "shared"].includes(o.stage)) continue;
          const part = selected.filter((r) => r.queues.includes(q));
          if (!part.length) continue;
          start(label + "   /   Трассы: " + part.length, "Доступность");
          await image(part, 102, D - 18, "plan", q);
        }
      if (o.classes) {
        start("Сложность трасс", "Распределение");
        txt(
          0,
          117,
          "Доля суммарной длины спуска по классу всей трассы",
          F,
          muted,
        );
        Object.values(names).forEach((label, i) => {
          const set = runs.filter((a) => a[5] === label),
            sum = set.reduce((v, r) => v + r[7], 0),
            share = summary[12] ? sum / summary[12] : null,
            y = 159 + (i * (D - 56)) / 4;
          txt(0, y, label, F, ink, true);
          txt(
            L,
            y,
            "Трассы: " +
              set.length +
              "   /   " +
              n(sum) +
              " м   /   " +
              (share == null ? "—" : n(100 * share) + " %"),
            F,
            ink,
            false,
            "right",
          );
          rect(0, y + 12, L, 9, paper);
          if (share) rect(0, y + 12, L * share, 9, palette(label));
        });
        txt(
          0,
          B,
          "Класс определён для " +
            runs.filter((a) => a[5]).length +
            " из " +
            runs.length +
            " трасс. Длины отдельных уклонов внутри трассы не выделены.",
          F - 1,
          muted,
        );
      }
      if (o.checks) {
        start("Участки для проверки", "Предварительный анализ");
        metrics(115, [
          ["Участки", flags.length],
          ["Трассы с участками", new Set(flags.map((a) => a[0])).size],
          ["Нет измерения", hits.filter((a) => a[6] == null).length],
        ]);
        groups.forEach((a, i) => {
          const y = 191 + (i * (D - 118)) / groups.length;
          txt(0, y, a[0][2], F, ink, true);
          txt(L * 0.27, y, a[0][8], F - 1, muted, false, "left", L * 0.58);
          txt(L, y, a.length, F, sea, true, "right");
          line(0, y + 10, L, y + 10);
        });
        txt(
          0,
          B,
          "Экстремумы уклонов и строки без измерений исключены из числа участков. Один участок может требовать нескольких проверок.",
          F - 1,
          muted,
        );
      }
      start("Покрытие измерений", "Границы трасс");
      metrics(122, [
        ["С парными сечениями", summary[13]],
        ["Без подтверждённой пары", summary[14]],
      ]);
      rect(0, 184, L, 15, "#edc3ac");
      rect(0, 184, (L * summary[13]) / summary[6], 15, sea);
      txt(
        0,
        241,
        summary[14]
          ? "Проверить границы перед оценкой ширины и поперечного уклона"
          : "Парные сечения доступны для всей выборки",
        F + 1,
        ink,
        true,
      );
      font(F, false);
      doc.setTextColor(rust).text(
        doc.splitTextToSize(
          runs
            .filter((a) => a[13] == null)
            .map((a) => a[1] + " (" + a[3].replace(" ", "") + ")")
            .join("     ") || " ",
          L,
        ),
        M,
        279,
      );
      if (wide) {
        line(0, 348, L, 348);
        txt(
          0,
          376,
          "Для оценки земляных работ нужны варианты Maya на общей базовой поверхности.",
          F,
          ink,
          true,
        );
        txt(
          0,
          401,
          "До получения географической и высотной привязки используйте только местные отметки.",
          F,
          muted,
        );
      }
      if (!wide) {
        txt(0, 408, "Что проверить до согласования", F + 3, ink, true);
        const notes = [
          "Сверить принадлежность одноимённых трасс по очереди и коду оси.",
          summary[14]
            ? "Запросить недостающие парные границы для трасс из списка."
            : "Проверить привязку крайних сечений к началу и концу оси.",
          "Запросить вертикальную привязку перед использованием абсолютных отметок.",
          "Для сравнения объёмов получить из Maya варианты с единой базовой поверхностью.",
        ];
        notes.forEach((v, i) => {
          line(0, 432 + i * 62, L, 432 + i * 62);
          txt(0, 459 + i * 62, "0" + (i + 1), F, sea, true);
          font(F, false);
          doc
            .setTextColor(ink)
            .text(doc.splitTextToSize(v, L - 48), M + 40, 459 + i * 62);
        });
      }
      txt(
        0,
        B,
        "В скобках указаны очереди. Пропуски не означают нулевую ширину.",
        F,
        muted,
      );
    }
    const registry = () => {
      if (o.tables && !pass)
        table(
          "Ведомость трасс",
          "Размеры",
          [
            "Код",
            "Класс",
            "План, м",
            "Спуск, м",
            "Перепад, м",
            "Мин. шир., м",
            "Пар",
          ],
          runs.map((a) => [
            a[1] + " / " + a[3],
            a[5],
            ...a.slice(6, 9).map(n),
            n(a[13]),
            a[13] == null ? "—" : a[15],
          ]),
          [14, 15, 14, 14, 15, 17, 11],
          "После кода указаны очереди. Прочерк означает отсутствие подтверждённых измерений.",
        );
    };
    if (!o.before) registry();
    for (const r of runs.filter((a) => pass || o.focus.includes(a[0]))) {
      if (o.profiles) profilePage(r);
      if (o.cross) crossPage(r);
    }
    if (o.before) registry();
    if (!pass && o.checks && !o.detail && o.type === "tech") {
      const sample = flags.filter((a) => o.focus.includes(a[0]));
      table(
        "Проверка выбранных трасс",
        "Участки профилей",
        ["Код", "Признак", "От, м", "До, м", "Значение", "Критерий"],
        sample.map((a) => [
          a[1] + " / " + runs.find((r) => r[0] === a[0])[3],
          a[2],
          n(a[3]),
          n(a[4]),
          n(a[6]) + " " + a[7],
          a[8],
        ]),
        [12, 17, 12, 12, 15, 32],
        "Станции отсчитываются от старта. Геометрия пересечений не проверена.",
      );
    }
    if (o.detail && !pass) {
      table(
        "Участки для проверки",
        "Станции",
        ["Код", "Признак", "От, м", "До, м", "Значение", "Критерий"],
        flags.map((a) => [
          a[1] + " / " + runs.find((r) => r[0] === a[0])[3],
          a[2],
          n(a[3]),
          n(a[4]),
          n(a[6]) + " " + a[7],
          a[8],
        ]),
        [12, 17, 12, 12, 15, 32],
        "Расстояние от старта в плане. Экстремумы и отсутствие данных учитываются отдельно.",
      );
      table(
        "Продольные уклоны",
        "Окна",
        [
          "Код",
          "Окно, м",
          "Экстремум",
          "От, м",
          "До, м",
          "Уклон, %",
          "Падение, м",
        ],
        rows("Продольные уклоны").map((a) => [
          a[0],
          a[2],
          a[3],
          n(a[4]),
          n(a[5]),
          n(a[7]),
          n(a[8]),
        ]),
        [22, 11, 15, 12, 12, 13, 15],
        "Положительное значение соответствует спуску.",
      );
      table(
        "Парные сечения",
        "Станции",
        ["Код", "Станция, м", "Ширина, м", "Слева, м", "Справа, м", "Уклон, %"],
        rows("Ширина и поперечный уклон").map((a) => [
          a[0],
          ...a.slice(2, 6).map(n),
          n(a[7]),
        ]),
        [23, 16, 16, 15, 15, 15],
        "Местные отметки. Положительный уклон соответствует падению вправо.",
      );
    }
    if (!pass && o.methods) {
      start("Методика измерений", "Источники");
      rows("Методика").forEach(([label, value], i) => {
        const y = 114 + (i * (D - 24)) / 7;
        txt(0, y, label, F - 1, sea, true, "left", L * 0.23);
        font(F - 1, false);
        doc
          .setTextColor(ink)
          .text(
            doc.splitTextToSize(
              label === "Точность"
                ? "До двух знаков после запятой. Прочерк означает отсутствие измерения."
                : value,
              L * 0.74,
            ),
            M + L * 0.26,
            y,
          );
      });
      txt(0, B, "Ревизия осей   /   " + data.revision, F - 2, muted);
    }
  }
  if (!teaching && o.reference) {
    start("Выбранное сечение", "Рельеф");
    o.reference.forEach(([key, value], i) => {
      const y = 116 + 25 * i;
      txt(0, y, key, F, muted, false, "left", L * 0.48);
      txt(L, y, value, F, ink, true, "right", L * 0.5);
    });
  }
  if(o.label){ start("Локальный отбор", "Светлое"); txt(0,110,o.label,F,ink,true); }
  for (let i = 1; i <= page; i++) {
    doc.setPage(i);
    line(0, H - 63, L, H - 63);

    txt(
      0,
      H - 49,
      teaching
        ? "ДЕМО   /   Заданные примеры r1 · g1. Разность Б − А, процент относительно А."
        : "Местные отметки без геопривязки. Без сертификации безопасности. Габариты пересечений не проверены.",
      slides ? 10 : 8.5,
      muted,
    );
    txt(
      0,
      H - 36,
      teaching
        ? "Не использовать для оценки проекта."
        : "Расчёт в браузере. Дата публикации и абсолютные высоты не подтверждены. Нет объёмов Maya и пары вариантов.",
      slides ? 10 : 8.5,
      muted,
    );
    txt(
      0,
      H - 16,
      (teaching ? "ДЕМО" : data.revision.slice(0, 12)) +
        "    /    Ред. 01    /    " +
        new Date().toISOString().slice(0, 10) +
        " UTC",
      9,
      sea,
      true,
    );
    txt(L, H - 16, i + "   /   " + page, 10, ink, true, "right");
  }

  const bytes = doc.output("arraybuffer");
  postMessage({ bytes, page }, [bytes]);
}
onmessage = (e) =>
  compose(e.data).catch((err) => postMessage({ error: err.message }));
