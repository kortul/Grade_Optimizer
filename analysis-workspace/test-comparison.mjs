import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three/webgpu";
import {
  divider,
  layers,
  passes,
  localPair,
  comparisonRenderer,
} from "./comparison-renderer.mjs";
import { difference, metrics } from "./comparison.mjs";
import { reopen, method, frame } from "../experiments/sections184/core.mjs";
import { sample } from "../experiments/heatmap173/engine.mjs";
test("local pair selection, sign, missing cells and zero reference", () => {
  assert.deepEqual(localPair(0, 2), { id: 2, reverse: false });
  assert.deepEqual(localPair(2, 0), { id: 2, reverse: true });
  for (const pair of [
    [0, 0],
    [1, 2],
    [0, 4],
    [3, 4],
    [1, 1],
  ])
    assert.equal(localPair(...pair), null);
  assert.equal(sample(1, 2, 11, 11).d, 0);
  assert.equal(sample(1, 2, 10, 14).d, -sample(1, 2, 14, 10).d);
  assert.equal(sample(1, 2, NaN, 7).d, null);
  assert.match(difference(0, 2), /не определён/);
  assert.equal(difference(3, 3), "0 (0 %)");
  const data = {
    revision: "abc",
    routes: [
      {
        queues: ["queue1", "queue2"],
        ski: 1000,
        drop: 50,
        difficulty: "green",
      },
    ],
  };
  assert.match(metrics(data, 1, 2), /Зелёная · 1 → 1 · 0/);
  assert.equal(metrics(data, 3, 4), "");
});
test("section exports cannot reopen in another order, revision or frame", () => {
  const sources = ["a", "b"].map((id) => ({
    id,
    frame,
    unit: "m",
    revision: "r",
    publication: "p",
  }));
  const saved = { method, sources };
  assert.equal(reopen(saved, sources), "current");
  assert.equal(reopen(saved, [...sources].reverse()), "blocked");
  for (const patch of [
    { revision: "other" },
    { publication: "other" },
    { frame: "world" },
  ])
    assert.notEqual(
      reopen(saved, [sources[0], { ...sources[1], ...patch }]),
      "current",
    );
});
test("responsive pass boundaries and stage ownership", () => {
  assert.deepEqual(layers(0), []);
  assert.deepEqual(layers(2), [1, 2]);
  assert.deepEqual(layers(3), [3]);
  assert.deepEqual(layers(4), [4]);
  for (const width of [390, 768, 1280, 1440, 1920, 981]) {
    for (const fraction of [-1, 0.3, 1.2]) {
      const [[a, x, l], [b, y, r]] = passes(
        { mode: "wipe", a: 3, b: 4, fraction },
        width,
      );
      assert.deepEqual([a, b, x, y, l + r], [3, 4, 0, l, width]);
      assert.equal(l, Math.round(divider(fraction) * width));
    }
  }
});
test("dual pass parity, repeated exit and restoration on device errors", () => {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(42, 1.6, 0.1, 6000);
  const state = {
    mode: "overview",
    baseTerrain: new T.Group(),
    importedAssets: ["slopes_stage1", "stage_2"].map((id) => ({
      id,
      root: new T.Group(),
    })),
  };
  const before = camera.projectionMatrix.clone(),
    calls = [];
  const renderer = {
    getSize: () => ({ x: 1280, y: 800 }),
    getScissor() {},
    getViewport() {},
    getScissorTest: () => false,
    autoClear: true,
    setViewport() {},
    setScissor() {},
    setScissorTest() {},
    render(s, cam) {
      calls.push(cam.projectionMatrix.clone());
    },
  };
  const view = comparisonRenderer(T, null, renderer, scene, camera, state);
  for (let i = 0; i < 20; i++) {
    view.set({ a: 1, b: 2, mode: i % 2 ? "wipe" : "split", fraction: 0.2 });
    view.draw();
    assert.deepEqual(calls.pop(), calls.pop());
    view.stop();
    assert.equal(view.draw(), false);
  }
  renderer.render = () => {
    throw Error("device");
  };
  view.set({ a: 0, b: 2, mode: "split" });
  assert.throws(() => view.draw(), /device/);
  assert.ok(state.importedAssets.every((a) => a.root.visible));
  assert.equal(renderer.autoClear, true);
  assert.deepEqual(camera.projectionMatrix, before);
});
