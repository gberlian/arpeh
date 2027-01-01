import { resolveBoardAddress, resultRelative } from "./result-paths.ts";
/** Embeds and editing for documents on the board (owner 6 Dec). A document quotes its sources as embeds on a line of
 * their own: `![[path#Heading]]`, `![[path#"exact phrase"]]`, `![[path#L10-L20]]`, `![[path]]` (md-aio's syntax; the
 * parsing is md-aio's own, vendored in vendor/md-embed.js). The board shows each embed with the live text of its
 * source, read when the document opens, and a click on it opens the source.
 *
 * Documents and sources are named by a source reference, never by a raw path:
 *   rays:<path under the workspaces root>   code:<path under the code root>   repo:<project id>/<path in its repository>
 * Only text files under those roots are read, never a dot-folder (.git, .env, .board) or a file over 2 MB.
 * An embed path is relative to the document (it may reach any project repository of the workspace, or a folder its
 * .md-aio.json grants, as md-aio reads it), or `@<repo>/<path>` for a file in a repository of the workspace's projects
 * (by folder name, else a granted folder of that name): the same forms the public-document build resolves (doc-build.ts).
 * code: files must lie in a project repository of the workspace or a granted folder.
 * Saving a source under <workspace>/docs/projects/<repo>/ builds its finished copy into that repository and commits it.
 *
 *   GET  /api/rays/<ray>/embed?from=<ref>&ref=<embed>   one embed, resolved: {title, label, source, text, kind, lang} or {error}
 *   GET  /api/rays/<ray>/source?ref=<ref>               a document or source as text: {ref, title, text}
 *   GET  /api/rays/<ray>/download?ref=<ref>             the stored file, byte for byte, as an attachment under its own name
 *   POST /api/rays/<ray>/source {ref, text}             saves a Markdown document (owner only) */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { readdirSync as listDir, readFileSync as readFileText } from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import {
  extract,
  firstSourceHeading,
  hasExtension,
  isMarkdownPath,
  languageOf,
  parseRef,
} from "./vendor/md-embed.js";
import { atomicWrite } from "./harness/tasks.ts";
import {
  DeliveryError,
  projectCodeRepository,
  storedArtifact,
} from "./delivery-projects.ts";
import {
  locate,
  publishSavedSource,
  rootOf,
  workspaceSourceRoots,
} from "./doc-build.ts";

export type Roots = { rays: string; code?: string; team?: boolean };
export class SourceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
const MAX_BYTES = 2_000_000;
const EDITABLE = /\.(md|markdown|txt)$/i;
/** The files the board lists as documents: each has a Delete button (owner 31 Dec). */
const DOCUMENT = /\.(md|markdown|txt|csv)$/i;
const version = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const posix = (p: string) => p.split(path.sep).join("/");
const same = (a: string, b: string) =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
const within = (base: string, abs: string) => {
  const rel = path.relative(base, abs);
  return (
    !!rel &&
    !rel.startsWith("..") &&
    !path.isAbsolute(rel) &&
    !rel.split(/[\\/]/).some((part) => part.startsWith("."))
  );
};

/** abs lies under base with no dot-folder on the way, or under open (a folder inside base) with no dot-folder after it. */
const withinOr = (base: string, abs: string, open?: string) =>
  within(base, abs) ||
  (!!open &&
    within(open, abs) &&
    !path.relative(base, open).startsWith("..") &&
    !path.isAbsolute(path.relative(base, open)));
/** The one dot-folder a workspace's sources may open: its own Results (<workspace>/.apetown/results), which reply links
 * and the Result page point at. Every other dot-folder (.git, .board, .env) stays closed. */
const resultsOf = (roots: Roots, ray: string) => {
  const dir = path.resolve(roots.rays, ray, ".apetown", "results");
  return existsSync(dir) ? realpathSync.native(dir) : dir;
};

/** The folders a workspace's documents may read besides the workspaces root: its project repositories and the folders
 * its .md-aio.json files grant (doc-build.ts workspaceSourceRoots). */
const allowed = (roots: Roots, ray: string) =>
  workspaceSourceRoots(path.join(roots.rays, ray), {
    codeRoot: roots.code,
  }).filter((r) => r.kind !== "workspace");

