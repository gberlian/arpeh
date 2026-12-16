/** Public documents with embeds (owner 7 Dec). A project's repository is public and only ever holds finished files; a
 * document that quotes its sources live is kept in the private workspace instead, at the same path:
 *
 *   <workspace>/docs/projects/<repo>/<path>.md   builds into   <repo folder>/<path>.md
 *   e.g. C:/Rays/coordinator/docs/projects/jsx-ai/README.md  ->  C:/Code/jsx-ai/README.md
 *
 * <repo> is the repository's folder name. The build replaces every embed line with a plain quote of the source's
 * current text and its source line (md-aio's staticEmbed), so GitHub and the PDF read it without the board or md-aio.
 * The board builds when a source is saved and in the end-of-turn merge; `check` compares each repository file with a
 * fresh build of its source and fails when they differ or an embed is broken. A repository file with no workspace
 * source is left alone.
 *
 * Embed paths (md-aio's syntax and parsing, vendor/md-embed.js, the same the board's Documents view uses):
 *   ![[../../research/frame.md#Beam sizes]]   relative to the source: anywhere in the workspace (its private docs)
 *   ![[@cnc/cad/frame.md#Beam sizes]]         @<repo>/<path>: a file in a repository of the workspace's projects, by
 *                                             folder name (.board/project-repos.json, a project's own repository),
 *                                             else <code root>/<repo>
 *   #Heading, #"exact phrase", #L10-L20, #^blockid, or no fragment for the whole file.
 * A quoted section may itself hold embeds; they resolve relative to their own file, up to md-aio's depth limit.
 *
 * CLI: bun doc-build.ts build|check [workspace] [repo]   (also `apetown docs build|check [workspace] [repo]`). */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DEFAULTS, readSettings } from "./settings.ts";
import { configuredRepoRoot } from "./config.ts";
import { MAX_EMBED_DEPTH, extract, findEmbeds, hasExtension, isImagePath, isMarkdownPath, languageOf, parseRef, staticEmbed } from "./vendor/md-embed.js";

const MAX_BYTES = 2_000_000;
/** Where a workspace keeps the sources of its projects' public documents. */
export const SOURCES_DIR = path.join("docs", "projects");
export const HEADER = "<!-- Built by Apetown from a source with live quotes; edit the source, not this file. -->\n\n";
const posix = (p: string) => p.split(path.sep).join("/");
const norm = (p: string) => process.platform === "win32" ? p.toLowerCase() : p;
/** abs is inside base, and no part of the way is a dot-folder (.git, .env, .board). */
function inside(base: string, abs: string) {
  const rel = path.relative(base, abs);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel) && !rel.split(/[\\/]/).some(part => part.startsWith("."));
}
function readText(file: string) {
  const st = statSync(file);
  if (!st.isFile()) throw Error("not a file");
  if (st.size > MAX_BYTES) throw Error("file over 2 MB");
  const buf = readFileSync(file);
  if (buf.subarray(0, 8192).includes(0)) throw Error("not a text file");
  return buf.toString("utf8");
}
function read<T>(file: string): T | undefined { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; } }

/** The repositories of a workspace's projects, by folder name: numbered projects in .board/project-repos.json and
 * delivery projects' own repositories. */
export function workspaceRepositories(workspace: string): Map<string, string> {
  return new Map(workspaceProjectRepositories(workspace).map(r => [norm(path.basename(r.dir)), r.dir] as const));
}

/** Every project repository of a workspace with its project id (the first project that names it). */
export function workspaceProjectRepositories(workspace: string): { id: string; dir: string }[] {
  const out: { id: string; dir: string }[] = [];
  const add = (id: string, dir: unknown) => {
    if (typeof dir !== "string" || !path.isAbsolute(dir) || !existsSync(path.join(dir, ".git"))) return;
    if (!out.some(r => norm(path.resolve(r.dir)) === norm(path.resolve(dir)))) out.push({ id, dir: path.resolve(dir) });
  };
  for (const [id, dir] of Object.entries(read<Record<string, unknown>>(path.join(workspace, ".board", "project-repos.json")) ?? {})) if (/^\d{1,12}$/.test(id)) add(id, dir);
  const store = path.join(workspace, ".board", "projects");
  let ids: string[] = []; try { ids = readdirSync(store).sort(); } catch {}
  for (const id of ids) {
    if (id.startsWith(".")) continue;
    add(id, read<{ repository?: string }>(path.join(store, id, "project.json"))?.repository);
    add(id, path.join(store, id, "repo"));
  }
  return out;
}

