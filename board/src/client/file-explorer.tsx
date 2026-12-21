/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type { JSX } from "tradjs/client/jsx-runtime";
import { documentMarkdown, markdownInto } from "./document-markdown.js";

/** Owner 20 Dec: the folder path in the top bar opens this read-only explorer of the repository it names: a folder
 * tree on the left, the chosen file on the right with highlighting and line numbers; Markdown rendered or as source. */
type Entry = { name: string; kind: "dir" | "file"; size?: number };
type FileView = { path: string; size: number; kind: "text" | "image" | "binary" | "large"; text?: string };
type Failure = { error: string };
type Hljs = { getLanguage(name: string): unknown; highlight(code: string, options: { language: string; ignoreIllegals?: boolean }): { value: string } };
type Explorer = { ray: string; project: string; folder: string; dirs: Map<string, Entry[] | Failure | "loading">; open: Set<string>;
  selected: string; file: FileView | Failure | "loading" | null; code: string; lines: number; markdown: string | null; source: boolean };

// highlight.js loads only when the explorer first shows a file.
const HLJS_URL = "/board/vendor/highlight.js";
let hljsReady: Promise<Hljs | null> | null = null;
const loadHljs = () => hljsReady ??= import(HLJS_URL).then(m => (m.default ?? m) as Hljs, () => null);

