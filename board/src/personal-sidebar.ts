// @ts-nocheck
/** Owner 11 Dec: a personal sidebar on every board page, hidden until its arrow is clicked: who is signed in, Log out
 * (a teammate), settings of this device (theme, interface language, document line spacing) and personal links.
 * For a teammate it also hides the controls only the owner may use. */
export type Me = {
  fullAccess?: boolean;
  author?: string;
  shared?: boolean;
  guest: boolean;
  name: string;
  workspace: string | null;
  username?: string;
  workspaces?: string[];
  /** Set for a login limited to one project. */ projectId?: string;
};
const CSS = [
  "#personal-sidebar-toggle{position:fixed;left:0;bottom:18px;z-index:60;width:18px;height:46px;padding:0;border:1px solid var(--rule);border-left:0;border-radius:0 8px 8px 0;background:var(--row);color:var(--mute);font:inherit;line-height:1;cursor:pointer;opacity:.8}",
  "#personal-sidebar-toggle:hover,#personal-sidebar-toggle[aria-expanded=true]{opacity:1;color:var(--text)}",
  "#personal-sidebar-toggle[aria-expanded=true]{left:280px}",
  "#personal-sidebar{position:fixed;left:0;top:0;bottom:0;z-index:59;width:280px;max-width:86vw;box-sizing:border-box;padding:18px 16px;background:var(--row);color:var(--text);border-right:1px solid var(--rule);box-shadow:8px 0 24px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:12px;overflow:auto;font:400 calc(14px * var(--font-scale,1))/1.4 var(--font,system-ui)}",
  "#personal-sidebar[hidden]{display:none}",
  "#personal-sidebar .ps-who strong{display:block;font-size:1.2em}#personal-sidebar small{color:var(--mute)}",
  "#personal-sidebar h3{margin:8px 0 0;font-size:.8em;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--mute)}",
  "#personal-sidebar label{display:grid;gap:4px;color:var(--mute);font-size:.92em}",
  "#personal-sidebar input,#personal-sidebar textarea,#personal-sidebar select{min-width:0;font:inherit;color:var(--text);background:var(--ink);border:1px solid var(--rule);border-radius:6px;padding:6px 8px}",
  "#personal-sidebar button:not(.ps-out){margin:4px 4px 4px 0;padding:6px 9px}#personal-sidebar [data-theme-save]{background:var(--text);color:var(--ink)}#personal-sidebar nav{display:grid;margin-top:6px;border-top:1px solid var(--rule);padding-top:8px}#personal-sidebar nav a{color:var(--text);text-decoration:none;padding:6px 0}#personal-sidebar nav a:hover{text-decoration:underline}",
  "#personal-sidebar .ps-out{margin-top:auto;align-self:flex-start}",
  "@media print{#personal-sidebar,#personal-sidebar-toggle{display:none}}",
  "html[data-arpeh-guest] :is(#workspace-location,#reset-project-chat,#project-connect),html[data-arpeh-guest]:not([data-full-access]) :is(#open-workspace-settings,[data-delete-turn],#stop-turn),html[data-full-access] :is(#settings-sharing-tab,#settings-models-tab,.settings-danger,.people-permissions,#workspace-settings-location){display:none!important}",
].join("");
function client() {
  if (
    window.top !== window ||
    (window.__boardTheme && window.__boardTheme.embedded) ||
    document.getElementById("personal-sidebar")
  )
    return;
  var me = window.__arpehMe || {},
    root = document.documentElement;
  if (me.fullAccess) root.setAttribute("data-full-access", "1");
  if (me.guest) root.setAttribute("data-arpeh-guest", "1");
  var LINE = "arpeh-doc-line-height",
    THEME = "arpeh-my-theme",
    LANG = "ray-board-language";
  var FONT = "arpeh-doc-font",
    SIZE = "arpeh-doc-size",
    WIDTH = "arpeh-doc-width";
  var DOC_FONTS = {
    sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    serif: '"Source Serif 4", Charter, Georgia, serif',
    mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  };
  var DOC_WIDTHS = { narrow: "58ch", wide: "96ch", full: "none" };
  var suffixOf = function (workspace) {
    return workspace
      ? ":" + workspace + ":" + (me.author || me.name || "owner")
      : "";
  };
  var suffix = suffixOf(
    location.pathname.match(/^\/board\/[pw]\/([^/]+)/)?.[1],
  );
  var get = function (k) {
    try {
      return localStorage.getItem(k + suffix) ?? localStorage.getItem(k) ?? "";
    } catch (e) {
      return "";
    }
  };
  var set = function (k, v) {
    try {
      if (suffix) localStorage.setItem(k + suffix, v);
      else if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch (e) {}
  };
  var themes = function () {
    var b = window.__boardTheme;
    return b ? b.builtins.concat((b.state && b.state.themes) || []) : [];
  };
  function applyMine() {
    var l = Number(get(LINE));
    if (l >= 1.2 && l <= 2.4)
      root.style.setProperty("--document-line-height", String(l));
    else root.style.removeProperty("--document-line-height");
    var mine = function (name, value) {
      if (value) root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    };
    var scale = Number(get(SIZE));
    mine("--my-document-font", DOC_FONTS[get(FONT)]);
    mine(
      "--my-document-scale",
      scale >= 0.8 && scale <= 1.6 ? String(scale) : "",
    );
    mine("--my-document-width", DOC_WIDTHS[get(WIDTH)]);
    var t = null;
    if (!t) return;
    for (var k in t.tokens) root.style.setProperty("--" + k, t.tokens[k]);
    root.dataset.boardTheme = t.name;
    var layout = document.getElementById("apetown-theme");
    if (layout) layout.media = t.name === "Apetown" ? "all" : "not all";
  }
  applyMine();
  document.addEventListener("DOMContentLoaded", applyMine);
  var mk = function (tag, attrs, text) {
    var el = document.createElement(tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (text) el.textContent = text;
    return el;
  };
  var field = function (label, name, options, value) {
    var wrap = mk("label", {}, label),
      select = mk("select", { "data-ps": name, "data-no-translate": "" });
    options.forEach(function (o) {
      select.appendChild(mk("option", { value: o[0] }, o[1]));
    });
    select.value = value;
    wrap.appendChild(select);
    return [wrap, select];
  };
  var side = mk("aside", {
    id: "personal-sidebar",
    "aria-label": "Your space",
  });
  side.hidden = true;
  var toggle = mk(
    "button",
    {
      type: "button",
      id: "personal-sidebar-toggle",
      "aria-controls": "personal-sidebar",
      "aria-expanded": "false",
      "aria-label": "Your space",
      title: "Your space",
    },
    "›",
  );
  var who = mk("div", { class: "ps-who" });
  who.appendChild(mk("strong", { "data-no-translate": "" }, me.name || "You"));
  who.appendChild(
    mk("small", {}, me.guest ? "Teammate" : "Owner of this board"),
  );
  side.appendChild(who);

  var boardTheme =
    (window.__boardTheme &&
      window.__boardTheme.state &&
      window.__boardTheme.state.active) ||
    root.dataset.boardTheme ||
    "";
  var parts = location.pathname.split("/"),
    wsName =
      me.workspace ||
      (parts[1] === "board" && (parts[2] === "p" || parts[2] === "w")
        ? parts[3] || ""
        : "");
  set(THEME, "");
  var theme = field(
    "Workspace theme",
    "theme",
    themes().map(function (t) {
      return [t.name, t.name];
    }),
    boardTheme,
  );
  if (!wsName) theme[0].hidden = true;
  else
    theme[0].title =
      "The theme of this workspace: everyone who opens it sees the change.";
  // Owner 21 Dec: the theme is the workspace's shared one; a change applies to everyone who opens this workspace.
  if (wsName)
    side.appendChild(mk("h3", {}, "Shared with everyone in this workspace"));
  side.appendChild(theme[0]);
  if (wsName) window.__boardTheme?.workspaceEditor?.(side, theme[1], wsName);
  side.appendChild(
    mk(
      "h3",
      {},
      wsName
        ? "Personal · this workspace on this device"
        : "Personal · this device",
    ),
  );
  var lang = field(
    "Interface language",
    "language",
    [
      ["en", "English"],
      ["ru", "Русский"],
    ],
    get(LANG) === "ru" ? "ru" : "en",
  );
  lang[1].onchange = function () {
    set(LANG, lang[1].value);
    location.reload();
  };
  var line = field(
    "Document line spacing",
    "line",
    [
      ["1.45", "Compact"],
      ["", "Normal"],
      ["1.9", "Relaxed"],
      ["2.1", "Wide"],
    ],
    get(LINE),
  );
  line[1].onchange = function () {
    set(LINE, line[1].value);
    applyMine();
  };
  var font = field(
    "Document font",
    "font",
    [
      ["", "Theme default"],
      ["sans", "Sans-serif"],
      ["serif", "Serif"],
      ["mono", "Monospace"],
    ],
    get(FONT),
  );
  font[1].onchange = function () {
    set(FONT, font[1].value);
    applyMine();
  };
  var size = field(
    "Document text size",
    "size",
    [
      ["0.9", "Small"],
      ["", "Normal"],
      ["1.15", "Large"],
      ["1.3", "Larger"],
    ],
    get(SIZE),
  );
  size[1].onchange = function () {
    set(SIZE, size[1].value);
    applyMine();
  };
  var width = field(
    "Document width",
    "width",
    [
      ["narrow", "Narrow"],
      ["", "Normal"],
      ["wide", "Wide"],
      ["full", "Full width"],
    ],
    get(WIDTH),
  );
  width[1].onchange = function () {
    set(WIDTH, width[1].value);
    applyMine();
  };
  side.appendChild(lang[0]);
  side.appendChild(font[0]);
  side.appendChild(size[0]);
  side.appendChild(line[0]);
  side.appendChild(width[0]);
  // Owner 23 Dec: whose messages the chat shows, kept for this person in every project and after a reload or restart.
  var SHOWN = "arpeh-chat-audience:" + (me.author || me.username || "owner");
  me.audience = function () {
    return get(SHOWN);
  };
  if (me.guest || me.shared) {
    var shown = field(
      "Chat messages",
      "audience",
      [
        ["", "Mine"],
        ["all", "Everyone"],
      ],
      get(SHOWN),
    );
    shown[1].removeAttribute("data-no-translate");
    shown[1].onchange = function () {
      set(SHOWN, shown[1].value);
      window.dispatchEvent(new Event("arpeh-chat-audience"));
    };
    side.appendChild(shown[0]);
  }
  var nav = mk("nav", { "aria-label": "Your pages" });
  if (me.guest) {
    [me.workspace || ""].forEach(function (w, i, all) {
      nav.appendChild(
        mk(
          "a",
          { href: "/board/p/" + encodeURIComponent(w) },
          all.length > 1 ? w : "Workspace board",
        ),
      );
    });
    if (me.username) {
      nav.appendChild(
        mk("a", { href: "/account/password" }, "Change password"),
      );
      if (!me.projectId)
        nav.appendChild(mk("a", { href: "/account/apps" }, "Connected apps"));
    }
  } else {
    nav.appendChild(mk("a", { href: "/board/stats" }, "Your stats"));
    nav.appendChild(mk("a", { href: "/board/workspaces" }, "All workspaces"));
  }
  side.appendChild(nav);
  if (me.guest) {
    var out = mk("button", { type: "button", class: "ps-out" }, "Log out");
    out.onclick = function () {
      out.disabled = true;
      fetch("/api/board/logout", { method: "POST" })
        .then(function (r) {
          if (!r.ok) throw Error("failed");
          location.href = "/sign-in";
        })
        .catch(function () {
          out.disabled = false;
          out.textContent = "Could not log out, try again";
        });
    };
    side.appendChild(out);
  }
  // Another workspace opened in place: the choices made for it apply. Another language needs the page again.
  window.addEventListener("arpeh-workspace", function (e) {
    var russian = get(LANG) === "ru";
    suffix = suffixOf(e.detail);
    if ((get(LANG) === "ru") !== russian) return location.reload();
    applyMine();
    [
      [line, LINE],
      [font, FONT],
      [size, SIZE],
      [width, WIDTH],
    ].forEach(function (pair) {
      pair[0][1].value = get(pair[1]);
    });
    if (shown) shown[1].value = get(SHOWN);
  });
  var open = function (on) {
    side.hidden = !on;
    toggle.setAttribute("aria-expanded", String(on));
    toggle.textContent = on ? "‹" : "›";
  };
  toggle.onclick = function (e) {
    e.stopPropagation();
    open(side.hidden);
  };
  document.addEventListener("click", function (e) {
    if (!side.hidden && !side.contains(e.target)) open(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !side.hidden) open(false);
  });
  document.body.appendChild(side);
  document.body.appendChild(toggle);
}
export function injectSidebar(html: string, me: Me): string {
  const locale = html.lastIndexOf("<script>window.__boardSettingsLanguage=");
  const at = locale >= 0 ? locale : html.toLowerCase().lastIndexOf("</body>");
  if (at < 0) return html;
  const data = JSON.stringify(me)
    .split("<")
    .join(String.fromCharCode(92) + "u003c");
  return (
    html.slice(0, at) +
    "<style>" +
    CSS +
    "</style><script>window.__arpehMe=" +
    data +
    ";(" +
    client.toString() +
    ")();</script>" +
    html.slice(at)
  );
}
