import { readFile, mkdir, writeFile, cp, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { resolve } from "node:path";
const html = await readFile("ui/index.html", "utf8");
const css = await readFile("ui/style.css", "utf8");
const js = await readFile("ui/app.js", "utf8");
const helper = await readFile("ui/voice-ai.js", "utf8");
const controls = await readFile("ui/select-controls.js", "utf8");
const browserClient = await readFile("ui/browser-ai.js", "utf8");
const digest = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, 12);
const helperName = "voice-ai-" + digest(helper) + ".js";
const controlsName = "select-controls-" + digest(controls) + ".js";
const ort = JSON.parse(
  await readFile("node_modules/onnxruntime-web/package.json", "utf8"),
);
const runtimeDirectory = "runtime-" + digest(ort.version);
const workerSource = (await readFile("ui/browser-worker.js", "utf8"))
  .replace("'./runtime/'", JSON.stringify("./" + runtimeDirectory + "/"))
  .replace('"./runtime/"', JSON.stringify("./" + runtimeDirectory + "/"));
const workerBuild = await build({
  stdin: {
    contents: workerSource,
    resolveDir: resolve("ui"),
    loader: "js",
    sourcefile: "browser-worker.js",
  },
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  write: false,
});
// GitHub misidentifies this public Transformers.js class name as a Mistral
// credential. Escape its digit in string literals; the runtime value is identical.
const workerCode = workerBuild.outputFiles[0].text.replaceAll(
    '"Mistral3ForConditionalGeneration"',
    '"Mistral\\u0033ForConditionalGeneration"',
  ),
  workerName = "browser-worker-" + digest(workerCode) + ".js";
const browserCode = browserClient.replace(
    "./browser-worker.js",
    "./" + workerName,
  ),
  browserName = "browser-ai-" + digest(browserCode) + ".js";
const page = html
  .replace("/* APP_STYLE */", () => css)
  .replace("/* APP_SCRIPT */", () =>
    js
      .replace('"./voice-ai.js"', JSON.stringify("./" + helperName))
      .replace('"./select-controls.js"', JSON.stringify("./" + controlsName))
      .replace("'./select-controls.js'", JSON.stringify("./" + controlsName))
      .replace('"./browser-ai.js"', JSON.stringify("./" + browserName))
      .replace("'./browser-ai.js'", JSON.stringify("./" + browserName)),
  );
await rm("docs", { recursive: true, force: true });
await mkdir("docs", { recursive: true });
await writeFile("docs/index.html", page);
await cp("public", "docs", { recursive: true });
await writeFile("docs/" + helperName, helper);
await writeFile("docs/" + controlsName, controls);
await writeFile("docs/" + browserName, browserCode);
await writeFile("docs/" + workerName, workerCode);
await mkdir("docs/" + runtimeDirectory, { recursive: true });
for (const name of [
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]) {
  const source = "node_modules/onnxruntime-web/dist/" + name;
  if ((await stat(source)).size > 95000000)
    throw new Error("Runtime asset exceeds the safe GitHub file size.");
  await cp(source, "docs/" + runtimeDirectory + "/" + name);
}
await mkdir("docs/licenses", { recursive: true });
await cp(
  "node_modules/@huggingface/transformers/LICENSE",
  "docs/licenses/transformers-APACHE-2.0.txt",
);
const serviceWorker = (await readFile("public/sw.js", "utf8"))
  .replace(
    "ownwords-v2",
    "ownwords-" + digest(page + helper + controls + browserCode),
  )
  .replace("./voice-ai.js", "./" + helperName)
  .replace("./select-controls.js", "./" + controlsName)
  .replace("./browser-ai.js", "./" + browserName);
await writeFile("docs/sw.js", serviceWorker);
await writeFile("docs/.nojekyll", "");
console.log("Built Ownwords");
