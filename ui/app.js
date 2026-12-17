"use strict";
import { enhanceSelect, syncSelect } from "./select-controls.js";
import { BrowserAI } from "./browser-ai.js";
import {
  MODEL,
  BROWSER_MODEL,
  modelLabel,
  COMPATIBLE_MODELS,
  OLLAMA_URL,
  applyPreferences,
  voiceMatch, wordsKept, meaningChecks, learnSkills,
  sections, protectedChanges,
  buildRewriteRequest,
  readRewrite,
  selectEvidence,
} from "./voice-ai.js";
const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const words = (t) => t.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) || [];
const makeDraft = () => ({
  id: crypto.randomUUID(),
  title: "",
  text: "",
  mode: "Everyday",
  baseline: null,
  note: "",
  updated: Date.now(),
});
let state = { samples: [], drafts: [makeDraft()], edits: [], preferences: "" },
  active = state.drafts[0].id;
let db,
  revision = 0,
  ready = false,
  dirty = false,
  saving = false,
  timer,
  blocked = false,
  undoAction = null;
const current = () => state.drafts.find((d) => d.id === active);
let appearance = "studio";
try {
  appearance = localStorage.getItem("ownwords-appearance") || "studio";
} catch {}
function applyAppearance(value) {
  appearance = ["studio", "light", "dark"].includes(value) ? value : "studio";
  document.documentElement.dataset.theme = appearance;
  $("theme-select").value = appearance;
  syncSelect("theme-select");
  document.querySelector('meta[name="theme-color"]').content =
    appearance === "dark"
      ? "#101a15"
      : appearance === "light"
        ? "#ffffff"
        : "#142d23";
  try {
    localStorage.setItem("ownwords-appearance", appearance);
  } catch {}
}
applyAppearance(appearance);
$("theme-select").onchange = () => {
  const value = $("theme-select").value;
  const update = () => applyAppearance(value);
  if (
    document.startViewTransition &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    document.startViewTransition(update);
  else update();
  state.theme = value;
  changed();
};
function notify(text, error = false) {
  $("notice").hidden = false;
  $("notice").classList.toggle("error", error);
  $("notice").textContent = text;
  undoAction = null;
}
function notifyUndo(text, action) {
  notify(text);
  undoAction = action;
  const b = document.createElement("button");
  b.className = "quiet";
  b.textContent = "Undo";
  b.onclick = () => {
    const a = undoAction;
    undoAction = null;
    if (a) {
      if (a() === false) return;
      changed();
      render();
      notify("Restored.");
    }
  };
  $("notice").append(" ", b);
}
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("ownwords-studio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("workspace");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () =>
      reject(new Error("Close other Ownwords tabs and reopen this page."));
  });
}
function readDB() {
  return new Promise((resolve, reject) => {
    const t = db.transaction("workspace", "readonly"),
      r = t.objectStore("workspace").get("main");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function writeDB(snapshot) {
  return new Promise((resolve, reject) => {
    const t = db.transaction("workspace", "readwrite"),
      store = t.objectStore("workspace"),
      r = store.get("main");
    let next;
    r.onsuccess = () => {
      if ((r.result?.revision || 0) !== revision) {
        blocked = true;
        t.abort();
        return;
      }
      next = revision + 1;
      store.put({ state: snapshot, revision: next }, "main");
    };
    t.oncomplete = () => resolve(next);
    t.onabort = () =>
      reject(
        new Error(
          blocked
            ? "Another tab has newer changes. Export your work before reloading."
            : "Your writing could not be saved. Export a backup before closing.",
        ),
      );
    t.onerror = () => reject(t.error);
  });
}
function changed() {
  dirty = true;
  $("sync").textContent = "Unsaved changes";
  clearTimeout(timer);
  timer = setTimeout(save, 450);
}
async function save() {
  if (!ready || saving || !dirty || blocked) return;
  const snapshot = structuredClone(state);
  dirty = false;
  saving = true;
  $("sync").textContent = "Saving on this device…";
  try {
    revision = await writeDB(snapshot);
    $("sync").textContent = "Saved on this device";
    $("draft-status").textContent = "Saved on this device";
  } catch (e) {
    dirty = true;
    notify(
      e.message || "Storage is full. Export your writing before closing.",
      true,
    );
    $("sync").textContent = "Not saved — export a backup";
  } finally {
    saving = false;
    if (dirty && !blocked) timer = setTimeout(save, 2000);
  }
}
function switchTab(name) {
  $("context-title").textContent = {
    write: "Writing desk",
    samples: "Writing samples",
    learning: "Your edits",
  }[name];
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== name));
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === name);
    b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false");
  });
}
function render() {
  renderLists();
  renderDraft();
  renderProfile();
  $("preferences").value = state.preferences;
  $("ai-model").value = state.aiModel || BROWSER_MODEL;
  syncSelect("ai-model");
  updateEngineUI();
  applyAppearance(state.theme || appearance);
}
function renderLists() {
  $("draft-count").textContent = state.drafts.length;
  $("sample-count").textContent = state.samples.length;
  $("edit-count").textContent = state.edits.length;
  $("draft-list").innerHTML = state.drafts
    .map(
      (d) =>
        '<div class="draft-row"><button class="draft-link ' +
        (d.id === active ? "selected" : "") +
        '" data-open="' +
        d.id +
        '">' +
        esc(d.title || "Untitled draft") +
        '</button><button class="quiet remove-draft" data-delete-draft="' +
        d.id +
        '" aria-label="Delete ' +
        esc(d.title || "untitled draft") +
        '">Delete</button></div>',
    )
    .join("");
  $("sample-list").innerHTML = state.samples.length
    ? state.samples
        .map(
          (s) =>
            '<article class="entry"><div class="entry-head"><h3>' +
            esc(s.title) +
            '</h3><button class="quiet" data-delete-sample="' +
            s.id +
            '">Remove</button></div><p class="meta">' +
            words(s.text).length +
            " words · " +
            new Date(s.created).toLocaleDateString() +
            "</p><details><summary>Read sample</summary><p>" +
            esc(s.text) +
            "</p></details></article>",
        )
        .join("")
    : '<p class="empty">No samples yet. Start with an email, a post, or a paragraph that sounds like you.</p>';
  $("edit-list").innerHTML = state.edits.length
    ? [...state.edits]
        .reverse()
        .map(
          (e) =>
            '<article class="entry"><div class="entry-head"><h3>' +
            esc(e.title || "Untitled draft") +
            '</h3><button class="quiet" data-delete-edit="' +
            e.id +
            '">Remove</button></div><p class="meta">' +
            esc(e.mode) +
            " · " +
            new Date(e.created).toLocaleDateString() +
            "</p>" +
            (e.note ? "<p>" + esc(e.note) + "</p>" : "") +
            '<div class="revision"><strong>BEFORE</strong><p>' +
            esc(e.before) +
            "</p><strong>YOUR REVISION</strong><p>" +
            esc(e.after) +
            "</p></div></article>",
        )
        .join("")
    : '<p class="empty">No saved edits yet. Set a starting version in the editor, revise it, then save the edit.</p>';
}
function renderDraft() {
  const d = current();
  if (!d) return;
  $("title").value = d.title;
  $("editor").value = d.text;
  $("mode").value = d.mode;
  syncSelect("mode");
  $("edit-note").value = d.note || "";
  updateDraftInfo();
}
function updateDraftInfo() {
  updateGuide();
  const d = current();
  const count = words(d.text).length;
  const limit = $("ai-model").value === BROWSER_MODEL ? 1500 : 4000;
  $("word-count").textContent = count + (count === 1 ? " word" : " words") +
    " · " + (d.text.length > limit ? sections(d.text,limit).length+" sections" :
      d.text.length + "/" + limit + " characters");
  $("baseline-hint").textContent =
    d.baseline === null
      ? "Save a starting version, then revise it in the editor."
      : "Starting version saved (" +
        words(d.baseline).length +
        " words). Make your changes, then save the edit.";
  $("baseline").textContent =
    d.baseline === null ? "Set starting version" : "Reset starting version";
  $("baseline").disabled = !d.text.trim();
  $("learn").disabled =
    d.baseline === null || d.baseline === d.text || !d.text.trim();
}
function analyse(text) {
  const w = words(text);
  const sentences = text.split(/[.!?]+(?:\s|$)/).filter((s) => words(s).length);
  const paragraphs = text.split(/\n\s*\n/).filter((s) => s.trim());
  return {
    words: w.length,
    sentences: sentences.length,
    paragraphs: paragraphs.length,
    commas: (text.match(/,/g) || []).length,
    exclamations: (text.match(/!/g) || []).length,
    contractions: w.filter((x) => /['’]/.test(x)).length,
    frequencies: w.reduce((m, x) => {
      x = x.toLocaleLowerCase();
      m[x] = (m[x] || 0) + 1;
      return m;
    }, Object.create(null)),
  };
}
function renderProfile() {
  updateGuide();
  renderSkills();
  const text = state.samples.map((s) => s.text).join("\n\n"),
    a = analyse(text);
  let html = "";
  const signal = (label, value, note) =>
    '<div class="signal"><span>' +
    label +
    "</span><strong>" +
    esc(value) +
    "</strong><p>" +
    esc(note) +
    "</p></div>";
  if (!a.words)
    html =
      '<div class="profile-empty"><h3>Let your writing lead.</h3><p class="fine">Add a sample to start seeing your sentence rhythm, punctuation, and word choices.</p><button class="secondary" data-go-samples>Add your first sample</button></div>';
  else {
    html =
      '<p class="fine">Based on ' +
      state.samples.length +
      " sample" +
      (state.samples.length === 1 ? "" : "s") +
      " · " +
      a.words +
      " words. " +
      (a.words < 500
        ? "Early observations; more varied samples will help."
        : "Observed patterns, not a complete voice assessment.") +
      "</p>";
    html += signal(
      "Sentence rhythm",
      a.sentences
        ? (a.words / a.sentences).toFixed(1) + " words per sentence"
        : "Not enough sentence boundaries",
      "Estimated from full stops, question marks, and exclamation marks.",
    );
    html += signal(
      "Paragraph length",
      a.paragraphs
        ? (a.words / a.paragraphs).toFixed(1) + " words per paragraph"
        : "No paragraphs",
      "Paragraphs are separated by blank lines.",
    );
    html += signal(
      "Punctuation",
      ((a.commas / a.words) * 100).toFixed(1) + " commas per 100 words",
      a.exclamations + " exclamation marks across your samples.",
    );
    html += signal(
      "Contractions",
      ((a.contractions / a.words) * 100).toFixed(1) + " per 100 words",
      "Words with apostrophes, including possessives; an approximate signal.",
    );
    const stop = new Set(
      "the a an and or but i you we they it to of in on for is are was be this that with my me your as at so have do not its".split(
        " ",
      ),
    );
    const top = Object.entries(a.frequencies)
      .filter(([w]) => w.length > 2 && !stop.has(w))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([w]) => w);
    if (top.length)
      html += signal(
        "Recurring words",
        top.join(", "),
        "These can reflect your topic as well as your style.",
      );
  }
  if (state.edits.length) {
    const deltas = state.edits.map((e) => {
      const b = analyse(e.before),
        c = analyse(e.after);
      return {
        length: c.words - b.words,
        exc: c.exclamations - b.exclamations,
      };
    });
    const short = deltas.filter((e) => e.length < 0).length;
    const fewer = deltas.filter((e) => e.exc < 0).length;
    html +=
      '<h3 class="learning-heading">From your edits</h3><p class="fine">' +
      state.edits.length +
      " saved revision" +
      (state.edits.length === 1 ? "" : "s") +
      ". " +
      short +
      " shortened the wording; " +
      fewer +
      " reduced exclamation marks. These are observations, not rules.</p>";
    const notes = state.edits.filter((e) => e.note).slice(-3);
    if (notes.length)
      html +=
        '<ul class="notes">' +
        notes.map((e) => "<li>" + esc(e.note) + "</li>").join("") +
        "</ul>";
  }
  $("profile-content").innerHTML = html;
}
function addSamples(items) {
  let count = 0;
  for (const item of items) {
    if (state.samples.some((s) => s.text === item.text)) continue;
    state.samples.push({
      id: crypto.randomUUID(),
      ...item,
      created: Date.now(),
    });
    count++;
  }
  if (count) {
    changed();
    renderLists();
    renderProfile();
    notify(
      count +
        " sample" +
        (count === 1 ? "" : "s") +
        " added. Your voice profile is updated.",
    );
  } else notify("Those samples are already in your library.");
}
function download(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function backup() {
  download(
    JSON.stringify(
      {
        format: "ownwords-backup",
        version: 1,
        exported: new Date().toISOString(),
        state,
      },
      null,
      2,
    ),
    "ownwords-backup-" + new Date().toISOString().replace(/:/g, "-") + ".json",
    "application/json",
  );
}
function validState(s) {
  const id = (x) => typeof x === "string" && /^[a-f0-9-]{36}$/i.test(x);
  const unique = (xs) => new Set(xs.map((x) => x.id)).size === xs.length;
  return (
    s &&
    typeof s.preferences === "string" &&
    (s.disabledSkills === undefined || (Array.isArray(s.disabledSkills) && s.disabledSkills.every(x=>typeof x==="string"))) &&
    Array.isArray(s.samples) &&
    Array.isArray(s.drafts) &&
    s.drafts.length > 0 &&
    Array.isArray(s.edits) &&
    s.samples.every(
      (x) =>
        id(x.id) &&
        typeof x.title === "string" &&
        typeof x.text === "string" &&
        Number.isFinite(x.created),
    ) &&
    s.drafts.every(
      (x) =>
        id(x.id) &&
        typeof x.title === "string" &&
        typeof x.text === "string" &&
        ["Everyday", "Professional", "Long-form"].includes(x.mode) &&
        (x.baseline === null || typeof x.baseline === "string") &&
        (!x.note || typeof x.note === "string"),
    ) &&
    unique(s.samples) &&
    unique(s.drafts) &&
    unique(s.edits) &&
    s.edits.every(
      (x) =>
        id(x.id) &&
        typeof x.before === "string" &&
        typeof x.after === "string" &&
        typeof x.mode === "string" &&
        Number.isFinite(x.created) &&
        (!x.note || typeof x.note === "string"),
    )
  );
}
document.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-tab]");
  if (tab) switchTab(tab.dataset.tab);
  if (e.target.closest("[data-go-samples]")) {
    switchTab("samples");
    $("sample-title").focus();
  }
  const open = e.target.closest("[data-open]");
  if (open) {
    active = open.dataset.open;
    renderLists();
    renderDraft();
    switchTab("write");
  }
  const remove = e.target.closest(
    "[data-delete-sample],[data-delete-edit],[data-delete-draft]",
  );
  if (remove) {
    const kind = remove.dataset.deleteSample
        ? "samples"
        : remove.dataset.deleteEdit
          ? "edits"
          : "drafts",
      id =
        remove.dataset.deleteSample ||
        remove.dataset.deleteEdit ||
        remove.dataset.deleteDraft;
    const index = state[kind].findIndex((x) => x.id === id);
    const [item] = state[kind].splice(index, 1);
    let placeholder = null;
    if (kind === "drafts" && !state.drafts.length) {
      placeholder = makeDraft();
      state.drafts.push(placeholder);
    }
    if (!current()) active = state.drafts[0].id;
    changed();
    render();
    notifyUndo("Removed from " + kind + ".", () => {
      if (placeholder)
        state.drafts = state.drafts.filter((d) => d.id !== placeholder.id);
      state[kind].splice(index, 0, item);
      if (!current()) active = state.drafts[0].id;
    });
  }
});
for (const [field, key] of [
  ["title", "title"],
  ["editor", "text"],
  ["mode", "mode"],
  ["edit-note", "note"],
])
  $(field).addEventListener(field === "mode" ? "change" : "input", () => {
    current()[key] = $(field).value;
    current().updated = Date.now();
    changed();
    updateDraftInfo();
    if (key === "title") renderLists();
  });
