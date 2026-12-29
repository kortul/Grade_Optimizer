import { extract, hashes as expected } from "./source.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const read = (p) => JSON.parse(readFileSync(p + ".json"));
const ref = read("../concerns181/report");
const hashes = {};
function source(p) {
  const bytes = readFileSync("../../clients/alpine-resort/" + p + ".json");
  hashes[p] = createHash("sha256").update(bytes).digest("hex");
  return JSON.parse(bytes);
}
const { curves } = source("data/slope-curves"),
  { slopes } = source("slope-optimization");
assert.deepEqual(hashes, expected);
const { data, detail } = extract(curves, slopes, ref, assert.deepEqual);
writeFileSync("routes.json", JSON.stringify(data));
writeFileSync("sections.json", JSON.stringify(detail));
