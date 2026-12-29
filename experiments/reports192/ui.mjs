import { available, stages } from "../export188/report.mjs";
const $ = (s) => document.querySelector(s),
  id = (k) => $("#" + k),
  output = $("output"),
  form = $("form"),
  canvas = $("canvas"),
  save = id("save");
const boxes = [...document.querySelectorAll("#sections input")],
  fields = ["type", "stage", "size", "view", "count"];
let source,
  worker,
  pdf,
  url,
  version = 0,
  opt,
  current = 1;
const key = "reports192-v1";
for (const [v, label] of Object.entries(stages))
  id("stage").add(new Option(label, v));
function preset() {
  const type = id("type").value;
  id("size").value = ["exec", "demo"].includes(type) ? "slides" : "a4";
  id("count").value = type === "exec" ? "1" : "3";
  id("view").value = "overview";
  for (const box of boxes)
    box.checked = {
      exec: ["maps", "classes", "checks", "methods"],
      tech: ["classes", "checks", "tables", "profiles", "cross", "methods"],
      pass: ["profiles", "cross"],
      demo: [],
    }[type].includes(box.id);
}
function routes(ids) {
  const pass = id("type").value === "pass";
  id("routes").open = pass;
  id("toggle").hidden = pass;
  const pool = available(source.data, id("stage").value);
  id("choices").replaceChildren();
  for (const r of pool) {
    const label = document.createElement("label"),
      input = document.createElement("input");
    input.type = pass ? "radio" : "checkbox";
    input.name = "route";
    input.value = r.id;
    input.checked = ids ? ids.includes(r.id) : !pass || r === pool[0];
    label.append(
      input,
      r.name + " · " + r.queues.map((q) => q.at(-1)).join("/"),
    );
    id("choices").append(label);
  }
}
function reset() {
  version++;
  worker?.terminate();
  worker = null;
  pdf?.destroy();
  pdf = null;
  if (url) URL.revokeObjectURL(url);
  save.hidden = canvas.hidden = id("cancel").hidden = true;
  id("empty").hidden = form.inert = false;
  save.removeAttribute("href");
  id("prev").disabled = id("next").disabled = true;
  id("page").textContent = "—";
}
function update() {
  reset();
  const type = id("type").value,
    pass = type === "pass",
    demo = type === "demo";
  id("real").hidden = demo;
  const ids = [...document.querySelectorAll("#choices :checked")].map(
    (i) => i.value,
  );
  const chosen = source.data.routes.filter((r) => ids.includes(r.id));
  for (const v of ["start", "end", "hit"]) {
    const node = $("#view option[value=" + v + "]");
    node.disabled =
      ids.length !== 1 ||
      (v === "hit" &&
        !chosen[0]?.hits.some((h) => !h.reason && !h.type.startsWith("Уклон")));
    if (node.selected && node.disabled) id("view").value = "overview";
  }
  opt = { ids, ...Object.fromEntries(fields.map((k) => [k, id(k).value])) };
  for (const box of boxes) {
    box.parentElement.hidden = pass && !["profiles", "cross"].includes(box.id);
    opt[box.id] = box.checked && !box.parentElement.hidden;
  }
  id("limit").hidden = pass || (!opt.profiles && !opt.cross);
  const custom = id("custom");
  const prior = new Set(
    [...custom.querySelectorAll(":checked")].map((i) => i.value),
  );
  custom.hidden = id("limit").hidden || opt.count !== "custom";
  custom.replaceChildren();
  for (const r of chosen) {
    const lab = document.createElement("label"),
      input = document.createElement("input");
    input.type = "checkbox";
    input.value = r.id;
    input.checked = prior.has(r.id);
    lab.append(input, r.name + " · " + r.queues.map((q) => q.at(-1)).join("/"));
    custom.append(lab);
  }
  opt.focus =
    pass || opt.count === "all"
      ? ids
      : opt.count === "custom"
        ? ids.filter((k) => prior.has(k))
        : ids.slice(0, +opt.count);
  const missing = chosen.filter((r) => !r.minimum);
  $("#routes summary").textContent = "Выбранные трассы · " + ids.length;
  id("warn").textContent = missing.length
    ? "Без подтверждённых сечений: " +
      missing
        .map(
          (r) => r.name + " (" + r.queues.map((q) => q.at(-1)).join("/") + ")",
        )
        .join(", ") +
      ". Ширина и поперечный уклон не указаны."
    : "";
  const cap = { slides: 11, a4: 28, land: 17 }[opt.size];
  let count =
    1 +
    (pass
      ? 0
      : 2 +
        Number(opt.classes) +
        Number(opt.checks) +
        Number(opt.methods) +
        (opt.tables ? Math.ceil(ids.length / cap) : 0) +
        (opt.maps
          ? Object.keys(stages).filter(
              (q) =>
                q.startsWith("queue") &&
                ["all", "shared", q].includes(opt.stage) &&
                chosen.some((r) => r.queues.includes(q)),
            ).length
          : 0));
  for (const r of chosen) {
    if (opt.focus.includes(r.id))
      count += Number(opt.profiles) + Number(opt.cross && !!r.minimum);
  }
  if (type === "tech" && opt.checks && !opt.detail)
    count += Math.ceil(
      chosen
        .filter((r) => opt.focus.includes(r.id))
        .flatMap((r) =>
          r.hits.filter((h) => !h.reason && !h.type.startsWith("Уклон")),
        ).length / cap,
    );
  if (opt.detail)
    count += [
      chosen.reduce((a, r) => a + r.coverage.width, 0),
      ids.length * 6,
      chosen.flatMap((r) =>
        r.hits.filter((h) => !h.reason && !h.type.startsWith("Уклон")),
      ).length,
    ].reduce((a, v) => a + Math.ceil(v / cap), 0);
  id("make").disabled =
    !demo && (!ids.length || (!id("custom").hidden && !opt.focus.length));
  output.textContent = demo
    ? "1 лист · только синтетические данные"
    : id("make").disabled
      ? "Выберите трассу"
      : "Оценка · " +
        count +
        " стр.    /    " +
        source.data.revision.slice(0, 10);
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ ...opt, revision: source.data.revision }),
    );
  } catch {}
}
form.onchange = (e) => {
  if (e.target === id("type")) preset();
  if (["type", "stage"].includes(e.target.id)) routes();
  update();
};
id("toggle").onclick = () => {
  const all = [...document.querySelectorAll("#choices input")],
    v = !all.every((i) => i.checked);
  all.forEach((i) => (i.checked = v));
  update();
};
async function show(i) {
  const token = version;
  id("prev").disabled = id("next").disabled = true;
  const page = await pdf.getPage(i),
    viewport = page.getViewport({ scale: 1.75 });
  if (token !== version) return;
  const tmp = document.createElement("canvas");
  tmp.width = viewport.width;
  tmp.height = viewport.height;
  await page.render({ canvasContext: tmp.getContext("2d"), viewport }).promise;
  if (token !== version) return;
  canvas.width = tmp.width;
  canvas.height = tmp.height;
  canvas.getContext("2d").drawImage(tmp, 0, 0);
  current = i;
  canvas.hidden = false;
  id("empty").hidden = true;
  id("page").textContent = i + " / " + pdf.numPages;
  id("prev").disabled = i === 1;
  id("next").disabled = i === pdf.numPages;
}
id("prev").onclick = () => show(current - 1);
id("next").onclick = () => show(current + 1);
id("cancel").onclick = () => {
  reset();
  id("make").disabled = false;
  output.textContent = "Отменено";
};
save.onclick = () =>
  (output.textContent = "Загрузка начата · " + save.download);
