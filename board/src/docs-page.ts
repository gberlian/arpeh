/** Docs on the board (owner, 24 Nov: "where i can see our docs and manifesto and decisions … all we had
 * … very well written especially manifesto"). /board/docs lists, manifesto first, then per ray:
 * books (docs/public/books/<book>: front.md + chapters/*.md as one document), decisions, goal research
 * (docs/goals/<goal>/*.md) and the newest change notes. /board/doc?path=<under the rays root> renders one
 * Markdown file, or a book folder as one document, with md-aio's local Markdown renderer; images and
 * figures come from /board/doc-asset. Read-only; only .md files and images under the rays root. */
import { existsSync, readdirSync, readFileSync, statSync, realpathSync } from "node:fs";
import { readFile as readFileAsync } from "node:fs/promises";
import path from "node:path";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const IMG = /\.(png|jpe?g|gif|webp|svg)$/i;
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

// Idle CPU (7 Dec): the root is the same few folders on every call; its real path is kept for a few seconds, so each
// check costs one system call, not two. The file itself is still resolved every time.
const realRoots = new Map<string, { at: number; real: string }>();
function realRootOf(root: string) {
  const hit = realRoots.get(root), now = Date.now();
  if (hit && now - hit.at < 5_000) return hit.real;
  const real = realpathSync.native(root);
  if (realRoots.size > 500) realRoots.clear();
  realRoots.set(root, { at: now, real });
  return real;
}

/** Resolve a request path safely under root; null when it escapes or is not allowed. */
export function safeUnder(root: string, rel: string): string | null {
  if (!rel || rel.includes("\0") || /^[a-z]:|^[\\/]/i.test(rel)) return null;
  const parts = rel.replace(/\\/g, "/").split("/");
  if (parts.some((p) => p === ".." || p === "" || p.startsWith(".git"))) return null;
  const abs = path.resolve(root, ...parts);
  const base = path.resolve(root) + path.sep;
  if (!abs.startsWith(base)) return null;
  try {
    // Native realpath: one system call where the JS walk lstats every path part (8x slower, 6 Dec profile: the
    // biggest single cost of the board's polling).
    const actual = realpathSync.native(abs), realRoot = realRootOf(root);
    const relative = path.relative(realRoot, actual);
    return relative && !relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative) ? abs : null;
  } catch { return null; }
}

const mdFiles = (dir: string) => { try { return readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".md")).sort(); } catch { return []; } };
const dirs = (dir: string) => { try { return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() || (d.isSymbolicLink() && (() => { try { return statSync(path.join(dir, d.name)).isDirectory(); } catch { return false; } })())).map((d) => d.name).sort(); } catch { return []; } };
const mtime = (p: string) => { try { return statSync(p).mtimeMs; } catch { return 0; } };
// 2 Dec: titles are kept per file until its mtime changes (the document list re-read every file on each page build).
const titleMemo = new Map<string, { mtime: number; title: string }>();
let titleMisses: { file: string; mtime: number }[] | null = null;
const titleOf = (file: string) => {
  let at = -1; try { at = statSync(file).mtimeMs; } catch {}
  const hit = titleMemo.get(file);
  if (hit && at >= 0 && hit.mtime === at) return hit.title;
  if (titleMisses && at >= 0) { titleMisses.push({ file, mtime: at }); return titleFromText(file, null); }
  let text: string | null = null; try { text = readFileSync(file, "utf8"); } catch {}
  const title = titleFromText(file, text);
  if (at >= 0) { if (titleMemo.size > 20_000) titleMemo.clear(); titleMemo.set(file, { mtime: at, title }); }
  return title;
};
const titleFromText = (file: string, text: string | null) => {
  const m = text === null ? null : /^#\s+(.+)$/m.exec(text.slice(0, 4000)); if (m) return m[1]!.replace(/[*_`]/g, "").trim();
  return path.basename(file, ".md").replace(/^\d{4}-\d{2}-\d{2}-?(\d{4}-)?/, "").replace(/[-_]/g, " ");
};
/** 2 Dec: reads the titles the document list still lacks without blocking (see primeLibrary). */
export async function primeDocTitles(root: string, ray: string): Promise<void> {
  const misses: { file: string; mtime: number }[] = [];
  titleMisses = misses;
  try { listDocs(root, ray); } finally { titleMisses = null; }
  for (const m of misses) {
    let text: string | null = null;
    try { text = await readFileAsync(m.file, "utf8"); } catch {}
    if (titleMemo.size > 20_000) titleMemo.clear();
    titleMemo.set(m.file, { mtime: m.mtime, title: titleFromText(m.file, text) });
  }
}

