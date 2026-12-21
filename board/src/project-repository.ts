/** Where a new project's code lives (owner 6 Dec): one project, one repository, never shared. New project offers
 *
 *   new      a new repository in the folder Settings names for new repositories ("New repos go in", the board's
 *            codeRoot), else inside the project's own folder as before;
 *   folder   an existing folder on this machine (made a Git repository if it is not one yet);
 *   github   a GitHub repository, cloned into the same place a new one would go.
 *
 * A folder or clone that another project of any workspace already uses is refused. The chosen path is stored in the
 * project's project.json as `repository` (delivery-projects.ts projectRepository reads it). */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { DeliveryError, deliveryProjectFolder, deliveryStore, getBoardProject, projectCodeRepository } from "./delivery-projects.ts";
import { projectNames } from "./projects.ts";
import { configuredRepoRoot, home } from "./config.ts";
import { workspaceDisplayName } from "./workspace-settings.ts";

export type RepositoryChoice = { kind: "new" } | { kind: "folder"; path: string } | { kind: "github"; url: string };

const key = (p: string) => { let r = path.resolve(p); try { r = realpathSync.native(r); } catch {} return process.platform === "win32" ? r.toLowerCase() : r; };

export function parseRepositoryChoice(raw: unknown): RepositoryChoice {
  if (raw === undefined || raw === null || raw === "") return { kind: "new" };
  const r = raw as Record<string, unknown>;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new DeliveryError("Choose where the project's code lives.");
  if (r.kind === "new") return { kind: "new" };
  if (r.kind === "folder" && typeof r.path === "string" && r.path.length <= 4096 && !r.path.includes("\0")) return { kind: "folder", path: path.isAbsolute(r.path) ? r.path : r.path.trim() };
  if (r.kind === "github" && typeof r.url === "string") return { kind: "github", url: githubUrl(r.url) };
  throw new DeliveryError("Choose a new repository, an existing folder, or a GitHub repository.");
}

/** Lists folders on the board host. Browsing and selecting a path never initializes a repository. */
export async function listRepositoryFolders(root: string, requested?: unknown) {
  const repoRoot = configuredRepoRoot();
  const folder = requested ?? (repoRoot && existsSync(repoRoot) ? repoRoot : home());
  if (typeof folder !== "string" || !path.isAbsolute(folder) || folder.length > 4096 || folder.includes("\0")) {
    throw new DeliveryError("Enter the full path to a folder on the board host.");
  }
  try {
    const current = await realpath(folder);
    const folders = (await readdir(current, { withFileTypes:true })).filter(entry => !entry.name.startsWith("."));
    const directories = await Promise.all(folders.map(async entry => {
      const child = path.join(current, entry.name);
      if (!entry.isDirectory() && !(entry.isSymbolicLink() && await stat(child).then(info => info.isDirectory(), () => false))) return null;
      return { name:entry.name, path:child };
    }));
    const parent = path.dirname(current);
    return {
      path:current,
      parent:parent === current ? null : parent,
      folders:directories.filter(entry => entry !== null).sort((a,b) => a.name.localeCompare(b.name)),
      unavailable:repositoryFolderIssue(root, current, usedRepositories(root)),
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") throw new DeliveryError("That folder does not exist.", 404);
    if (code === "EACCES" || code === "EPERM") throw new DeliveryError("Apetown cannot read this folder.", 403);
    throw error;
  }
}

/** https://github.com/owner/name, github.com/owner/name(.git), git@github.com:owner/name.git or owner/name. */
export function githubUrl(input: string) {
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com[/:]|git@github\.com:)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(input.trim());
  if (!m || m[2] === "." || m[2] === "..") throw new DeliveryError("Enter a GitHub repository as owner/name or its github.com address.");
  return "https://github.com/" + m[1] + "/" + m[2];
}

/** Every repository a project already uses, indexed by canonical path. */
export function usedRepositories(root: string): Map<string, string> {
  const used = new Map<string, string>();
  for (const ray of projectNames(root)) {
    const workspace = path.join(root, ray);
    const workspaceName = workspaceDisplayName(workspace) ?? ray;
    const record = (dir: string, id: string) => {
      let title: string | undefined;
      try { title = getBoardProject(root, ray, id).title; } catch {}
      const project = title ? "“" + title + "”" : "a project";
      used.set(key(dir), "This repository is already linked to " + project + " in the “" + workspaceName + "” workspace.");
    };
    let ids: string[] = [];
    try { ids = readdirSync(deliveryStore(workspace)).filter(id => existsSync(path.join(deliveryStore(workspace), id, "project.json"))); } catch {}
    try {
      const mapped = JSON.parse(readFileSync(path.join(workspace, ".board", "project-repos.json"), "utf8")) as Record<string, string>;
      for (const [id, dir] of Object.entries(mapped)) if (typeof dir === "string") record(dir, id);
    } catch {}
    for (const id of ids) {
      const repo = projectCodeRepository(root, ray, id);
      if (repo) record(repo, id);
    }
  }
  return used;
}

