import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import type { BoardConfig } from "./config.ts";
import { writeGuard } from "./goal-write.ts";
export type Theme = {
  css?: string;
  base?: string;
  name: string;
  tokens: Record<string, string>;
};
export type ThemeState = { active: string; themes: Theme[] };
export const DARK = {
  ink: "#0e1621",
  row: "#132033",
  card: "#182840",
  rule: "#22344a",
  text: "#e3eaf2",
  soft: "#b6c3d1",
  mute: "#7c8fa4",
  dim: "#4a5d73",
  busy: "#f3b64c",
  done: "#4cc2b4",
  hot: "#f07a5a",
  scrollbar: "#2c3446",
  "scrollbar-hover": "#3d4862",
  hover: "#16263b",
  drop: "#1b2d46",
  pass: "#4ccb88",
  fail: "#f06464",
  shadow: "#00000088",
  paper: "#ffffff",
  "syntax-keyword": "#c99bf0",
  "syntax-string": "#9fd58a",
  "syntax-number": "#f0b072",
  "syntax-comment": "#8296ac",
  "document-text": "#d5dde7",
  chart: "#7c9fbe",
  "chart-last": "#a5c7e1",
  danger: "#e5534b",
  "mission-rule": "#2a2f3a",
  "mission-done": "#4fc3a1",
  "mission-track": "#3a2f2f",
  "mission-skip": "#6b7a90",
  "mission-busy": "#f5c26b",
  "shelf-danger": "#6b2425",
  "shelf-amber": "#a06e20",
  "inline-code": "#24364b",
  "goal-hover": "#19283c",
  "job-stale": "#d5a354",
  "secondary-muted": "#8a94a6",
  "owner-message": "#1b2d45",
  "code-background": "#0a111a",
  "panel-background": "#101d2e",
  "panel-rule": "#33455e",
  "panel-shadow": "#060d17af",
  "decision-inbox": "#1b2a38",
  "photo-background": "#0b111a",
  "backdrop-soft": "#00000073",
  backdrop: "#00000080",
  "panel-heavy-shadow": "#00000099",
  "panel-veil": "#0000008c",
  "print-ink": "#111111",
  "print-code": "#eeeeee",
  "job-wait": "#1a2433",
  font: '"Barlow Semi Condensed", "Arial Narrow", system-ui, sans-serif',
  "document-font": '"Source Serif 4", Georgia, serif',
  "font-scale": "1",
  add: "#123a2f",
  addnum: "#0f2f27",
  del: "#3d1d21",
  delnum: "#321a1d",
  "diff-add-number": "#4f8f7f",
  "diff-del-number": "#9a5a5f",
  "diff-gap": "#101b2b",
  "diff-strike": "#f07a5a80",
  "diff-comment": "#6c819a",
  "syntax-title": "#7cc3f5",
  "syntax-type": "#f3d36b",
};
export const LIGHT = {
  ink: "#f5f7fa",
  row: "#ffffff",
  card: "#e9eef5",
  rule: "#c3cedb",
  text: "#182536",
  soft: "#334a60",
  mute: "#53677c",
  dim: "#63768a",
  busy: "#875600",
  done: "#087568",
  hot: "#b73b2b",
  scrollbar: "#a8b5c5",
  "scrollbar-hover": "#8294aa",
  hover: "#e7edf5",
  drop: "#dce8f8",
  pass: "#18753c",
  fail: "#ba3030",
  shadow: "#00000088",
  paper: "#ffffff",
  "syntax-keyword": "#783da2",
  "syntax-string": "#376c20",
  "syntax-number": "#915011",
  "syntax-comment": "#53677c",
  "document-text": "#26374a",
  chart: "#7c9fbe",
  "chart-last": "#a5c7e1",
  danger: "#b52e26",
  "mission-rule": "#c3cedb",
  "mission-done": "#087568",
  "mission-track": "#e3d6d4",
  "mission-skip": "#7b8799",
  "mission-busy": "#875600",
  "shelf-danger": "#992d31",
  "shelf-amber": "#9a6818",
  "inline-code": "#e4ebf4",
  "goal-hover": "#e5edf6",
  "job-stale": "#a06a17",
  "secondary-muted": "#53677c",
  "owner-message": "#e4edf8",
  "code-background": "#e9eef5",
  "panel-background": "#f0f4fa",
  "panel-rule": "#c3cedb",
  "panel-shadow": "#060d17af",
  "decision-inbox": "#e3edf6",
  "photo-background": "#e9eef5",
  "backdrop-soft": "#00000073",
  backdrop: "#00000080",
  "panel-heavy-shadow": "#00000099",
  "panel-veil": "#0000008c",
  "print-ink": "#111111",
  "print-code": "#eeeeee",
  "job-wait": "#f5eddf",
  font: '"Barlow Semi Condensed", "Arial Narrow", system-ui, sans-serif',
  "document-font": '"Source Serif 4", Georgia, serif',
  "font-scale": "1",
  add: "#d9f3e5",
  addnum: "#c9e9d8",
  del: "#f8dfe1",
  delnum: "#f0d2d5",
  "diff-add-number": "#216c54",
  "diff-del-number": "#92393f",
  "diff-gap": "#e9eef5",
  "diff-strike": "#b73b2b80",
  "diff-comment": "#53677c",
  "syntax-title": "#205d95",
  "syntax-type": "#805b14",
};
/** The designer's Apetown look (dense and dark, warm accent): its colours here, its layout in apetown-theme.css. */
export const APETOWN = {
  ...DARK,
  ink: "#191919",
  row: "#1f1f1f",
  card: "#252525",
  rule: "#2c2c2c",
  text: "#efefef",
  soft: "#cfcfcf",
  mute: "#9c9c9c",
  dim: "#838383",
  busy: "#d97757",
  done: "#7dbe8a",
  hot: "#e5604d",
  hover: "#2a2a2a",
  drop: "#303030",
  scrollbar: "#3e3e3e",
  "scrollbar-hover": "#5e5e5e",
  font: '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif',
};
export const FONTS = [
  DARK.font,
  DARK["document-font"],
  APETOWN.font,
  "system-ui, sans-serif",
  "Georgia, serif",
  "monospace",
];
export const DEFAULT_THEME = "Light";
export const builtins: Theme[] = [
  { name: "Apetown", tokens: APETOWN },
  { name: "Dark", tokens: DARK },
  { name: "Light", tokens: LIGHT },
];
export function validateTheme(value: unknown): Theme {
  const t = value as Theme;
  if (
    !t ||
    typeof t.name !== "string" ||
    !t.name.trim() ||
    t.name !== t.name.trim() ||
    t.name.length > 60 ||
    /[\x00-\x1f]/.test(t.name) ||
    !t.tokens ||
    typeof t.tokens !== "object" ||
    Array.isArray(t.tokens)
  )
    throw Error("Invalid theme");
  const tokens: Record<string, string> = { ...DARK };
  for (const [key, v] of Object.entries(t.tokens)) {
    if (!Object.hasOwn(DARK, key) || typeof v !== "string")
      throw Error("Unknown token");
    if (key === "font" || key === "document-font") {
      if (!FONTS.includes(v)) throw Error("Invalid font");
    } else if (key === "font-scale") {
      if (
        !/^(?:0\.\d+|1(?:\.\d+)?)$/.test(v) ||
        Number(v) < 0.75 ||
        Number(v) > 1.5
      )
        throw Error("Invalid size");
    } else if (
      !/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)
    )
      throw Error("Invalid colour");
    tokens[key] = v;
  }
  return { name: t.name, tokens };
}
export function readThemes(dir: string): ThemeState {
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, "themes.json"), "utf8"));
    return validateState(raw);
  } catch {
    return { active: DEFAULT_THEME, themes: [] };
  }
}
function validateState(raw: ThemeState): ThemeState {
  if (!raw || !Array.isArray(raw.themes) || raw.themes.length > 100)
    throw Error("Invalid themes");
  const themes = raw.themes.map(validateTheme);
  const names = new Set(builtins.map((t) => t.name));
  for (const t of themes) {
    if (names.has(t.name)) throw Error("Duplicate name");
    names.add(t.name);
  }
  if (!names.has(raw.active)) throw Error("Unknown active theme");
  return { active: raw.active, themes };
}
export async function handleThemes(
  req: Request,
  config: BoardConfig,
): Promise<Response> {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "cache-control": "no-store" } });
  if (req.method === "GET") return reply(readThemes(config.dataDir));
  if (!["PUT", "DELETE"].includes(req.method))
    return reply({ error: "Method not allowed" }, 405);
  const denied = writeGuard(req, config, true);
  if (denied) return denied;
  let raw;
  try {
    raw = await req.json();
  } catch {
    return reply({ error: "Invalid JSON" }, 400);
  }
  let state: ThemeState;
  try {
    if (req.method === "DELETE") {
      state = readThemes(config.dataDir);
      if (!state.themes.some((t) => t.name === raw.name))
        throw Error("Unknown custom theme");
      state.themes = state.themes.filter((t) => t.name !== raw.name);
      if (state.active === raw.name) state.active = "Dark";
    } else state = validateState(raw);
  } catch (e) {
    return reply({ error: (e as Error).message }, 400);
  }
  try {
    mkdirSync(config.dataDir, { recursive: true });
    const file = path.join(config.dataDir, "themes.json");
    writeFileSync(file + ".tmp", JSON.stringify(state, null, 2) + "\n");
    renameSync(file + ".tmp", file);
    return reply(state);
  } catch {
    return reply({ error: "Theme storage failed" }, 500);
  }
}

