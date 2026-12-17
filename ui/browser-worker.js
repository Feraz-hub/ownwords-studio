import {
  AutoTokenizer,
  AutoModelForCausalLM,
  TextStreamer,
  env,
} from "@huggingface/transformers";
const MODEL = "onnx-community/Qwen3-0.6B-ONNX-OPT";
const REVISION = "4799e655597b49210adb5c1ebe5b9d3bd04005a0";
env.allowLocalModels = false;
env.useBrowserCache = true;
const runtimeBase = new URL("./runtime/", self.location.href);
// Preserve the runtime choice made by Transformers.js (including older Safari).
const upstreamRuntime = env.backends.onnx.wasm.wasmPaths;
const runtimeSuffix =
  typeof upstreamRuntime === "object" &&
  upstreamRuntime?.mjs &&
  !upstreamRuntime.mjs.includes(".asyncify.")
    ? ""
    : ".asyncify";
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL("ort-wasm-simd-threaded" + runtimeSuffix + ".mjs", runtimeBase)
    .href,
  wasm: new URL("ort-wasm-simd-threaded" + runtimeSuffix + ".wasm", runtimeBase)
    .href,
};
env.backends.onnx.wasm.numThreads = 1;
let tokenizer,
  model,
  device = "wasm",
  busy = false;
self.onmessage = async ({ data }) => {
  const { id, action } = data;
  const send = (type, payload = {}) =>
    self.postMessage({ id, type, ...payload });
  if (busy) {
    send("error", { message: "Browser AI is busy. Please wait." });
    return;
  }
  busy = true;
  try {
    if (action === "load") {
      if (!model) {
        let lastProgress = "";
        const progress_callback = (progress) => {
          if (progress.status === "progress") {
            const key =
              progress.file + ":" + Math.floor(progress.progress || 0);
            if (key === lastProgress) return;
            lastProgress = key;
          }
          send("progress", { progress });
        };
        tokenizer = await AutoTokenizer.from_pretrained(MODEL, {
          revision: REVISION,
          progress_callback,
        });
        let adapter = null;
        try {
          adapter = await self.navigator.gpu?.requestAdapter();
        } catch {}
        device = adapter ? "webgpu" : "wasm";
        const options = {
          revision: REVISION,
          dtype: "q4",
          device,
          progress_callback,
        };
        try {
          model = await AutoModelForCausalLM.from_pretrained(MODEL, options);
        } catch (error) {
          if (device !== "webgpu") throw error;
          device = "wasm";
          send("progress", { progress: { status: "cpu-fallback" } });
          model = await AutoModelForCausalLM.from_pretrained(MODEL, {
            ...options,
            device,
          });
        }
      }
      send("ready", { device });
    } else if (action === "rewrite") {
      if (!model || !tokenizer) throw new Error("Load browser AI first.");
      const inputs = tokenizer.apply_chat_template(data.messages, {
        add_generation_prompt: true,
        return_dict: true,
        enable_thinking: false,
      });
      const inputLength = inputs.input_ids.dims[1];
      if (inputLength > 2200)
        throw new Error(
          "This section and its voice examples are too long for browser AI. Try a shorter paragraph.",
        );
      let text = "";
      const streamer = new TextStreamer(tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (chunk) => {
          text += chunk;
          send("token", { text });
        },
      });
      const output = await model.generate({
        ...inputs,
        max_new_tokens: 512,
        do_sample: false,
        streamer,
      });
      const sequence = output.tolist()[0],
        generated = sequence.slice(inputLength);
      const eos =
        model.generation_config?.eos_token_id ?? model.config?.eos_token_id;
      const endings = (Array.isArray(eos) ? eos : [eos])
        .filter((x) => x !== undefined && x !== null)
        .map((x) => BigInt(x));
      if (
        generated.length >= 512 &&
        !endings.includes(BigInt(generated.at(-1)))
      )
        throw new Error(
          "The browser model reached its length limit. Try a shorter section; your draft is unchanged.",
        );
      text = tokenizer
        .decode(generated, { skip_special_tokens: true })
        .replace(/<think>[\s\S]*?<\/think>/g, "")
        .trim();
      if (!text)
        throw new Error(
          "The model returned no rewrite. Try a shorter section.",
        );
      send("result", { text });
    } else throw new Error("Unknown browser AI action.");
  } catch (error) {
    send("error", {
      message: error.message || "Browser AI could not run on this device.",
    });
  } finally {
    busy = false;
  }
};
