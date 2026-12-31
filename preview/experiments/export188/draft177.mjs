// Consumer projection only. Never accept publications or results from a draft.
export const units = { usable: "%", depth: "m" };
export const labels = {
  usable: "Пригодная выемка",
  depth: "Макс. глубина срезки",
  cut: "Выемка",
  fill: "Насыпь",
  available: "Пригодный грунт",
  balance: "Баланс",
  incoming: "Привезти",
  outgoing: "Вывезти",
};
const source = {
  publicationId: "demo-177",
  sourceRevision: "r1",
  stageId: "one",
  designId: "demo",
  alternativeId: "fixed",
  gradingId: "profile1",
  baselineId: "corridor",
  referenceRevision: "r1",
  geometryRevision: "g1",
  calculationRevision: "c1",
  objectId: "demo1",
  scope: "segment",
  unit: "m3",
  assetId: "fixture1",
  frameId: "local-m",
  method: "fixed-volume-v1",
};
export const examples = [
  "Учебный участок 1",
  "Учебный участок 2",
  "Расширение",
].map((title, i) => ({
  title,
  source: {
    ...source,
    objectId: "demo" + (i + 1),
    stageId: i === 2 ? "two" : "one",
    assetId: "fixture" + (i + 1),
  },
  defaults: { usable: 90, depth: 8 },
  cut: [12000, 8000, 4000][i],
  fill: [9600, 7200, 3500][i],
  coverage: i === 2 ? "partial" : "full",
}));
const now = () => new Date().toISOString();
export function create(p, name) {
  const created = now();
  return validate({
    version: 1,
    status: "local-draft",
    id: crypto.randomUUID(),
    name,
    created,
    modified: created,
    source: { ...p.source },
    units: { ...units },
    overrides: {},
  });
}
export function copy(d, name) {
  return validate({ ...create(d, name), overrides: { ...d.overrides } });
}
function check(ok, msg = "Неверный формат сценария") {
  if (!ok) throw Error(msg);
}
function shape(o, allowed, required = true) {
  check(
    o &&
      Object.getPrototypeOf(o) === Object.prototype &&
      Object.keys(o).every((k) => Object.hasOwn(allowed, k)) &&
      (!required || Object.keys(o).length === Object.keys(allowed).length),
  );
}
export function validate(d) {
  shape(d, {
    version: 1,
    status: 1,
    id: 1,
    name: 1,
    created: 1,
    modified: 1,
    source: 1,
    units: 1,
    overrides: 1,
  });
  check(
    d.version === 1 && d.status === "local-draft",
    "Неизвестная версия или тип файла",
  );
  check(
    typeof d.id === "string" &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(d.id),
  );
  check(
    typeof d.name === "string" &&
      d.name.trim() &&
      /^[\p{L}\p{N} .(),—_–-]{1,60}$/u.test(d.name),
    "Название до 60 символов. Используйте буквы, цифры и пробелы.",
  );
  for (const t of [d.created, d.modified])
    check(
      typeof t === "string" &&
        Number.isFinite(Date.parse(t)) &&
        new Date(t).toISOString() === t,
    );
  check(d.modified >= d.created);
  shape(d.source, source);
  for (const v of Object.values(d.source))
    check(typeof v === "string" && /^[\w.-]{1,64}$/.test(v));
  shape(d.units, units);
  check(
    d.source.unit === "m3" &&
      Object.keys(units).every((k) => d.units[k] === units[k]),
    "Несовместимые единицы",
  );
  shape(d.overrides, units, false);
  for (const [k, v] of Object.entries(d.overrides))
    check(
      Number.isFinite(v) &&
        (k === "usable"
          ? Number.isInteger(v) && v >= 10 && v <= 100
          : v >= 0 && v <= 10 && Number.isInteger(v * 2)),
      "Проверьте диапазон и шаг параметра",
    );
  return d;
}
export const limit = 16384;
export function parse(s) {
  check(new TextEncoder().encode(s).length <= limit, "Файл больше 16 КБ");
  let d;
  try {
    d = JSON.parse(s);
  } catch {
    throw Error("Ошибка чтения JSON");
  }
  return validate(d);
}
export function mismatch(d, p) {
  if (!p || d.source.publicationId !== p.source.publicationId)
    return ["Публикация недоступна"];
  return Object.keys(source).filter((k) => d.source[k] !== p.source[k]);
}
export function edit(d, p, key, value) {
  check(!mismatch(d, p).length && Object.hasOwn(units, key));
  const overrides = { ...d.overrides };
  if (value === p.defaults[key]) delete overrides[key];
  else overrides[key] = value;
  return validate({ ...d, overrides, modified: now() });
}
export function results(p, d) {
  if (d) {
    validate(d);
    check(!mismatch(d, p).length, "Несовместимые версии");
  }
  const { usable, depth } = { ...p.defaults, ...d?.overrides };
  const state =
    depth !== p.defaults.depth
      ? "Требуется пересчёт в Maya"
      : p.coverage === "partial"
        ? "Частичное покрытие"
        : p.coverage !== "full" ||
            ![p.cut, p.fill].every((x) => Number.isFinite(x) && x >= 0)
          ? "Нет данных"
          : "";
  if (state) return { state, values: { usable, depth } };
  // Same as v78 fixed candidate, without rerunning the optimization search.
  const { cut, fill } = p,
    available = cut * (usable / 100),
    balance = available - fill;
  return {
    state,
    values: {
      usable,
      depth,
      cut,
      fill,
      available,
      balance,
      incoming: Math.max(0, -balance),
      outgoing: Math.max(0, balance),
    },
  };
}
export function compare(p, a, b) {
  const left = results(p, a),
    right = results(p, b);
  return Object.keys(labels).map((key) => {
    const A = left.values[key],
      B = right.values[key];
    const diff = A == null || B == null ? null : B - A;
    return {
      key,
      A,
      B,
      diff,
      percent: diff == null || A === 0 ? null : (100 * diff) / Math.abs(A),
    };
  });
}
export const number = (x, signed = false) =>
  x == null
    ? "—"
    : x.toLocaleString("ru-RU", {
        maximumFractionDigits: 2,
        signDisplay: signed ? "exceptZero" : "auto",
      });
export const date = (t) =>
  new Date(t).toLocaleString("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
  });