function git(args: string[], cwd: string) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 15_000, windowsHide: true });
  if (r.status !== 0) throw new DeliveryError((r.stderr || r.stdout || "git failed").trim().split(/\r?\n/).at(-1) || "git failed", 409);
  return r.stdout.trim();
}
function initRepository(dir: string) {
  git(["init", "--quiet", "--initial-branch=main"], dir);
  git(["config", "core.autocrlf", "false"], dir);
  git(["-c", "user.name=Apetown", "-c", "user.email=apetown@localhost", "commit", "--quiet", "--allow-empty", "-m", "Initialize project"], dir);
}
function slug(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "project";
}
/** Owner 21 Dec: a new project's folder starts with its workspace's name (eps-cnc-build-in-nusa-dua), once. */
export function workspaceFolderName(ray: string, name: string) {
  const ws = slug(ray);
  return name === ws || name.startsWith(ws + "-") ? name : (ws + "-" + name).slice(0, 64).replace(/-+$/, "");
}
function freeFolder(parent: string, name: string) {
  for (let i = 1; i < 100; i++) {
    const dir = path.join(parent, i === 1 ? name : name + "-" + i);
    if (!existsSync(dir)) return dir;
  }
  throw new DeliveryError("Could not find a free folder name for the repository.", 409);
}

function repositoryFolderIssue(root: string, dir: string, used: Map<string, string>) {
  const location = key(dir), workspaceRoot = key(root);
  const relative = path.relative(location, workspaceRoot);
  if (!relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep))) {
    return "Choose a folder that does not contain the workspaces folder.";
  }
  return used.get(location);
}
function clone(url: string, dir: string, timeoutMs = 180_000) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn("git", ["clone", "--quiet", url, dir], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", d => { err = (err + d).slice(-2000); });
    const timer = setTimeout(() => { child.kill(); reject(new DeliveryError("Cloning took longer than " + timeoutMs / 1000 + " s.", 504)); }, timeoutMs);
    child.on("error", e => { clearTimeout(timer); reject(new DeliveryError("Could not start git: " + e.message, 500)); });
    child.on("exit", code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new DeliveryError(/not found|does not exist|Repository not found/i.test(err) ? "That GitHub repository was not found, or it is private." : (err.trim().split(/\r?\n/).at(-1) || "git clone failed"), 409));
    });
  });
}

/** Makes the chosen repository ready and returns its folder; undefined means the default (inside the project folder). */
export async function provisionRepository(root: string, ray: string, id: string, title: string, choice: RepositoryChoice,
  { folder = configuredRepoRoot() ?? null, cloneRepo = clone }: { folder?: string | null; cloneRepo?: typeof clone } = {}): Promise<string | undefined> {
  const used = usedRepositories(root);
  if (choice.kind === "new") {
    if (!folder) return undefined;
    mkdirSync(folder, { recursive: true });
    const dir = freeFolder(folder, workspaceFolderName(ray, slug(title)));
    mkdirSync(dir);
    initRepository(dir);
    return dir;
  }
  if (choice.kind === "folder") {
    if (!path.isAbsolute(choice.path)) throw new DeliveryError("Choose a folder using its full path on the board host.");
    const dir = path.resolve(choice.path);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new DeliveryError("That folder does not exist.", 404);
    const issue = repositoryFolderIssue(root, dir, used);
    if (issue) throw new DeliveryError(issue, used.has(key(dir)) ? 409 : 400);
    if (!existsSync(path.join(dir, ".git"))) initRepository(dir);
    return dir;
  }
  const name = choice.url.split("/").at(-1)!;
  for (const [dir, reason] of used) {
    if (existsSync(dir) && remoteOf(dir) === choice.url) throw new DeliveryError(reason, 409);
  }
  const dir = folder ? freeFolder(folder, workspaceFolderName(ray, name)) : path.join(deliveryProjectFolder(root, ray, id), "repo");
  if (existsSync(dir)) throw new DeliveryError("This project already has a repository.", 409);
  mkdirSync(path.dirname(dir), { recursive: true });
  await cloneRepo(choice.url, dir);
  return dir;
}

function remoteOf(dir: string) {
  const r = spawnSync("git", ["remote", "get-url", "origin"], { cwd: dir, encoding: "utf8", timeout: 4000, windowsHide: true });
  if (r.status !== 0) return "";
  try { return githubUrl(r.stdout.trim()); } catch { return r.stdout.trim(); }
}
