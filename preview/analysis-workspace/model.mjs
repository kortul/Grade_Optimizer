import { openStore } from "../experiments/scenarios177/store.mjs";
import { band } from "../experiments/comparison186/contract.mjs";
export const kind = (h) =>
  h.reason ? "missing" : h.type.startsWith("Уклон") ? "extreme" : "flag";
export const flags = (rows, min = 0) =>
  rows.flatMap((r) =>
    r.hits.filter((h) => kind(h) === "flag" && h.length >= min),
  );
export const signed = (x, y) =>
  band(y - x, 0) === "up" ? "+" + (y - x) : String(y - x);
export function validate(d) {
  if (
    !d ||
    d.version !== 1 ||
    typeof d.id !== "string" ||
    !/^[a-f0-9-]{36}$/.test(d.id) ||
    typeof d.name !== "string" ||
    !d.name.trim() ||
    !/^[\p{L}\p{N} ._–-]{1,48}$/u.test(d.name) ||
    !Number.isFinite(d.min) ||
    d.min < 0 ||
    d.min > 2000 ||
    typeof d.revision !== "string" ||
    Object.keys(d).length !== 5
  )
    throw Error("Проверьте название и порог 0–2000 м");
  return d;
}
export const storage = () => openStore("svetloe-review-intervals-v1", validate);
export function scoped(data, d) {
  if (!d) return data;
  if (d.revision !== data.revision) throw Error("Другая ревизия сценария");
  return {
    ...data,
    routes: data.routes.map((r) => ({
      ...r,
      hits: r.hits.filter((h) => kind(h) !== "flag" || h.length >= d.min),
    })),
  };
}
export function runWorker(path, input, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(path, import.meta.url), {
      type: "module",
    });
    function done(data) {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
      data.error ? reject(Error(data.error)) : resolve(data);
    }
    const cancel = () => done({ error: "Отменено" });
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = (e) => done({ error: e.message || "Ошибка загрузки" });
    worker.onmessage = (e) => {
      if (!e.data.progress) done(e.data);
    };
    if (input) worker.postMessage(input);
  });
}