const client = readFileSync(
  new URL("./theme-client.js", import.meta.url),
  "utf8",
);
const layout = readFileSync(
  new URL("./apetown-theme.css", import.meta.url),
  "utf8",
).replace(/<\/style/gi, "<\\/style");
const chrome = readFileSync(
  new URL("./apetown-chrome.js", import.meta.url),
  "utf8",
).replace(/<\/script/gi, "<\\/script");
export function injectTheme(
  html: string,
  state: ThemeState,
  writable: boolean,
  embedded = false,
  ray?: string,
): string {
  const data = JSON.stringify({
    state,
    builtins,
    fonts: FONTS,
    writable,
    embedded,
    ray: ray ?? null,
  }).replace(/</g, "\\u003c");
  const css = `<style>dialog#theme-settings,dialog#settings {background:var(--row);color:var(--text);border:1px solid var(--rule);max-width:calc(100vw - 24px);max-height:85vh;overflow:auto;min-width:0} .theme-controls {display:flex;flex-direction:column;gap:6px;padding:8px 0;background:var(--row);color:var(--text)} .theme-controls label {display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0;min-width:0} .theme-controls select,.theme-controls input {font:inherit;color:var(--text);background:var(--ink);border:1px solid var(--rule);border-radius:999px;padding:4px 10px;max-width:60%;min-width:0} .theme-controls button,#theme-settings button {font:inherit;font-size:13px;color:var(--soft);background:transparent;border:1px solid var(--rule);border-radius:4px;padding:2px 9px;cursor:pointer;max-width:60%;min-width:0} .theme-controls button:hover,#theme-settings button:hover {color:var(--text)} .theme-controls input[type=color] {width:64px;height:28px;padding:2px} .theme-controls button {align-self:start} .theme-controls h3 {margin:4px 0} #theme-settings {width:360px} nav.top > button.gear {background:transparent;border:0;color:var(--mute);font:inherit;font-size:17px;line-height:1;cursor:pointer;padding:2px 6px;border-radius:4px} nav.top > button.gear:hover {color:var(--text)} @media(max-width:480px){dialog#settings {min-width:0!important;width:calc(100vw - 24px)} .theme-controls select {max-width:55%}}</style>`;
  const tag =
    `<script>window.__boardTheme=${data};${client}</script>` +
    css +
    `<style>html:not([data-board-theme="Apetown"]) .arpe-lead{display:none}</style>`;
  // The designer layout comes after the page's own styles so it wins; the theme picker switches it on and off.
  const tail = `<style id="apetown-theme" media="${state.active === "Apetown" ? "all" : "not all"}">${layout}</style>${embedded ? "" : `<script>${chrome}</script>`}`;
  const withTail = /<\/body>/i.test(html)
    ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => tail + "</body>")
    : html + tail;
  if (/<head(?:\s[^>]*)?>/i.test(withTail))
    return withTail.replace(/<head(?:\s[^>]*)?>/i, (m) => m + tag);
  // Some legacy renderers omit the explicit head. Insert only in full HTML documents, not fragments.
  return withTail.replace(/<html(?:\s[^>]*)?>/i, (m) => m + tag);
}