/** A folder a workspace's documents may quote (owner 7 Dec, embeds across a workspace's repositories):
 *   workspace  the workspace itself
 *   repo       a project repository of the workspace (its id names it on the board: repo:<id>/<path>)
 *   grant      a folder that a .md-aio.json at the workspace or at a repository's root grants (md-aio's sourceRoots),
 *              accepted only when it lies inside the workspaces root, the code root or a project repository, and never a
 *              drive root or a dot-folder; the same grants make md-aio show the same embeds.
 * Nothing else: an embed or a document outside these folders is refused. */
export type SourceRoot = { kind: "workspace" | "repo" | "grant"; dir: string; name: string; id?: string };
const rootsCache = new Map<string, { at: number; roots: SourceRoot[] }>();
export function workspaceSourceRoots(workspace: string, opts: BuildOptions = {}): SourceRoot[] {
  // Kept for 2 s (every embed of a document asks), and dropped at once when the workspace's grants or repository map change.
  const stamp = [".md-aio.json", path.join(".board", "project-repos.json")].map(f => { try { return statSync(path.join(workspace, f)).mtimeMs; } catch { return 0; } }).join(",");
  const key = norm(path.resolve(workspace)) + "|" + (opts.codeRoot ?? "") + "|" + JSON.stringify(opts.repos ?? {}) + "|" + stamp;
  const hit = rootsCache.get(key);
  if (hit && Date.now() - hit.at < 2000) return hit.roots;
  const ws = path.resolve(workspace);
  const roots: SourceRoot[] = [{ kind: "workspace", dir: ws, name: path.basename(ws) }];
  const repos = workspaceProjectRepositories(ws);
  for (const [name, dir] of Object.entries(opts.repos ?? {})) roots.push({ kind: "repo", dir: path.resolve(dir), name });
  for (const r of repos) roots.push({ kind: "repo", dir: r.dir, name: path.basename(r.dir), id: r.id });
  const fences = [path.dirname(ws), opts.codeRoot, ...repos.map(r => r.dir)].filter((d): d is string => !!d).map(d => path.resolve(d));
  for (const at of [ws, ...repos.map(r => r.dir)]) {
    for (const dir of mdAioGrants(at)) {
      if (!fences.some(f => norm(f) === norm(dir) || inside(f, dir))) continue;
      if (roots.some(r => norm(r.dir) === norm(dir))) continue;
      roots.push({ kind: "grant", dir, name: path.basename(dir) });
    }
  }
  if (rootsCache.size > 50) rootsCache.clear();
  rootsCache.set(key, { at: Date.now(), roots });
  return roots;
}

/** The folders a .md-aio.json in `folder` grants (md-aio's sourceRoots: absolute, or relative to the file; existing
 * directories only, never a filesystem root, at most ten). */
export function mdAioGrants(folder: string): string[] {
  const json = read<{ sourceRoots?: unknown }>(path.join(folder, ".md-aio.json"));
  if (!json || !Array.isArray(json.sourceRoots)) return [];
  return json.sourceRoots.slice(0, 10).flatMap(entry => {
    if (typeof entry !== "string" || !entry.trim() || entry.includes("\0")) return [];
    const dir = path.resolve(folder, entry);
    try { if (!statSync(dir).isDirectory() || path.parse(dir).root === dir || path.basename(dir).startsWith(".")) return []; } catch { return []; }
    return [dir];
  });
}

/** The source root a file lies in (the most specific one), checked through its real path. */
export function rootOf(roots: SourceRoot[], abs: string): SourceRoot | undefined {
  let best: SourceRoot | undefined;
  for (const root of roots) {
    if (!inside(root.dir, abs)) continue;
    try {
      const real = realpathSync.native(abs);
      if (!inside(realpathSync.native(root.dir), real) && norm(real) !== norm(abs)) continue;
    } catch { if (existsSync(abs)) continue; }
    if (!best || root.dir.length > best.dir.length) best = root;
  }
  return best;
}

