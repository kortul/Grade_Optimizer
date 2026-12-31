import { load } from "../experiments/sections184/sources.mjs";
import { cut, compare } from "../experiments/sections184/core.mjs";
import {
  grid,
  stats,
  probe,
  refine,
  xy,
} from "../experiments/heatmap173/engine.mjs";

// Bound residency to natural ground and one checked design.
const cache = new Map();
function surface(id) {
  if (!cache.has(id)) {
    const request = load(id, (path) =>
      fetch(new URL("../" + path, import.meta.url)).then((r) =>
        r.arrayBuffer(),
      ),
    );
    cache.set(id, request);
    request.catch(() => {
      if (cache.get(id) === request) cache.delete(id);
    });
  }
  return cache.get(id);
}
let raster;
onmessage = async ({ data: { seq, id, reverse = false, type, p, line } }) => {
  try {
    for (const key of cache.keys()) if (key && key !== id) cache.delete(key);
    const [ground, design] = await Promise.all([surface(0), surface(id)]);
    const [a, b] = reverse ? [design, ground] : [ground, design];
    const send = (result) => postMessage({ seq, ...result });
    if (type === "probe") return send({ pick: probe(a, b, p) });
    if (type === "cut") {
      const A = cut(a, line),
        B = cut(b, line);
      return send({ profile: { line, a: A, b: B, r: compare(A, B) } });
    }
    if (raster?.id !== id || raster.reverse !== reverse) {
      const h = id < 3 ? 4 : 1,
        g = grid(ground, design, h);
      if (reverse) {
        [g.a, g.b] = [g.b, g.a];
        g.sources.reverse();
      }
      const s = stats(g);
      const cells = [];
      for (let i = 0; i < g.a.length; i++) {
        // Swapping the reference must not move the display cells.
        const mesh = reverse ? g.a[i] : g.b[i],
          base = reverse ? g.b[i] : g.a[i];
        const y = Number.isFinite(mesh) ? mesh : base;
        if (!Number.isFinite(y)) continue;
        const [x, z] = xy(g, i);
        cells.push(
          x,
          y,
          z,
          Number.isFinite(g.b[i] - g.a[i]) ? g.b[i] - g.a[i] : NaN,
        );
      }
      raster = {
        id,
        h,
        reverse,
        minimum: s.min?.d,
        maximum: s.max?.d,
        sources: g.sources,
        percent: s.percent,
        peak: refine(a, b, s.max, h, 1),
        cells: new Float32Array(cells),
      };
    }
    send({ map: raster });
  } catch (e) {
    postMessage({ seq, error: e.message });
  }
};