/** The absolute file of a source reference, or a plain error. Symlinks must stay inside their root. A code: file must
 * lie in a project repository of the workspace or a granted folder, never anywhere else under the code root. */
export function sourceFile(roots: Roots, ray: string, ref: string): string {
  const m = /^(rays|code|repo):(.+)$/.exec(String(ref ?? ""));
  if (!m) throw new SourceError("Unknown source.");
  let base: string | undefined,
    rel = m[2]!;
  if (m[1] === "rays") base = roots.rays;
  else if (m[1] === "code") base = roots.code;
  else {
    const slash = rel.indexOf("/");
    if (slash < 1) throw new SourceError("Unknown source.");
    base =
      projectCodeRepository(roots.rays, ray, rel.slice(0, slash)) || undefined;
    rel = rel.slice(slash + 1);
  }
  if (!base || /\0/.test(rel) || /^[a-z]:|^[\\/]/i.test(rel))
    throw new SourceError("Unknown source.");
  // A source reference in a saved reply may predate a rename or the move out of .apetown.
  if (m[1] === "rays" && rel.startsWith(ray + "/")) {
    const old = /^(?:\.apetown\/)?results\/([^/]+)\/(.+)$/.exec(
      rel.slice(ray.length + 1),
    );
    if (
      old &&
      !old[2]!.split("/").some((p) => p.startsWith(".") || p.includes("\\"))
    ) {
      try {
        const at = resolveBoardAddress(roots.rays, ray, old[1]!);
        if (at)
          rel =
            ray + "/" + resultRelative(roots.rays, ray, at.project, old[2]!);
      } catch {
        /* A standalone source folder need not have a board. */
      }
    }
  }
  const abs = path.resolve(base, ...rel.split("/"));
  const open =
    m[1] === "rays"
      ? path.resolve(roots.rays, ray, ".apetown", "results")
      : undefined;
  if (!withinOr(path.resolve(base), abs, open))
    throw new SourceError("That file is outside what the board may open.", 403);
  if (
    roots.team &&
    m[1] === "rays" &&
    !withinOr(path.resolve(roots.rays, ray), abs, open)
  )
    throw new SourceError("That file is outside this workspace.", 403);
  if (
    roots.team &&
    m[1] === "code" &&
    !rootOf(
      allowed(roots, ray).filter((r) => r.kind === "repo"),
      abs,
    )
  )
    throw new SourceError(
      "That file is outside this workspace’s repositories.",
      403,
    );
  if (m[1] === "code" && !rootOf(allowed(roots, ray), abs))
    throw new SourceError(
      "That file is outside this workspace's repositories.",
      403,
    );
  if (!existsSync(abs)) throw new SourceError("File not found.", 404);
  const real = realpathSync.native(abs),
    realBase = realpathSync.native(base);
  if (roots.team) {
    const scoped =
      m[1] === "rays"
        ? path.resolve(roots.rays, ray)
        : m[1] === "repo"
          ? base
          : rootOf(
              allowed(roots, ray).filter((r) => r.kind === "repo"),
              abs,
            )?.dir;
    if (
      !scoped ||
      !withinOr(
        realpathSync.native(scoped),
        real,
        open && resultsOf(roots, ray),
      )
    )
      throw new SourceError("That file is outside this workspace.", 403);
  }
  if (
    !withinOr(realBase, real, open && resultsOf(roots, ray)) &&
    !same(real, abs)
  )
    throw new SourceError("That file is outside what the board may open.", 403);
  return abs;
}

/** The reference of an absolute file: a project repository of the workspace (repo:<id>/<path>), else the workspaces
 * root, else a granted folder under the code root; undefined for anything else. */
export function sourceRef(
  roots: Roots,
  ray: string,
  abs: string,
): string | undefined {
  const file = path.resolve(abs),
    mine = allowed(roots, ray),
    root = rootOf(mine, file);
  if (root?.kind === "repo" && root.id)
    return "repo:" + root.id + "/" + posix(path.relative(root.dir, file));
  if (within(path.resolve(roots.rays), file))
    return "rays:" + posix(path.relative(path.resolve(roots.rays), file));
  if (root && roots.code && within(path.resolve(roots.code), file))
    return "code:" + posix(path.relative(path.resolve(roots.code), file));
  return undefined;
}