export type BuildOptions = {
  /** The folder that holds repositories not named in the workspace (default: none). */
  codeRoot?: string;
  /** Folders that stand in for a repository by name, e.g. the agent's checkout for its own repository. */
  repos?: Record<string, string>;
};
export type EmbedProblem = { file: string; line: number; ref: string; error: string };
export type BuiltDocument = { source: string; output: string; text: string; problems: EmbedProblem[] };

function repoFolder(workspace: string, name: string, opts: BuildOptions) {
  // A project repository by folder name (the agent's checkout first), else a granted folder of that name; never any
  // other folder under the code root.
  const roots = workspaceSourceRoots(workspace, opts);
  return (roots.find(r => r.kind === "repo" && norm(r.name) === norm(name)) ?? roots.find(r => r.kind === "grant" && norm(r.name) === norm(name)))?.dir;
}

/** What a reader sees as an embed's source line: a repository's files by its folder name, the workspace's own paths. */
function shownPath(root: SourceRoot, abs: string) {
  const rel = posix(path.relative(root.dir, abs));
  return root.kind === "workspace" ? rel : root.name + "/" + rel;
}

/** Where an embed's file is, and the source line readers see. A path is relative to the document and may reach the
 * workspace, any project repository of the workspace or a granted folder (`../../cnc/x.md`, as md-aio reads it), or
 * names a repository as @<repo>/<path>. */
export function locate(workspace: string, opts: BuildOptions, fromFile: string, typed: string):
  { file: string; root: SourceRoot; shown: string } | { error: string } {
  const tries = (p: string) => hasExtension(p) ? [p] : [p + ".md", p];
  const roots = workspaceSourceRoots(workspace, opts);
  let candidates: string[], within: SourceRoot | undefined;
  const at = /^@([\w.-]+)\/(.+)$/.exec(typed);
  if (at) {
    const folder = at[1] === "." || at[1] === ".." ? undefined : repoFolder(workspace, at[1]!, opts);
    if (!folder) return { error: "repository not found: " + at[1] };
    within = roots.find(r => norm(r.dir) === norm(path.resolve(folder)));
    candidates = tries(at[2]!).map(p => path.resolve(folder, ...p.split("/")));
  } else {
    if (typed.startsWith("@")) return { error: "write a repository embed as @<repo>/<path>" };
    if (/^[a-z]:|^[\\/]/i.test(typed)) {
      candidates = tries(typed).map(p => path.resolve(p));
    } else candidates = tries(typed).map(p => path.resolve(path.dirname(fromFile), ...p.split("/")));
  }
  for (const abs of candidates) {
    const root = within && inside(within.dir, abs) ? rootOf([within], abs) : at ? undefined : rootOf(roots, abs);
    if (!root) {
      if (at) return { error: "outside the repository: " + typed };
      if (!roots.some(r => inside(r.dir, abs))) return { error: "outside the workspace and its repositories: " + typed };
      continue;
    }
    if (!existsSync(abs)) continue;
    return { file: abs, root, shown: shownPath(root, abs) };
  }
  return { error: "file not found: " + typed };
}

function expand(workspace: string, opts: BuildOptions, text: string, fromFile: string, depth: number, problems: EmbedProblem[], top: string) {
  const embeds = findEmbeds(text) as { ref: string; line: number }[];
  if (!embeds.length) return text;
  const lines = text.split(/\r?\n/);
  for (const { ref, line } of embeds) {
    const fail = (error: string) => { problems.push({ file: top, line, ref, error }); return staticEmbed({ ref, error }) as string; };
    const parsed = parseRef(ref);
    let quote: string;
    if ("error" in parsed) quote = fail(parsed.error);
    else if (depth >= MAX_EMBED_DEPTH) quote = fail("embeds nested deeper than " + MAX_EMBED_DEPTH);
    else {
      const where = locate(workspace, opts, fromFile, String(parsed.path).replace(/\\/g, "/"));
      if ("error" in where) quote = fail(where.error);
      else if (isImagePath(where.file)) quote = fail("images are not quoted; link them from the repository instead");
      else {
        let source: string | undefined;
        try { source = readText(where.file); } catch (error) { quote = fail((error as Error).message); }
        if (source !== undefined) {
          const md = isMarkdownPath(where.file);
          const span = extract(source, parsed, md);
          if ("error" in span) quote = fail(span.error);
          else {
            const kind = md && parsed.kind !== "lines" ? "md" : "code";
            const inner = kind === "md" ? expand(workspace, opts, span.text, where.file, depth + 1, problems, top) : span.text;
            quote = staticEmbed({ ref, path: where.shown, label: span.label || "", kind, text: inner, lang: languageOf(where.file) });
          }
        }
      }
    }
    lines[line - 1] = quote!;
  }
  return lines.join("\n");
}

