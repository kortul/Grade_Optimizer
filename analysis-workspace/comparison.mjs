import { names, ids, localPair, divider } from "./comparison-renderer.mjs";
const modes = {
  a: "A",
  b: "B",
  wipe: "Шторка",
  split: "Рядом",
  map: "Разница",
  section: "Разрез",
};
import { available } from "../experiments/export188/report.mjs";
import { names as difficulty } from "../experiments/passport170/model.js";
export function difference(x, y) {
  if (![x, y].every(Number.isFinite)) return "—";
  const delta = y - x,
    signed = (v) =>
      (v > 0 ? "+" : "") + v.toLocaleString("ru", { maximumFractionDigits: 2 });
  return (
    signed(delta) +
    (x === 0
      ? " (процент не определён)"
      : " (" + signed((100 * delta) / x) + " %)")
  );
}
export function metrics(data, a, b) {
  if (!data || ![a, b].every((i) => i === 1 || i === 2)) return "";
  const rows = [a, b].map((i) => available(data, "queue" + i));
  const line = (name, fn) => {
    const [x, y] = rows.map(fn);
    return (
      name +
      " · " +
      [x, y]
        .map((n) => n.toLocaleString("ru", { maximumFractionDigits: 2 }))
        .join(" → ") +
      " · " +
      difference(x, y)
    );
  };
  const lines = [
    line("Трассы", (r) => r.length),
    line("Длина по склону, км", (r) => r.reduce((s, p) => s + p.ski, 0) / 1000),
    line("Макс. перепад, м", (r) => Math.max(...r.map((p) => p.drop))),
  ];
  for (const k of Object.keys(difficulty)) {
    const count = (r) => r.filter((p) => p.difficulty === k).length;
    if (rows.some(count)) lines.push(line(difficulty[k], count));
  }
  return (
    "По принадлежности осей к очереди · A → B · Δ B − A\n" +
    lines.join("\n") +
    "\nРедакция " +
    data.revision.slice(0, 12)
  );
}
export function comparison(root, view, scene, native, save, path, data) {
  const entry = scene.pose(),
    c = { a: 3, b: 4, mode: "a", fraction: 0.5 };
  let alive = true,
    bookmark,
    failed = false;
  const $ = (s) => root.querySelector(s);
  const options = names
    .map((n, i) => `<option value="${i}">${n}</option>`)
    .join("");
  const buttons = (compact = false) =>
    Object.entries(modes)
      .filter(([m]) => !compact || !["map", "section"].includes(m))
      .map(
        ([m, t]) =>
          `<button data-mode="${m}" ${m === "a" || m === "b" ? 'data-act="variant:' + (m === "a" ? 1 : 2) + '"' : ""}>${t}</button>`,
      )
      .join("");
  root.innerHTML = `<h3>Исторические варианты и очереди</h3>
 <label>A <select id="sourceA">${options}</select></label>
 <label>B <select id="sourceB">${options}</select></label>
 <div class="row"><button id="swap186">A ⇄ B</button><button id="present186">Показ</button><button id="shot186">Снимок</button></div>
 <div class="modes">${buttons()}</div>
 <small class="limit"></small><small class="metrics"></small>
 <div class="row"><select aria-label="Ракурс" id="view186"><option value="">Ракурс…</option><option value="overview">Общий вид</option><option value="top">Вершина</option><option value="mound">Насыпь H</option><option value="valley">Из долины</option>${path ? '<option value="route">Выбранная трасса</option>' : ""}<option value="entry">Исходный</option></select><button id="keep186">Запомнить</button></div>
 <div id="aw-terrain"></div>`;
  const hud = document.createElement("div");
  hud.id = "hud186";
  hud.innerHTML = `<button class="divider" aria-label="Положение шторки">↔</button><div class="strip"><span></span>${buttons(true)}<button class="exit">Вернуться</button></div>`;
  view.canvas.parentElement.append(hud);
  const grip = hud.querySelector(".divider"),
    strip = hud.querySelector(".strip");
  const label = strip.querySelector("span");
  const controls = [
    ...root.querySelectorAll("[data-mode]"),
    ...strip.querySelectorAll("[data-mode]"),
  ];
  function slide(value) {
    c.fraction = divider(value);
    grip.style.left = 100 * c.fraction + "%";
  }
  grip.onpointerdown = (e) => {
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) {
      const rect = view.canvas.getBoundingClientRect();
      slide((e.clientX - rect.left) / rect.width);
    }
  };
  grip.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      slide(c.fraction + (e.key === "ArrowLeft" ? -0.02 : 0.02));
    }
  };
  function present(on) {
    document.body.classList.toggle("show186", on);
  }
  strip.querySelector(".exit").onclick = () => present(false);
  $("#present186").onclick = () => present(true);
  const warning = "Визуальное исследование · без расчёта объёмов";
  function refresh(mode) {
    if (!alive) return;
    native.dispose();
    const area = $("#aw-terrain");
    area.replaceChildren();
    const pair = localPair(c.a, c.b);
    const ready = [c.a, c.b].every((i) => view.ready(i));
    const study = [c.a, c.b].some((i) => i > 2);
    const analysis = mode === "map" || mode === "section";
    c.mode = mode;
    $("#sourceA").value = c.a;
    $("#sourceB").value = c.b;
    for (const button of controls) {
      button.hidden = !pair && ["map", "section"].includes(button.dataset.mode);
      button.disabled = !ready;
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    $("#present186").hidden = analysis || !ready;
    $("#shot186").hidden = !ready;
    hud.dataset.mode = mode;
    grip.hidden = mode !== "wipe" || !ready;
    slide(c.fraction);
    label.textContent = "A · " + names[c.a] + "　/　B · " + names[c.b];
    $(".limit").textContent = !ready
      ? failed
        ? "Геометрия недоступна. Выберите другую пару."
        : "Загрузка геометрии…"
      : (study ? "H · историческая модель. " : "") +
        (pair
          ? "Δ = B − A · только сетка склонов и рельеф, без объёмов."
          : warning + ". Нет согласованной пары законченных поверхностей.");
    $(".metrics").textContent = metrics(data, c.a, c.b);
    view.set(ready ? c : null);
    const output = root.parentElement.parentElement.querySelector("output");
    if (output)
      output.textContent = ready
        ? mode === "a"
          ? names[c.a]
          : mode === "b"
            ? names[c.b]
            : modes[mode]
        : "";
    if (analysis && pair && ready) {
      const body = document.createElement("section");
      body.className = "native";
      area.append(body);
      native.init(
        body,
        mode === "map" ? 0 : 1,
        () => refresh("a"),
        scene.pose(),
        pair,
      );
    }
  }
  for (const button of controls)
    button.onclick = () => refresh(button.dataset.mode);
  for (const key of ["a", "b"])
    $("#source" + key.toUpperCase()).onchange = (e) => {
      e.stopPropagation();
      c[key] = +e.target.value;
      refresh("a");
    };
  $("#swap186").onclick = () => {
    [c.a, c.b] = [c.b, c.a];
    refresh(c.mode);
  };
  const presets = $("#view186");
  presets.onchange = (e) => {
    e.stopPropagation();
    const key = presets.value;
    presets.value = "";
    if (key)
      scene.apply(
        key === "entry"
          ? entry
          : key === "saved"
            ? bookmark
            : view.focus(key, path),
      );
  };
  $("#keep186").onclick = () => {
    if (!bookmark) presets.add(new Option("Сохранённый", "saved"));
    bookmark = scene.pose();
  };
  $("#shot186").onclick = () => {
    view.draw();
    const pic = document.createElement("canvas"),
      src = view.canvas;
    pic.width = src.width;
    const scale = Math.max(1, pic.width / 1150);
    pic.height = src.height + Math.ceil(118 * scale);
    const ctx = pic.getContext("2d");
    ctx.drawImage(src, 0, 0);
    ctx.translate(0, src.height);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#102536";
    ctx.fillRect(0, 0, pic.width, 120);
    ctx.fillStyle = "white";
    ctx.font = "16px sans-serif";
    const lines = [
      label.textContent + " · " + modes[c.mode],
      warning +
        (c.mode === "map"
          ? " · B − A · синий − / белый ±" +
            $(".tol").value +
            " м / тёплый + / серый нет пары"
          : ""),
      ...[".source", ".reading", ".details"].map(
        (s) => $(s)?.textContent || "",
      ),
    ];
    lines.forEach((s, i) =>
      ctx.fillText(s, 10, 20 + i * 21, pic.width / scale - 20),
    );
    pic.toBlob((blob) => save(blob, "Светлое-сравнение.png"));
    save(
      JSON.stringify(
        {
          sources: [ids[c.a], ids[c.b]],
          ...c,
          warning,
          method: $(".source") ? "XZ-centres/1 · TIN-184/1" : undefined,
          publication: JSON.parse($(".source")?.dataset.revisions || "null"),
          metrics: $(".metrics").textContent,
          camera: view.camera(),
          pose: scene.pose().map((v) => v.toArray()),
          lines,
          tolerance: $(".tol")?.value,
        },
        null,
        2,
      ),
      "Светлое-сравнение.json",
    );
  };
  presets.disabled = true;
  refresh("a");
  view
    .start()
    .then(() => {
      if (!alive) return;
      presets.disabled = false;
      if (!view.ready(c.a) || !view.ready(c.b)) return;
      if (c.a === 3 && c.b === 4) scene.apply(view.focus("mound"));
      if (!$(".native")) refresh(c.mode);
    })
    .catch(() => {
      failed = true;
      if (alive)
        $(".limit").textContent =
          "Не удалось проверить H. Выберите очереди или рельеф.";
    });
  return () => {
    alive = false;
    present(false);
    hud.remove();
    native.dispose();
    view.stop();
    scene.apply(entry);
  };
}
