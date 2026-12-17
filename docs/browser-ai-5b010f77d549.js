// A disposable worker keeps model loading and inference off the editor thread.
const WORKER_URL = "./browser-worker-11da586042f0.js";
export class BrowserAI {
  constructor() {
    this.worker = null;
    this.ready = false;
    this.pending = null;
    this.nextId = 0;
    this.device = null;
  }
  ensureWorker() {
    if (this.worker) return;
    this.worker = new Worker(new URL(WORKER_URL, import.meta.url), {
      type: "module",
    });
    const activeWorker = this.worker;
    this.worker.onmessage = ({ data }) => {
      if (this.worker !== activeWorker) return;
      if (!this.pending || data.id !== this.pending.id) return;
      const p = this.pending;
      if (data.type === "progress") {
        p.onProgress?.(data);
        return;
      }
      if (data.type === "token") {
        p.onText?.(data.text);
        return;
      }
      if (data.type === "ready") {
        this.ready = true;
        this.device = data.device;
        this.pending = null;
        p.cleanup();
        p.resolve(data);
        return;
      }
      if (data.type === "result") {
        this.pending = null;
        p.cleanup();
        p.resolve(data.text);
        return;
      }
      if (data.type === "error") {
        this.pending = null;
        p.cleanup();
        p.reject(new Error(data.message));
      }
    };
    this.worker.onerror = () => {
      if (this.worker !== activeWorker) return;
      this.dispose(
        new Error(
          "Browser AI could not start. Try a current Chrome or Edge browser, or use the optional Ollama engine.",
        ),
      );
    };
  }
  run(action, payload, { signal, onProgress, onText } = {}) {
    if (this.pending)
      return Promise.reject(
        new Error("Browser AI is busy. Wait for it to finish or cancel."),
      );
    if (signal?.aborted)
      return Promise.reject(new DOMException("Cancelled", "AbortError"));
    this.ensureWorker();
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const abort = () =>
        this.dispose(new DOMException("Cancelled", "AbortError"));
      const cleanup = () => signal?.removeEventListener("abort", abort);
      this.pending = { id, resolve, reject, onProgress, onText, cleanup };
      signal?.addEventListener("abort", abort, { once: true });
      this.worker.postMessage({ id, action, ...payload });
    });
  }
  async load(options = {}) {
    if (this.ready) return { device: this.device };
    return this.run("load", {}, options);
  }
  async rewrite(messages, options = {}) {
    if (!this.ready) throw new Error("Load browser AI first.");
    return this.run("rewrite", { messages }, options);
  }
  dispose(reason = new DOMException("Cancelled", "AbortError")) {
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.device = null;
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      p.cleanup();
      p.reject(reason);
    }
  }
}
