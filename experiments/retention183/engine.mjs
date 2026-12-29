import {
  index,
  frame,
  cut,
  compare,
  height,
  len,
} from "../sections184/core.mjs";
import { grid, xy } from "../heatmap173/engine.mjs";

export const keys = [
  "F1",
  "F2",
  "K",
  "E",
  "A",
  "C",
  "R",
  "D",
  "B",
  "U",
  "Q1",
  "Q2",
];
const positive = (x) => Math.max(0, x);
export function column(n, a, b) {
  const levels = [n, a, b];
  if (!levels.every(Number.isFinite))
    return { state: levels.includes(Infinity) ? 6 : 7 };
  const F1 = positive(a - n),
    F2 = positive(b - n),
    D = b - a,
    A = positive(D),
    R = positive(-D);
  const K = positive(Math.min(a, b) - n),
    E = Math.min(R, F1),
    C = R - E;
  const B = Math.min(A, positive(n - a)),
    U = A - B;
  return {
    F1,
    F2,
    K,
    E,
    A,
    C,
    R,
    D,
    B,
    U,
    Q1: positive(n - a),
    Q2: positive(n - b),
    state: D === 0 ? 0 : A ? 1 : C && E ? 5 : C ? 4 : K ? 2 : 3,
  };
}
export const percent = (x, d) =>
  d > 0 && Number.isFinite(x) ? (100 * x) / d : null;
