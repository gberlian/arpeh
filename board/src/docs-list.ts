/** The Docs tab's one list (owner, 2 Dec: "we only have docs now; they should show preview similarly like messages and
 * then open in modal when clicked; and for some reason it takes long to load them now").
 *
 * Documents, notes, plans and insights of one project, mixed and newest first, each with a short plain preview. The
 * list is light (title, kind, date, first ~300 characters) and cached: a file is read again only when its mtime or
 * size changed, and the whole list is reused while no watched folder changed (folder mtimes) for up to 60 s. The full
 * text loads only when an item is opened in the reader. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { summarizeDoc } from "./doc-summary.ts";

export type DocKind = "document" | "note" | "plan" | "insight";
export type DocItem = {
  kind: DocKind;
  title: string;
  path: string;
  date: string;
  mtime: number;
  size: number;
  preview: string;
};

const RAY = /^[A-Za-z0-9][\w.-]*$/;
const PREVIEW = 300;
const fileCache = new Map<
  string,
  { mtime: number; size: number; title: string; preview: string }
>();
const listCache = new Map<
  string,
  { at: number; sig: string; items: DocItem[] }
>();

type Found = {
  rel: string;
  abs: string;
  kind: DocKind;
  mtime: number;
  size: number;
};
function mdFiles(
  base: string,
  rel: string,
  kind: DocKind,
  out: Found[],
  dirs: string[],
  deep: boolean,
  skip: Set<string>,
  depth = 0,
) {
  if (depth > 4) return;
  const abs = path.join(base, rel);
  let entries;
  try {
    entries = readdirSync(abs, { withFileTypes: true });
  } catch {
    return;
  }
  try {
    dirs.push(rel + ":" + statSync(abs).mtimeMs);
  } catch {}
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const childRel = rel === "." ? e.name : rel + "/" + e.name;
    if (e.isDirectory()) {
      if (deep && !skip.has(childRel))
        mdFiles(base, childRel, kind, out, dirs, deep, skip, depth + 1);
      continue;
    }
    if (
      !e.isFile() ||
      !/\.md$/i.test(e.name) ||
      /^README/i.test(e.name) ||
      (rel === "." && /^GOALS\.md$/i.test(e.name))
    )
      continue;
    try {
      const st = statSync(path.join(abs, e.name));
      out.push({
        rel: childRel,
        abs: path.join(abs, e.name),
        kind,
        mtime: st.mtimeMs,
        size: st.size,
      });
    } catch {}
  }
}

function summary(f: Found): { title: string; preview: string } {
  const hit = fileCache.get(f.abs);
  if (hit && hit.mtime === f.mtime && hit.size === f.size) return hit;
  let text = "";
  try {
    text = readFileSync(f.abs, "utf8").slice(0, 64_000);
  } catch {}
  const s = summarizeDoc(text, path.basename(f.rel)) as {
    title: string;
    text?: string;
  };
  const plain = String(s.text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const value = {
    mtime: f.mtime,
    size: f.size,
    title: s.title,
    preview:
      plain.length > PREVIEW
        ? plain.slice(0, PREVIEW - 1).trimEnd() + "…"
        : plain,
  };
  fileCache.set(f.abs, value);
  return value;
}

/** A date in the file name (YYYY-MM-DD, optional -HHMM) wins over the file's mtime, the way the library dates notes. */
function stamp(name: string, mtime: number): number {
  const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d{2})(\d{2})(?=-|\.md$))?/.exec(name);
  const at = m
    ? Date.parse(`${m[1]}T${m[2] ?? "00"}:${m[3] ?? "00"}:00Z`)
    : NaN;
  return Number.isFinite(at) ? at : mtime;
}

export function docsList(
  root: string,
  ray: string,
  now = Date.now(),
): DocItem[] {
  if (!RAY.test(ray)) return [];
  const base = path.join(root, ray);
  const found: Found[] = [],
    dirs: string[] = [];
  mdFiles(base, ".", "document", found, dirs, false, new Set());
  mdFiles(
    base,
    "docs",
    "document",
    found,
    dirs,
    true,
    new Set(["docs/changes", "docs/reference", "docs/internal"]),
  );
  mdFiles(base, "docs/changes", "note", found, dirs, false, new Set());
  mdFiles(base, "docs/changes/chat", "note", found, dirs, false, new Set());
  mdFiles(base, "plans", "plan", found, dirs, false, new Set());
  mdFiles(base, "insights", "insight", found, dirs, false, new Set());
  const sig =
    dirs.join("|") +
    "|" +
    found.length +
    "|" +
    found.reduce((n, f) => Math.max(n, f.mtime), 0);
  const key = root + "|" + ray,
    hit = listCache.get(key);
  if (hit && hit.sig === sig && now - hit.at < 60_000) return hit.items;
  // A book's chapters show as one document, its chapters folder, previewed by its first chapter.
  const books = new Map<string, Found[]>(),
    singles: Found[] = [];
  for (const f of found) {
    const b =
      f.kind === "document"
        ? /^(.*\/books\/[^/]+)\//.exec(f.rel)?.[1]
        : undefined;
    if (b) books.set(b, [...(books.get(b) ?? []), f]);
    else singles.push(f);
  }
  const items: DocItem[] = singles.map((f) => {
    const s = summary(f),
      at =
        f.kind === "document" ? f.mtime : stamp(path.basename(f.rel), f.mtime);
    return {
      kind: f.kind,
      title: s.title,
      path: ray + "/" + f.rel,
      date: new Date(at).toISOString().slice(0, 10),
      mtime: at,
      size: f.size,
      preview: s.preview,
    };
  });
  for (const [rel, chapters] of books) {
    chapters.sort((a, b) => a.rel.localeCompare(b.rel));
    const at = Math.max(...chapters.map((c) => c.mtime)),
      first = summary(chapters[0]!);
    items.push({
      kind: "document",
      title: rel.split("/").at(-1)!.replace(/[-_]+/g, " "),
      path: ray + "/" + rel,
      date: new Date(at).toISOString().slice(0, 10),
      mtime: at,
      size: chapters.reduce((n, c) => n + c.size, 0),
      preview: `${chapters.length} chapters. ${first.preview}`.slice(
        0,
        PREVIEW,
      ),
    });
  }
  items.sort((a, b) => b.mtime - a.mtime || b.path.localeCompare(a.path));
  listCache.set(key, { at: now, sig, items });
  return items;
}

/** GET /api/rays/<ray>/docs → { items }. */
export function handleDocsList(req: Request, root: string): Response | null {
  const m = /^\/api\/rays\/([\w.-]+)\/docs$/.exec(new URL(req.url).pathname);
  if (!m) return null;
  const json = (d: unknown, status = 200) =>
    Response.json(d, { status, headers: { "cache-control": "no-store" } });
  if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
  if (!RAY.test(m[1]!)) return json({ error: "no such project" }, 404);
  try {
    statSync(path.join(root, m[1]!));
  } catch {
    return json({ error: "no such project" }, 404);
  }
  const t0 = performance.now(),
    items = docsList(root, m[1]!);
  return Response.json(
    { items, ms: Math.round(performance.now() - t0) },
    { headers: { "cache-control": "no-store" } },
  );
}

/** Resolve a listed workspace book to the same Markdown chapters its library grouped. */
export function bookChapters(root: string, ray: string, book: string) {
  const files: Found[] = [];
  mdFiles(
    path.join(root, ray),
    book.slice(ray.length + 1),
    "document",
    files,
    [],
    true,
    new Set(),
  );
  return files.map((file) => "rays:" + ray + "/" + file.rel);
}
