import test from "node:test";
import assert from "node:assert/strict";
import { point } from "./scene.mjs";
import { flags, kind, scoped, validate, runWorker } from "./model.mjs";
import { readFileSync } from "node:fs";
import { available } from "../experiments/export188/report.mjs";
const source = JSON.parse(
  readFileSync(
    new URL("../experiments/export188/routes.json", import.meta.url),
  ),
);
test("known publication and coverage, stable shared H1 identity", () => {
  const q1 = available(source, "queue1"),
    q2 = available(source, "queue2"),
    shared = available(source, "shared");
  assert.deepEqual(
    [
      q1.length,
      q2.length,
      q2.filter((r) => r.owner === "queue2").length,
      shared.length,
      new Set([...q1, ...q2]).size,
    ],
    [22, 44, 27, 17, 49],
  );
  const h1 = q1.find((r) => r.name === "H1");
  assert.ok(q2.includes(h1));
  assert.ok(!q1.find((r) => r.name === "H4").minimum);
  const all = source.routes,
    hits = all.flatMap((r) => r.hits);
  assert.deepEqual(
    [
      all.filter((r) => r.grades.some((g) => g.min && g.max)).length,
      all.filter((r) => r.minimum).length,
      all.filter((r) => !r.minimum).length,
      all.reduce((a, r) => a + r.coverage.width, 0),
    ],
    [49, 35, 14, 5555],
  );
  assert.deepEqual(
    ["extreme", "flag", "missing"].map(
      (k) => hits.filter((h) => kind(h) === k).length,
    ),
    [294, 447, 63],
  );
});
test("local filter preserves raw data and all missing checks and extrema", () => {
  const d = validate({
    version: 1,
    id: crypto.randomUUID(),
    revision: source.revision,
    min: 30,
    name: "Проверка",
  });
  const filtered = scoped(source, d);
  assert.equal(flags(filtered.routes).length, flags(source.routes, 30).length);
  assert.equal(flags(source.routes).length, 447);
  for (const r of filtered.routes)
    assert.deepEqual(
      r.hits.filter((h) => kind(h) !== "flag"),
      source.routes
        .find((a) => a.id === r.id)
        .hits.filter((h) => kind(h) !== "flag"),
    );
  assert.throws(() => scoped(source, { ...d, revision: "old" }));
  assert.throws(() => validate({ ...d, name: "<img>" }));
  assert.equal(scoped(source, null), source);
});
test("station interpolation respects fractional end and zero without modifying coordinates", () => {
  const axis = new Float64Array([1, 0, 2, 0, 3, -2, 4, 2.1, 7, -4, 6, 6.1]);
  assert.deepEqual(point(axis, 0), [1, 0, 2]);
  assert.deepEqual(point(axis, 1.05), [2, -1, 3]);
  assert.deepEqual(point(axis, 6.1), [7, -4, 6]);
  assert.equal(axis[1], 0);
});
test("progress does not resolve report jobs and cancellation terminates workers", async (t) => {
  let stopped = 0;
  const prev = globalThis.Worker;
  t.after(() => {
    globalThis.Worker = prev;
  });
  globalThis.Worker = class {
    postMessage() {
      this.onmessage({ data: { progress: "Вёрстка" } });
      this.onmessage({ data: { bytes: 42 } });
    }
    terminate() {
      stopped++;
    }
  };
  const abort = new AbortController();
  assert.equal((await runWorker("./test.mjs", {}, abort.signal)).bytes, 42);
  const waiting = runWorker("./test.mjs", null, abort.signal);
  abort.abort();
  await assert.rejects(waiting, /Отменено/);
  assert.equal(stopped, 2);
});
