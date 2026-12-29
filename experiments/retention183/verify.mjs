import { readFile } from "node:fs/promises";
import { load } from "../sections184/sources.mjs";
import { grid, probe, stats } from "../heatmap173/engine.mjs";
import { demo, calculate, section } from "./engine.mjs";
const timed = (fn) => {
  const start = performance.now(),
    value = fn();
  return [value, performance.now() - start];
};
const S = demo();
const convergence = [2, 1, 0.5, 0.25, 0.125].map((h) => {
  const [{ report }, ms] = timed(() => calculate(S, h));
  const [, repeatMs] = timed(() => calculate(S, h));
  return {
    h,
    ms,
    repeatMs,
    gridBytes: (24 * 6400) / h ** 2,
    ...report.volumes,
    benchE: report.terraces[0].E,
  };
});
const [, sections100ms] = timed(() => {
  for (let i = 0; i < 100; i++)
    section(S, [
      [i, 0],
      [100 - i, 64],
    ]);
});
// Connected near-horizontal interiors. Reject invalid and discontinuous neighbours.
function candidates(g) {
  const { b, n, h } = g,
    seen = new Uint8Array(b.length),
    patches = [];
  for (let i = n; i < b.length - n; i++) {
    if (i % n === 0 || i % n === n - 1) continue;
    if (
      [i - 1, i + 1, i - n, i + n].every(
        (j) => Math.abs(b[i] - b[j]) <= h * Math.tan(Math.PI / 90),
      )
    )
      seen[i] = 1;
  }
  for (let i = 0; i < b.length; i++)
    if (seen[i]) {
      const queue = [i];
      seen[i] = 0;
      for (const j of queue)
        for (const k of [j - 1, j + 1, j - n, j + n])
          if (seen[k] && Math.abs(b[k] - b[i]) < 0.15) {
            seen[k] = 0;
            queue.push(k);
          }
      if (queue.length * h * h >= 5)
        patches.push({
          x: g.x + (i % n) * h,
          z: g.z + Math.floor(i / n) * h,
          y: b[i],
          interiorM2: queue.length * h * h,
        });
    }
  return {
    count: patches.length,
    largest: patches.sort((a, b) => b.interiorM2 - a.interiorM2).slice(0, 3),
  };
}
const read = async (p) => (await readFile("../../" + p)).buffer;
const N = await load(0, read),
  real = [];
for (let i = 1; i <= 4; i++) {
  const s = await load(i, read),
    [g, ms] = timed(() => grid(N, s, i < 3 ? 2 : 0.5));
  const { max, min } = stats(g);
  const [, probe100ms] = timed(() => {
    for (let j = 0; j < 100; j++) probe(N, s, [max.x, max.z]);
  });
  real.push({
    id: s.meta.id,
    revision: s.meta.revision,
    loadMs: s.loadMs,
    indexMs: s.indexMs,
    ms,
    probe100ms,
    min,
    max,
    candidates: i > 2 ? candidates(g) : null,
  });
}
console.log(
  JSON.stringify(
    { convergence, sections100ms, real, memory: process.memoryUsage() },
    null,
    2,
  ),
);
