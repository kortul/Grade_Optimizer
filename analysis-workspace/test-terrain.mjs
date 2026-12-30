import test from "node:test";
import assert from "node:assert/strict";
import { preserveInspector, sectionReference } from "./workspace.mjs";

test("terrain redraw preserves mounted inspector only while on its tab", () => {
  const button = {}, frame = {};
  const root = {
    children: ["HEADER", "NAV", "MAIN", "OUTPUT"].map(tagName => ({tagName, hidden:false})),
    querySelector(selector) {
      return selector === "#aw-terrain .native" ? this.frame : button;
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

test("report reference keeps requested and sampled station distinct and checks publication", () => {
  const data = {revision:"rev", hashes:{axis:"a"}};
  const r = {id:"A", name:"A", length:100, coverage:{width:2}};
  const detail = {hashes:data.hashes, sections:{A:[[60,12,0,0,0,1],[80,15,0,0,0,0]]}};
  const read = s => sectionReference(data, detail, r, s);
  assert.deepEqual(read(76).map(x => x[1]), ["A",76,80,15,0,"rev","Не включены"]);
  assert.equal(read(70)[2][1],60);
  for (const s of [NaN,-1,101,null]) assert.equal(read(s),null);
  detail.hashes = {axis:"b"};
  assert.equal(read(76),null);
  data.hashes = {axis:"a", terrain:"t"};
  detail.hashes = {terrain:"t", axis:"a"};
  assert.equal(read(76)[2][1],80);
  detail.hashes = {axis:"a"};
  assert.equal(read(76),null);
  for (const bad of [{axis:" "}, {axis:null}, ["a"], {}, "a"]) {
    data.hashes = detail.hashes = bad;
    assert.equal(read(76),null);
  }
  detail.hashes = data.hashes = {axis:"a"};
  detail.sections.A[1][5] = null;
  assert.equal(read(76),null);
  detail.sections.A.pop();
  assert.equal(read(60),null);
});