/** Owner 21 Dec: one shared theme per workspace (<workspace>/.board/theme.json): whoever changes it, everyone opening the
 * workspace sees it, on any device and at its own address; a workspace that never chose one keeps the board default. */
export function themeFor(
  dataDir: string,
  root: string,
  ray?: string,
): ThemeState {
  const state = readThemes(dataDir);
  if (!ray || !/^[a-z0-9-]+$/.test(ray)) return state;
  const fallback = { ...state, active: "Light" };
  try {
    const saved = JSON.parse(
      readFileSync(path.join(root, ray, ".board", "theme.json"), "utf8"),
    );
    const themes = [...state.themes];
    for (const t of saved.custom ?? []) {
      if ([...builtins, ...themes].some((x) => x.name === t.name)) continue;
      themes.push({ ...validateTheme(t), base: t.base, css: safeCSS(t.css) });
    }
    return {
      themes,
      active: [...builtins, ...themes].some((t) => t.name === saved.active)
        ? saved.active
        : "Light",
    };
  } catch {
    return fallback;
  }
}
// A small CSS grammar: flat selectors and literal values. No functions, escapes, strings or resource references.
export function safeCSS(css: unknown): string {
  if (typeof css !== "string" || css.length > 8192)
    throw Error("Use up to 8192 characters of CSS.");
  const rules = css.trim().split("}");
  if (rules.pop()) throw Error("Close each CSS rule with }.");
  for (const rule of rules) {
    const [selector, body, ...extra] = rule.split("{");
    if (
      !selector?.trim() ||
      !body?.trim() ||
      extra.length ||
      !/^[\s\w.#,:*-]+$/.test(selector)
    )
      throw Error("Use simple selectors such as :root or .card.");
    for (const line of body
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean)) {
      if (
        !/^(?:--[\w-]+|color|background(?:-color)?|border(?:-color|-radius)?|font-(?:size|weight|family)|line-height|letter-spacing|padding|margin|display|opacity|box-shadow|text-shadow|outline|accent-color)\s*:\s*[\w#.,% -]+(?:!\s*important)?$/.test(
          line,
        )
      )
        throw Error(
          "Use literal colors, sizes or names. No links, functions or nested CSS.",
        );
    }
  }
  return css;
}
type Draft = {
  base: string;
  css: string;
  original?: string;
  preview?: boolean;
};
export function setWorkspaceTheme(
  dataDir: string,
  root: string,
  ray: string,
  active: unknown,
  draft?: Draft,
): ThemeState {
  if (!/^[a-z0-9-]+$/.test(ray)) throw Error("Invalid workspace");
  const state = themeFor(dataDir, root, ray),
    all = [...builtins, ...state.themes];
  if (typeof active !== "string") throw Error("Invalid name");
  let custom = state.themes.filter((t) => t.css !== undefined);
  if (draft) {
    const base = all.find((t) => t.name === draft.base && t.css === undefined);
    if (!base) throw Error("Choose a base theme.");
    if (draft.original && !custom.some((t) => t.name === draft.original))
      throw Error("Reopen this theme.");
    if (all.some((t) => t.name === active && active !== draft.original))
      throw Error("Choose another theme name.");
    const theme = {
      ...validateTheme({ name: active, tokens: base.tokens }),
      base: base.name,
      css: safeCSS(draft.css),
    };
    if (draft.preview) return { active, themes: [theme] };
    custom = custom.filter((t) => t.name !== draft.original).concat(theme);
    if (custom.length > 100) throw Error("Maximum 100 workspace themes.");
  } else if (!all.some((t) => t.name === active)) throw Error("Unknown theme");
  const dir = path.join(root, ray, ".board"),
    file = path.join(dir, "theme.json");
  mkdirSync(dir, { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify({ active, custom }) + "\n");
  renameSync(file + ".tmp", file);
  return themeFor(dataDir, root, ray);
}
