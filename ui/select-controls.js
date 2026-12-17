const controls = new Map();
let openControl = null;
const descriptions = {
  mode: {
    Everyday: "Casual and conversational",
    Professional: "Clear and polished",
    "Long-form": "More room to develop your ideas",
  },
  "theme-select": {
    studio: "Light canvas, dark sidebar",
    light: "A bright workspace throughout",
    dark: "A darker canvas and controls",
  },
  "ai-model": {
    "browser:qwen3-0.6b": "Run privately in your browser; no Ollama needed",
    auto: "Prefer Qwen3.5; use Qwen3 when needed",
    "qwen3:1.7b": "Use the smaller installed model",
    "qwen3.5:2b-q4_K_M": "Use a downloaded Qwen3.5 2B model",
  },
};
const svg = (path) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.setAttribute("viewBox", "0 0 20 20");
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", "1.6");
  el.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(el.namespaceURI, "path");
  p.setAttribute("d", path);
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  el.append(p);
  return el;
};
export function syncSelect(id) {
  controls.get(id)?.sync();
}
export function enhanceSelect(id) {
  const select = document.getElementById(id);
  if (!select || controls.has(id)) return;
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.id = id + "-trigger";
  trigger.className = "select-trigger";
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", id + "-listbox");
  const label = document.querySelector('label[for="' + id + '"]');
  if (label) {
    label.id ||= id + "-label";
    label.htmlFor = trigger.id;
    trigger.setAttribute("aria-labelledby", label.id);
  } else
    trigger.setAttribute("aria-label", select.getAttribute("aria-label") || id);
  const value = document.createElement("span");
  value.className = "select-value";
  trigger.append(value, svg("m5 8 5 5 5-5"));
  const menu = document.createElement("div");
  menu.id = id + "-listbox";
  menu.className = "select-menu";
  menu.setAttribute("role", "listbox");
  menu.setAttribute(
    "aria-label",
    label?.textContent.trim() || select.getAttribute("aria-label") || id,
  );
  menu.hidden = true;
  document.body.append(menu);
  select.after(trigger);
  select.hidden = true;
  let active = 0,
    search = "",
    lastType = 0;
  const options = [...select.options];
  const items = options.map((option, i) => {
    const el = document.createElement("div");
    el.id = id + "-option-" + i;
    el.className = "select-option";
    el.setAttribute("role", "option");
    const copy = document.createElement("div"),
      title = document.createElement("span");
    title.className = "option-title";
    title.textContent = option.textContent.trim();
    copy.append(title);
    const description = descriptions[id]?.[option.value];
    if (description) {
      const detail = document.createElement("span");
      detail.className = "option-detail";
      detail.textContent = description;
      copy.append(detail);
    }
    el.append(copy, svg("m4 10 4 4 8-8"));
    el.addEventListener("pointerdown", (e) => e.preventDefault());
    el.addEventListener("pointermove", () => highlight(i, false));
    el.addEventListener("click", () => commit(i));
    menu.append(el);
    return el;
  });
  function sync() {
    value.textContent =
      select.selectedOptions[0]?.textContent.trim() || "Choose";
    trigger.disabled = select.disabled;
    items.forEach((el, i) =>
      el.setAttribute("aria-selected", String(i === select.selectedIndex)),
    );
  }
  function highlight(index, scroll = true) {
    active = Math.max(0, Math.min(items.length - 1, index));
    items.forEach((el, i) => el.classList.toggle("highlighted", i === active));
    trigger.setAttribute("aria-activedescendant", items[active].id);
    if (scroll) {
      const top = items[active].offsetTop,
        bottom = top + items[active].offsetHeight;
      if (top < menu.scrollTop) menu.scrollTop = top;
      else if (bottom > menu.scrollTop + menu.clientHeight)
        menu.scrollTop = bottom - menu.clientHeight;
    }
  }
  function close(focus = false) {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    if (openControl === control) openControl = null;
    if (focus) trigger.focus();
  }
  function open() {
    if (trigger.disabled) return;
    openControl?.close();
    sync();
    menu.hidden = false;
    openControl = control;
    trigger.setAttribute("aria-expanded", "true");
    position();
    highlight(select.selectedIndex < 0 ? 0 : select.selectedIndex);
  }
  function position() {
    const box = trigger.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) {
      close();
      return;
    }
    const width = Math.min(
      Math.max(box.width, id === "ai-model" ? 300 : 235),
      innerWidth - 24,
    );
    menu.style.width = width + "px";
    menu.style.left =
      Math.max(12, Math.min(box.left, innerWidth - width - 12)) + "px";
    const below = innerHeight - box.bottom - 12,
      above = box.top - 12;
    menu.style.maxHeight =
      Math.max(90, Math.min(330, Math.max(below, above))) + "px";
    const height = menu.getBoundingClientRect().height;
    menu.style.top =
      (below >= height || below >= above
        ? box.bottom + 7
        : Math.max(12, box.top - height - 7)) + "px";
  }
  function commit(index, focus = true) {
    select.value = options[index].value;
    sync();
    close(focus);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const control = { close, sync, trigger, menu, position };
  controls.set(id, control);
  sync();
  select.addEventListener("change", sync);
  trigger.addEventListener("click", () => (menu.hidden ? open() : close()));
  trigger.addEventListener("keydown", (e) => {
    const wasOpen = !menu.hidden;
    if (
      ["ArrowDown", "ArrowUp", "Home", "End", "Enter", " ", "Escape"].includes(
        e.key,
      )
    ) {
      e.preventDefault();
      if (e.key === "Escape") {
        close();
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        wasOpen ? commit(active) : open();
        return;
      }
      if (!wasOpen) open();
      if (e.key === "ArrowDown") highlight(active + 1);
      if (e.key === "ArrowUp") highlight(active - 1);
      if (e.key === "Home") highlight(0);
      if (e.key === "End") highlight(items.length - 1);
      return;
    }
    if (e.key === "Tab") {
      if (wasOpen) commit(active, false);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!wasOpen) open();
      const now = Date.now(),
        letter = e.key.toLowerCase();
      search =
        now - lastType > 600 || search === letter ? letter : search + letter;
      lastType = now;
      for (let offset = 1; offset <= options.length; offset++) {
        const index = (active + offset) % options.length;
        if (
          options[index].textContent.trim().toLowerCase().startsWith(search)
        ) {
          highlight(index);
          break;
        }
      }
    }
  });
}
document.addEventListener("pointerdown", (e) => {
  if (
    openControl &&
    !openControl.menu.contains(e.target) &&
    !openControl.trigger.contains(e.target)
  )
    openControl.close();
});
document.addEventListener("focusin", (e) => {
  if (
    openControl &&
    !openControl.trigger.contains(e.target) &&
    !openControl.menu.contains(e.target)
  )
    openControl.close();
});
document.addEventListener(
  "scroll",
  (e) => {
    if (openControl && !openControl.menu.contains(e.target))
      openControl.position();
  },
  true,
);
window.addEventListener("resize", () => openControl?.close());
