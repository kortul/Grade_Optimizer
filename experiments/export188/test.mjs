import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { available, prepare } from "./report.mjs";
import { delta, scenario } from "./extras.mjs";
import { create, examples } from "./draft177.mjs";
import { physical } from "../passport170/model.js";
import { write } from "./book.mjs";
import { createRequire } from "node:module";
globalThis.ExcelJS = createRequire(import.meta.url)("./exceljs.min.js");
const read = (k) => JSON.parse(readFileSync(k + ".json"));
const d = read("routes"),
  detail = read("sections");
assert.deepEqual(
  ["queue1", "queue2", "shared", "all"].map((q) => available(d, q).length),
  [22, 44, 17, 49],
);
assert.equal(d.routes.filter((r) => r.owner === "queue2").length, 27);
assert.equal(d.routes.filter((r) => r.grades.some((g) => g.min)).length, 49);
assert.equal(d.routes.filter((r) => !r.minimum).length, 14);
assert.equal(Object.keys(detail.sections).length, 35);
for (const name of ["F2", "F3"]) {
  const r = d.routes.find((r) => r.name === name);
  const a = detail.sections[r.id];
  assert.equal(a[0][0], 0);
  assert.equal(a.at(-1)[0], r.length);
  assert.equal(Math.min(...a.map((x) => x[1])), r.minimum.w);
}
const pair = d.routes
  .slice(0, 2)
  .map((r, i) => ({
    ...r,
    name: "=1+2",
    owner: "queue" + (i + 1),
    length: i ? null : 0,
    coverage: { ...r.coverage, axis: "partial" },
  }));
const tables = prepare({ ...d, routes: pair });
assert.equal(tables[0].values[11][1], null);
assert.match(JSON.stringify(tables), /частично/);
assert.match(JSON.stringify(tables), /не подтверждены/);
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(await write(tables));
const s = wb.getWorksheet("Трассы");
assert.equal(s.getCell("B3").value, "=1+2");
assert.equal(s.getCell("G3").value, 0);
assert.equal(s.getCell("G4").value, null);
assert.notEqual(s.getCell("A3").value, s.getCell("A4").value);
assert.throws(() => prepare(d, { include: ["width"], detail: { hashes: {} } }));
const a = {
  baseline: "b",
  geometry: "g",
  revision: "r",
  scope: "q",
  unit: "m",
  method: "m",
  coverage: "Полное",
  metric: "x",
  value: 0,
};
assert.equal(delta(a, a)[4], null);
for (const k of ["baseline", "geometry", "coverage", "revision"])
  assert.throws(() => delta(a, { ...a, [k]: "other" }));
const draft = create(examples[0], "Проверка");
draft.overrides.depth = 2;
assert.match(JSON.stringify(scenario(JSON.stringify(draft))), /Maya/);
draft.source.geometryRevision = "old";
assert.match(JSON.stringify(scenario(JSON.stringify(draft))), /Устаревшая/);
assert.equal(
  physical({
    boundaryGeneration: { stageOneSource: true },
    left: { points: [[0, 100, 0]] },
  }).left.points[0][1] !== 100,
  true,
);
console.log("Reconciliation passed");