type Entry = { rel: string; title: string; at: number };
export type RayDocs = { ray: string; books: Entry[]; decisions: Entry[]; goals: Entry[]; changes: Entry[] };

export function listDocs(root: string, ray: string): RayDocs {
  const dir = path.join(root, ray);
  const rel = (...p: string[]) => [ray, ...p].join("/");
  const books = dirs(path.join(dir, "docs", "public", "books")).map((b) => {
    const bd = path.join(dir, "docs", "public", "books", b);
    const first = ["front.md", "README.md"].map((f) => path.join(bd, f)).find(existsSync) ?? path.join(bd, "chapters", mdFiles(path.join(bd, "chapters"))[0] ?? "");
    return { rel: rel("docs", "public", "books", b), title: existsSync(first) && first.endsWith(".md") ? titleOf(first) : b, at: mtime(bd) };
  });
  const decisions = mdFiles(path.join(dir, "decisions")).map((f) => ({ rel: rel("decisions", f), title: titleOf(path.join(dir, "decisions", f)), at: mtime(path.join(dir, "decisions", f)) }))
    .sort((a, b) => b.rel.localeCompare(a.rel));
  const goals = dirs(path.join(dir, "docs", "goals")).flatMap((g) => mdFiles(path.join(dir, "docs", "goals", g))
    .map((f) => ({ rel: rel("docs", "goals", g, f), title: `${g}: ${titleOf(path.join(dir, "docs", "goals", g, f))}`, at: mtime(path.join(dir, "docs", "goals", g, f)) })))
    .sort((a, b) => b.at - a.at);
  const changes = mdFiles(path.join(dir, "docs", "changes")).map((f) => ({ rel: rel("docs", "changes", f), title: titleOf(path.join(dir, "docs", "changes", f)), at: mtime(path.join(dir, "docs", "changes", f)) }))
    .sort((a, b) => b.rel.localeCompare(a.rel)).slice(0, 15);
  return { ray, books, decisions, goals, changes };
}

