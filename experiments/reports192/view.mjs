import { terrain, relief } from "../passport170/terrain.js";
import { colors } from "../passport170/model.js";
const cache = new Map();
export async function capture(routes, paths, stage, view, ratio) {
  const ids =
    stage === "queue1" ? ["slopes_stage1"] : ["slopes_stage1", "stage_2"];
  const models = await Promise.all(
    ids.map((id) => {
      if (!cache.has(id)) cache.set(id, terrain(id));
      return cache.get(id);
    }),
  );
  const W = 2200,
    H = Math.round(W / ratio),
    canvas = new OffscreenCanvas(W, H),
    c = canvas.getContext("2d");
  const lines = routes.map((r) => paths[r.id]),
    first = lines[0],
    a = first[0],
    b = first.at(-1);
  const single = routes.length === 1;
  const yaw = single ? Math.atan2(b[2] - a[2], b[0] - a[0]) : -0.42;
  const pitch = view === "plan" ? Math.PI / 2 : 0.61;
  const u = Math.cos(yaw),
    v = Math.sin(yaw),
    s = Math.sin(pitch),
    t = Math.cos(pitch);
  const rot = ([x, y, z]) => [x * u + z * v, (z * u - x * v) * s - y * t];
  const depth = ([x, y, z]) => (z * u - x * v) * t + y * s;
  let marker;
  let bounds = lines.flat().filter((p) => Number.isFinite(p[1]));
  if (["start", "end", "hit"].includes(view)) {
    const target =
      view === "start"
        ? 0
        : view === "end"
          ? b[3]
          : routes[0].hits.find((h) => !h.reason && !h.type.startsWith("Уклон"))
              ?.a;
    if (target == null) throw Error("Нет участка для проверки");
    marker = first.reduce((a, b) =>
      Math.abs(a[3] - target) < Math.abs(b[3] - target) ? a : b,
    );
    bounds = first.filter(
      (p) => Math.abs(p[3] - target) <= Math.min(b[3] * 0.28, 100),
    );
  }
  const xy = bounds.map(rot);
  const [[x, w], [y, h]] = [0, 1].map((i) => {
    let lo = Infinity,
      hi = -Infinity;
    for (const p of xy) {
      lo = Math.min(lo, p[i]);
      hi = Math.max(hi, p[i]);
    }
    return [(lo + hi) / 2, hi - lo];
  });
  const k = 0.86 * Math.min(W / (w + 25), H / (h + 25));
  const project = (p) => {
    const [m, n] = rot(p);
    return [W / 2 + (m - x) * k, H / 2 + (n - y) * k];
  };
  c.fillStyle = "#153645";
  c.fillRect(0, 0, W, H);
  // #170 uses a temporary canvas for its depth buffer. This adapter exists only in this worker.
  self.document = { createElement: () => new OffscreenCanvas(1, 1) };
  try {
    relief(c, models, project, depth, W, H);
  } finally {
    delete self.document;
  }
  c.lineCap = c.lineJoin = "round";
  lines.forEach((line, i) => {
    c.beginPath();
    let gap = true;
    for (const p of line) {
      if (!Number.isFinite(p[1])) {
        gap = true;
        continue;
      }
      c[gap ? "moveTo" : "lineTo"](...project(p));
      gap = false;
    }
    for (const [color, width] of [
      ["#ffffffde", single ? 17 : 8],
      [colors[routes[i].difficulty] || "#677783", single ? 10 : 4],
    ]) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
  });
  if (single)
    for (const p of [a, b]) {
      c.beginPath();
      c.arc(...project(p), 15, 0, Math.PI * 2);
      c.fillStyle = "white";
      c.fill();
      c.strokeStyle = "#153645";
      c.lineWidth = 6;
      c.stroke();
    }
  if (marker) {
    c.beginPath();
    c.arc(...project(marker), 22, 0, Math.PI * 2);
    c.fillStyle = "#ffae48";
    c.fill();
    c.strokeStyle = "#153645";
    c.lineWidth = 6;
    c.stroke();
  }
  const bytes = new Uint8Array(
    await (
      await canvas.convertToBlob({ type: "image/jpeg", quality: 0.94 })
    ).arrayBuffer(),
  );
  canvas.width = 1;
  return bytes;
}