const ALIASES: Record<string, string> = { tsx: "typescript", mts: "typescript", cts: "typescript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  jsonc: "json", htm: "xml", html: "xml", svg: "xml", vue: "xml", yml: "yaml", zsh: "bash", sh: "bash", toml: "ini", h: "c", hpp: "cpp", rs: "rust", kt: "kotlin", md: "markdown" };

/** The highlight.js language for a file name, or "" for plain text. */
export function languageOf(file: string, hljs: Hljs) {
  const name = (file.split("/").pop() ?? "").toLowerCase();
  const ext = name === "makefile" ? "makefile" : name.includes(".") ? name.split(".").pop()! : "";
  const language = ALIASES[ext] ?? ext;
  return language && hljs.getLanguage(language) ? language : "";
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Highlighted HTML cut into lines; a line closes the spans still open at its end and the next reopens them. */
export function htmlLines(html: string): string[] {
  const lines: string[] = [], open: string[] = [];
  let line = "";
  for (const [part] of html.matchAll(/<span[^>]*>|<\/span>|\n|[^<\n]+|</g)) {
    if (part === "\n") { lines.push(line + "</span>".repeat(open.length)); line = open.join(""); continue; }
    if (part.startsWith("<span")) open.push(part);
    else if (part === "</span>") open.pop();
    line += part;
  }
  lines.push(line + "</span>".repeat(open.length));
  return lines;
}

/** A file's text as highlighted HTML lines, coloured by its name's language; escaped plain lines when there is none. */
export async function highlightLines(name: string, text: string): Promise<string[]> {
  const hljs = await loadHljs(), language = hljs ? languageOf(name, hljs) : "";
  let html = escapeHtml(text);
  try { if (hljs && language) html = hljs.highlight(text, { language, ignoreIllegals: true }).value; } catch { /* plain text */ }
  return htmlLines(html);
}

export const sizeText = (n: number) => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";

const STYLE = `
button.workspace-location { background:none; border:0; padding:0; font:inherit; color:inherit; cursor:pointer; text-align:left; overflow-wrap:anywhere; }
button.workspace-location:hover { text-decoration:underline; }
#file-explorer-dialog { background:var(--row, Canvas); color:var(--text, CanvasText); width:min(1280px, calc(100vw - 32px)); height:min(860px, calc(100vh - 32px)); max-width:none; max-height:none; padding:0; overflow:hidden; }
.fx-window { display:grid; grid-template-rows:auto minmax(0, 1fr); height:100%; }
.fx-head { display:flex; align-items:center; gap:12px; padding:10px 14px; border-bottom:1px solid var(--rule); }
.fx-title { flex:1; margin:0; font:600 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap:anywhere; }
.fx-close { background:none; border:0; color:var(--mute); font-size:20px; line-height:1; cursor:pointer; padding:0 4px; }
.fx-body { display:grid; grid-template-columns:minmax(220px, 300px) minmax(0, 1fr); min-height:0; }
.fx-side { overflow:auto; border-right:1px solid var(--rule); padding:6px 0; }
.fx-tree { list-style:none; margin:0; padding:0; }
.fx-row { display:flex; gap:4px; align-items:flex-start; width:100%; text-align:left; background:none; border:0; border-radius:0; color:var(--text); font-size:13px; line-height:1.45; padding:2px 8px; cursor:pointer; }
.fx-row:hover { background:var(--hover); }
.fx-row.fx-selected { background:var(--sel); }
.fx-twisty { flex:0 0 12px; color:var(--mute); }
.fx-name { min-width:0; overflow-wrap:anywhere; }
.fx-note { margin:2px 0; font-size:12px; }
.fx-main { display:grid; grid-template-rows:auto minmax(0, 1fr); min-width:0; min-height:0; }
.fx-file-head { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:8px 14px; border-bottom:1px solid var(--rule); font-size:12px; }
.fx-file-path { overflow-wrap:anywhere; }
.fx-modes { margin-left:auto; display:flex; gap:4px; }
.fx-modes button { font-size:12px; padding:2px 10px; }
.fx-modes button[aria-selected=true] { background:var(--sel); }
.fx-content { overflow:auto; min-height:0; }
.fx-code { font:12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; padding:8px 0; }
.fx-line { display:grid; grid-template-columns:var(--fx-gutter, 4ch) minmax(0, 1fr); gap:14px; padding-right:14px; }
.fx-line::before { content:attr(data-n); text-align:right; color:var(--mute); opacity:.7; user-select:none; }
.fx-lc { white-space:pre-wrap; overflow-wrap:anywhere; }
.fx-markdown { padding:12px 24px; max-width:900px; }
.fx-image { padding:16px; }
.fx-image img { max-width:100%; height:auto; }
.fx-empty { padding:24px; margin:0; }
.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-doctag { color:var(--accent); }
.hljs-string, .hljs-regexp, .hljs-addition, .hljs-attribute { color:var(--done); }
.hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet { color:var(--warn); }
.hljs-comment, .hljs-quote, .hljs-meta { color:var(--mute); font-style:italic; }
.hljs-title, .hljs-section, .hljs-name, .hljs-deletion { color:var(--hot); }
.hljs-attr, .hljs-variable, .hljs-template-variable, .hljs-property, .hljs-type, .hljs-params { color:var(--busy); }
.hljs-emphasis { font-style:italic; } .hljs-strong { font-weight:600; }
@media (max-width:720px) { .fx-body { grid-template-columns:1fr; grid-template-rows:40% minmax(0, 1fr); } .fx-side { border-right:0; border-bottom:1px solid var(--rule); } }
`;
if (typeof document !== "undefined" && !document.getElementById("file-explorer-style")) {
  document.head.append(Object.assign(document.createElement("style"), { id: "file-explorer-style", textContent: STYLE }));
}

let state: Explorer | null = null;
let dialog: HTMLDialogElement | null = null;

function api(s: Explorer, rel: string, raw = false) {
  const q = new URLSearchParams({ path: rel });
  if (s.project) q.set("project", s.project);
  return "/api/rays/" + encodeURIComponent(s.ray) + "/files" + (raw ? "/raw" : "") + "?" + q;
}

async function loadDir(rel: string) {
  const s = state!;
  s.dirs.set(rel, "loading");
  draw();
  let entries: Entry[] | Failure;
  try {
    const r = await fetch(api(s, rel));
    const d = await r.json();
    entries = r.ok ? d.entries : { error: d.error || "Could not read the folder." };
  } catch { entries = { error: "Could not read the folder." }; }
  if (state !== s) return;
  s.dirs.set(rel, entries);
  draw();
}

async function openFile(rel: string) {
  const s = state!;
  Object.assign(s, { selected: rel, file: "loading", code: "", lines: 0, markdown: null, source: false });
  draw();
  let view: FileView | Failure;
  try {
    const r = await fetch(api(s, rel));
    const d = await r.json();
    view = r.ok ? d.file : { error: d.error || "Could not read the file." };
  } catch { view = { error: "Could not read the file." }; }
  if (state !== s || s.selected !== rel) return;
  if (!("error" in view) && view.kind === "text") {
    const text = (view.text ?? "").replace(/\r?\n$/, "");
    const lines = await highlightLines(rel, text);
    s.code = lines.map((line, i) => '<div class="fx-line" data-n="' + (i + 1) + '"><span class="fx-lc">' + (line || " ") + "</span></div>").join("");
    s.lines = lines.length;
    if (/\.(md|markdown)$/i.test(rel)) s.markdown = (await documentMarkdown()).render(text);
  }
  if (state !== s || s.selected !== rel) return;
  s.file = view;
  draw();
}

function tree(rel: string, depth: number): JSX.Element {
  const s = state!, listed = s.dirs.get(rel), pad = "padding-left:" + (26 + depth * 14) + "px";
  if (!listed || listed === "loading") return <p key={"loading:" + rel} class="fx-note fx-loading mute" style={pad}>Loading…</p>;
  if (!Array.isArray(listed)) return <p key={"error:" + rel} class="fx-note bad" style={pad}>{listed.error}</p>;
  if (!listed.length) return <p key={"empty:" + rel} class="fx-note mute" style={pad}>Empty folder</p>;
  return <ul key={"tree:" + rel} class="fx-tree">{listed.map(entry => {
    const at = rel ? rel + "/" + entry.name : entry.name, dir = entry.kind === "dir", open = dir && s.open.has(at);
    return <li key={at}>
      <button type="button" class={"fx-row" + (at === s.selected ? " fx-selected" : "")} style={"padding-left:" + (8 + depth * 14) + "px"}
        data-fx-dir={dir ? at : undefined} data-fx-file={dir ? undefined : at} aria-expanded={dir ? String(open) : undefined}
        title={dir ? undefined : sizeText(entry.size ?? 0)}>
        <span class="fx-twisty" aria-hidden="true">{dir ? (open ? "▾" : "▸") : ""}</span>
        <span class="fx-name" data-no-translate="">{entry.name}</span>
      </button>
      {open ? tree(at, depth + 1) : null}
    </li>;
  })}</ul>;
}

function viewer(): JSX.Element | JSX.Element[] {
  const s = state!, f = s.file;
  if (!f) return <p key="none" class="fx-empty mute">Choose a file on the left.</p>;
  if (f === "loading") return <p key="loading" class="fx-empty mute">Loading…</p>;
  if ("error" in f) return <p key="error" class="fx-empty bad">{f.error}</p>;
  const modes = s.markdown === null ? null : <span class="fx-modes" role="tablist">
    <button type="button" role="tab" data-fx-mode="rendered" aria-selected={String(!s.source)}>Rendered</button>
    <button type="button" role="tab" data-fx-mode="source" aria-selected={String(s.source)}>Source</button>
  </span>;
  const body = f.kind === "image" ? <div key={"image:" + f.path} class="fx-image"><img src={api(s, f.path, true)} alt={f.path} /></div>
    : f.kind === "binary" ? <p key="binary" class="fx-empty mute">Binary file, not shown.</p>
    : f.kind === "large" ? <p key="large" class="fx-empty mute">Over 1 MB, not shown.</p>
    : s.markdown !== null && !s.source ? <div key={"md:" + f.path} class="fx-markdown msg" data-fx-html="markdown" />
    : <div key={"code:" + f.path} class="fx-code" style={"--fx-gutter:" + String(s.lines).length + "ch"} data-fx-html="code" />;
  return [<div key="head" class="fx-file-head"><code class="fx-file-path" data-no-translate="">{f.path}</code><span class="mute">{sizeText(f.size)}</span>{modes}</div>,
    <div key="content" class="fx-content">{body}</div>];
}

function draw() {
  if (!dialog || !state) return;
  const s = state;
  render(<div class="fx-window">
    <header class="fx-head">
      <h2 class="fx-title" data-no-translate="">{s.folder}</h2>
      <button type="button" class="fx-close" data-fx-close="" aria-label="Close" title="Close">×</button>
    </header>
    <div class="fx-body">
      <nav class="fx-side" aria-label="Files">{tree("", 0)}</nav>
      <section class="fx-main">{viewer()}</section>
    </div>
  </div>, dialog);
  for (const el of Array.from(dialog.querySelectorAll<HTMLElement>("[data-fx-html]"))) {
    const html = el.dataset.fxHtml === "markdown" ? s.markdown ?? "" : s.code;
    const held = el as HTMLElement & { __html?: string };
    if (held.__html !== html) { markdownInto(el, html); held.__html = html; }
  }
}

function onClick(e: MouseEvent) {
  if (e.target === dialog) { dialog!.close(); return; }
  const t = (e.target as Element).closest?.("[data-fx-dir],[data-fx-file],[data-fx-mode],[data-fx-close]") as HTMLElement | null;
  const s = state;
  if (!t || !s) return;
  const { fxDir, fxFile, fxMode, fxClose } = t.dataset;
  if (fxClose !== undefined) dialog!.close();
  else if (fxDir !== undefined) {
    if (s.open.has(fxDir)) s.open.delete(fxDir);
    else { s.open.add(fxDir); if (!s.dirs.has(fxDir)) void loadDir(fxDir); }
    draw();
  } else if (fxFile !== undefined) void openFile(fxFile);
  else if (fxMode) { s.source = fxMode === "source"; draw(); }
}

/** Opens the explorer of a project's repository, or of the workspace folder when `project` is empty. */
export function openFileExplorer({ ray, project, folder }: { ray: string; project: string; folder: string }) {
  if (!dialog) {
    dialog = Object.assign(document.createElement("dialog"), { id: "file-explorer-dialog" });
    dialog.setAttribute("aria-label", "Files");
    dialog.addEventListener("click", onClick);
    dialog.addEventListener("close", () => { state = null; });
    document.body.append(dialog);
  }
  state = { ray, project, folder, dirs: new Map(), open: new Set(), selected: "", file: null, code: "", lines: 0, markdown: null, source: false };
  draw();
  if (!dialog.open) dialog.showModal();
  void loadDir("");
}
