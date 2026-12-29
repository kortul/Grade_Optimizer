// Run from experiments/reports192 after export188/snapshot.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { available, prepare } from "../export188/report.mjs";
import { delta, demo } from "../export188/extras.mjs";
const read = (k) => JSON.parse(readFileSync("../export188/" + k + ".json"));
const data = read("routes"),
  detail = read("sections");
for (const stage of ["queue1", "queue2", "shared", "all"]) {
  const pool = available(data, stage),
    ids = pool.map((r) => r.id);
  const [summary, routes] = prepare(data, { stage, ids: [...ids, ...ids] });
  assert.equal(summary.values[6][1], new Set(ids).size);
  assert.deepEqual(
    routes.values.map((r) => r[0]),
    ids,
  );
  assert.equal(
    summary.values[11][1],
    pool.reduce((a, r) => a + r.length, 0),
  );
}
const pair = data.routes.filter((r) => r.name === "A1");
assert.equal(pair.length, 2);
assert.notEqual(pair[0].id, pair[1].id);
const [summary, routes, warnings] = prepare({
  ...data,
  routes: pair.map((r, i) => ({
    ...r,
    length: i ? null : 0,
    coverage: { ...r.coverage, axis: "partial" },
  })),
});
assert.equal(summary.values[11][1], null);
assert.equal(routes.values[0][6], 0);
assert.equal(routes.values[1][6], null);
assert.match(JSON.stringify(warnings), /частично/);
assert.throws(
  () =>
    prepare(data, { detail: { ...detail, hashes: {} }, include: ["width"] }),
  /Устаревшая/,
);
assert.throws(() => prepare(data, { stage: "queue1", ids: ["queue2-f2"] }));
assert.equal(demo("comparison")[0].values[2][4], null);
const a = {
  scope: "q",
  geometry: "r",
  method: "m",
  revision: "r",
  baseline: "a",
  unit: "м",
  metric: "d",
  coverage: "Полное",
  value: 0,
};
for (const k of Object.keys(a).filter((k) => k !== "value"))
  assert.throws(() => delta(a, { ...a, [k]: "b" }));
const shared = data.routes.find((r) => r.name === "H1");
assert.deepEqual(shared.queues, ["queue1", "queue2"]);
const [s, w] = prepare(data, { ids: ["shared-h4"], include: [] });
assert.match(JSON.stringify(w), /Нет подтверждённой пары/);
assert.equal(s.values[14][1], 1);
console.log("Scope, validity, omission and comparison checks passed");