function readText(file: string): string {
  const st = statSync(file);
  if (!st.isFile()) throw new SourceError("Not a file.");
  if (st.size > MAX_BYTES) throw new SourceError("The file is over 2 MB.");
  const buf = readFileSync(file);
  if (buf.subarray(0, 8192).includes(0))
    throw new SourceError("Not a text file.");
  return buf.toString("utf8");
}

function documentArtifact(roots: Roots, ray: string, ref: string) {
  const parsed = /^artifact:([\w-]+)\/([\w-]+)$/.exec(ref);
  if (!parsed) throw new SourceError("Unknown document reference.");
  const project = parsed[1]!,
    stored = storedArtifact(roots.rays, ray, project, parsed[2]!);
  const { artifact } = stored;
  if (artifact.kind === "link") throw new SourceError("This is a link.");
  const note = artifact.kind === "note",
    name = note ? "note.md" : artifact.filename;
  if (!EDITABLE.test(name) && !/\.csv$/i.test(name))
    throw new SourceError("Not a text document.");
  const workspace = path.join(roots.rays, ray);
  const repo = projectCodeRepository(roots.rays, ray, project);
  const base =
    !note && repo
      ? path.resolve(repo, artifact.source)
      : path.join(workspace, "note.md");
  const text = note ? artifact.text : readText(stored.file);
  return { ...stored, note, name, base, workspace, repo, text };
}

export function readSource(roots: Roots, ray: string, ref: string) {
  if (ref.startsWith("artifact:")) {
    const doc = documentArtifact(roots, ray, ref);
    return {
      ref,
      text: doc.text,
      title: firstSourceHeading(doc.text) || doc.artifact.title,
      editable: EDITABLE.test(doc.name),
      deletable: DOCUMENT.test(doc.name),
      version: version(doc.text),
    };
  }
  const file = sourceFile(roots, ray, ref),
    text = readText(file);
  return {
    ref,
    title:
      (isMarkdownPath(file) ? firstSourceHeading(text) : "") ||
      path.basename(file),
    text,
    editable: EDITABLE.test(file),
    deletable: DOCUMENT.test(file),
    version: version(text),
  };
}

/** Saves a Markdown or text document the owner edited on the board. */
export function saveSource(
  roots: Roots,
  ray: string,
  ref: string,
  text: unknown,
  before?: unknown,
) {
  if (
    typeof text !== "string" ||
    Buffer.byteLength(text) > MAX_BYTES ||
    text.includes("\0")
  )
    throw new SourceError("Enter the document's text (up to 2 MB).");
  const checkVersion = (current: string) => {
    if (typeof before === "string" && before !== version(current))
      throw new SourceError(
        "The document changed since you opened it. Copy your edit and reopen the source.",
        409,
      );
  };
  if (ref.startsWith("artifact:")) {
    const doc = documentArtifact(roots, ray, ref);
    if (!EDITABLE.test(doc.name))
      throw new SourceError(
        "Only Markdown and text documents can be edited here.",
      );
    checkVersion(doc.text);
    if (doc.note)
      atomicWrite(
        doc.metadata,
        JSON.stringify({ ...doc.artifact, text }, null, 2) + "\n",
      );
    else atomicWrite(doc.file, text);
    return readSource(roots, ray, ref);
  }
  const file = sourceFile(roots, ray, ref);
  if (!EDITABLE.test(file))
    throw new SourceError(
      "Only Markdown and text documents can be edited here.",
    );
  checkVersion(readText(file));
  atomicWrite(file, text);
  // A public document's source (<workspace>/docs/projects/<repo>/...) builds into its repository at once (owner 7 Dec).
  const built = publishSavedSource(path.join(roots.rays, ray), file, {
    codeRoot: roots.code,
  });
  return { ...readSource(roots, ray, ref), ...(built ? { built } : {}) };
}

/** One embed of the document `from`, resolved against the live source. */
/** Owner 22 Dec: an embed's frame is titled with its document's heading, so the body leaves that same heading out
 * instead of showing the title twice. */