$("preferences").addEventListener("input", () => {
  state.preferences = $("preferences").value;
  updateGuide();
  changed();
});
$("ai-model").addEventListener("change", () => {
  rewriteController?.abort();
  browserLoadController?.abort();
  if ($("ai-model").value !== BROWSER_MODEL) browserAI.dispose();
  state.aiModel = $("ai-model").value;
  updateDraftInfo();
  changed();
  updateEngineUI();
});
$("new").onclick = () => {
  const d = makeDraft();
  state.drafts.push(d);
  active = d.id;
  changed();
  renderLists();
  renderDraft();
  switchTab("write");
  $("title").focus();
};
$("baseline").onclick = () => {
  const d = current();
  if (!d.text.trim()) return;
  const previous = d.baseline;
  const wasAI = d.aiBaseline;
  d.aiBaseline = false;
  d.baseline = d.text;
  changed();
  updateDraftInfo();
  notifyUndo("Starting version saved. Now revise the text above.", () => {
    d.baseline = previous;
    d.aiBaseline = wasAI;
  });
};
$("learn").onclick = () => {
  const d = current();
  if (d.baseline === null || d.baseline === d.text || !d.text.trim()) return;
  state.edits.push({
    id: crypto.randomUUID(),
    draftId: d.id,
    title: d.title,
    mode: d.mode,
    before: d.baseline,
    fromAI: d.aiBaseline === true,
    after: d.text,
    note: d.note.trim(),
    created: Date.now(),
  });
  d.baseline = d.text;
  d.aiBaseline = false;
  d.note = "";
  changed();
  renderLists();
  renderDraft();
  renderProfile();
  notify("Revision saved. Your voice profile now includes this edit.");
};
$("add-sample").onclick = () => {
  const text = $("sample-text").value.trim();
  if (!text) {
    notify("Paste some writing before adding a sample.", true);
    $("sample-text").focus();
    return;
  }
  if (new TextEncoder().encode(text).length > 200000) {
    notify("This sample is too large. Keep each sample under 200 KB.", true);
    return;
  }
  addSamples([
    { title: $("sample-title").value.trim() || "Pasted writing", text },
  ]);
  $("sample-text").value = "";
  $("sample-title").value = "";
};
$("files").onchange = async () => {
  const files = [...$("files").files];
  const accepted = [],
    errors = [];
  $("files").disabled = true;
  for (const f of files) {
    if (!/\.(txt|md)$/i.test(f.name)) {
      errors.push(f.name + ": choose a .txt or .md file.");
      continue;
    }
    if (f.size > 200000) {
      errors.push(f.name + ": exceeds 200 KB.");
      continue;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true })
        .decode(await f.arrayBuffer())
        .trim();
      if (!text || text.includes("\0")) {
        errors.push(f.name + ": empty or not a text file.");
        continue;
      }
      accepted.push({ title: f.name.replace(/\.(txt|md)$/i, ""), text });
    } catch {
      errors.push(f.name + ": could not read UTF-8 text.");
    }
  }
  if (accepted.length) addSamples(accepted);
  if (errors.length)
    notify(
      (accepted.length ? "Valid files were added. " : "") + errors.join(" "),
      true,
    );
  $("files").disabled = false;
  $("files").value = "";
};
$("export").onclick = backup;
$("choose-files").onclick = () => $("files").click();
$("restore").onclick = () => $("restore-file").click();
$("download").onclick = () => {
  const d = current();
  download(
    d.text,
    (d.title.trim() || "Untitled draft").replace(/[<>:"/\\|?*]/g, "-") + ".txt",
    "text/plain;charset=utf-8",
  );
};
$("restore-file").onchange = async () => {
  const file = $("restore-file").files[0];
  if (!file) return;
  try {
    if (file.size > 20000000) throw new Error("Backup exceeds 20 MB.");
    const b = JSON.parse(await file.text());
    if (
      b.format !== "ownwords-backup" ||
      b.version !== 1 ||
      !validState(b.state)
    )
      throw new Error("This is not a supported Ownwords backup.");
    const latest = await readDB();
    if (saving || dirty || (ready && (latest?.revision || 0) !== revision))
      throw new Error("Wait for changes to save before restoring. If another tab made changes, export your work and reload first.");
    backup();
    rewriteController?.abort();
    browserLoadController?.abort();
    suggestion = null;
    $("rewrite-panel").hidden = true;
    $("use-rewrite").disabled = true;
    revision = latest?.revision || 0;
    state = b.state;
    active = state.drafts[0].id;
    blocked = false;
    ready = true;
    changed();
    render();
    notify(
      "Backup restored. A backup of your previous workspace was downloaded first.",
    );
  } catch (e) {
    notify(e.message || "Could not restore this backup.", true);
  } finally {
    $("restore-file").value = "";
  }
};
window.addEventListener("beforeunload", (e) => {
  if (dirty || saving) {
    e.preventDefault();
    e.returnValue = "";
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) save();
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "s") {
    e.preventDefault();
    save();
  }
});
let installPrompt;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("install").hidden = false;
});
$("install").onclick = async () => {
  if (installPrompt) {
    await installPrompt.prompt();
    installPrompt = null;
    $("install").hidden = true;
  }
};
async function init() {
  try {
    db = await openDB();
    const saved = await readDB();
    if (saved) {
      if (!validState(saved.state))
        throw new Error("Saved workspace could not be read. Restore a backup.");
      state = saved.state;
      revision = saved.revision;
      active = state.drafts[0].id;
    }
    ready = true;
    $("sync").textContent = "Saved on this device";
    render();
    if (!saved) {
      changed();
      await save();
    }
  } catch (e) {
    notify(
      e.message ||
        "Browser storage is unavailable. Export your work before closing.",
      true,
    );
    $("sync").textContent = "Storage unavailable";
    render();
  }
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("./sw.js").catch(() => {});
}
let rewriteController = null,
  suggestion = null;
