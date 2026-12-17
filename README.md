# Ownwords

A free, local-first writing studio. Add your own writing samples, inspect measured voice patterns, and rewrite drafts in your browser without installing Ollama. Larger Ollama models remain optional. Save before-and-after revisions with notes to guide the next rewrite. Web research is not included.

## Run

Visitors need only a compatible browser. To build the source, use Node.js 22 or later and the free dependencies in the lockfile. No paid services are required.

```sh
npm ci
npm test
npm run build
npm run dev
```

Open http://127.0.0.1:4173. The build creates the static `docs` directory. GitHub Pages publishes it from the main branch; no Actions workflow or build service is required. After changes, run the tests and build, then commit the source and generated `docs` together and push.

## Your writing

Moving to a new GitHub Pages address? Open the old site in the browser profile where you wrote, choose **Export backup**, then open the new address and choose **Restore backup**. Check your drafts, samples and saved edits before clearing any old site data. Keep the backup private. A new host has separate browser storage and may need another model download.

Samples, drafts, preferences, and revisions live in IndexedDB in each visitor’s browser. They are not uploaded to GitHub or an inference provider. Browser AI processes text in a dedicated worker on that device. When the optional Ollama engine is selected, the draft and bounded voice evidence are sent only to `http://127.0.0.1:11434` on the same computer. Model downloads fetch public files from Hugging Face; writing is never included in those requests. The source repository contains no user writing. Export backups regularly: clearing browser data removes your workspace. Restore a backup to move it to another browser/device; restoration downloads a copy of the previous workspace first. JSON backups contain your writing in readable form.

UTF-8 `.txt` and `.md` files are supported, up to 200 KB per sample. Measurements cover sentence length, paragraph length, punctuation, apostrophes, and recurring words. Revisions record observed changes and your explanations; they do not train a model or infer grammatical correctness. Writing modes label drafts; they do not rewrite text.

## Desktop use

The appearance menu offers Studio, Light, and Dark. Your choice is saved. The interface uses locally hosted Figtree ([font license](public/fonts/OFL.txt)), custom keyboard-accessible selection menus, and reduced-motion-aware transitions. Font and interface assets are available offline after the app shell has cached.

On supported browsers, use **Install app** or the browser's install menu. This opens the same app in a standalone window. Its app shell works offline after the first successful visit. It is a PWA, not a native executable. Device data does not sync automatically.

## Browser AI — no installation

New workspaces default to **Browser AI**. Choose **Load browser AI** to opt into a first-use download of about 450 MB, including runtime, tokenizer, and model assets. Nothing large is fetched automatically on page load. The model is [Qwen3 0.6B ONNX OPT](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX-OPT), pinned to revision `4799e655597b49210adb5c1ebe5b9d3bd04005a0`, with 4-bit weights. Transformers.js runs it in a worker and uses the GPU when supported, with a WASM CPU fallback. The first load can take several minutes. Browser cache can reuse completed files, but browsers may evict them.

Browser AI uses a smaller model and up to two relevant samples and saved revision pairs per request. It supports short draft sections up to 1,500 characters; speed and quality depend on the device. A current Chrome or Edge browser is recommended. Unsupported devices receive an error and can keep using the editor or choose optional Ollama. There is no paid or cloud inference fallback, no API key, and no required account.

Each visitor has their own browser workspace. Contributions are not pooled or used to train a shared model. The editor remains responsive during loading and generation. Download or rewrite cancellation terminates the worker and releases model memory; another load can reuse completed cached files. Accepting a suggestion and saving preferred edits works the same for both engines. Backups include writing and preferences, not the model cache; a second device needs its own model download. GitHub Pages hosts the app and runtime files, while Hugging Face serves model files. Free hosting/download services have usage limits; inference uses the visitor’s existing device, electricity, and internet data.

The build bundles the browser worker, copies its matching ONNX runtime, and content-versions module files and the offline cache. Model weights are never checked into GitHub. Runtime and Transformers.js licenses are included under generated `docs/licenses/`.

## Optional Ollama setup

**Automatic** uses an installed Qwen3.5 2B model first, then the existing Qwen3 1.7B model if available. You can choose either family explicitly in the editor. The selected model is shown beside the draft; no cloud fallback exists. Model choice is saved with your workspace. The smaller model uses a simpler prompt to help it follow your style examples and revision notes.

Install [Ollama](https://ollama.com/download/windows), then download the smaller 4-bit `qwen3.5:2b-q4_K_M` using `ollama pull qwen3.5:2b-q4_K_M` or `node scripts/pull-model.mjs` while Ollama is running. No account, API key, subscription, or cloud inference is needed.

For the hosted app, allow its exact origin in Ollama before restarting Ollama. On Windows PowerShell:

```powershell
[Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', 'https://YOUR-GITHUB-USERNAME.github.io,http://127.0.0.1:4173', 'User')
```

This replaces that environment variable; preserve any existing origins you still use. Quit and reopen Ollama after changing it. Keep its default loopback listener; no public port or tunnel is required. Your browser may ask you to allow local-network access to Ownwords. If a browser blocks that access, run the app locally with `npm run dev` and restore a backup from the hosted app.

Add samples or preferences, paste a draft (up to 4,000 characters), and choose **Rewrite in my voice**. Review the streamed suggestion, then accept or discard it. Accepting sets the suggestion as the starting version for your next edit. Edit it and choose **Save edit & learn**: those before/after examples and notes are included in future requests. Evidence is selected by word overlap, writing mode, and recency, with a small size budget for this model. This is example-based personalization, not continuous weight training. Check facts and meaning; a small model can miss instructions or voice details. Cancellation, interrupted streams, and draft changes never silently replace your original.

The installed app connects to Ollama on the device where you open it. A phone cannot use your PC’s loopback service. Downloads use your internet data; local inference uses your computer and electricity.

## Interaction references

Native button keyboard behaviour follows [WAI APG](https://www.w3.org/WAI/ARIA/apg/patterns/button/). Upload handling validates extension, size, UTF-8 content, and empty files rather than relying solely on the file chooser's accept hint, as explained by [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/file).
