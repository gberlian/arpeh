/** Owner 20 Dec: the folder path in the top bar opens a read-only file explorer of that repository. The explorer reads
 * only inside the repository (the project's repository, or the workspace folder), never .git or node_modules.
 *   GET /api/rays/<ray>/files?project=<id>&path=<rel>      a folder: {root, path, entries} · a file: {root, file}
 *   GET /api/rays/<ray>/files/raw?project=<id>&path=<rel>  an image's bytes */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { projectCodeRepository } from "./delivery-projects.ts";

export const REPO_FILES_ROUTE = /^\/api\/rays\/([^/]+)\/files(\/raw)?$/;
export const HIDDEN_NAMES = new Set([".git", "node_modules"]);
export const MAX_TEXT_BYTES = 1 << 20;
const MAX_ENTRIES = 2000;
const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  svg: "image/svg+xml", ico: "image/x-icon", bmp: "image/bmp", avif: "image/avif" };

export type FileEntry = { name: string; kind: "dir" | "file"; size?: number };
export type FileView = { path: string; size: number; kind: "text" | "image" | "binary" | "large"; text?: string };

class FilesError extends Error { constructor(message: string, readonly status = 404) { super(message); } }

/** The folder the explorer shows: the project's repository, or the workspace folder when no project is named. */
export function explorerRoot(root: string, ray: string, project: string): string | undefined {
  return project ? projectCodeRepository(root, ray, project) : path.join(root, ray);
}

/** The real path of `rel` inside `base`: never outside it (symlinks included), never inside .git or node_modules. */
export function insideRepo(base: string, rel: string): string {
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (rel.includes("\0") || parts.some(p => p === ".." || p === "." || HIDDEN_NAMES.has(p))) throw new FilesError("Not found.");
  const realBase = realpathSync(base);
  const target = path.join(realBase, ...parts);
  if (!existsSync(target)) throw new FilesError("Not found.");
  const real = realpathSync(target);
  const inside = path.relative(realBase, real);
  if (inside.startsWith("..") || path.isAbsolute(inside) || inside.split(path.sep).some(p => HIDDEN_NAMES.has(p))) throw new FilesError("Not found.");
  return real;
}

/** A folder's entries, folders first, then by name; .git and node_modules left out. */
export function listFolder(abs: string): FileEntry[] {
  const out: FileEntry[] = [];
  for (const d of readdirSync(abs, { withFileTypes: true })) {
    if (HIDDEN_NAMES.has(d.name)) continue;
    let stat;
    try { stat = statSync(path.join(abs, d.name)); } catch { continue; }
    out.push(stat.isDirectory() ? { name: d.name, kind: "dir" } : { name: d.name, kind: "file", size: stat.size });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "dir" ? -1 : 1) || a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
}

/** A file as the explorer shows it: its text, or only what it is when it is an image, binary or over 1 MB. */
export function readView(abs: string, rel: string): FileView {
  const size = statSync(abs).size;
  if (IMAGE_TYPES[path.extname(abs).slice(1).toLowerCase()]) return { path: rel, size, kind: "image" };
  if (size > MAX_TEXT_BYTES) return { path: rel, size, kind: "large" };
  const bytes = readFileSync(abs);
  if (bytes.subarray(0, 8000).includes(0)) return { path: rel, size, kind: "binary" };
  return { path: rel, size, kind: "text", text: bytes.toString("utf8") };
}

export async function repoFilesResponse(root: string, ray: string, url: URL, raw: boolean): Promise<Response> {
  try {
    const base = explorerRoot(root, ray, url.searchParams.get("project") || "");
    if (!base || !existsSync(base)) throw new FilesError("This project has no repository folder.");
    const rel = (url.searchParams.get("path") || "").replace(/^\/+/, "");
    const abs = insideRepo(base, rel);
    const stat = statSync(abs);
    if (raw) {
      const type = IMAGE_TYPES[path.extname(abs).slice(1).toLowerCase()];
      if (!type || !stat.isFile()) throw new FilesError("Not found.");
      return new Response(readFileSync(abs), { headers: { "content-type": type, "content-security-policy": "sandbox", "x-content-type-options": "nosniff", "cache-control": "no-cache" } });
    }
    if (stat.isDirectory()) return Response.json({ root: base, path: rel, entries: listFolder(abs) });
    if (!stat.isFile()) throw new FilesError("Not found.");
    return Response.json({ root: base, file: readView(abs, rel) });
  } catch (error) {
    if (error instanceof FilesError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Could not read it." }, { status: 500 });
  }
}
