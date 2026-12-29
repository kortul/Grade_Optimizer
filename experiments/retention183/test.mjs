import assert from "node:assert/strict";
import {
  column,
  calculate,
  check,
  demo,
  section,
  reconcile,
  percent,
  lineage,
} from "./engine.mjs";
import { index } from "../sections184/core.mjs";
import { probe } from "../heatmap173/engine.mjs";
const near = (x, y) => assert(Math.abs(x - y) < 1e-6, x + " != " + y);
for (const [a, b, K, E, A, C, B] of [
  [2, 2, 2, 0, 0, 0, 0],
  [2, 5, 2, 0, 3, 0, 0],
  [5, 2, 2, 3, 0, 0, 0],
  [2, 0, 0, 2, 0, 0, 0],
  [2, -1, 0, 2, 0, 1, 0],
  [-2, 3, 0, 0, 5, 0, 2],
  [-2, -5, 0, 0, 0, 3, 0],
  [-5, -2, 0, 0, 3, 0, 3],
]) {
  const q = column(0, a, b);
  assert.deepEqual([q.K, q.E, q.A, q.C, q.B], [K, E, A, C, B]);
}
for (let a = -10; a <= 10; a++)
  for (let b = -10; b <= 10; b++) {
    const q = column(0, a, b);
    reconcile(q).forEach((x) => near(x, 0));
    near(q.K, Math.max(0, Math.min(a, b)));
    near(q.A, column(0, b, a).R);
  }
const million = 1e6;
near(column(0, 2, 5).A * million, 3e6);
near((column(0, 2, 1).R + column(0, 1, 5).A) * million, 5e6);
assert.equal(percent(0, 0), null);
for (let i = 0; i < 3; i++) {
  const y = [1, 2, 3];
  y[i] = NaN;
  assert.equal(column(...y).state, 7);
}
const S = demo(),
  { report: t } = calculate(S, 0.5);
near(t.volumes.A, 9600);
near(t.volumes.R, 9600);
near(t.volumes.D, 0);
assert(Math.abs(t.terraces[0].E - 207.36) < 0.1);
assert.equal(t.terraces[0].covered, 72);
assert.equal(t.terraces[0].reduced, 72);
assert.equal(t.terraces[0].function, "unknown");
near(calculate(demo("gap"), 1).report.areas[7], 800);
for (const patch of [
  { scale: 0.01 },
  { frame: "other" },
  { parent: "stale" },
  { unit: "cm" },
]) {
  const x = demo();
  Object.assign(x[2].meta, patch);
  assert.throws(() => check(x));
}
const before = [
  { id: 1, name: "T" },
  { id: 2, name: "T" },
];
assert.deepEqual(
  lineage(before, [
    { id: 3, parents: [1, 2] },
    { id: 4, parents: [1] },
  ]),
  [
    { id: 1, children: [3, 4] },
    { id: 2, children: [3] },
  ],
);
const T = (v) => index(S[0].meta, new Float64Array(v));
const a = [0, 1, 0],
  b = [0, 1, 1],
  c = [1, 1, 1],
  d = [1, 1, 0];
const X = T([...a, ...b, ...c, ...a, ...c, ...d]),
  Y = T([...a, ...b, ...d, ...b, ...c, ...d]);
near(probe(X, Y, [0.5, 0.5]).d, 0);
const copy = (i, j) => Array.from(X.v, (v, k) => v + (k % 3 === i ? j : 0));
assert.equal(
  probe(X, T([...X.v, ...copy(1, 2)]), [0.3, 0.5]).state,
  "ambiguous",
);
const Z = T([...X.v, ...copy(0, 2)]);
near(
  section(
    [Z, Z, Z],
    [
      [0, 0.5],
      [3, 0.5],
    ],
  ).known,
  2,
);
S[1].meta.displayLift = 0.1;
near(calculate(S, 0.5).report.volumes.D, 0);
for (const line of [
  [
    [20, 0],
    [20, 64],
  ],
  [
    [0, 1],
    [99, 61],
  ],
]) {
  const q = section(S, line);
  near(q.known, q.L);
  near(q.areas.E, section(S, line.reverse()).areas.E);
  reconcile(q.areas).forEach((x) => near(x, 0));
}
near(
  section(S, [
    [20, 0],
    [20, 64],
  ]).areas.E,
  69.12,
);
console.log("retention checks passed");
