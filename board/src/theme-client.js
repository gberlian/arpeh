(function () {
  const boot = window.__boardTheme;
  const key = "ray-board-theme-v1";
  let state = boot.state,
    editing = false,
    queue = Promise.resolve(),
    revision = 0;
  const all = () => [...boot.builtins, ...state.themes];
  const active = () =>
    all().find((t) => t.name === state.active) || boot.builtins[0];
  function workspaceEditor(side, picker, workspace) {
    const endpoint = () =>
      "/api/rays/" + encodeURIComponent(boot.ray || workspace) + "/theme";
    const tools = element("div", "", side);
    const button = (host, title, attr, action) => {
      const b = element("button", title, host);
      b.type = "button";
      b.setAttribute(attr, "");
      b.onclick = action;
      return b;
    };
    const current = () =>
      state.themes.find((t) => t.name === state.active && t.css !== undefined);
    button(tools, "+ New theme", "data-new-theme", () => open());
    const edit = button(tools, "Edit theme", "data-edit-theme", () =>
      open(current()),
    );
    const light = button(tools, "Restore Light", "data-light", () =>
      save("Light"),
    );
    const box = element("div", "", side);
    box.hidden = true;
    const hint = element(
      "small",
      "Add ?theme=light to the address for safe mode.",
      side,
    );
    function sync() {
      picker.replaceChildren(...all().map((t) => new Option(t.name, t.name)));
      picker.value = state.active;
      edit.hidden = !current();
      light.hidden = state.active === "Light";
    }
    sync();
    window.addEventListener("workspace-theme", sync);
    window.addEventListener("arpeh-workspace", () => {
      if (editing) close();
    });
    function close() {
      editing = false;
      box.hidden = true;
      box.replaceChildren();
      picker.disabled = false;
      tools.hidden = false;
      apply();
      sync();
    }
    async function save(active, draft) {
      try {
        const r = await fetch(endpoint(), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ active, draft }),
        });
        const next = await r.json();
        if (!r.ok) throw Error(next.error);
        if (draft?.preview) {
          if (editing) {
            apply(next.themes[0]);
            hint.textContent =
              "Preview on this page only. Press Escape to cancel.";
          }
          return;
        }
        const url = new URL(location.href);
        url.searchParams.delete("theme");
        location.replace(url.href);
      } catch (e) {
        hint.textContent = e.message;
        sync();
      }
    }
    picker.onchange = () => save(picker.value);
    function open(t) {
      editing = true;
      box.hidden = false;
      tools.hidden = true;
      picker.disabled = true;
      const label = element("label", "Theme name", box);
      label.dataset.themeName = "";
      const name = element("input", "", label);
      name.value = t?.name || "";
      name.maxLength = 60;
      const base = element("select", "", element("label", "Base", box));
      base.dataset.themeBase = "";
      for (const b of all().filter((b) => b.css === undefined))
        base.add(new Option(b.name, b.name));
      base.value = t?.base || current()?.base || state.active;
      const css = element(
        "textarea",
        "",
        element("label", "CSS overrides", box),
      );
      css.dataset.themeCss = "";
      css.rows = 6;
      css.spellcheck = false;
      css.style.cssText =
        "width:100%;box-sizing:border-box;padding:8px;font:13px/1.5 monospace;resize:vertical";
      css.value = t?.css ?? ":root {\n  --busy: #007568 !important;\n}\n";
      const submit = (preview) =>
        save(name.value.trim() || (preview ? "Preview" : ""), {
          original: t?.name,
          base: base.value,
          css: css.value,
          preview,
        });
      button(box, "Preview", "data-theme-preview", () => submit(true));
      button(box, "Cancel", "data-theme-cancel", close);
      button(box, "Save and apply for everyone", "data-theme-save", () =>
        submit(false),
      );
      name.focus();
    }
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && editing) close();
      },
      true,
    );
  }
  boot.workspaceEditor = workspaceEditor;
  const overrides = document.createElement("style");
  document.head.append(overrides);
  const recovery =
    new URLSearchParams(location.search).get("theme") === "light";
  function apply(t) {
    if (!t?.tokens)
      t = recovery ? boot.builtins.find((x) => x.name === "Light") : active();
    overrides.textContent = t.css || "";
    document.head.append(overrides);
    for (const [k, v] of Object.entries(t.tokens))
      document.documentElement.style.setProperty("--" + k, v);
    document.documentElement.dataset.boardTheme = t.name;
    const layout = document.getElementById("apetown-theme");
    if (layout)
      layout.media = (t.base || t.name) === "Apetown" ? "all" : "not all";
  }
  apply();
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", apply);
  // Owner 21 Dec: a theme change someone else makes in this workspace reaches every open page of it without a reload.
  if (boot.ray && !boot.embedded) {
    const follow = () => {
      if (document.hidden || editing) return;
      const asked = boot.ray;
      fetch("/api/rays/" + encodeURIComponent(boot.ray) + "/theme", {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((next) => {
          if (
            !next ||
            asked !== boot.ray ||
            typeof next.active !== "string" ||
            JSON.stringify(next) === JSON.stringify(state) ||
            editing
          )
            return;
          boot.state = state = next;
          apply();
          window.dispatchEvent(new Event("workspace-theme"));
          if (panel) render();
        })
        .catch(() => {});
    };
    // Another workspace opened in place brings its own theme.
    window.addEventListener("arpeh-workspace", (e) => {
      boot.ray = e.detail;
      setTimeout(follow);
    });
    setInterval(follow, 4000);
    addEventListener("focus", follow);
    document.addEventListener("visibilitychange", follow);
  }
  window.addEventListener("storage", (e) => {
    if (boot.ray || e.key !== key || !e.newValue) return;
    try {
      state = JSON.parse(e.newValue);
      apply();
      if (panel) render();
    } catch (_) {}
  });
  let panel, status;
  function persist(method = "PUT", body = state) {
    apply();
    const current = ++revision,
      snapshot = JSON.stringify(body);
    status.textContent = "Saving…";
    queue = queue
      .catch(() => {})
      .then(async () => {
        const res = await fetch("/api/board/themes", {
          method,
          headers: { "content-type": "application/json" },
          body: snapshot,
        });
        if (!res.ok) throw Error((await res.json()).error || res.status);
        const saved = await res.json();
        if (current === revision) {
          state = saved;
          apply();
          status.textContent = "✓ Saved";
          try {
            localStorage.setItem(key, JSON.stringify(state));
          } catch (_) {}
        }
      })
      .catch((e) => {
        if (current === revision)
          status.textContent = "Save failed: " + e.message;
      });
  }
  function element(tag, text, parent) {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    parent.append(e);
    return e;
  }
  function render() {
    panel.replaceChildren();
    element("h3", "Themes", panel);
    const row = (title, tag) => {
      const l = element("label", title, panel);
      return element(tag, "", l);
    };
    const picker = row("Theme", "select");
    for (const t of all()) {
      const o = element("option", t.name, picker);
      o.value = t.name;
    }
    picker.value = state.active;
    picker.disabled = !boot.writable;
    picker.onchange = () => {
      state.active = picker.value;
      editing = false;
      persist();
      render();
    };
    const custom = () => state.themes.find((t) => t.name === state.active);
    const button = (title, fn) => {
      const b = element("button", title, panel);
      b.type = "button";
      b.className = "quiet";
      b.disabled = !boot.writable;
      b.onclick = fn;
      return b;
    };
    function nameField(title, initial, fn) {
      panel.querySelector("[data-theme-name]")?.remove();
      const n = row(title, "input");
      n.parentElement.dataset.themeName = "";
      n.type = "text";
      n.value = initial;
      n.maxLength = 60;
      n.placeholder = "Theme name";
      n.onchange = () => {
        const v = n.value.trim();
        if (v === state.active) return;
        if (!v || all().some((t) => t.name === v)) {
          status.textContent = "Name unavailable";
          return;
        }
        fn(v);
      };
      n.focus();
    }
    button("Duplicate", () => {
      const source = active();
      let name = source.name.slice(0, 50) + " copy",
        suffix = 2;
      while (all().some((t) => t.name === name))
        name = source.name.slice(0, 45) + " copy " + suffix++;
      state.themes.push({ name, tokens: { ...source.tokens } });
      state.active = name;
      editing = true;
      persist();
      render();
      nameField("Name", name, (v) => {
        custom().name = v;
        state.active = v;
        persist();
        render();
      });
    });
    if (custom()) {
      button(editing ? "Done editing" : "Edit theme", () => {
        editing = !editing;
        render();
      });
      button("Rename", () =>
        nameField("Name", state.active, (v) => {
          custom().name = v;
          state.active = v;
          persist();
          render();
        }),
      );
      button("Delete", () => {
        const name = state.active;
        state.themes = state.themes.filter((t) => t.name !== name);
        state.active = boot.builtins[0].name;
        editing = false;
        persist("DELETE", { name });
        render();
      });
    }
    if (editing && custom())
      for (const [k, v] of Object.entries(custom().tokens)) {
        if (k === "font" || k === "document-font") {
          const c = row(k, "select");
          for (const font of boot.fonts) {
            const o = element("option", font, c);
            o.value = font;
          }
          c.value = v;
          c.onchange = () => {
            custom().tokens[k] = c.value;
            persist();
          };
        } else if (k === "font-scale") {
          const c = row("Font scale", "input");
          c.type = "number";
          c.min = ".75";
          c.max = "1.5";
          c.step = ".05";
          c.value = v;
          c.oninput = () => {
            if (c.checkValidity() && c.value) {
              custom().tokens[k] = c.value;
              apply();
            }
          };
          c.onchange = () => {
            if (c.checkValidity() && c.value) persist();
          };
        } else {
          const c = row(k, "input");
          c.type = "color";
          const hex = v.slice(1);
          const expanded =
            hex.length <= 4 ? [...hex].map((x) => x + x).join("") : hex;
          c.value = "#" + expanded.slice(0, 6);
          const alpha = expanded.slice(6);
          c.oninput = () => {
            custom().tokens[k] = c.value + alpha;
            apply();
          };
          c.onchange = () => persist();
        }
      }
    for (const control of panel.querySelectorAll("input,select"))
      control.disabled = !boot.writable;
  }
  function mount() {
    if (boot.embedded || boot.ray) return;
    let dialog = document.getElementById("settings");
    if (!dialog) {
      dialog = element("dialog", "", document.body);
      dialog.id = "theme-settings";
      const nav =
        document.querySelector("nav.top, nav, header") || document.body;
      const gear = document.createElement("button");
      gear.type = "button";
      gear.className = "gear";
      gear.textContent = "⚙";
      gear.setAttribute("aria-label", "Settings");
      nav.prepend(gear);
      gear.onclick = () => dialog.showModal();
    }
    const host = dialog.querySelector("form") || dialog;
    panel = document.createElement("section");
    panel.className = "theme-controls";
    const closeRow = host.querySelector("#settings-close")?.parentElement;
    if (closeRow) host.insertBefore(panel, closeRow);
    else host.append(panel);
    status = element("output", "", host);
    status.className = "theme-status";
    status.setAttribute("aria-live", "polite");
    if (dialog.id === "theme-settings") {
      const close = element("button", "Close", dialog);
      close.type = "button";
      close.onclick = () => dialog.close();
    }
    render();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
