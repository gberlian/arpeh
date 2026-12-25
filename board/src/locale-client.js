(() => {
  const dictionary = window.__boardRussian || {};
  const rules = (window.__boardRussianRules || [])
    .map(([from, to]) => {
      try {
        return [new RegExp(from, "g"), to];
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  const scope = location.pathname.match(/^\/board\/[pw]\/([^/]+)/)?.[1],
    me = window.__arpehMe || {};
  const storageKey =
    "ray-board-language" +
    (scope ? ":" + scope + ":" + (me.author || me.name || "owner") : "");
  let language = "en";
  try {
    language =
      (localStorage.getItem(storageKey) ??
        localStorage.getItem("ray-board-language")) === "ru"
        ? "ru"
        : "en";
  } catch {}
  const originals = new WeakMap();
  const attributes = new WeakMap();
  // Interface text only. Project content (goals, cards, chat, documents, names, decision questions and options,
  // code, model names) is never translated, even when it happens to equal a label.
  const blocked =
    "script,style,textarea,pre,code,[contenteditable],[data-no-translate],.msg,.turn,.goal-text,.questionnaire-question,.question-option,#decision-slot,.pick,#pick-btn,#pick-menu,#settings-project-h,#model,.pcard,.title,.vision,h1,.name,.pdoc,.doc-body,.msgdoc,.mdoc,.board-document,.insight,.lrow,.codeblock,.check-output,.diff,.tool,.lean-reply,.chip-select option,select[name=model],.prow .vision";
  const translatable = (el) => el && !el.closest(blocked);
  // A label that means different things in different places has a key with its element id: "#wake-pause Resume".
  function russian(source, el) {
    const key = source.trim();
    if (!key || !/[A-Za-z]/.test(key)) return null;
    const exact =
      (el && el.id && dictionary["#" + el.id + " " + key]) || dictionary[key];
    if (exact) return source.replace(key, exact);
    let out = source;
    for (const [rx, to] of rules) {
      rx.lastIndex = 0;
      out = out.replace(rx, to);
    }
    return out === source ? null : out;
  }
  function translate(root) {
    if (!root) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode())) {
      if (!translatable(node.parentElement)) continue;
      const current = node.nodeValue,
        previous = originals.get(node);
      // Text the page rendered afresh replaces the remembered original.
      const source =
        previous && (current === previous.en || current === previous.ru)
          ? previous.en
          : current;
      const ru = russian(source, node.parentElement);
      if (!ru) continue;
      originals.set(node, { en: source, ru });
      const next = language === "ru" ? ru : source;
      if (current !== next) node.nodeValue = next;
    }
    const elements = root.querySelectorAll
      ? root.querySelectorAll("[title],[aria-label],[placeholder]")
      : [];
    for (const el of elements) {
      // A text box's own placeholder is interface text; what the owner types is never touched.
      if (
        !(el.matches("textarea,input")
          ? !el.parentElement || translatable(el.parentElement)
          : translatable(el))
      )
        continue;
      let record = attributes.get(el);
      if (!record) attributes.set(el, (record = {}));
      for (const name of ["title", "aria-label", "placeholder"]) {
        const current = el.getAttribute(name);
        if (current === null) continue;
        const old = record[name];
        const source =
          old && (current === old.en || current === old.ru) ? old.en : current;
        const ru = dictionary[source.trim()];
        if (!ru) continue;
        record[name] = { en: source, ru };
        const next = language === "ru" ? ru : source;
        if (current !== next) el.setAttribute(name, next);
      }
    }
  }
  function choose(next) {
    language = next === "ru" ? "ru" : "en";
    try {
      localStorage.setItem(storageKey, language);
    } catch {}
    apply();
  }
  // A visible EN · RU switch in the top bar of every page, and the same choice in Settings.
  function mount() {
    const nav = document.querySelector("nav.top");
    const board =
      window.__boardSettingsLanguage &&
      document.getElementById("settings-board");
    const settings =
      board || document.querySelector("#settings form,#theme-settings");
    const settingsOnly = window.__boardSettingsLanguage && settings;
    let sw = document.querySelector(".lang-switch");
    if (settingsOnly && sw) {
      sw.remove();
      sw = null;
    }
    if (nav && !sw && !settingsOnly) {
      sw = document.createElement("span");
      sw.className = "lang-switch";
      sw.dataset.noTranslate = "";
      sw.setAttribute("role", "group");
      sw.setAttribute("aria-label", "Language");
      for (const [value, text, title] of [
        ["en", "EN", "English"],
        ["ru", "RU", "Русский"],
      ]) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.lang = value;
        b.textContent = text;
        b.title = title;
        b.addEventListener("click", () => choose(value));
        sw.append(b);
      }
      const settings = nav.querySelector("#settings-btn");
      const grow = nav.querySelector(":scope > .grow");
      if (grow) grow.after(sw);
      else nav.append(sw);
      if (!grow && settings) settings.after(sw);
    }
    if (sw)
      for (const b of sw.querySelectorAll("button"))
        b.setAttribute("aria-pressed", String(b.dataset.lang === language));
    if (settings && !settings.querySelector("[data-language]")) {
      const label = document.createElement("label");
      label.dataset.language = "";
      label.append(document.createTextNode("Language"));
      const select = document.createElement("select");
      select.setAttribute("aria-label", "Language");
      select.dataset.noTranslate = "";
      for (const [value, text] of [
        ["en", "English"],
        ["ru", "Русский"],
      ]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        select.append(option);
      }
      label.append(select);
      if (board) board.append(label);
      else settings.prepend(label);
      select.addEventListener("change", () => choose(select.value));
    }
    const select = document.querySelector("[data-language] select");
    if (select && select.value !== language) select.value = language;
  }
  function apply() {
    document.documentElement.lang = language;
    mount();
    translate(document.body);
  }
  function start() {
    apply();
    let scheduled = false,
      stopped = false;
    // Owner 21 Dec (page switches dropped frames): only what changed is translated, and nothing while the page is in English.
    const changed = new Set();
    const observer = new MutationObserver((records) => {
      if (stopped) return;
      for (const r of records) {
        const t = r.target;
        const el =
          r.type === "attributes"
            ? t.parentElement || t
            : t.nodeType === 1
              ? t
              : t.parentElement;
        if (el) changed.add(el);
      }
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (stopped) return;
        const roots = [...changed];
        changed.clear();
        mount();
        if (language !== "ru") return;
        if (roots.length > 200) {
          translate(document.body);
          return;
        }
        for (const el of roots)
          if (el.isConnected && !roots.some((o) => o !== el && o.contains(el)))
            translate(el);
      });
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["title", "placeholder", "aria-label"],
    });
    window.__stopBoardLocale = () => {
      stopped = true;
      observer.disconnect();
    };
    addEventListener("pagehide", window.__stopBoardLocale, { once: true });
  }
  addEventListener("storage", (e) => {
    if (e.key === storageKey) {
      language = e.newValue === "ru" ? "ru" : "en";
      apply();
    }
  });
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