const browserAI = new BrowserAI();
let browserLoadController = null;
const usingBrowser = () => $("ai-model").value === BROWSER_MODEL;
const essayKey = title => title.toLowerCase().replace(/[^a-z0-9]/g,"");
const topicButtons = [...document.querySelectorAll(".topic")];
function renderSkills() {
  const completed = new Set(state.samples.filter(s=>s.text.trim()).map(s=>essayKey(s.title)));
  let done=0;
  for (const button of topicButtons) {
    const yes=completed.has(essayKey(button.textContent));
    button.classList.toggle("complete",yes);
    button.setAttribute("aria-label",button.textContent+(yes?", completed":", not completed"));
    if (yes) done++;
  }
  $("essay-count").textContent=done+"/5";
  const skills=learnSkills(state);
  const area=$("skills");
  area.replaceChildren();
  if(!skills.length) area.textContent="Add two samples of at least ten words or save two similar corrections to reveal patterns.";
  for(const group of ["Argument flow","Language","Sentence structure","Punctuation","Meaning"]){
    const items=skills.filter(s=>s.group===group);
    if(!items.length)continue;
    const heading=document.createElement("h4");
    heading.textContent=group;
    area.append(heading);
    for(const skill of items){
      const label=document.createElement("label"), box=document.createElement("input"), note=document.createElement("small");
      box.type="checkbox";
      box.checked=!state.disabledSkills?.includes(skill.id);
      box.onchange=()=>{
        const off=new Set(state.disabledSkills);
        if(box.checked)off.delete(skill.id);else off.add(skill.id);
        state.disabledSkills=[...off];
        changed();
      };
      note.textContent=skill.why;
      label.append(box,skill.rule,note);
      area.append(label);
    }
  }
  $("score-help").textContent="Compare a rewrite of 30+ words with two or more samples totalling 150+ words and your recent revisions. The score appears with each suggestion.";
  const last=state.edits.findLastIndex(e=>e.fromAI===true && words(e.before).length>=30);
  if(last>=0){
    const comparison=voiceMatch(state.samples,state.edits.slice(0,last),state.edits[last].before);
    if(comparison) $("score-help").textContent=comparison.percent+"% style similarity for your latest saved AI edit of 30+ words, compared with current samples and earlier revisions. This does not measure meaning.";
  }
  const pairs=state.edits.filter(e=>e.fromAI===true).map(e=>wordsKept(e.before,e.after));
  const total=pairs.reduce((n,p)=>n+p.total,0);
  $("retention").textContent=total?Math.round(100*pairs.reduce((n,p)=>n+p.kept,0)/total)+"% of AI words kept across "+pairs.length+" saved "+(pairs.length===1?"edit":"edits")+" (ignores order and case).":"Accept a rewrite, revise it and save the edit to measure words kept.";
}
function updateGuide() {
  const draft = current();
  const limit = usingBrowser() ? 1500 : 4000;
  const tasks = [
    [state.samples.length || state.preferences.trim() || state.edits.length, "Add a sample or style preference"],
    [draft.text.trim(), "Write or paste a draft"],
    ...(usingBrowser() ? [[browserAI.ready, "Load browser AI"]] : []),
    [state.edits.length, "Revise a suggestion and save your edit (optional)"],
  ];
  const required = tasks.slice(0,-1);
  $("steps").textContent = required.filter(([ok])=>ok).length + "/" + required.length;
  $("tasks").replaceChildren(...tasks.map(([ok,label])=>{
    const item = document.createElement("li");
    item.textContent = (ok ? "✓  " : "○  ") + label;
    item.classList.toggle("done", Boolean(ok));
    return item;
  }));
  $("keep-sample").disabled = !draft.text.trim() || state.samples.some(s=>s.text === draft.text.trim());
}
for (const button of document.querySelectorAll(".topic")) button.onclick = () => {
  const existing=state.drafts.find(d=>essayKey(d.title)===essayKey(button.textContent));
  if(existing){
    active=existing.id;
    renderLists(); renderDraft(); switchTab("write"); $("editor").focus();
    return;
  }
  $("new").click();
  $("title").value = button.textContent;
  $("title").dispatchEvent(new Event("input"));
  $("editor").focus();
};
$("keep-sample").onclick = () => {
  const d = current();
  if (!d.text.trim() || new Blob([d.text]).size > 200000)
    return notify("Use a nonempty draft under 200 KB.", true);
  addSamples([{title:d.title.trim() || "Essay",text:d.text.trim()}]);
};
function syncEngineControls() {
  updateDraftInfo();
  const browser = usingBrowser();
  $("browser-disclosure").hidden = !browser;
  $("connect-ai").textContent = browser
    ? browserAI.ready
      ? "Browser AI ready"
      : "Load browser AI"
    : "Check connection";
  $("connect-ai").classList.toggle("quiet", !browser || browserAI.ready);
  $("connect-ai").closest(".rewrite-actions").dataset.engineState =
    browser && !browserAI.ready ? "idle" : "ready";
  if (!rewriteController && !browserLoadController)
    $("rewrite").disabled = browser && !browserAI.ready;
}
function updateEngineUI() {
  const browser = usingBrowser();
  syncEngineControls();
  if (rewriteController || browserLoadController) return;
  $("ai-badge").textContent = browser
    ? browserAI.ready
      ? "Browser AI ready"
      : "Browser AI · free"
    : "Ollama · free";
  $("ai-status").textContent = browser
    ? browserAI.ready
      ? "Ready on this device. Your writing stays in the browser."
      : "Load the model once to start. No app installation or account required."
    : "Uses Ollama on this computer.";
}
async function loadBrowserAI() {
  if (browserLoadController) return;
  if (browserAI.ready) {
    updateEngineUI();
    return;
  }
  const controller = new AbortController();
  browserLoadController = controller;
  $("connect-ai").disabled = true;
  $("rewrite").disabled = true;
  $("browser-loading").hidden = false;
  $("browser-progress").removeAttribute("value");
  $("browser-progress-label").textContent = "Downloading browser AI…";
  $("ai-status").textContent = "Keep this tab open while model files download.";
  try {
    await browserAI.load({
      signal: controller.signal,
      onProgress: ({ progress }) => {
        if (progress.status === "progress" && progress.total > 10000000) {
          $("browser-progress").value = progress.progress || 0;
          $("browser-progress-label").textContent =
            "Downloading model · " + Math.round(progress.progress || 0) + "%";
        } else if (progress.status === "cpu-fallback")
          $("browser-progress-label").textContent =
            "Preparing the CPU engine for this device…";
        else if (
          progress.status === "done" &&
          progress.file?.endsWith(".onnx_data")
        )
          $("ai-status").textContent =
            "Preparing the model. The first load can take a little while.";
      },
    });
    $("ai-badge").textContent = "Browser AI ready";
    $("connect-ai").textContent = "Browser AI ready";
    $("ai-status").textContent =
      "Browser AI is ready. " +
      (browserAI.device === "webgpu"
        ? "Using this device’s GPU."
        : "Using this device’s CPU; longer sections may be slow.");
  } catch (error) {
    $("ai-status").textContent = controller.signal.aborted
      ? "Browser AI download cancelled. You can retry; completed cached files can be reused."
      : "Browser AI could not load: " + error.message;
    if (!controller.signal.aborted) notify($("ai-status").textContent, true);
  } finally {
    browserLoadController = null;
    $("connect-ai").disabled = false;
    $("browser-loading").hidden = true;
    syncEngineControls();
  }
}
$("cancel-browser-load").onclick = () => browserLoadController?.abort();
function connectionError(error) {
  if (error.name === "AbortError" || error.name === "TimeoutError")
    return "Connection timed out. Open Ollama and allow this site’s local-network access if asked, then retry.";
  if (error instanceof TypeError)
    return "Cannot reach local Ollama. Open Ollama, allow this site’s local-network access if asked, then check the connection again.";
  return error.message;
}
async function checkModel() {
  const response = await fetch(OLLAMA_URL + "/api/tags", {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok)
    throw new Error(
      "Ollama is running but could not list models. Restart Ollama and retry.",
    );
  const data = await response.json();
  const preferred = $("ai-model").value;
  const candidates =
    preferred === "auto"
      ? COMPATIBLE_MODELS
      : preferred === "qwen3.5:2b-q4_K_M"
        ? COMPATIBLE_MODELS.slice(0, 2)
        : [preferred];
  const installedModel = candidates.find((name) =>
    data.models?.some((m) => (m.name || m.model) === name),
  );
  if (!installedModel)
    throw new Error(
      "Ollama is connected, but the selected model is not installed yet. Choose Automatic to use an available model, or wait for the download.",
    );
  $("ai-status").textContent =
    modelLabel(installedModel) + " is ready on this computer.";
  $("ai-badge").textContent = modelLabel(installedModel) + " · local";
  return installedModel;
}
$("connect-ai").onclick = async () => {
  if (usingBrowser()) {
    await loadBrowserAI();
    return;
  }
  $("connect-ai").disabled = true;
  $("ai-status").textContent = "Checking local Ollama…";
  try {
    await checkModel();
  } catch (error) {
    $("ai-status").textContent = connectionError(error);
    $("ai-badge").textContent = "Local AI unavailable";
  } finally {
    $("connect-ai").disabled = false;
  }
};
$("rewrite").onclick = async () => {
  if (rewriteController) return;
  const draft = current(),
    original = draft.text,
    originalMode = draft.mode;
  const voiceSnapshot = {
    disabledSkills: state.disabledSkills,
    samples: state.samples.slice(),
    edits: state.edits.slice(),
    preferences: state.preferences,
  };
  const parts = sections(original,usingBrowser()?1500:4000);
  const draftSnapshot = { text: parts.find(p=>p.body)?.body || "", mode: originalMode };
  const browser = usingBrowser();
  if (browser && !browserAI.ready) {
    notify(
      "Choose Load browser AI first. The first use downloads model files; your writing stays on your device.",
      true,
    );
    $("connect-ai").focus();
    return;
  }
  let request;
  try {
    request = buildRewriteRequest(
      voiceSnapshot,
      draftSnapshot,
      browser ? BROWSER_MODEL : MODEL,
    );
  } catch (error) {
    notify(error.message, true);
    return;
  }
  const controller = new AbortController();
  rewriteController = controller;
  suggestion = null;
  $("rewrite").disabled = true;
  $("use-rewrite").disabled = true;
  $("rewrite-panel").hidden = false;
  $("rewrite-output").textContent = "";
  $("match").textContent = "";
  $("cancel-rewrite").hidden = false;
  $("ai-status").textContent = browser
    ? "Preparing browser rewrite…"
    : "Checking local Ollama…";
  try {
    const selectedModel = browser ? BROWSER_MODEL : await checkModel();
    if (controller.signal.aborted)
      throw new DOMException("Cancelled", "AbortError");
    const evidence = selectEvidence(voiceSnapshot, draftSnapshot, browser);
    $("evidence-used").textContent =
      "Using " +
      evidence.samples.length +
      " writing samples and " +
      evidence.edits.length +
      " saved revisions, plus your style preferences. " +
      modelLabel(selectedModel) +
      " runs only on this device.";
    $("ai-status").textContent = browser
      ? "Rewriting in this browser… speed depends on your device."
      : "Rewriting locally… this computer may take a few minutes.";
    let text;
    let assembled="";
    const retained=[];
    for(const [index,part] of parts.entries()){
    if(controller.signal.aborted) throw new DOMException("Cancelled","AbortError");
    if(!part.body){assembled+=part.prefix+part.suffix;continue;}
    if(parts.length>1) $("ai-status").textContent="Rewriting section "+(index+1)+" of "+parts.length+"…";
    request=buildRewriteRequest(voiceSnapshot,{text:part.body,mode:originalMode,previous:assembled.slice(-200)},selectedModel);
    const timeout = setTimeout(() => controller.abort("timeout"), 600000);
    try {
      if (browser) {
        text = await browserAI.rewrite(request.messages, {
          signal: controller.signal,
          onText: (value) => {
            $("rewrite-output").textContent = assembled+part.prefix+value;
          },
        });
      } else {
        const response = await fetch(OLLAMA_URL + "/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
          signal: controller.signal,
        });
        text = await readRewrite(
          response,
          (value) => {
            $("rewrite-output").textContent = assembled+part.prefix+value;
          },
          controller.signal,
        );
      }
    } finally {
      clearTimeout(timeout);
    }
    text = applyPreferences(text, voiceSnapshot.preferences);
    const risks=protectedChanges(part.body,text);
    if(parts.length>1 && risks.length){
      retained.push((index+1)+" ("+risks.join(", ")+")");
      text=part.body;
    }
    assembled+=part.prefix+text+part.suffix;
    }
    text=assembled;
    suggestion = { draftId: draft.id, original, originalMode, text };
    $("rewrite-output").textContent = text;
    $("use-rewrite").disabled = false;
    const match=voiceMatch(voiceSnapshot.samples,voiceSnapshot.edits,text);
    $("match").textContent=match ? match.percent+"% voice match · "+Object.entries(match.scores).map(([name,v])=>name+" "+Math.round(v*100)+"%").join(" · ")+". Equal average of available style measures. Review meaning separately." : "For a voice comparison, use two other samples totalling 150+ words and a rewrite of 30+ words.";
    const checks=protectedChanges(original,text);
    $("ai-status").textContent = retained.length ? "Kept original sections for review: "+retained.join("; ") : checks.length
      ? "Check possible changes in "+checks.join(", ")+" before accepting."
      : original.trim() === text.trim()
        ? "The model returned your draft unchanged. Try a more specific style preference."
        : "Rewrite ready. Review it before accepting.";
  } catch (error) {
    suggestion = null;
    $("use-rewrite").disabled = true;
    $("ai-status").textContent = controller.signal.aborted
      ? controller.signal.reason === "timeout"
        ? "Rewrite timed out. Try a shorter section. Your draft is unchanged."
        : "Rewrite cancelled. Your draft is unchanged."
      : browser
        ? error.message
        : connectionError(error);
    if (!controller.signal.aborted) notify($("ai-status").textContent, true);
  } finally {
    rewriteController = null;
    $("rewrite").disabled = false;
    $("cancel-rewrite").hidden = true;
    syncEngineControls();
    if (usingBrowser() && !browserAI.ready) {
      $("ai-badge").textContent = "Browser AI · free";
      $("ai-status").textContent += " Load browser AI to try again.";
    }
  }
};
$("cancel-rewrite").onclick = () => rewriteController?.abort();
$("discard-rewrite").onclick = () => {
  rewriteController?.abort();
  suggestion = null;
  $("use-rewrite").disabled = true;
  $("rewrite-panel").hidden = true;
  $("ai-status").textContent = "Suggestion discarded. Your draft is unchanged.";
};
$("use-rewrite").onclick = () => {
  if (!suggestion) return;
  const d = current();
  if (
    d.id !== suggestion.draftId ||
    d.text !== suggestion.original ||
    d.mode !== suggestion.originalMode
  ) {
    notify(
      "The draft changed while the rewrite was running. Your current text is safe. Run a new rewrite for this version.",
      true,
    );
    return;
  }
  const previous = { text: d.text, baseline: d.baseline, note: d.note, aiBaseline:d.aiBaseline };
  d.aiBaseline = true;
  d.text = suggestion.text;
  d.baseline = suggestion.text;
  d.note = "";
  d.updated = Date.now();
  const acceptedText = d.text;
  suggestion = null;
  $("rewrite-panel").hidden = true;
  changed();
  renderDraft();
  $("ai-status").textContent =
    "Rewrite accepted. Your edits will guide the next one.";
  notifyUndo(
    "Rewrite accepted. Edit it to sound right, then choose Save edit & learn.",
    () => {
      if (
        !state.drafts.includes(d) ||
        d.text !== acceptedText ||
        d.baseline !== acceptedText ||
        d.note
      ) {
        notify(
          "You have edited this draft since accepting. Undo will not replace your newer writing.",
          true,
        );
        return false;
      }
      Object.assign(d, previous);
    },
  );
  $("editor").focus();
};
// Voice evidence is sent only to loopback Ollama when the user requests a rewrite.
for (const id of ["mode", "ai-model", "theme-select"]) enhanceSelect(id);
init();