/** The folder of a repository's sources in the workspace. */
export const sourcesFolder = (workspace: string, repoName: string) => path.join(workspace, SOURCES_DIR, repoName);

/** Every Markdown source of one repository, as paths relative to its sources folder (= paths in the repository). */
export function sourceDocuments(workspace: string, repoName: string): string[] {
  const top = sourcesFolder(workspace, repoName), out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 8) return;
    let names: string[]; try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (name.startsWith(".") || name === "node_modules") continue;
      const abs = path.join(dir, name);
      let st; try { st = statSync(abs); } catch { continue; }
      if (st.isDirectory()) walk(abs, depth + 1);
      else if (st.isFile() && /\.(md|markdown)$/i.test(name)) out.push(posix(path.relative(top, abs)));
    }
  };
  walk(top, 0);
  return out.sort();
}

/** Builds one source document in memory: rel is its path in the repository (and under the sources folder). */
export function buildDocument(workspace: string, repoName: string, rel: string, opts: BuildOptions = {}): BuiltDocument {
  const file = path.join(sourcesFolder(workspace, repoName), ...rel.split("/"));
  const problems: EmbedProblem[] = [];
  const body = expand(workspace, opts, readText(file).replace(/\r\n/g, "\n"), file, 0, problems, posix(path.join(SOURCES_DIR, repoName, rel)));
  const text = HEADER + body;
  return { source: posix(path.join(SOURCES_DIR, repoName, rel)), output: rel, text: text.endsWith("\n") ? text : text + "\n", problems };
}

const current = (file: string) => existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : undefined;

/** Builds a repository's documents from the workspace's sources into `into` (the repository, or a checkout of it).
 * Only paths given in `only` when it is set. Writes only what changed. */
export function buildRepoDocs(workspace: string, repoName: string, into: string, opts: BuildOptions = {}, only?: string[]) {
  const docs = sourceDocuments(workspace, repoName).filter(rel => !only || only.includes(rel))
    .map(rel => buildDocument(workspace, repoName, rel, { ...opts, repos: { [repoName]: into, ...opts.repos } }));
  const written: string[] = [];
  for (const doc of docs) {
    const out = path.join(into, ...doc.output.split("/"));
    if (!inside(path.resolve(into), path.resolve(out))) continue;
    if (current(out) !== doc.text) { mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, doc.text); written.push(doc.output); }
  }
  return { docs, written, problems: docs.flatMap(doc => doc.problems) };
}

/** Compares each repository file with a fresh build of its source. Writes nothing. */
export function checkRepoDocs(workspace: string, repoName: string, repo: string, opts: BuildOptions = {}) {
  const docs = sourceDocuments(workspace, repoName).map(rel => buildDocument(workspace, repoName, rel, { ...opts, repos: { [repoName]: repo, ...opts.repos } }));
  const stale = docs.filter(doc => current(path.join(repo, ...doc.output.split("/"))) !== doc.text).map(doc => doc.output);
  const problems = docs.flatMap(doc => doc.problems);
  return { ok: !stale.length && !problems.length, docs, stale, problems };
}

/** md-aio's grants for a document: the nearest .md-aio.json from its folder up to its repository (md-aio: the nearest
 * replaces the others). */
function nearestGrants(file: string, repo: string): string[] | undefined {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, ".md-aio.json"))) return mdAioGrants(dir);
    if (norm(dir) === norm(repo) || path.dirname(dir) === dir) return undefined;
  }
}

/** Repository documents that quote live (owner 7 Dec: the spec book's chapters embed the controller's documents in
 * place; its PDF build quotes them). Every embed must resolve the way the board shows it, and a relative embed that
 * leaves the repository must be granted in its .md-aio.json, so md-aio shows the same quote. A built copy (HEADER) is
 * left to the source check. */