id("make").onclick = () => {
  reset();
  const token = version;
  form.inert = id("make").disabled = true;
  id("cancel").hidden = false;
  output.textContent = "Подготовка документа…";
  worker = new Worker("./compose.mjs", { type: "module" });
  function fail(e) {
    if (version !== token) return;
    reset();
    id("make").disabled = false;
    output.textContent =
      "Ошибка · " + e.message + " Попробуйте ещё раз или отключите виды.";
  }
  worker.onerror = fail;
  worker.onmessage = async ({ data: d }) => {
    if (token !== version) return;
    if (d.progress) {
      output.textContent = d.progress;
      return;
    }
    if (d.error) return fail(d);
    worker.terminate();
    worker = null;
    try {
      const byteLength = d.bytes.byteLength;
      url = URL.createObjectURL(
        new Blob([d.bytes], { type: "application/pdf" }),
      );
      const lib = await import("./pdf.min.mjs");
      lib.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
      const preview = await lib.getDocument({
        data: new Uint8Array(d.bytes),
        isEvalSupported: false,
      }).promise;
      if (version !== token) return preview.destroy();
      pdf = preview;
      await show(1);
      if (version !== token) return;
      save.download =
        {
          exec: "Svetloe_Executive_Presentation",
          tech: "Svetloe_Technical_Report",
          pass:
            "Svetloe_Run_Passport_" +
            source.data.routes.find((r) => r.id === opt.ids[0])?.name,
          demo: "DEMO_Svetloe_Comparison",
        }[opt.type] + ".pdf";
      save.href = url;
      save.hidden = form.inert = id("make").disabled = false;
      id("cancel").hidden = true;
      output.textContent =
        "Готово · " +
        d.page +
        " стр. · " +
        Math.round(byteLength / 1024) +
        " КБ";
      if (innerWidth <= 820) $("section").scrollIntoView();
    } catch (e) {
      fail(e);
    }
  };
  worker.postMessage({ ...source, opt });
};
const loader = new Worker("./source.mjs", { type: "module" });
loader.onerror = (e) => {
  output.textContent = e.message;
  loader.terminate();
};
loader.onmessage = ({ data }) => {
  loader.terminate();
  if (data.error) {
    output.textContent = data.error;
    return;
  }
  source = data;
  preset();
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {}
  if (saved?.revision === data.data.revision) {
    for (const k of fields)
      if ([...id(k).options].some((o) => o.value === saved[k]))
        id(k).value = saved[k];
    for (const box of boxes) box.checked = !!saved[box.id];
    routes(saved.ids);
    update();
    for (const i of id("custom").querySelectorAll("input"))
      i.checked = saved.focus?.includes(i.value);
  } else routes();
  update();
};
