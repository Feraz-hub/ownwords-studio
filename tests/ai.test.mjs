import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRewriteRequest,
  selectEvidence,
  readRewrite,
} from "../ui/voice-ai.js";
const workspace = {
  samples: [{ title: "Email", text: "Keep it simple. Tell me what happened." }],
  edits: [],
  preferences: "No hype.",
};
const draft = {
  text: "I would like to inform you that the meeting is at 3pm.",
  mode: "Everyday",
};
test("the already installed model receives a simpler voice prompt with saved feedback", () => {
  const r = buildRewriteRequest(
    {
      ...workspace,
      edits: [
        {
          before: "Kindly attend.",
          after: "Be there.",
          note: "Use normal words.",
          mode: "Everyday",
        },
      ],
    },
    draft,
    "qwen3:1.7b",
  );
  assert.equal(r.model, "qwen3:1.7b");
  assert.match(r.messages[1].content, /Preferred: Be there\./);
  assert.match(r.messages[1].content, /Use normal words/);
  assert.throws(() =>
    buildRewriteRequest(workspace, draft, "paid-cloud-model"),
  );
});
test("rewrites use the local model and include author evidence", () => {
  const r = buildRewriteRequest(workspace, draft);
  assert.equal(r.model, "qwen3.5:2b-q4_K_M");
  assert.equal(r.think, false);
  assert.equal(
    JSON.parse(r.messages[1].content).voiceEvidence.preferences,
    "No hype.",
  );
  assert.match(r.messages[0].content, /Preserve all facts/);
});
test("new edits change the evidence sent to the next rewrite", () => {
  const edited = {
    ...workspace,
    edits: [
      {
        before: "We are delighted!",
        after: "Good news.",
        note: "Less hype",
        mode: "Everyday",
      },
    ],
  };
  const evidence = JSON.parse(
    buildRewriteRequest(edited, draft).messages[1].content,
  ).voiceEvidence;
  assert.equal(evidence.edits[0].reason, "Less hype");
  assert.equal(evidence.edits[0].after, "Good news.");
  assert.equal(selectEvidence(workspace, draft).edits.length, 0);
});
test("evidence selection is bounded and uses relevant recent examples", () => {
  const large = {
    samples: Array.from({ length: 20 }, (_, i) => ({
      title: String(i),
      text: "meeting ".repeat(1000),
    })),
    edits: [],
    preferences: "x".repeat(5000),
  };
  const e = selectEvidence(large, draft);
  assert.equal(e.samples.length, 3);
  assert.equal(e.samples[0].title, "19");
  assert.ok(e.samples.every((x) => x.text.length <= 650));
  assert.equal(e.preferences.length, 1200);
});
test("empty, oversized, or evidence-free requests fail before contacting Ollama", () => {
  assert.throws(() => buildRewriteRequest(workspace, { ...draft, text: "" }));
  assert.throws(() =>
    buildRewriteRequest(workspace, { ...draft, text: "x".repeat(4001) }),
  );
  assert.throws(() =>
    buildRewriteRequest({ samples: [], edits: [], preferences: "" }, draft),
  );
});
function streamed(lines) {
  return new Response(
    new ReadableStream({
      start(c) {
        for (const line of lines) c.enqueue(new TextEncoder().encode(line));
        c.close();
      },
    }),
  );
}
test("streaming handles split JSON records and preserves Unicode", async () => {
  let preview = "";
  const text = await readRewrite(
    streamed([
      '{"message":{"content":"Good ',
      'news."}}\n{"done":true,"done_reason":"stop"}',
    ]),
    (s) => (preview = s),
  );
  assert.equal(text, "Good news.");
  assert.equal(preview, text);
});
test("incomplete, error, and length-limited streams cannot be accepted", async () => {
  await assert.rejects(
    readRewrite(streamed(['{"message":{"content":"Partial"}}\n']), () => {}),
    /before the rewrite finished/,
  );
  await assert.rejects(
    readRewrite(streamed(['{"error":"model failed"}\n']), () => {}),
    /model failed/,
  );
  await assert.rejects(
    readRewrite(
      streamed([
        '{"message":{"content":"Partial"},"done":true,"done_reason":"length"}\n',
      ]),
      () => {},
    ),
    /length limit/,
  );
});