export function checkLiveDocs(workspace: string, repo: string, opts: BuildOptions = {}) {
  const files: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 8 || files.length >= 3000) return;
    let names: string[]; try { names = readdirSync(dir).sort(); } catch { return; }
    for (const name of names) {
      if (name.startsWith(".") || name === "node_modules") continue;
      const abs = path.join(dir, name);
      let st; try { st = statSync(abs); } catch { continue; }
      if (st.isDirectory()) walk(abs, depth + 1);
      else if (st.isFile() && /\.(md|markdown)$/i.test(name) && st.size <= MAX_BYTES) files.push(abs);
    }
  };
  walk(repo, 0);
  const problems: EmbedProblem[] = [];
  let documents = 0, embeds = 0;
  const repoName = path.basename(repo);
  for (const file of files) {
    let text: string; try { text = readText(file).replace(/\r\n/g, "\n"); } catch { continue; }
    if (text.startsWith(HEADER)) continue;
    const found = findEmbeds(text) as { ref: string; line: number }[];
    if (!found.length) continue;
    documents++; embeds += found.length;
    const top = repoName + "/" + posix(path.relative(repo, file));
    const found2: EmbedProblem[] = [];
    expand(workspace, opts, text, file, 0, found2, top);
    // Images are md-aio embeds too; only the public build refuses to quote them.
    problems.push(...found2.filter(p => !/^images are not quoted/.test(p.error)));
    for (const { ref, line } of found) {
      const parsed = parseRef(ref);
      if ("error" in parsed) continue;
      const typed = String(parsed.path).replace(/\\/g, "/");
      if (typed.startsWith("@")) continue;
      const where = locate(workspace, opts, file, typed);
      if ("error" in where || inside(repo, where.file)) continue;
      const grants = nearestGrants(file, repo) ?? [];
      if (grants.some(dir => norm(dir) === norm(where.file) || inside(dir, where.file))) continue;
      const wanted = posix(path.relative(repo, where.root.dir)) || ".";
      problems.push({ file: top, line, ref, error: `md-aio would refuse it: add "${wanted}" to sourceRoots in ${repoName}/.md-aio.json` });
    }
  }
  return { ok: !problems.length, documents, embeds, problems };
}

/** The repositories a workspace has sources for: [name, folder] (folder undefined when it is not found). */
export function sourcedRepositories(workspace: string, opts: BuildOptions = {}) {
  let names: string[] = []; try { names = readdirSync(path.join(workspace, SOURCES_DIR)).filter(n => !n.startsWith(".") && statSync(path.join(workspace, SOURCES_DIR, n)).isDirectory()); } catch {}
  return names.sort().map(name => [name, repoFolder(workspace, name, opts)] as const);
}

