import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
test("the page and offline worker use the same content-versioned AI module", async () => {
  execFileSync(process.execPath, ["scripts/build.mjs"]);
  const html = await readFile("docs/index.html", "utf8"),
    sw = await readFile("docs/sw.js", "utf8");
  const name = html.match(/from "\.\/(voice-ai-[a-f0-9]{12}\.js)"/)[1];
  assert.match(sw, new RegExp(name));
  assert.match(sw, /ownwords-[a-f0-9]{12}/);
  assert.equal(
    await readFile("docs/" + name, "utf8"),
    await readFile("ui/voice-ai.js", "utf8"),
  );
  const controls = html.match(
    /from "\.\/(select-controls-[a-f0-9]{12}\.js)"/,
  )[1];
  assert.match(sw, new RegExp(controls));
  assert.equal(
    await readFile("docs/" + controls, "utf8"),
    await readFile("ui/select-controls.js", "utf8"),
  );
  assert.match(sw, /fonts\/figtree-variable.ttf/);
  assert.ok((await readFile("docs/fonts/figtree-variable.ttf")).length > 1000);
  const browser = html.match(/from "\.\/(browser-ai-[a-f0-9]{12}\.js)"/)[1];
  assert.match(sw, new RegExp(browser));
  const browserCode = await readFile("docs/" + browser, "utf8");
  const worker = browserCode.match(/browser-worker-[a-f0-9]{12}\.js/)[0];
  assert.ok((await readFile("docs/" + worker)).length > 1000);
  assert.doesNotMatch(
    sw,
    new RegExp(worker),
    "large engine assets load only after the user opts in",
  );
});