export function withoutTitle(text: string, names: string[]): string {
  const m = /^\s*#{1,6}[ \t]+(.+?)[ \t#]*(?:\n|$)/.exec(text);
  const same = (a: string) => a.replace(/[*_`]/g, "").trim().toLowerCase();
  if (!m || !names.some((name) => name && same(name) === same(m[1]!)))
    return text;
  return text.slice(m[0].length).replace(/^\s*\n/, "");
}

const PAGE = /\.html?$/i;
const PAGE_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  txt: "text/plain; charset=utf-8",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
};
/** The address a document's embedded page opens at: a path, so the page's relative addresses (1.jpg, app.js) resolve. */
export const pageAddress = (ray: string, ref: string) =>
  "/api/rays/" +
  encodeURIComponent(ray) +
  "/page/" +
  ref.split("/").map(encodeURIComponent).join("/");
/** Owner 22 Dec: GET /api/rays/<ray>/page/<ref> serves a page a document embeds and the files it loads, under the same
 * rules as any source. It runs sandboxed, without the board's origin, so it cannot act as the person viewing it. */
export function servePage(roots: Roots, ray: string, rest: string): Response {
  const file = sourceFile(
      roots,
      ray,
      rest.split("/").map(decodeURIComponent).join("/"),
    ),
    st = statSync(file);
  if (!st.isFile() || st.size > 50_000_000)
    throw new SourceError("Not a file.", 404);
  return new Response(new Uint8Array(readFileSync(file)), {
    headers: {
      "content-type":
        PAGE_TYPES[path.extname(file).slice(1).toLowerCase()] ??
        "application/octet-stream",
      "content-security-policy": "sandbox allow-scripts",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}

export function resolveEmbed(
  roots: Roots,
  ray: string,
  from: string,
  ref: string,
  include = false,
) {
  const parsed = parseRef(String(ref ?? ""));
  if ("error" in parsed) return { error: parsed.error };
  const artifact = from.startsWith("artifact:")
    ? documentArtifact(roots, ray, from)
    : null;
  const fromFile = artifact ? artifact.base : sourceFile(roots, ray, from);
  const typed = String(parsed.path).replace(/\\/g, "/");
  const tries = hasExtension(typed) ? [typed] : [typed + ".md", typed];
  let file: string | undefined, target: string | undefined;
  // @<repo>/<path>: a file in a project repository of the workspace (or a granted folder) by folder name, resolved
  // exactly as the public-document build does (doc-build.ts locate).
  if (/^@/.test(typed)) {
    const where = locate(
      path.join(roots.rays, ray),
      { codeRoot: roots.code },
      fromFile,
      typed,
    );
    if ("error" in where) return { error: where.error };
    target = sourceRef(roots, ray, where.file);
    if (!target)
      return { error: "outside this workspace's repositories: " + typed };
    try {
      file = sourceFile(roots, ray, target);
    } catch (error) {
      return { error: (error as Error).message };
    }
  } else {
    // A path relative to the document (or absolute), as md-aio reads it: it may reach the workspaces root, any project
    // repository of the workspace (`../../cnc/x.md` from a sibling repository) or a granted folder, nothing else.
    let outside = false;
    const bases = [
      path.dirname(fromFile),
      ...(artifact?.note && artifact.repo ? [artifact.repo] : []),
    ];
    for (const base of bases) {
      for (const t of tries) {
        const abs = /^[a-z]:|^[\\/]/i.test(t)
          ? path.resolve(t)
          : path.resolve(base, ...t.split("/"));
        const candidate = sourceRef(roots, ray, abs);
        if (!candidate) {
          outside = true;
          continue;
        }
        try {
          file = sourceFile(roots, ray, candidate);
          target = candidate;
          break;
        } catch {
          /* next */
        }
      }
      if (file) break;
    }
    if (!file && outside)
      return { error: "outside the workspace and its repositories: " + typed };
  }
  if (!file || !target) return { error: "file not found: " + typed };
  let text: string;
  try {
    text = readText(file);
  } catch (error) {
    return { error: (error as Error).message };
  }
  const md = isMarkdownPath(file);
  if (include && parsed.kind === "heading") {
    const sections = parsed.heading.split(",");
    if (
      !md ||
      sections.length > 12 ||
      sections.some((section) => !/^[a-z0-9-]+$/i.test(section))
    )
      return { error: "Invalid include sections." };
    const tokens = new MarkdownIt().parse(text, {});
    const headings = new Map(
      tokens.flatMap((token, i) => {
        if (token.type !== "heading_open" || token.tag !== "h2") return [];
        const title = tokens[i + 1]?.content;
        return title
          ? [[title.toLowerCase().replace(/\s+/g, "-"), title] as const]
          : [];
      }),
    );
    const excerpts = [];
    let start: number | undefined;
    for (const section of sections) {
      const title = headings.get(section.toLowerCase());
      if (!title)
        return { error: "Section " + section + " was not found in " + typed };
      const span = extract(text, { ...parsed, heading: title }, true);
      if ("error" in span) return { error: span.error };
      start ??= span.start;
      excerpts.push("#### " + title + "\n\n" + span.text);
    }
    return {
      source: target,
      title: firstSourceHeading(text) || path.basename(file),
      label: "",
      start,
      text: excerpts.join("\n\n"),
      kind: "md",
      lang: "markdown",
    };
  }
  const span =
    !md && parsed.kind === "heading"
      ? codeSymbol(text, parsed.heading)
      : extract(text, parsed, md);
  if ("error" in span) return { error: span.error };
  const title =
    parsed.alias || (md ? firstSourceHeading(text) : "") || path.basename(file);
  const kind = md && parsed.kind !== "lines" ? "md" : "code";
  // Owner 22 Dec: ![[page.html]] (a whole web page, no name or lines) shows the page itself; ![[page.html#show]] its code.
  const page =
    PAGE.test(file) && parsed.kind === "file" ? pageAddress(ray, target) : "";
  return {
    source: target,
    title,
    label: span.label || "",
    start: span.start,
    end: span.end,
    text:
      kind === "md"
        ? withoutTitle(span.text, [title, span.label || ""])
        : span.text,
    kind: page ? "page" : kind,
    lang: languageOf(file),
    ...(page ? { page } : {}),
  };
}

/** `![[src/a.ts#sendToChat]]`: a declaration in a code file by its name, from the comment above it to the end of its
 * body, so a document's reference follows the function when its lines move (owner 17 Dec). */
export function codeSymbol(
  text: string,
  name: string,
):
  | { text: string; start: number; end: number; label: string }
  | { error: string } {
  if (!/^[A-Za-z_$][\w$]*$/.test(name))
    return {
      error:
        "headings and phrases work in Markdown files only; in code use a declared name (#sendToChat) or lines (#L10-L20)",
    };
  const lines = text.replace(/\r\n/g, "\n").split("\n"),
    at0 = (i: number) => lines[i] ?? "";
  const word = name.replace(/\$/g, "\\$"),
    modifiers =
      "(?:(?:export|default|declare|async|abstract|public|private|protected|static|readonly|pub)\\s+)*";
  const declared = new RegExp(
    "^\\s*" +
      modifiers +
      "(?:function\\*?|class|interface|type|enum|const|let|var|def|fn|func|struct|trait)\\s+" +
      word +
      "(?![\\w$])",
  );
  const method = new RegExp(
    "^\\s*" + modifiers + word + "\\s*(?:<[^>()]*>)?\\(.*\\{\\s*$",
  );
  let at = lines.findIndex((line) => declared.test(line));
  if (at < 0) at = lines.findIndex((line) => method.test(line));
  if (at < 0) return { error: `"${name}" is not declared in this file` };
  const bare = (line: string) =>
    line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, "");
  const indent = (line: string) => line.length - line.trimStart().length;
  let end = at;
  if (
    /:\s*$/.test(bare(at0(at))) &&
    /^\s*(?:async\s+)?(?:def|class)\s/.test(at0(at))
  ) {
    for (
      let i = at + 1;
      i < lines.length && (!at0(i).trim() || indent(at0(i)) > indent(at0(at)));
      i++
    )
      if (at0(i).trim()) end = i;
  } else {
    let depth = 0,
      round = 0,
      body = false;
    for (let i = at; i < lines.length; i++) {
      const code = bare(at0(i));
      for (const ch of code) {
        if (ch === "(") round++;
        else if (ch === ")") round--;
        if ("{([".includes(ch)) {
          depth++;
          if (ch === "{" && round === 0) body = true;
        } else if ("})]".includes(ch)) depth--;
      }
      end = i;
      if (depth <= 0 && (body || /[;,]\s*$/.test(code) || !at0(i + 1).trim()))
        break;
    }
  }
  let start = at;
  while (start > 0 && /^\s*(?:\/\/|\/\*|\*|#|@)/.test(at0(start - 1))) start--;
  return {
    text: lines.slice(start, end + 1).join("\n"),
    start: start + 1,
    end: end + 1,
    label: name,
  };
}

const PICTURES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};
/** A document's own picture (a relative address in its Markdown) as a data: address, under the same rules as any
 * source the document may read; null when it is not a picture the board may open. */
export function documentImage(
  roots: Roots,
  ray: string,
  from: string,
  src: string,
): string | null {
  try {
    const rel = decodeURIComponent(src.split(/[?#]/)[0]!),
      type = PICTURES[path.extname(rel).slice(1).toLowerCase()];
    if (!type) return null;
    const fromFile = from.startsWith("artifact:")
      ? documentArtifact(roots, ray, from).base
      : sourceFile(roots, ray, from);
    const ref = sourceRef(
      roots,
      ray,
      path.resolve(path.dirname(fromFile), ...rel.split("/")),
    );
    if (!ref) return null;
    const file = sourceFile(roots, ray, ref),
      st = statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    return "data:" + type + ";base64," + readFileSync(file).toString("base64");
  } catch {
    return null;
  }
}

/** Owner 21 Dec: the document window's Download .md, the stored file byte for byte under its own file name. */
export function documentDownload(
  roots: Roots,
  ray: string,
  ref: string,
): { name: string; bytes: Buffer } {
  if (ref.startsWith("artifact:")) {
    const doc = documentArtifact(roots, ray, ref);
    return {
      name: path.basename(doc.name),
      bytes: doc.note ? Buffer.from(doc.text) : readFileSync(doc.file),
    };
  }
  const file = sourceFile(roots, ray, ref),
    st = statSync(file);
  if (!st.isFile()) throw new SourceError("Not a file.");
  if (st.size > MAX_BYTES) throw new SourceError("The file is over 2 MB.");
  return { name: path.basename(file), bytes: readFileSync(file) };
}

const PICTURE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
};
/** The type a downloaded file is sent as: Markdown, a picture (so the document window can show it), else plain text. */
const downloadType = (name: string) =>
  /[.](md|markdown)$/i.test(name)
    ? "text/markdown; charset=utf-8"
    : (PICTURE_TYPES[name.split(".").pop()!.toLowerCase()] ??
      "text/plain; charset=utf-8");

/** Built PDFs, kept while their documents' text is unchanged (owner 11 Dec: do not rebuild an unchanged document). */
const pdfCache = new Map<string, Uint8Array>();

/** A project document a turn deleted: its path in the repository, for its History (no dot-folders, no way out). */
function deletedFile(roots: Roots, ray: string, ref: string) {
  const m = /^repo:([\w-]+)\/(.+)$/.exec(ref),
    base = m ? projectCodeRepository(roots.rays, ray, m[1]!) : undefined;
  if (
    !m ||
    !base ||
    /\0/.test(m[2]!) ||
    m[2]!.split("/").some((part) => !part || part.startsWith("."))
  )
    throw new SourceError("File not found.", 404);
  return path.resolve(base, ...m[2]!.split("/"));
}
/** Commit hash -> the chat turn whose merge brought it (turns/<id>.changed.jsonl, from 21 Dec). */
function commitTurns(rays: string, ray: string) {
  const out = new Map<string, { chat: string; turn: string }>(),
    dir = path.join(rays, ray, ".board", "harness", "chats");
  let chats: string[] = [];
  try {
    chats = listDir(dir);
  } catch {
    return out;
  }
  for (const chat of chats) {
    let names: string[] = [];
    try {
      names = listDir(path.join(dir, chat, "turns")).filter((n) =>
        n.endsWith(".changed.jsonl"),
      );
    } catch {
      continue;
    }
    for (const name of names)
      try {
        for (const line of readFileText(
          path.join(dir, chat, "turns", name),
          "utf8",
        ).split("\n")) {
          if (!line) continue;
          for (const hash of (JSON.parse(line) as { commits?: string[] })
            .commits ?? [])
            out.set(hash, {
              chat,
              turn: name.slice(0, -".changed.jsonl".length),
            });
        }
      } catch {}
  }
  return out;
}

export async function handleDocSources(
  req: Request,
  roots: Roots,
  names: string[],
  trusted: boolean,
  port = 0,
): Promise<Response | null> {
  const url = new URL(req.url),
    m =
      /^\/api\/rays\/([\w.-]+)\/(embed|source|book|pdf|history|download)$/.exec(
        url.pathname,
      );
  const pageRef = /^\/api\/rays\/([\w.-]+)\/page\/(.+)$/.exec(url.pathname);
  if (pageRef && req.method === "GET") {
    if (!names.includes(pageRef[1]!))
      return Response.json({ error: "Workspace not found." }, { status: 404 });
    try {
      return servePage(roots, pageRef[1]!, pageRef[2]!);
    } catch (error) {
      return Response.json(
        {
          error: error instanceof SourceError ? error.message : "Bad address.",
        },
        { status: error instanceof SourceError ? error.status : 400 },
      );
    }
  }
  if (!m) return null;
  const json = (d: unknown, status = 200) =>
    Response.json(d, { status, headers: { "cache-control": "no-store" } });
  const [, ray, kind] = m;
  if (!names.includes(ray!))
    return json({ error: "Workspace not found." }, 404);
  // Transclusions in the Read tab and the PDF show in place (owner 21 Dec).
  const embeds = (from: string, target: string) =>
    resolveEmbed(roots, ray!, from, target);
  // The pictures inlined into one document: at most 24 MB together.
  const pictures = () => {
    let left = 24_000_000;
    return (from: string, src: string) => {
      const data = documentImage(roots, ray!, from, src);
      if (!data || data.length > left) return null;
      left -= data.length;
      return data;
    };
  };
  try {
    if (req.method === "GET" && kind === "embed") {
      const from = url.searchParams.get("from") ?? "",
        ref = url.searchParams.get("ref") ?? "";
      if (url.searchParams.get("open") === "1") {
        const whole = resolveEmbed(roots, ray!, from, ref.replace(/#.*$/, ""));
        if (!whole.source) return json({ error: whole.error }, 404);
        const section = ref.includes("#")
          ? resolveEmbed(roots, ray!, from, ref)
          : whole;
        const query = new URLSearchParams({
          doc: whole.source,
          ...(section.start ? { line: String(section.start) } : {}),
        });
        const location = "/board/p/" + encodeURIComponent(ray!) + "?" + query;
        return new Response(null, {
          status: 302,
          headers: { location, "cache-control": "no-store" },
        });
      }
      return json(
        resolveEmbed(
          roots,
          ray!,
          from,
          ref,
          url.searchParams.get("include") === "1",
        ),
      );
    }
    if (req.method === "GET" && kind === "pdf") {
      // Owner 11 Dec: documents are Markdown; Download PDF prints one from the Markdown on request.
      const refs = url.searchParams.getAll("ref").slice(0, 80);
      if (!refs.length) return json({ error: "No document." }, 400);
      const parts = refs.map((ref) => readSource(roots, ray!, ref));
      const stamp =
        `${roots.team ? "team:" : "owner:"}${ray}|` +
        parts.map((part) => part.ref + ":" + part.version).join("|");
      const query = new URLSearchParams({ print: "1" });
      for (const ref of refs) query.append("ref", ref);
      const name =
        (refs[0]!.split("/").at(-1) || "document")
          .replace(/\.(md|markdown)$/i, "")
          .replace(/[^\w.-]+/g, "-") || "document";
      let pdf = pdfCache.get(stamp);
      if (!pdf)
        try {
          const { documentPdf } = await import("./doc-pdf.ts");
          pdf = roots.team
            ? await documentPdf({
                html: (await import("./doc-book.ts")).printHtml(
                  parts,
                  ray!,
                  pictures(),
                  embeds,
                ),
              })
            : await documentPdf(
                "http://127.0.0.1:" +
                  port +
                  "/api/rays/" +
                  encodeURIComponent(ray!) +
                  "/book?" +
                  query,
              );
        } catch (error) {
          return json(
            {
              error:
                "Could not build the PDF: " +
                (error instanceof Error ? error.message : String(error)),
            },
            503,
          );
        }
      pdfCache.delete(stamp);
      pdfCache.set(stamp, pdf!);
      if (pdfCache.size > 12) pdfCache.delete(pdfCache.keys().next().value!);
      return new Response(pdf as Uint8Array<ArrayBuffer>, {
        headers: {
          "content-type": "application/pdf",
          "cache-control": "no-store",
          "content-disposition":
            (url.searchParams.get("download") === "1"
              ? "attachment"
              : "inline") +
            '; filename="' +
            name +
            '.pdf"',
        },
      });
    }
    if (req.method === "GET" && kind === "download") {
      const { name, bytes } = documentDownload(
        roots,
        ray!,
        url.searchParams.get("ref") ?? "",
      );
      return new Response(new Uint8Array(bytes), {
        headers: {
          "cache-control": "no-store",
          "content-type": downloadType(name),
          "x-content-type-options": "nosniff",
          "content-security-policy":
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          "content-disposition":
            'attachment; filename="' +
            name.replace(/[^\w.-]+/g, "_") +
            "\"; filename*=UTF-8''" +
            encodeURIComponent(name),
        },
      });
    }
    if (req.method === "GET" && kind === "history") {
      // Owner 11 Dec: the History tab, every change of the document from its repository.
      const ref = url.searchParams.get("ref") ?? "";
      if (ref.startsWith("artifact:")) return json({ commits: [] });
      // Owner 21 Dec: a link under a reply opens History at its turn's change (from..to), a deleted document included,
      // and each change names the turn that made it.
      const from = url.searchParams.get("from") ?? "",
        to = url.searchParams.get("to") ?? "";
      let file: string;
      try {
        file = sourceFile(roots, ray!, ref);
      } catch (error) {
        if (!(error instanceof SourceError) || error.status !== 404)
          throw error;
        file = deletedFile(roots, ray!, ref);
      }
      // Owner 29 Dec: one version of the document, whole, with what it added and removed marked in the text.
      const version = url.searchParams.get("version");
      if (version) {
        const found = (await import("./doc-history.ts")).documentVersion(
          file,
          version,
        );
        if (!found)
          return json(
            { error: "This version is not in the document's history." },
            404,
          );
        if (Math.max(found.before.length, found.after.length) > MAX_BYTES)
          return json({ error: "This version is too large to show." }, 413);
        return json({
          hash: version,
          html: (await import("./doc-book.ts")).versionHtml(
            ref,
            found,
            pictures(),
          ),
        });
      }
      const turns = commitTurns(roots.rays, ray!);
      const commits = (await import("./doc-history.ts")).documentHistory(
        file,
        undefined,
        from && to ? { from, to } : undefined,
      );
      return json({
        commits: commits.map((c) =>
          turns.has(c.hash) ? { ...c, turn: turns.get(c.hash) } : c,
        ),
      });
    }
    if (req.method === "GET" && kind === "book") {
      // Owner 24 Dec: the document window's Read tab; print=1 is the page its PDF is printed from.
      const refs = url.searchParams.getAll("ref").slice(0, 80);
      if (!refs.length) return json({ error: "No document." }, 400);
      const { printHtml, readingHtml } = await import("./doc-book.ts");
      const docs = refs.map((ref) => readSource(roots, ray!, ref));
      if (url.searchParams.get("print") !== "1")
        return json({
          title: docs[0]!.title,
          html: readingHtml(docs, ray!, pictures(), embeds),
        });
      return new Response(printHtml(docs, ray!, pictures(), embeds), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
    if (req.method === "GET")
      return json(readSource(roots, ray!, url.searchParams.get("ref") ?? ""));
    if (req.method !== "POST" || kind !== "source")
      return json({ error: "method not allowed" }, 405);
    if (!trusted) return json({ error: "Forbidden" }, 403);
    const body = (await req.json().catch(() => null)) as {
      ref?: unknown;
      text?: unknown;
      before?: unknown;
      delete?: unknown;
      refs?: unknown;
    } | null;
    if (body?.delete === true)
      return json(
        await (
          await import("./doc-delete.ts")
        ).deleteDocuments(roots, ray!, body.refs),
      );
    return json(
      saveSource(
        roots,
        ray!,
        String(body?.ref ?? ""),
        body?.text,
        body?.before,
      ),
    );
  } catch (error) {
    if (error instanceof SourceError || error instanceof DeliveryError)
      return json({ error: error.message }, error.status);
    throw error;
  }
}
