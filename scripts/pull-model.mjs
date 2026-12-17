// Uses the local Ollama API. No account or cloud inference is involved.
const response = await fetch("http://127.0.0.1:11434/api/pull", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model: "qwen3.5:2b-q4_K_M", stream: true }),
});
if (!response.ok) throw new Error("Open Ollama and try again.");
const decoder = new TextDecoder();
let pending = "",
  last = "",
  lastPrinted = 0;
for await (const chunk of response.body) {
  pending += decoder.decode(chunk, { stream: true });
  let pos;
  while ((pos = pending.indexOf("\n")) >= 0) {
    const line = pending.slice(0, pos);
    pending = pending.slice(pos + 1);
    if (!line.trim()) continue;
    const data = JSON.parse(line);
    if (data.error) throw new Error(data.error);
    const percent = data.total
      ? Math.floor((100 * data.completed) / data.total)
      : null;
    const bucket = percent === null ? "" : Math.floor(percent / 10);
    const key = data.status + ":" + bucket;
    if (key !== last || Date.now() - lastPrinted > 60000) {
      console.log(
        data.status +
          (percent === null
            ? ""
            : " " +
              percent +
              "% (" +
              Math.round(data.completed / 1e6) +
              "/" +
              Math.round(data.total / 1e6) +
              " MB)"),
      );
      last = key;
      lastPrinted = Date.now();
    }
  }
}
