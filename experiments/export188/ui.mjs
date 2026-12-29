import { available, prepare, stages } from "./report.mjs";
import { demo, scenario } from "./extras.mjs";
const $ = (s) => document.querySelector(s),
  many = (s) => [...document.querySelectorAll(s)];
const get = async (name) => (await fetch(name + ".json")).json();
const status = $("output"),
  stage = $("#stage"),
  mode = $("#mode"),
  save = $("#save");
let detail,
  tables,
  worker,
  version = 0,
  data;
function check(parent, id, text) {
  const label = document.createElement("label"),
    input = document.createElement("input");
  input.type = "checkbox";
  input.value = id;
  input.checked = true;
  label.append(input, " " + text);
  $(parent).append(label);
}
function routes() {
  $("#list").replaceChildren();
  for (const r of available(data, stage.value))
    check("#list", r.id, r.name + " · " + stages[r.owner]);
}
for (const [id, title] of Object.entries({
  routes: "Трассы",
  grades: "Продольные уклоны",
  width: "Ширина и поперечный уклон",
  hits: "Участки для проверки",
  sources: "Исходные данные",
  methods: "Методика расчёта",
}))
  check("#options", id, title);
function preset() {
  for (const x of many("#options input"))
    x.checked =
      mode.value === "full" ||
      (mode.value === "normal" &&
        ["routes", "sources", "methods"].includes(x.value));
}
async function preview() {
  const v = ++version,
    start = performance.now();
  save.disabled = true;
  const ids = many("#list :checked").map((x) => x.value),
    include = many("#options :checked").map((x) => x.value);
  const all = ids.length === many("#list input").length;
  $("#all").checked = all;
  $("#choose summary").textContent = all
    ? "Все доступные трассы · " + ids.length
    : "Выбрано трасс · " + ids.length;
  $("#stats").replaceChildren();
  $("#sheets").replaceChildren();
  $("#notice").textContent = "";
  try {
    if (include.includes("width")) detail ??= await get("sections");
    if (v !== version) return;
    tables = prepare(data, { stage: stage.value, ids, include, detail });
    const s = tables[0].values;
    for (const [n, title] of [
      [s[6][1], "трасс"],
      [s[10][1], "общих"],
      [
        s[11][1]?.toLocaleString("ru", { maximumFractionDigits: 2 }) ?? "—",
        "метров в плане",
      ],
    ]) {
      const box = document.createElement("strong"),
        label = document.createElement("span");
      label.textContent = title;
      box.append(String(n), label);
      $("#stats").append(box);
    }
    for (const t of tables) {
      const li = document.createElement("li"),
        count = document.createElement("b");
      count.textContent = t.values.length;
      li.append(count, t.name);
      $("#sheets").append(li);
    }
    $("#notice").textContent =
      "Без парных сечений — " +
      s[14][1] +
      ". " +
      tables
        .at(-1)
        .values.slice(0, 3)
        .map((r) => r[1])
        .join(" ");
    $("#source").textContent =
      stages[stage.value] +
      " · " +
      data.revision.slice(0, 12) +
      " · " +
      s[3][1].slice(0, 19).replace("T", " ") +
      " UTC";
    status.textContent =
      "Подготовка · " + Math.round(performance.now() - start) + " мс";
    save.disabled = false;
  } catch (e) {
    status.textContent = e.message;
  }
}
$("form").onchange = ({ target: x }) => {
  if (x === stage) routes();
  if (x.id === "all")
    for (const c of many("#list input")) c.checked = x.checked;
  if (x === mode && mode.value !== "custom") preset();
  if (x.closest("#options")) mode.value = "custom";
  preview();
};
function stop(msg) {
  worker?.terminate();
  worker = null;
  $("#cancel").hidden = true;
  $("article").inert = false;
  save.disabled = !many("#list :checked").length;
  status.textContent = msg;
}
function download(t, name) {
  $("article").inert = true;
  save.disabled = true;
  $("#cancel").hidden = false;
  status.textContent = "Создаём книгу…";
  worker = new Worker("./worker.mjs", { type: "module" });
  worker.onerror = (e) => stop(e.message || "Ошибка записи");
  worker.onmessage = ({ data: { bytes, ms, error } }) => {
    if (error) return stop(error);
    const a = document.createElement("a"),
      url = URL.createObjectURL(
        new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
    a.href = url;
    a.download = name + ".xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    stop("Готово · " + Math.round(ms) + " мс · " + bytes.byteLength + " байт");
  };
  worker.postMessage(t);
}
save.onclick = () => download(tables, "Svetloe_" + stage.value);
$("#cancel").onclick = () => stop("Отменено");
for (const k of ["comparison", "earth"])
  $("#" + k).onclick = () => download(demo(k), "DEMO_Svetloe_" + k);
$("#file").onchange = () => ($("#draft").disabled = !$("#file").files.length);
$("#draft").onclick = async () => {
  try {
    const f = $("#file").files[0];
    if (f.size > 16384) throw Error("Слишком большой файл");
    download(scenario(await f.text()), "DEMO_Local");
  } catch (e) {
    status.textContent = e.message;
  }
};
try {
  $("form").inert = true;
  if (location.search === "?cache") data = await get("routes");
  else {
    const source = new Worker("./source-worker.mjs", { type: "module" });
    try {
      const result = await new Promise((resolve, reject) => {
        source.onmessage = (e) =>
          e.data.error ? reject(Error(e.data.error)) : resolve(e.data);
        source.onerror = reject;
      });
      data = result.data;
      detail = result.detail;
    } finally {
      source.terminate();
    }
  }
  $("form").inert = false;
  routes();
  preset();
  preview();
} catch (e) {
  status.textContent = e.message || "Не удалось загрузить ведомость";
}
