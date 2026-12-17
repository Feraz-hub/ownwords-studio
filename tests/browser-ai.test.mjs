import test from "node:test";
import assert from "node:assert/strict";
import { BrowserAI } from "../ui/browser-ai.js";
import {
  BROWSER_MODEL,
  buildRewriteRequest,
  selectEvidence,
} from "../ui/voice-ai.js";
const workers = [];
class MockWorker {
  constructor() {
    workers.push(this);
  }
  postMessage(message) {
    this.message = message;
  }
  terminate() {
    this.terminated = true;
  }
  emit(data) {
    this.onmessage({ data: { id: this.message.id, ...data } });
  }
}
test("browser inference is opt-in, streams locally, and cancellation releases the worker", async () => {
  const original = globalThis.Worker;
  globalThis.Worker = MockWorker;
  try {
    const engine = new BrowserAI();
    assert.equal(workers.length, 0);
    const loading = engine.load();
    const worker = workers.at(-1);
    assert.equal(worker.message.action, "load");
    worker.emit({ type: "ready", device: "wasm" });
    await loading;
    assert.equal(engine.ready, true);
    let streamed = "";
    const result = engine.rewrite(
      [{ role: "user", content: "My private writing." }],
      { onText: (value) => (streamed = value) },
    );
    worker.emit({ type: "token", text: "Clear writing." });
    worker.emit({ type: "result", text: "Clear writing." });
    assert.equal(await result, "Clear writing.");
    assert.equal(streamed, "Clear writing.");
    const controller = new AbortController();
    const interrupted = engine.rewrite([], { signal: controller.signal });
    controller.abort();
    await assert.rejects(interrupted, { name: "AbortError" });
    assert.equal(worker.terminated, true);
    assert.equal(engine.ready, false);
  } finally {
    globalThis.Worker = original;
  }
});
test("browser requests have bounded voice evidence and a shorter draft limit", () => {
  const state = {
    samples: Array.from({ length: 4 }, (_, i) => ({
      title: String(i),
      text: "words ".repeat(300),
    })),
    edits: [
      {
        before: "Very formal.",
        after: "Keep it simple.",
        note: "Direct words.",
        mode: "Everyday",
      },
    ],
    preferences: "x".repeat(2000),
  };
  const draft = { text: "The meeting is at 3pm.", mode: "Everyday" };
  const evidence = selectEvidence(state, draft, true);
  assert.equal(evidence.samples.length, 2);
  assert.equal(evidence.samples[0].text.length, 350);
  assert.equal(evidence.preferences.length, 600);
  const request = buildRewriteRequest(state, draft, BROWSER_MODEL);
  assert.equal(request.model, BROWSER_MODEL);
  assert.equal(request.messages[2].role, "assistant");
  assert.equal(request.messages[2].content, "Keep it simple.");
  assert.match(request.messages.at(-1).content, /The meeting is at 3pm/);
  assert.throws(
    () =>
      buildRewriteRequest(
        state,
        { ...draft, text: "a".repeat(1501) },
        BROWSER_MODEL,
      ),
    /1,500/,
  );
});
test("a late error from a terminated worker cannot cancel a newer load", async () => {
  const original = globalThis.Worker;
  globalThis.Worker = MockWorker;
  try {
    const engine = new BrowserAI(),
      firstLoad = engine.load(),
      first = workers.at(-1);
    first.emit({ type: "ready", device: "wasm" });
    await firstLoad;
    engine.dispose();
    const reloading = engine.load(),
      second = workers.at(-1);
    first.onerror();
    assert.notEqual(second.terminated, true);
    second.emit({ type: "ready", device: "wasm" });
    await reloading;
    assert.equal(engine.ready, true);
    engine.dispose();
  } finally {
    globalThis.Worker = original;
  }
});

test("a long essay can contribute an example beyond its opening", () => {
  const state = {samples:[{text:"The opening. ".repeat(100)+"Our ferry crossed the lagoon at noon."}],edits:[],preferences:""};
  const evidence = selectEvidence(state,{text:"The ferry crossed the lagoon."},true);
  assert.match(evidence.samples[0].text,/ferry crossed the lagoon/);
});

test("formal introductions are removed only on request, preserving the actual claim", () => {
  const state = {samples:[],edits:[],preferences:"Keep my tone."};
  const draft = {text:"Please note that the ferry may leave at 4pm.",mode:"Everyday"};
  const prompt = () => buildRewriteRequest(state,draft,BROWSER_MODEL).messages.at(-1).content;
  assert.ok(prompt().endsWith(draft.text));
  state.preferences = "Skip formal openings.";
  assert.ok(prompt().endsWith("The ferry may leave at 4pm."));
});
