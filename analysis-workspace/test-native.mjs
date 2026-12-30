import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three/webgpu";
import { terrainScene } from "./terrain-scene.mjs";
import { calculations, projectStation } from "./terrain.mjs";
import {
  point,
  frame,
  reopen,
  method,
} from "../experiments/sections184/core.mjs";
import { physical } from "../experiments/sections184/sources.mjs";
import { sample } from "../experiments/heatmap173/engine.mjs";

test("CAD restoration, chart and plan round trip without rendering offsets", () => {
  const world = physical([110, 220, 330], {
    linearUnit: "cm",
    metersPerUnit: 0.01,
    cadBridge: {
      inverseApplied: true,
      workingGroups: [{ originalOffset: [10, 20, 30], originalScale: 2 }],
    },
  });
  assert.deepEqual(world, [2, 4, 6]);
  const line = [
    [2, 6],
    [-1, 10],
  ];
  for (const s of [0, 2.5, 5])
    assert.equal(projectStation(line, point(line, s)), s);
  assert.equal(projectStation(line, [5, 2]), 0);
  assert.equal(projectStation(line, [-4, 14]), 5);
});
test("late worker messages after supersession, invalidation and cancellation", () => {
  let stopped = 0,
    accepted = [];
  const worker = {
    postMessage() {},
    terminate() {
      stopped++;
    },
  };
  const jobs = calculations(() => worker);
  const run = () => jobs.run({}, (r) => accepted.push(r.seq));
  run();
  const old = worker.onmessage;
  run();
  old({ data: { seq: 1 } });
  worker.onmessage({ data: { seq: 1 } });
  worker.onmessage({ data: { seq: 2 } });
  jobs.invalidate();
  worker.onmessage({ data: { seq: 2 } });
  run();
  jobs.cancel();
  worker.onmessage({ data: { seq: 4 } });
  jobs.cancel();
  assert.equal(stopped, 1);
  assert.deepEqual(accepted, [2]);
});
test("repeated overlay replacement disposes geometry and materials and preserves host objects", () => {
  const scene = new T.Scene(),
    base = new T.Group();
  scene.add(base);
  const view = terrainScene(
    T,
    scene,
    new T.PerspectiveCamera(),
    null,
    (Class, options) => new Class(options),
  );
  let released = 0;
  for (let i = 0; i < 12; i++) {
    view.paint({ cells: [0, 1, 2, NaN, 3, 4, 5, 0], h: 1 }, i % 2);
    view.mark([0, 1, 2]);
    const group = scene.children[1];
    assert.equal(group.children.length, 2);
    for (const mesh of group.children)
      for (const resource of [mesh.geometry, mesh.material])
        resource.addEventListener("dispose", () => released++);
    view.clear();
    assert.deepEqual(scene.children, [base]);
  }
  assert.equal(released, 48);
});
test("unknown heights are not zero and obsolete sections cannot be silently opened", () => {
  assert.equal(sample(1, 2, NaN, 5).d, null);
  assert.equal(sample(1, 2, 5, 5).d, 0);
  const source = {
    frame,
    unit: "m",
    id: "terrain",
    revision: "a",
    publication: "p",
    design: "n",
  };
  const saved = { sources: [source], method };
  assert.equal(reopen(saved, [{ ...source, revision: "b" }]), "stale");
  assert.equal(reopen(saved, [{ ...source, unit: "cm" }]), "blocked");
});
