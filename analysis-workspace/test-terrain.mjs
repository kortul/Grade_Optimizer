import test from "node:test";
import assert from "node:assert/strict";
import { preserveInspector } from "./workspace.mjs";

test("terrain redraw preserves mounted inspector only while on its tab", () => {
  const button = {}, frame = {};
  const root = {
    children: ["HEADER", "NAV", "MAIN", "OUTPUT"].map(tagName => ({tagName, hidden:false})),
    querySelector(selector) {
      return selector === "#aw-terrain iframe" ? this.frame : button;
    },
  };
  assert.equal(preserveInspector(root, 6, false), false);
  root.frame = frame;
  assert.equal(preserveInspector(root, 6, true), true);
  assert.deepEqual(root.children.map(c => c.hidden), [false,true,true,true]);
  assert.equal(button.textContent, "+");
  assert.equal(preserveInspector(root, 6, false), true);
  assert.ok(root.children.every(c => !c.hidden));
  assert.equal(button.textContent, "−");
  assert.equal(root.frame, frame);
  assert.equal(preserveInspector(root, 0, false), false);
});
