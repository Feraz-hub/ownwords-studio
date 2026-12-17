import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
const src = await readFile("ui/app.js", "utf8");
const start = src.indexOf("function analyse("),
  end = src.indexOf("function renderProfile");
const vstart = src.indexOf("function validState"),
  vend = src.indexOf('document.addEventListener("click"');
const context = vm.createContext({});
vm.runInContext(
  src.slice(src.indexOf("const words ="), src.indexOf("const makeDraft =")) +
    src.slice(start, end) +
    src.slice(vstart, vend) +
    ";globalThis.testAPI={analyse,validState};",
  context,
);
const { analyse, validState } = context.testAPI;
test("punctuation and paragraph signals are computed from supplied text", () => {
  const a = analyse("Keep it short! Keep it clear.\n\nThis works, doesn’t it?");
  assert.equal(a.words, 10);
  assert.equal(a.sentences, 3);
  assert.equal(a.paragraphs, 2);
  assert.equal(a.commas, 1);
  assert.equal(a.exclamations, 1);
  assert.equal(a.contractions, 1);
});
test("empty samples avoid false sentence evidence", () => {
  assert.equal(analyse("").sentences, 0);
  assert.equal(analyse("").words, 0);
});
test("ordinary words cannot collide with object properties", () => {
  const a = analyse("constructor constructor prototype");
  assert.equal(a.frequencies.constructor, 2);
});
const draft = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Example",
  text: "Words.",
  mode: "Everyday",
  baseline: null,
  note: "",
};
const state = { samples: [], drafts: [draft], edits: [], preferences: "" };
test("existing long preferences remain readable", () => {
  assert.equal(validState({ ...state, preferences: "a".repeat(25000) }), true);
});
test("backup accepts supported workspace and rejects injected IDs and duplicate records", () => {
  assert.equal(validState(state), true);
  assert.equal(
    validState({ ...state, drafts: [{ ...draft, id: '\" onclick=alert(1)' }] }),
    false,
  );
  assert.equal(validState({ ...state, drafts: [draft, draft] }), false);
  assert.equal(validState({ ...state, drafts: [] }), false);
});