export type DocTree = { label: string; path?: string; children?: DocTree[]; mtime?: number; size?: number };
/** Fixed sections; paths are ray-relative to the root and never follow directory symlinks. */
export function projectDocTree(root: string, ray: string): DocTree[] {
  const base = safeUnder(root, ray);
  if (!base || !/^[A-Za-z0-9][\w.-]*$/.test(ray)) return [];
  const rel = (name: string) => `${ray}/${name}`;
  const file = (name: string, label = name.split("/").at(-1)!): DocTree | null => {
    const abs = safeUnder(base, name);
    if (!abs) return null;
    const st = statSync(abs);
    return st.isFile() ? { label, path: rel(name), mtime: st.mtimeMs, size: st.size } : null;
  };
  // 2 Dec: below a folder already resolved inside the project, plain files and folders (never links: readdir
  // reports those as symbolic links and they are skipped) need no realpath check; the walk cost two realpath calls
  // per document (0.5 s per coordinator page build).
  const walk = (name: string, skip: Set<string> = new Set(), newest = false, known?: string): DocTree[] => {
    const abs = known ?? safeUnder(base, name);
    try { if (!abs || (!known && !statSync(abs).isDirectory())) return []; } catch { return []; }
    let entries;
    try { entries = readdirSync(abs, { withFileTypes: true }).filter(e => !e.name.startsWith(".") && !skip.has(e.name)); }
    catch { return []; }
    entries.sort((a,b) => newest ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name));
    return entries.flatMap((e): DocTree[] => {
      const child = `${name}/${e.name}`;
      if (e.isFile() && /\.md$/i.test(e.name)) {
        try { const st = statSync(path.join(abs, e.name)); return st.isFile() ? [{ label: e.name, path: rel(child), mtime: st.mtimeMs, size: st.size }] : []; }
        catch { return []; }
      }
      if (e.isDirectory()) { const children = walk(child, name === "docs" && e.name === "public" ? new Set(["books"]) : new Set(), newest, path.join(abs, e.name)); return children.length ? [{label:e.name, children}] : []; }
      return [];
    });
  };
  const resumes = mdFiles(path.join(base, "plans")).filter(n => /^\d{4}-\d{2}-\d{2}-resume\.md$/.test(n)).reverse();
  const books: DocTree[] = [];
  for (const folder of ["docs/public/books", "docs/books", "books"]) {
    const abs = safeUnder(base, folder);
    if (!abs || !statSync(abs).isDirectory()) continue;
    let entries;
    try { entries = readdirSync(abs, {withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)); }
    catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) {
        const name = `${folder}/${e.name}`, children = walk(name);
        if (children.length) {
          const leaves = (nodes: DocTree[]): DocTree[] => nodes.flatMap(n => n.children ? leaves(n.children) : [n]);
          const files = leaves(children);
          books.push({label:e.name, path:rel(name), children, mtime: Math.max(...files.map(n => n.mtime ?? 0)), size: files.reduce((sum,n) => sum + (n.size ?? 0), 0)});
        }
      } else if (e.isFile() && /\.md$/i.test(e.name)) { const node = file(`${folder}/${e.name}`); if (node) books.push(node); }
    }
  }
  return [file("README.md","README"), file("GOALS.md","GOALS"),
    resumes.length ? file("plans/" + resumes[0], "Resume · " + resumes[0]) : null,
    {label:"Notes", children:mdFiles(path.join(base, "plans")).filter(n => /^\d{4}-\d{2}-\d{2}-.*from-/.test(n)).sort().reverse()
      .map(n => file("plans/" + n, n.replace(/^(\d{4}-\d{2}-\d{2})-(?:\d{4}-)?from-([a-z0-9]+)-?(.*)\.md$/, (_m, d, who, what) => `${d.slice(5)} · ${who} · ${what.replace(/-/g, " ")}`)))
      .filter((x): x is DocTree => x !== null)},
    {label:"Decisions", children:walk("decisions",new Set(["pending","answered","images"]),true)},
    {label:"Changes", children:walk("docs/changes",new Set(),true)},
    {label:"Docs", children:walk("docs",new Set(["changes","books"]))},
    {label:"Books", children:books}].filter((x): x is DocTree => x !== null);
}
const STYLE = `
* { box-sizing: border-box; }
html, body { margin:0; background:var(--ink); color:var(--text); font:400 calc(16px * var(--font-scale))/1.55 var(--font); }
nav { display:flex; gap:16px; padding:12px 18px; border-bottom:1px solid var(--rule); background:var(--row); flex-wrap:wrap; } nav a { color:var(--soft); text-decoration:none; } nav a.on { color:var(--text); font-weight:600; }
a { color:var(--done); }`;
const HEAD = (title: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap" rel="stylesheet">`;

export function renderDocsIndex(root: string, rays: string[], only: string | null): string {
  const manifesto = path.join(root, "toolset", "docs", "manifesto", "book");
  const chapters = mdFiles(manifesto).map((f) => ({ rel: `toolset/docs/manifesto/book/${f}`, title: titleOf(path.join(manifesto, f)) }));
  const list = (es: Entry[]) => es.map((e) => `<li><a href="/board/doc?path=${encodeURIComponent(e.rel)}">${esc(e.title)}</a></li>`).join("");
  const shown = only ? rays.filter((r) => r === only) : rays;
  const sections = shown.map((r) => listDocs(root, r)).filter((d) => d.books.length + d.decisions.length + d.goals.length + d.changes.length)
    .map((d) => `<section><h2>${esc(d.ray)}</h2>
${d.books.length ? `<h3>Books</h3><ul>${list(d.books)}</ul>` : ""}
${d.goals.length ? `<h3>Goal research</h3><ul>${list(d.goals)}</ul>` : ""}
${d.decisions.length ? `<h3>Decisions</h3><ul>${list(d.decisions)}</ul>` : ""}
${d.changes.length ? `<h3>Newest notes</h3><ul>${list(d.changes)}</ul>` : ""}</section>`).join("");
  return `${HEAD("Docs")}<style>::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:var(--scrollbar);border-radius:8px;border:2px solid transparent;background-clip:padding-box}::-webkit-scrollbar-thumb:hover{background:var(--scrollbar-hover);background-clip:padding-box}*{scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent}${STYLE}
main { padding:8px 18px 40px; max-width:1100px; } h2 { font-size:calc(21px * var(--font-scale)); margin:22px 0 4px; } h3 { font-size:calc(15px * var(--font-scale)); color:var(--mute); font-weight:500; margin:10px 0 2px; }
ul { margin:0; padding-left:18px; columns: 2 420px; } li { break-inside: avoid; } li a { color:var(--text); text-decoration:none; } li a:hover { color:var(--done); }
.manifesto { margin-top:14px; padding:12px 16px; border:1px solid var(--busy); border-radius:6px; background:var(--row); }
.manifesto h2 { margin-top:0; } .manifesto p { color:var(--soft); margin:2px 0 8px; }</style>
<nav><a href="/board">board</a><a href="/board/jobs">jobs</a><a class="${only ? "" : "on"}" href="/board/docs">all docs</a>${rays.map((r) => `<a class="${only === r ? "on" : ""}" href="/board/docs?ray=${encodeURIComponent(r)}">${esc(r)}</a>`).join("")}</nav>
<main>${chapters.length ? `<section class="manifesto"><h2><a href="/board/doc?path=${encodeURIComponent("toolset/docs/manifesto/book")}" style="color:var(--text);text-decoration:none">Manifesto</a></h2><p>How we work, and how every note should read.</p><ul>${chapters.map((c) => `<li><a href="/board/doc?path=${encodeURIComponent(c.rel)}">${esc(c.title)}</a></li>`).join("")}</ul></section>` : ""}
${sections || "<p>No documents yet.</p>"}</main></html>`;
}

/** One document: a .md file, or a folder rendered as one document (book: front.md, then chapters/*.md; else its *.md). */
export function renderDoc(root: string, rel: string, fragment = false, projectRay?: string): Response {
  const abs = safeUnder(root, rel);
  if (!abs || !existsSync(abs)) return new Response("not found", { status: 404 });
  let parts: { rel: string; text: string }[] = [];
  const st = statSync(abs);
  if (st.isDirectory()) {
    const files = [...["front.md"].filter((f) => existsSync(path.join(abs, f))), ...mdFiles(abs).filter((f) => f !== "front.md" && !/^(README|SOURCES|card)\.md$/i.test(f)),
      ...mdFiles(path.join(abs, "chapters")).map((f) => `chapters/${f}`)];
    if (!files.length && existsSync(path.join(abs, "README.md"))) files.push("README.md");
    parts = files.flatMap((f) => {
      const child = safeUnder(abs, f);
      return child && statSync(child).isFile() && statSync(child).size < 4 * 1024 * 1024
        ? [{ rel: `${rel}/${f}`, text: readFileSync(child, "utf8") }] : [];
    });
  } else if (/\.(md|markdown)$/i.test(abs) && st.size < 4 * 1024 * 1024) {
    parts = [{ rel, text: readFileSync(abs, "utf8") }];
  } else return new Response("only Markdown documents", { status: 400 });
  if (!parts.length) return new Response("empty", { status: 404 });
  const title = /^#\s+(.+)$/m.exec(parts[0]!.text)?.[1]?.replace(/[*_`]/g, "") ?? path.basename(rel);
  const data = JSON.stringify(parts).replace(/</g, "\\u003c");
  const up = rel.split("/")[0]!;
  const content = `<article class="board-document" id="doc"></article>
<script type="application/json" id="doc-data">${data}</script>`;
  if (fragment) return new Response(content, {headers: {"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
  return new Response(`${HEAD(title)}<style>${STYLE}${DOC_STYLE}@media print { html, body { background:var(--paper) !important; color:var(--print-ink) !important; } nav, header.top, .document-actions { display:none !important; } .board-document, .board-document p, .board-document li, .board-document strong, a { color:var(--print-ink) !important; } .board-document code, .board-document pre { background:var(--print-code) !important; } }</style>
${projectRay ? `<nav><a href="/board/p/${encodeURIComponent(projectRay)}">${esc(projectRay)}</a></nav>` : `<nav><a href="/board">board</a><a href="/board/docs">all docs</a><a href="/board/docs?ray=${encodeURIComponent(up)}">${esc(up)}</a></nav>`}
${content}
<div class="document-actions" style="max-width:76ch;margin:0 auto 32px">
<a href="/board/p/${encodeURIComponent(projectRay ?? up)}?${new URLSearchParams({ doc:"doc:" + rel, editDoc:"1" })}">Markdown source</a>
<button type="button" id="copy-doc-reference">Copy reference</button></div>
<script type="module">${DOC_RENDER_JS}
document.getElementById("copy-doc-reference").onclick = e =>
  copyDocumentReference(new URL(${JSON.stringify("/board/p/" + encodeURIComponent(projectRay ?? up) + "?" + new URLSearchParams({ doc:"doc:" + rel }))},location.origin).href, e.currentTarget);
renderBoardDocument(document.getElementById("doc"), JSON.parse(document.getElementById("doc-data").textContent), ${JSON.stringify(projectRay ?? up)}).then(() => { const q = new URLSearchParams(location.search); if (q.get("print") || q.get("pdf")) setTimeout(() => print(), 700); });
</script></html>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export const DOC_STYLE = `.board-document { max-width: 76ch; margin: 0 auto; padding: 24px 20px 80px; font: 400 calc(18px * var(--font-scale))/1.65 var(--document-font); color: var(--text); }
.board-document h1, .board-document h2, .board-document h3 { font-family: var(--font); line-height: 1.25; } .board-document h1 { font-size: calc(32px * var(--font-scale)); } .board-document h2 { font-size: calc(24px * var(--font-scale)); margin-top: 36px; }
.board-document p, .board-document li { color: var(--document-text); } .board-document strong { color: var(--text); } .board-document img { max-width: 100%; border-radius: 4px; }
.board-document blockquote { margin: 12px 0; padding: 4px 14px; border-left: 3px solid var(--rule); color: var(--soft); }
.board-document code { font-size: calc(15px * var(--font-scale)); background: var(--row); padding: 1px 4px; border-radius: 3px; } .board-document pre { background: var(--row); padding: 10px; overflow: auto; } .board-document pre code { background: none; }
.board-document table { border-collapse: collapse; font: calc(15px * var(--font-scale))/1.4 var(--font); } .board-document td, .board-document th { border: 1px solid var(--rule); padding: 4px 8px; }
.part + .part { border-top: 1px solid var(--rule); margin-top: 40px; padding-top: 8px; }
.raw { white-space: pre-wrap; }
.doc-embed { margin: 14px 0; border: 1px solid var(--rule); border-radius: 8px; overflow: hidden; }
.doc-embed > summary { display: flex; align-items: center; gap: 10px; padding: 6px 12px; background: var(--row); cursor: pointer; list-style: none; font: 600 calc(13px * var(--font-scale))/1.4 var(--font); color: var(--soft); }
.doc-embed > summary::-webkit-details-marker { display: none; }
.doc-embed > summary::before { content: "▸"; color: var(--mute); }
.doc-embed[open] > summary::before { content: "▾"; }
.doc-embed[open] > summary { border-bottom: 1px solid var(--rule); }
.doc-embed-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.doc-embed-body { padding: 10px 14px; max-height: 60vh; overflow: auto; }
.doc-embed > summary:hover { color: var(--text); }
.doc-embed-source { color: var(--mute); font-weight: 400; text-decoration: none; }
.doc-embed-source:hover { color: var(--text); text-decoration: underline; }
.doc-embed-body > :first-child { margin-top: 0; } .doc-embed-body > :last-child { margin-bottom: 0; }
.doc-embed.broken { cursor: default; color: var(--hot); }
.source-lines { font: calc(13px * var(--font-scale))/1.5 ui-monospace, Consolas, monospace; white-space: pre; overflow: auto; } .source-lines .hit { background: var(--row); }
.document-actions { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:8px 0 14px; }
.board-document { line-height:var(--document-line-height, 1.7); }
.document-tabs { display:inline-flex; gap:2px; border-bottom:1px solid var(--rule); } .document-tabs button { border:0; border-bottom:2px solid transparent; border-radius:0; background:none; color:var(--mute); padding:6px 12px; font:inherit; cursor:pointer; }
.document-tabs button[aria-selected=true] { color:var(--text); border-bottom-color:var(--done); } .document-book-frame { display:block; width:100%; height:72vh; border:1px solid var(--rule); border-radius:6px; background:#fff; }
.doc-history .doc-change { margin:0 0 18px; } .doc-history header { display:flex; flex-wrap:wrap; gap:4px 12px; align-items:baseline; margin:0 0 6px; } .doc-history pre { margin:0; padding:8px 0; border:1px solid var(--rule); border-radius:6px; overflow-x:auto; font-size:12px; line-height:1.5; }
.doc-history pre span { display:block; padding:0 10px; white-space:pre-wrap; } .doc-history pre .add { background:rgba(46,160,67,.18); } .doc-history pre .del { background:rgba(248,81,73,.18); } .doc-history pre .hunk { color:var(--mute); }
.document-source-switch { display:inline-flex; gap:8px; padding:6px 0; min-height:32px; box-sizing:border-box; color:var(--soft); }
.document-source-switch input:focus-visible { outline:2px solid var(--done); outline-offset:3px; }
.document-source-switch:has(input:checked) { color:var(--text); }
@media (prefers-reduced-motion:reduce) { .document-source-switch input::after { transition:none; } }
.document-actions input[readonly] { flex:1 1 100%; min-width:0; }
.document-actions [data-copy-document] { margin-left:auto; }
.task-edit.document-edit textarea.check-editor { min-height:50vh; white-space:pre-wrap; overflow-wrap:anywhere; }`;
export const DOC_RENDER_JS = `async function copyDocumentReference(href, button) {
  try { await navigator.clipboard.writeText(href); }
  catch {
    const field = document.createElement("input");
    field.setAttribute("aria-label", "Document reference");
    field.value = href;
    field.readOnly = true;
    button.parentElement.querySelector("input")?.remove();
    button.after(field);
    field.select();
    if (!document.execCommand("copy")) { field.focus(); return; }
    field.remove();
    button.focus();
  }
  button.textContent = "Copied";
}
// The one place that puts ready-made HTML on a page: Markdown the board has rendered.
function markdownInto(el, html) { el.innerHTML = html; }
async function documentMarkdown() {
  const { default: MarkdownIt } = await import("/board/vendor/markdown-it.js");
  const md = new MarkdownIt({ html:false, linkify:true, typographer:true });
  md.block.ruler.before("paragraph", "doc_embed", (state, line, end, silent) => {
    if (state.sCount[line] - state.blkIndent > 3) return false;
    const raw = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
    const match = /^!\\[\\[([^\\]\\n]{1,500})\\]\\]\\s*$/.exec(raw);
    const include = /^\\{\\{include[ \\t]+(.{1,500}?)\\}\\}\\s*$/.exec(raw);
    if (!match && !include) return false;
    if (silent) return true;
    const token = state.push("doc_embed", "", 0);
    token.content = (match || include)[1].trim();
    token.meta = { include:!!include };
    state.line = line + 1;
    return true;
  }, { alt:["paragraph"] });
  md.renderer.rules.doc_embed = (tokens, index) =>
    '<div data-doc-embed="' + md.utils.escapeHtml(tokens[index].content) + '"' +
    (tokens[index].meta.include ? ' data-doc-include' : '') + '></div>';
  return md;
}
async function renderBoardDocument(doc, parts, ray) {
let md = null;
try { md = await documentMarkdown(); } catch {}
const docHref = (p, asset) => ray ? "/api/board/project/" + encodeURIComponent(ray) + (asset ? "/doc-asset?path=" : "/doc?view=1&path=") + encodeURIComponent(p) : (asset ? "/board/doc-asset?path=" : "/board/doc?path=") + encodeURIComponent(p);
const dirOf = (p) => p.split("/").slice(0, -1).join("/");
const join = (base, rel) => { const out = base.split("/"); for (const s of rel.split("/")) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); } return out.join("/"); };
for (const p of parts) {
  const div = document.createElement("div"); div.className = "part";
  if (md) markdownInto(div, md.render(p.text)); else { div.className += " raw"; div.textContent = p.text; }
  // Relative images and links resolve inside the rays root.
  for (const img of div.querySelectorAll("img[src]")) { const s = img.getAttribute("src"); if (!/^(https?:|data:|\\/)/.test(s)) img.src = docHref(join(dirOf(p.rel), s), true); }
  for (const a of div.querySelectorAll("a[href]")) { const h = a.getAttribute("href"); if (/\\.md(#.*)?$/i.test(h) && !/^(https?:|\\/)/.test(h)) { a.dataset.ref = h; a.href = docHref(join(dirOf(p.rel), h.replace(/#.*$/, "")), false); } }
  doc.appendChild(div);
  if (ray && p.rel) await finishDocumentMarkdown(div, "rays:" + p.rel, ray, md);
  else wireDocumentLinks(div);
}
}
// Embeds (owner 6 Dec): a paragraph that is only ![[path#Heading]], ![[path#"phrase"]] or ![[path#L10-L20]] shows the
// live text of its source, read now through the board (doc-embeds.ts); its header folds it and holds the link that opens the source.
async function finishDocumentMarkdown(container, from, ray, md) {
  wireDocumentLinks(container, from, ray);
  await renderEmbeds(container, from, ray, md);
}
async function renderEmbeds(container, from, ray, md, depth = 0) {
  if (!md) return;
  const jobs = [...container.querySelectorAll("[data-doc-embed]")].map(async p => {
    const ref = p.dataset.docEmbed;
    const figure = document.createElement("details");
    figure.open = depth === 0;
    figure.className = "doc-embed";
    figure.append(Object.assign(document.createElement("a"), { className:"doc-embed-source", href:"#" }), Object.assign(document.createElement("div"), { className:"doc-embed-body", textContent:"…" }));
    p.replaceWith(figure);
    const link = figure.firstChild, body = figure.lastChild, head = document.createElement("summary"), name = Object.assign(document.createElement("span"), { className:"doc-embed-name" });
    head.append(name, link);
    figure.prepend(head);
    name.textContent = ref;
    link.textContent = "Open";
    try {
      const r = await fetch("/api/rays/" + encodeURIComponent(ray) + "/embed?" + new URLSearchParams({ from, ref, ...(p.hasAttribute("data-doc-include") ? { include:"1" } : {}) }), { cache: "no-store" });
      const e = await r.json();
      if (!r.ok || e.error) throw Error(e.error || "Embed unavailable");
      name.textContent = e.title + (e.label ? " · " + e.label : "");
      link.dataset.source = e.source;
      link.dataset.start = e.start;
      link.title = "Open " + e.source.replace(/^\\w+:/, "");
      link.href = "/board/p/" + encodeURIComponent(ray) + "?" + new URLSearchParams({ doc:e.source, ...(e.start ? { line:e.start } : {}) });
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      if (e.kind === "md") {
        markdownInto(body, md.render(e.text));
        wireDocumentLinks(body, e.source, ray);
        if (depth < 2) await renderEmbeds(body, e.source, ray, md, depth + 1);
        else for (const nested of body.querySelectorAll("[data-doc-embed]")) nested.textContent = "![[" + nested.dataset.docEmbed + "]]";
      } else {
        const pre = document.createElement("pre"), code = document.createElement("code");
        code.textContent = e.text;
        pre.append(code);
        body.replaceChildren(pre);
      }
      link.onclick = (event) => {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openEmbedSource(ray, e.source, e.start);
      };
    } catch (error) {
      figure.classList.add("broken");
      body.textContent = "![[" + ref + "]]: " + error.message;
    }
  });
  await Promise.all(jobs);
}
function wireDocumentLinks(container, from, ray) {
  for (const a of container.querySelectorAll("a[href]")) {
    const href = a.dataset.ref || a.getAttribute("href");
    if (!href || href.startsWith("#")) continue;
    if (from && ray && /\\.(md|markdown|txt)(#.*)?$/i.test(href) && !/^([a-z][\\w+.-]*:|\\/)/i.test(href)) {
      let ref = href;
      try { ref = decodeURI(ref); } catch {}
      a.href = "/api/rays/" + encodeURIComponent(ray) + "/embed?" + new URLSearchParams({ from, ref, open:"1" });
    }
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
}
function openEmbedSource(ray, source, start) {
  if (typeof openSourceInPanel === "function") return openSourceInPanel(source, start);
  location.href = "/board/p/" + encodeURIComponent(ray) + "?" + new URLSearchParams({ doc:source, ...(start ? { line:start } : {}) });
}`;

export function serveDocAsset(root: string, rel: string): Response {
  const abs = safeUnder(root, rel);
  if (!abs || !IMG.test(abs) || !existsSync(abs)) return new Response("not found", { status: 404 });
  const ext = abs.split(".").pop()!.toLowerCase();
  // SVG is served with a sandbox CSP so a script inside it can't run on the board's origin.
  const headers: Record<string, string> = { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": "max-age=3600" };
  if (ext === "svg") headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  return new Response(readFileSync(abs), { headers });
}