/** The repository a source file builds into, when the file is under <workspace>/docs/projects/<repo>/. */
export function sourceTarget(workspace: string, file: string): { repoName: string; rel: string } | undefined {
  const rel = path.relative(path.join(workspace, SOURCES_DIR), file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return;
  const [repoName, ...rest] = rel.split(/[\\/]/);
  if (!repoName || !rest.length || !/\.(md|markdown)$/i.test(rel)) return;
  return { repoName, rel: rest.join("/") };
}

/** After a source is saved on the board: builds its finished copy into the repository's own folder and commits just that
 * file there (git commit --only), so nobody has to remember. Returns one plain line for the page, or undefined when the
 * file is not a source. */
export function publishSavedSource(workspace: string, file: string, opts: BuildOptions = {}): string | undefined {
  const target = sourceTarget(workspace, file);
  if (!target) return;
  const repo = repoFolder(workspace, target.repoName, opts);
  if (!repo) return "Saved. No repository named " + target.repoName + " in this workspace, so nothing was built.";
  const { written, problems } = buildRepoDocs(workspace, target.repoName, repo, opts, [target.rel]);
  const broken = problems.length ? " " + problems.length + " embed" + (problems.length === 1 ? " is" : "s are") + " broken: " + problems.map(p => "![[" + p.ref + "]] " + p.error).join("; ") : "";
  if (!written.length) return "Saved; " + target.repoName + "/" + target.rel + " was already current." + broken;
  const git = (args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8", windowsHide: true, timeout: 30_000 });
  const added = git(["add", "--", target.rel]);
  const committed = added.status === 0 && git(["commit", "--quiet", "--only", "-m", "Build " + target.rel + " from its source", "--", target.rel]);
  return committed && committed.status === 0 ? "Saved and built " + target.repoName + "/" + target.rel + " (committed)." + broken
    : "Saved and built " + target.repoName + "/" + target.rel + "; the commit failed, so it waits uncommitted in the repository." + broken;
}

/** A repository document with a workspace source carries the source's reference (rays:<ray>/docs/projects/<repo>/<path>),
 * so the board's Documents view edits the source and shows the repository file read-only. */
export function withWorkspaceSource<T extends { name: string }>(root: string, ray: string, repository: string, file: T): T & { source?: string } {
  if (!/\.(md|markdown)$/i.test(file.name) || file.name.split("/").some(part => part.startsWith(".") || part === "..")) return file;
  const rel = posix(path.join(SOURCES_DIR, path.basename(repository), ...file.name.split("/")));
  return existsSync(path.join(root, ray, ...rel.split("/"))) ? { ...file, source: "rays:" + ray + "/" + rel } : file;
}

/** The code root from the board's settings when there are some. */
export function configuredCodeRoot(): string | undefined {
  const root = configuredRepoRoot() ?? DEFAULTS.codeRoot;
  return existsSync(root) ? root : undefined;
}

export async function docsCli(args: string[], log = console.log, codeRoot?: string): Promise<number> {
  const [cmd, ws, only, ...rest] = args;
  if (!["build", "check"].includes(cmd ?? "") || rest.length) { log("Usage: apetown docs build|check [workspace] [repo]"); return 2; }
  // A workspace is a folder, or a workspace's name under the workspaces root.
  const named = ws && !existsSync(path.resolve(ws)) && /^[\w.-]+$/.test(ws) ? path.join(readSettings()?.raysRoot ?? DEFAULTS.raysRoot, ws) : undefined;
  const workspace = named ?? path.resolve(ws || process.cwd());
  if (!existsSync(workspace)) { log("Workspace not found: " + workspace); return 2; }
  const opts: BuildOptions = { codeRoot: codeRoot ?? configuredCodeRoot() };
  const repos = sourcedRepositories(workspace, opts).filter(([name]) => !only || norm(name) === norm(only));
  // check also reads the documents that quote live inside each project repository (the spec book's chapters).
  const live = cmd === "check" ? workspaceProjectRepositories(workspace).filter(r => !only || norm(path.basename(r.dir)) === norm(only)) : [];
  if (!repos.length && !live.length) { log(only ? "No sources for " + only + " under " + posix(SOURCES_DIR) + " and no project repository of that name" : "No sources under " + posix(SOURCES_DIR)); return only ? 1 : 0; }
  let failed = false;
  const report = (p: EmbedProblem) => log(`${p.file}:${p.line}: ![[${p.ref}]] ${p.error}`);
  for (const [name, folder] of repos) {
    if (!folder) { log(name + ": repository not found"); failed = true; continue; }
    if (cmd === "build") {
      const { docs, written, problems } = buildRepoDocs(workspace, name, folder, opts);
      for (const file of written) log("built " + name + "/" + file);
      problems.forEach(report);
      log(`${name}: ${docs.length} document${docs.length === 1 ? "" : "s"}, ${written.length} rebuilt, ${problems.length} broken embed${problems.length === 1 ? "" : "s"}`);
      if (problems.length) failed = true;
    } else {
      const { ok, docs, stale, problems } = checkRepoDocs(workspace, name, folder, opts);
      for (const file of stale) log("stale " + name + "/" + file + " (run apetown docs build)");
      problems.forEach(report);
      log(`${name}: ` + (ok ? `ok, ${docs.length} document${docs.length === 1 ? "" : "s"} current` : "failed"));
      if (!ok) failed = true;
    }
  }
  let quiet = !repos.length;
  for (const repo of live) {
    const name = path.basename(repo.dir), { ok, documents, embeds, problems } = checkLiveDocs(workspace, repo.dir, opts);
    if (!documents && !only) continue;
    quiet = false;
    problems.forEach(report);
    log(`${name}: ` + (ok ? `ok, ${embeds} live quote${embeds === 1 ? "" : "s"} in ${documents} document${documents === 1 ? "" : "s"} resolve` : `${problems.length} broken live quote${problems.length === 1 ? "" : "s"}`));
    if (!ok) failed = true;
  }
  if (quiet) log("No sources under " + posix(SOURCES_DIR) + " and no live quotes in the project repositories");
  return failed ? 1 : 0;
}

if (import.meta.main) process.exitCode = await docsCli(process.argv.slice(2));