function empty() {
  return Object.fromEntries(keys.map((k) => [k, 0]));
}
function add(t, v, w) {
  for (const k of keys) t[k] += v[k] * w;
}
export function reconcile(t) {
  const { F1, F2, K, E, A, C, R, D, B, U, Q1, Q2 } = t;
  return [
    F1 - K - E,
    R - E - C,
    D - A + R,
    F2 - K - U,
    Q2 - Q1 - C + B,
    D - F2 + F1 + Q2 - Q1,
  ];
}
export function lineage(before, after) {
  return before.map(({ id }) => ({
    id,
    children: after.filter((x) => x.parents.includes(id)).map((x) => x.id),
  }));
}
// Only a fixture gate. No real finished publication is accepted here.
export function check([n, a, b]) {
  if (
    ![n, a, b].every(
      (s) =>
        s?.meta?.publication === "fixture-183.1" &&
        s.meta.frame === frame &&
        s.meta.unit === "m" &&
        s.meta.scale === 1 &&
        s.meta.revision &&
        s.meta.id,
    ) ||
    n.meta.id !== "N" ||
    a.meta.id !== "S1" ||
    !["A", "B", "gap"].includes(b.meta.id) ||
    a.meta.parent !== n.meta.revision ||
    b.meta.parent !== a.meta.revision
  )
    throw Error("Проверьте масштаб и версии");
}
export function demo(id = "A") {
  const xs = [0, 10, 18, 21, 29, 32, 40, 60, 68, 71, 79, 82, 90, 100];
  const ys = [
    -2, -2, 3.6, 3.6, 9.2, 9.2, 14.8, 14.8, 9.2, 9.2, 3.6, 3.6, -2, -2,
  ];
  const zs = [0, 8, 16, 24, 32, 40, 48, 56, 64],
    delta = [0, 0, 6, 6, 0, -6, -6, 0, 0];
  return ["N", "S1", id].map((name, k) => {
    const v = [];
    function p(i, j) {
      return [
        xs[i],
        100 +
          (k ? ys[i] : 0) +
          (k === 2 ? delta[j] * (id === "B" && delta[j] < 0 ? 0.25 : 1) : 0),
        zs[j],
      ];
    }
    for (let i = 1; i < xs.length; i++)
      for (let j = 1; j < zs.length; j++) {
        if (id === "gap" && k === 2 && j === 3) continue;
        v.push(
          ...p(i - 1, j - 1),
          ...p(i, j - 1),
          ...p(i, j),
          ...p(i, j),
          ...p(i - 1, j),
          ...p(i - 1, j - 1),
        );
      }
    return index(
      {
        id: name,
        revision: name + ".1",
        parent: [null, "N.1", "S1.1"][k],
        publication: "fixture-183.1",
        unit: "m",
        frame,
        scale: 1,
      },
      new Float64Array(v),
    );
  });
}
export const benches = [18, 29, 68, 79];
export function cells([n, a, b], bounds, h) {
  const region = { ...b, bounds };
  const g = grid(n, region, h);
  g.first = grid(a, region, h).a;
  g.sources = [n, a, b].map(({ meta: { id, publication, revision } }) => ({
    id,
    publication,
    revision,
  }));
  return g;
}
export function summary(g) {
  const t = empty(),
    w = g.h ** 2,
    areas = Array(8).fill(0),
    missing = [0, 0, 0];
  const terraces = benches.map((x, i) => ({
    id: "M1-T" + (i + 1),
    x,
    width: 3,
    plan: 192,
    surface: 192,
    function: "unknown",
    exposed: 0,
    covered: 0,
    reduced: 0,
    unknown: 0,
    E: 0,
    min: null,
    max: null,
    bins: [0, 0, 0],
  }));
  const support = [
    { area: 0, fill: 0 },
    { area: 0, fill: 0 },
  ];
  for (let i = 0; i < g.a.length; i++) {
    const n = g.a[i],
      a = g.first[i],
      b = g.b[i],
      q = column(n, a, b);
    [n, a, b].forEach((y, j) => {
      if (Number.isNaN(y)) missing[j] += w;
    });
    [a, b].forEach((y, j) => {
      if (Number.isFinite(y - n)) {
        support[j].area += w;
        support[j].fill += positive(y - n) * w;
      }
    });
    areas[q.state] += w;
    if (q.state < 6) add(t, q, w);
    const x = xy(g, i)[0],
      r = terraces.find((r) => x >= r.x && x < r.x + 3);
    if (!r) continue;
    r.elevation = a;
    r[
      q.state >= 6 ? "unknown" : q.A ? "covered" : q.R ? "reduced" : "exposed"
    ] += w;
    if (q.state >= 6) continue;
    r.E += q.E * w;
    if (q.A) {
      r.min = Math.min(r.min ?? Infinity, q.A);
      r.max = Math.max(r.max ?? 0, q.A);
      r.bins[q.A <= 1 ? 0 : q.A <= 3 ? 1 : 2] += w;
    }
  }
  const total = w * g.a.length,
    valid = total - areas[6] - areas[7];
  return {
    method: "183.1 synthetic midpoint m/m²/m³ • no handling inference",
    sources: g.sources,
    h: g.h,
    total,
    valid,
    areas,
    missing,
    support,
    terraces,
    volumes: valid ? t : null,
    residuals: valid ? reconcile(t) : null,
    percentages: {
      retained: percent(t.K, t.F1),
      removed: percent(t.E, t.F1),
      covered: percent(areas[1], valid),
      exposed: percent(areas[0], valid),
      coverage: percent(valid, total),
    },
  };
}
export function calculate(S, h) {
  check(S);
  const g = cells(S, [0, 0, 100, 64], h);
  return { g, report: summary(g) };
}
// Intersect two piece streams split at natural crossings, then split S2-S1.
export function section(S, line) {
  const [n, a, b] = S.map((s) => cut(s, line));
  const A = compare(n, a).pieces,
    B = compare(n, b).pieces;
  const areas = empty(),
    pieces = [];
  let known = 0;
  for (let i = 0, j = 0; i < A.length && j < B.length;) {
    const u = A[i],
      v = B[j],
      l = Math.max(u[0], v[0]),
      r = Math.min(u[1], v[1]);
    if (u[1] <= v[1]) i++;
    if (v[1] <= u[1]) j++;
    if (r - l < 1e-8) continue;
    function row(s) {
      const y = height(u, s),
        top = (p) => y + height([p[0], p[1], p[4], p[5]], s);
      return [s, y, top(u), top(v)];
    }
    const d = (s) => row(s)[3] - row(s)[2],
      p = d(l),
      q = d(r);
    const ends = p * q < 0 ? [l + ((r - l) * p) / (p - q), r] : [r];
    let left = row(l);
    for (const end of ends) {
      const right = row(end),
        w = end - left[0];
      for (const e of [left, right]) add(areas, column(...e.slice(1)), w / 2);
      known += w;
      pieces.push([left, right]);
      left = right;
    }
  }
  return { line, L: len(line), known, areas: known ? areas : null, pieces };
}
