import { linkOldResults, unlinkOldResults } from "./result-links.ts";
import {
  resultRelative,
  resultNames,
  realFolder,
  resolveBoardAddress,
} from "./result-paths.ts";
import { moveWorkspaceSubscriptions } from "./harness/subscriptions.ts";
import { writeWorkspaceSettings } from "./workspace-settings.ts";
/** Owner 21 Dec: the workspace agent renames its workspace, deletes a project once the owner confirmed its name, and
 * moves a project with its code, cards, decisions, documents and Result to another workspace of this board. */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { installDir } from "./config.ts";
import {
  boardProjects,
  deliveryProjectFolder,
  getDeliveryProject,
} from "./delivery-projects.ts";
import { deleteWorkspace } from "./workspace-delete.ts";
import { linkedChat, runningTurns } from "./harness/project-chats.ts";
import { clearFolderMemo, projectNames } from "./projects.ts";

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const list = (dir: string) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}
function writeJson(file: string, value: unknown, mode = 0o644) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", { mode });
  renameSync(temp, file);
}
const git = (cwd: string, args: string[]) =>
  spawnSync("git", args, { cwd, stdio: "pipe", timeout: 30_000 });
const chatsOf = (workspace: string) =>
  path.join(workspace, ".board", "harness", "chats");
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
const aliasFile = (root: string) => path.join(root, ".renamed-workspaces.json");
const movesFile = (root: string) => path.join(root, ".moved-projects.json");
const pendingFile = (root: string, ray: string) =>
  path.join(root, ray, ".board", "pending-rename.json");

/** A folder path inside a record, only where the whole folder name matches (velenia, never velenia-2). */
function swapPath(text: string, from: string, to: string) {
  return text.replace(
    new RegExp(
      from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=[/\"'\\s\\\\]|$)",
      "g",
    ),
    () => to,
  );
}
/** The board's JSON records (task checks, project and chat records) name folders by absolute path. */
function rewritePaths(dir: string, from: string, to: string, literal = false) {
  for (const name of list(dir)) {
    const file = path.join(dir, name);
    let info;
    try {
      info = statSync(file);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      if (!["repo", "checkout", "turns", "node_modules", ".git"].includes(name))
        rewritePaths(file, from, to, literal);
      continue;
    }
    if (!name.endsWith(".json") || info.size > 4_000_000) continue;
    const text = readFileSync(file, "utf8"),
      next = literal ? text.split(from).join(to) : swapPath(text, from, to);
    if (next !== text) writeFileSync(file, next);
  }
}
/** Agent checkouts are git worktrees: after they (or their repository) moved, each end points at the other again. */
function repairCheckouts(
  chats: string,
  from: string,
  to: string,
  only?: string[],
) {
  for (const id of list(chats)) {
    if (only && !only.includes(id)) continue;
    const checkout = path.join(chats, id, "checkout"),
      link = path.join(checkout, ".git");
    let gitdir = "";
    try {
      if (statSync(link).isFile())
        gitdir =
          /^gitdir:\s*(.+)$/m.exec(readFileSync(link, "utf8"))?.[1]?.trim() ??
          "";
    } catch {
      continue;
    }
    if (!gitdir) continue;
    const main = swapPath(gitdir, from, to).split(
      /[/\\]\.git[/\\]worktrees[/\\]/,
    )[0]!;
    if (existsSync(main)) git(main, ["worktree", "repair", checkout]);
  }
}

/** The new name of a renamed workspace, so its old address forwards there. */
export function workspaceAlias(root: string, name: string): string | null {
  const to = readJson<Record<string, string>>(aliasFile(root))?.[name];
  return typeof to === "string" &&
    NAME.test(to) &&
    existsSync(path.join(root, to))
    ? to
    : null;
}
/** A workspace as it is called now, from any name it had. */
const nowCalled = (root: string, name: string) =>
  existsSync(path.join(root, name))
    ? name
    : (workspaceAlias(root, name) ?? name);
/** Owner 21 Dec: a renamed workspace's old address forwards to its new name; so do its data and its documents. */
export function renamedWorkspaceLocation(
  root: string,
  pathname: string,
  search: string,
): string | null {
  const [, area, name, rest = ""] =
    /^\/(board\/[pw]|api\/rays)\/([a-z0-9][a-z0-9-]{0,63})(\/.*)?$/.exec(
      pathname,
    ) ?? [];
  if (!name) return null;
  const to = nowCalled(root, name);
  if (to === name) return null;
  const documents = new RegExp("(rays(?:%3A|:))" + name + "(?=%2F|/)", "gi");
  return (
    "/" +
    area +
    "/" +
    to +
    rest +
    search.replace(documents, (_all, before: string) => before + to)
  );
}
function checkName(root: string, ray: string, value: unknown) {
  const to = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!NAME.test(to))
    throw Error(
      "Use lowercase letters, digits and hyphens for the workspace name, such as voice-agents.",
    );
  if (to === ray) throw Error("The workspace is already called " + ray + ".");
  if (projectNames(root).includes(to) || existsSync(path.join(root, to)))
    throw Error("A workspace named " + to + " already exists.");
  return to;
}

/** The workspace agent's own turn runs inside the workspace folder, so the rename waits until that turn has ended. */
export function requestWorkspaceRename(
  root: string,
  ray: string,
  value: unknown,
  chatId: string,
) {
  const to = checkName(root, ray, value);
  if (runningTurns(root, ray).some((turn) => turn.chat !== chatId))
    throw Error(
      "Another agent in this workspace is replying; rename once it has finished.",
    );
  writeJson(pendingFile(root, ray), { to, at: new Date().toISOString() });
  return (
    "The workspace " +
    ray +
    " becomes " +
    to +
    " as soon as this reply ends, at /board/w/" +
    to +
    ". The old address forwards there; its chats, Results, teammate logins and subscription choice keep working."
  );
}
export function finishPendingRename(root: string, ray: string): string {
  const pending = readJson<{ to?: string }>(pendingFile(root, ray));
  if (!pending?.to || runningTurns(root, ray).length) return ray;
  try {
    renameWorkspace(root, ray, pending.to);
  } catch (error) {
    rmSync(pendingFile(root, ray), { force: true });
    throw error;
  }
  rmSync(pendingFile(root, pending.to), { force: true });
  return pending.to;
}

export function renameWorkspace(root: string, ray: string, value: unknown) {
  const to = checkName(root, ray, value),
    from = path.join(root, ray),
    dest = path.join(root, to);
  if (!existsSync(from)) throw Error("No workspace " + ray + ".");
  if (runningTurns(root, ray).length)
    throw Error("An agent in this workspace is still replying.");
  renameSync(from, dest);
  // The shown name follows the rename: neither an older display name nor the README title may hide it (owner 22 Dec).
  writeWorkspaceSettings(dest, { displayName: to });
  repairCheckouts(chatsOf(dest), from, dest);
  rewritePaths(path.join(dest, ".board"), from, dest);
  // Checks and records that name the workspace's board addresses follow it.
  const records = path.join(dest, ".board");
  rewritePaths(records, "/api/rays/" + ray, "/api/rays/" + to);
  for (const page of ["/board/p/", "/board/w/"]) {
    rewritePaths(records, page + ray, page + to);
    rewritePaths(records, page + ray + "?", page + to + "?", true);
  }
  const registry = path.join(root, "rays.txt");
  if (existsSync(registry))
    writeFileSync(
      registry,
      readFileSync(registry, "utf8")
        .split(/(?<=\n)/)
        .map((line) => (line.trim() === ray ? line.replace(ray, to) : line))
        .join(""),
    );
  const aliases = readJson<Record<string, string>>(aliasFile(root)) ?? {};
  for (const key of Object.keys(aliases))
    if (aliases[key] === ray) aliases[key] = to;
  aliases[ray] = to;
  delete aliases[to];
  writeJson(aliasFile(root), aliases);
  renameInInstall(ray, to);
  clearFolderMemo();
  return { from: ray, to };
}
/** Teammate logins and the workspace's own subscription choice are kept by workspace name outside the workspace. */
function renameInInstall(from: string, to: string) {
  const accountsFile = path.join(installDir(), "team-accounts.json");
  const accounts =
    readJson<{ workspace?: string; also?: string[] }[]>(accountsFile);
  if (
    Array.isArray(accounts) &&
    accounts.some((a) => a.workspace === from || a.also?.includes(from))
  ) {
    for (const a of accounts) {
      if (a.workspace === from) a.workspace = to;
      if (a.also) a.also = a.also.map((w) => (w === from ? to : w));
    }
    const temp = accountsFile + "." + process.pid + ".tmp";
    writeFileSync(temp, JSON.stringify(accounts) + "\n", { mode: 0o600 });
    renameSync(temp, accountsFile);
  }
  moveWorkspaceSubscriptions(from, to);
}

function projectChats(root: string, ray: string, id: string) {
  const dir = chatsOf(path.join(root, ray));
  const chats = list(dir).filter(
    (chat) =>
      readJson<{ projectId?: string }>(path.join(dir, chat, "chat.json"))
        ?.projectId === id,
  );
  if (runningTurns(root, ray).some((turn) => chats.includes(turn.chat)))
    throw Error("The project's agent is replying; wait until it has finished.");
  return chats;
}

export function deleteProject(
  root: string,
  ray: string,
  id: string,
  confirm: unknown,
) {
  const project = getDeliveryProject(root, ray, id);
  if (
    String(confirm ?? "")
      .trim()
      .toLowerCase() !== project.title.trim().toLowerCase()
  )
    throw Error(
      "Give the project's exact name, " +
        project.title +
        ", once the owner has confirmed deleting it.",
    );
  const chats = projectChats(root, ray, id),
    workspace = path.join(root, ray);
  const rel = resultRelative(root, ray, id);
  realFolder(workspace, rel);
  const bin = path.join(
    root,
    ".deleted-projects",
    ray + "-" + id + "-" + stamp(),
  );
  mkdirSync(bin, { recursive: true });
  renameSync(deliveryProjectFolder(root, ray, id), path.join(bin, "project"));
  for (const chat of chats)
    renameSync(
      path.join(chatsOf(workspace), chat),
      path.join(bin, "chat-" + chat),
    );
  const result = path.join(workspace, rel);
  unlinkOldResults(workspace, id, undefined);
  if (existsSync(result)) renameSync(result, path.join(bin, "result"));
  setAsideDecisions(workspace, id, bin);
  for (const main of [workspace, project.repository])
    if (main && existsSync(main)) git(main, ["worktree", "prune"]);
  clearFolderMemo();
  return (
    "Deleted project " +
    project.title +
    ". Its folder, cards, chat, decisions and Result are kept in " +
    bin +
    (project.repository
      ? "; its repository " + project.repository + " was left as it is."
      : ".")
  );
}

const queuedIn = (root: string, ray: string, chat: string) =>
  list(path.join(chatsOf(path.join(root, ray)), chat, "queued")).filter((f) =>
    f.endsWith(".json"),
  ).length;
/** A project's decisions with their saved answers; an answer file names no project, so it follows its decision. */
function projectDecisions(workspace: string, id: string) {
  return ["", "pending", "answered"].flatMap((area) => {
    const dir = path.join(workspace, "decisions", area);
    return list(dir)
      .filter(
        (name) =>
          name.endsWith(".json") &&
          !name.endsWith(".answer.json") &&
          readJson<{ project?: string }>(path.join(dir, name))?.project === id,
      )
      .map((name) => ({
        area,
        files: [name, name.replace(/\.json$/, ".answer.json")].filter((file) =>
          existsSync(path.join(dir, file)),
        ),
      }));
  });
}
/** A deleted project's decisions go with it into the same folders, so moving them back restores them. */
function setAsideDecisions(workspace: string, id: string, bin: string) {
  const decided = projectDecisions(workspace, id);
  for (const { area, files } of decided) {
    const to = path.join(bin, "decisions", area);
    mkdirSync(to, { recursive: true });
    for (const file of files)
      renameSync(
        path.join(workspace, "decisions", area, file),
        path.join(to, file),
      );
  }
  return decided.length;
}
/** Owner 26 Dec: projects deleted before that left their decisions behind, still counted as waiting. */
export function setAsideDeletedDecisions(root: string) {
  const deleted = path.join(root, ".deleted-projects");
  let moved = 0;
  for (const name of list(deleted)) {
    const id = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/.exec(name)?.[0];
    if (!id) continue;
    const workspaces = projectNames(root);
    // Moved back by hand: its decisions belong to a living project again.
    if (
      workspaces.some((ray) => existsSync(deliveryProjectFolder(root, ray, id)))
    )
      continue;
    for (const ray of workspaces)
      moved += setAsideDecisions(
        path.join(root, ray),
        id,
        path.join(deleted, name),
      );
  }
  return moved;
}
/** Owner 26 Dec: moves before 25 December left answers behind, so an answered question waited again in its new workspace.
 * The answer goes to its question; when it was given again there, the left one is kept in decisions/moved. */
export function carryLeftAnswers(root: string) {
  const workspaces = projectNames(root);
  let carried = 0;
  for (const ray of workspaces)
    for (const area of ["", "pending", "answered"]) {
      const dir = path.join(root, ray, "decisions", area);
      for (const name of list(dir)) {
        if (!name.endsWith(".answer.json")) continue;
        const question = name.slice(0, -12) + ".json";
        if (existsSync(path.join(dir, question))) continue;
        const home = workspaces
          .filter((other) => other !== ray)
          .map((other) => path.join(root, other, "decisions", area))
          .find((other) => existsSync(path.join(other, question)));
        if (!home) continue;
        const target = existsSync(path.join(home, name))
          ? path.join(root, ray, "decisions", "moved")
          : home;
        mkdirSync(target, { recursive: true });
        renameSync(path.join(dir, name), path.join(target, name));
        carried++;
      }
    }
  return carried;
}
/** Everything that would stop a move, read before anything is touched. */
function checkMove(
  root: string,
  ray: string,
  id: string,
  target: unknown,
  carry = false,
) {
  const to = String(target ?? "").trim();
  if (to === ray) throw Error("The project is already in " + ray + ".");
  if (!projectNames(root).includes(to))
    throw Error(
      "No workspace " +
        JSON.stringify(to) +
        " on this board (" +
        projectNames(root).join(", ") +
        "). A project moves only between workspaces of this board.",
    );
  const project = getDeliveryProject(root, ray, id);
  const fromWs = path.join(root, ray),
    toWs = path.join(root, to),
    folder = deliveryProjectFolder(root, ray, id),
    dest = deliveryProjectFolder(root, to, id);
  if (!project.repository && !existsSync(path.join(folder, "repo", ".git")))
    throw Error(
      project.title +
        " keeps its code in the workspace's own repository, so it cannot move on its own.",
    );
  if (existsSync(dest)) throw Error(to + " already has this project.");
  const chats = projectChats(root, ray, id),
    chatsTo = chatsOf(toWs),
    decided = projectDecisions(fromWs, id);
  const waiting = chats.reduce((n, chat) => n + queuedIn(root, ray, chat), 0);
  if (waiting && !carry)
    throw Error(
      "The project's agent has " +
        waiting +
        " waiting message(s); move it once they are answered.",
    );
  const rel = resultRelative(root, ray, id);
  realFolder(fromWs, rel);
  realFolder(toWs, rel);
  const names = resultNames(root, ray, id);
  if (
    names &&
    [names.slug, ...(names.aliases ?? [])].some((key) =>
      resolveBoardAddress(root, to, key),
    )
  )
    throw Error("A Result name is already used in " + to + ". Nothing moved.");
  const taken = [
    ...chats.map((chat) => path.join(chatsTo, chat)),
    ...decided.flatMap((d) =>
      d.files.map((file) => path.join(toWs, "decisions", d.area, file)),
    ),
    ...(existsSync(path.join(fromWs, rel)) ? [path.join(toWs, rel)] : []),
  ].filter((file) => existsSync(file));
  if (taken.length)
    throw Error(
      to +
        " already has " +
        taken.map((file) => path.relative(toWs, file)).join(", ") +
        " of " +
        project.title +
        "; nothing was moved.",
    );
  return {
    to,
    project,
    fromWs,
    toWs,
    folder,
    dest,
    chats,
    chatsTo,
    decided,
    rel,
  };
}

export function moveProject(
  root: string,
  ray: string,
  id: string,
  target: unknown,
  /** Waiting messages go along only while the caller holds new replies, so none of them starts halfway. */
  carry = false,
) {
  const {
    to,
    project,
    fromWs,
    toWs,
    folder,
    dest,
    chats,
    chatsTo,
    decided,
    rel,
  } = checkMove(root, ray, id, target, carry);
  mkdirSync(path.dirname(dest), { recursive: true });
  moveServiceStates(folder, fromWs, toWs);
  renameSync(folder, dest);
  mkdirSync(chatsTo, { recursive: true });
  if (!existsSync(path.join(chatsTo, ".gitignore")))
    writeFileSync(path.join(chatsTo, ".gitignore"), "*\n");
  for (const chat of chats)
    renameSync(path.join(chatsOf(fromWs), chat), path.join(chatsTo, chat));
  repairCheckouts(
    chatsTo,
    path.join(fromWs, ".board"),
    path.join(toWs, ".board"),
    chats,
  );
  rewritePaths(dest, fromWs, toWs);
  for (const chat of chats)
    rewritePaths(path.join(chatsTo, chat), fromWs, toWs);
  // Card checks and records that name the project's board addresses follow it.
  for (const [a, b] of [
    [
      "/api/rays/" + ray + "/projects/" + id,
      "/api/rays/" + to + "/projects/" + id,
    ],
    ["/board/p/" + ray + "?project=" + id, "/board/p/" + to + "?project=" + id],
  ] as const)
    rewritePaths(dest, a, b, true);
  const resultFrom = path.join(fromWs, rel),
    resultTo = path.join(toWs, rel);
  if (existsSync(resultFrom) && !existsSync(resultTo)) {
    const names = resultNames(root, to, id);
    unlinkOldResults(fromWs, id, names);
    mkdirSync(path.dirname(resultTo), { recursive: true });
    renameSync(resultFrom, resultTo);
    for (const ws of [fromWs, toWs]) {
      git(ws, ["add", "-A", "--", rel]);
      git(ws, [
        "commit",
        "-q",
        "-m",
        "Moved the Result of " + project.title + " from " + ray + " to " + to,
        "--",
        rel,
      ]);
    }
    linkOldResults(toWs, id, names);
  }
  for (const { area, files } of decided) {
    mkdirSync(path.join(toWs, "decisions", area), { recursive: true });
    for (const file of files)
      renameSync(
        path.join(fromWs, "decisions", area, file),
        path.join(toWs, "decisions", area, file),
      );
  }
  for (const name of [
    "project-skills.json",
    "project-main-branches.json",
    "project-previews.json",
    "project-repos.json",
  ]) {
    const source = path.join(fromWs, ".board", name),
      map = readJson<Record<string, unknown>>(source);
    if (!map || !(id in map)) continue;
    const targetFile = path.join(toWs, ".board", name),
      into = readJson<Record<string, unknown>>(targetFile) ?? {};
    into[id] = map[id];
    delete map[id];
    writeJson(targetFile, into);
    writeJson(source, map);
  }
  const moves = readJson<Record<string, Move>>(movesFile(root)) ?? {};
  const last = moves[id];
  moves[id] = {
    // Every workspace it was in before, so links between its chats and theirs still open.
    ...(last ? { earlier: [...(last.earlier ?? []), last.from] } : {}),
    from: ray,
    to,
    title: project.title,
    at: new Date().toISOString(),
  };
  writeJson(movesFile(root), moves);
  clearFolderMemo();
  return (
    "Moved " +
    project.title +
    " to " +
    to +
    " with its repository, cards, chat, " +
    decided.length +
    " decisions and Result; it opens at /board/w/" +
    to +
    "."
  );
}

/** Every project of one workspace into another: all are checked first, so a blocked one leaves everything where it was. */
export function moveWorkspaceProjects(root: string, from: string, to: string) {
  if (!projectNames(root).includes(from))
    throw Error(
      "No workspace " +
        JSON.stringify(from) +
        " on this board (" +
        projectNames(root).join(", ") +
        ").",
    );
  const projects = boardProjects(root, from),
    moved: string[] = [];
  if (!projects.length) throw Error(from + " has no projects to move.");
  const blocked = projects.flatMap((p) => {
    try {
      checkMove(root, from, p.id, to);
      return [];
    } catch (error) {
      return [p.title + ": " + (error as Error).message];
    }
  });
  if (blocked.length) throw Error("Nothing was moved. " + blocked.join(" "));
  for (const p of projects) {
    try {
      moved.push(moveProject(root, from, p.id, to));
    } catch (error) {
      throw Error(
        [
          ...moved,
          p.title + " was not moved: " + (error as Error).message,
        ].join("\n"),
      );
    }
  }
  return moved.join("\n");
}

/** Sets an empty, idle workspace aside as Settings, Delete workspace does; its folder moved back restores it. */
export function archiveWorkspace(root: string, ray: string, confirm: unknown) {
  if (!projectNames(root).includes(ray))
    throw Error("No workspace " + JSON.stringify(ray) + " on this board.");
  if (String(confirm ?? "").trim() !== ray)
    throw Error(
      "Give the workspace's exact name, " +
        ray +
        ", as the owner asked for it to be removed.",
    );
  const folders = list(path.join(root, ray, ".board", "projects")).filter(
    (name) => /^[0-9a-f-]{36}$/.test(name),
  );
  const left = [
    ...new Set([
      ...boardProjects(root, ray).map((p) => p.title),
      ...folders.filter(
        (id) => !boardProjects(root, ray).some((p) => p.id === id),
      ),
    ]),
  ];
  if (left.length)
    throw Error(
      ray + " still has projects: " + left.join(", ") + ". Move them first.",
    );
  if (runningTurns(root, ray).length)
    throw Error("An agent in " + ray + " is still replying.");
  const waiting = list(chatsOf(path.join(root, ray))).reduce(
    (n, chat) => n + queuedIn(root, ray, chat),
    0,
  );
  if (waiting) throw Error(ray + " has " + waiting + " waiting message(s).");
  const { movedTo } = deleteWorkspace(root, ray);
  clearFolderMemo();
  return (
    "Archived the empty workspace " +
    ray +
    ". Its folder, with the workspace chat and history, is kept in " +
    movedTo +
    "; moving it back restores it."
  );
}

type Move = {
  earlier?: string[];
  from: string;
  to: string;
  title?: string;
  at?: string;
};
/** A moved project's running previews keep running: their state and logs follow it, so neither workspace stops or restarts them. */
function moveServiceStates(folder: string, fromWs: string, toWs: string) {
  const from = path.join(fromWs, ".board", "scratch", "services"),
    into = path.join(toWs, ".board", "scratch", "services");
  for (const preview of list(path.join(folder, "previews"))) {
    const name = readJson<{ name?: string }>(
      path.join(folder, "previews", preview, "preview.json"),
    )?.name;
    if (!name) continue;
    for (const file of list(from).filter((f) => f.startsWith(name + "."))) {
      mkdirSync(into, { recursive: true });
      // A log keeps its inode, so the running process goes on writing to it; the state names the new folders.
      if (!file.endsWith(".json")) {
        renameSync(path.join(from, file), path.join(into, file));
        continue;
      }
      writeFileSync(
        path.join(into, file),
        swapPath(readFileSync(path.join(from, file), "utf8"), fromWs, toWs),
      );
      rmSync(path.join(from, file));
    }
  }
}

/** Owner 22 Dec: a moved project's old links (its page, turns, documents, Result) forward to its new workspace. */
export function movedProjectLocation(
  root: string,
  pathname: string,
  search: string,
): string | null {
  if (!existsSync(movesFile(root))) return null;
  const moves = readJson<Record<string, Move>>(movesFile(root)) ?? {};
  const api =
    /^\/api\/rays\/([a-z0-9-]+)\/projects\/([0-9a-f-]{36})(\/.*)?$/.exec(
      pathname,
    );
  const page = /^\/board\/([pw])\/([a-z0-9-]+)\/?$/.exec(pathname);
  const params = new URLSearchParams(search);
  // A link to one message names only the workspace and the turn: it is looked up where its chat moved to.
  const [, feed, kind] =
      /^\/api\/rays\/([a-z0-9-]+)\/(feed|reply)$/.exec(pathname) ?? [],
    turn = params.get("turn");
  if (feed && turn) {
    const old = nowCalled(root, feed);
    if (linkedChat(root, old, turn)) return null;
    // The sender's chat may be the one that moved, or a chat moved twice: every workspace a move names is asked.
    const named = Object.values(moves).flatMap((move) => [
      move.to,
      move.from,
      ...(move.earlier ?? []),
    ]);
    for (const to of new Set(named.map((name) => nowCalled(root, name))))
      if (to !== old && linkedChat(root, to, turn))
        return "/api/rays/" + to + "/" + kind + search;
    return null;
  }
  const id =
    api?.[2] ??
    (page
      ? (params.get("project") ??
        /^repo:([0-9a-f-]{36})\//.exec(params.get("doc") ?? "")?.[1])
      : undefined);
  const named = api?.[1] ?? page?.[2],
    move = id ? moves[id] : undefined;
  if (!id || !named || !move) return null;
  // Either workspace may have been renamed since the move.
  const ws = nowCalled(root, named),
    to = nowCalled(root, move.to);
  // A workspace it left before its last move forwards too.
  if (to === ws) return null;
  if (
    existsSync(deliveryProjectFolder(root, ws, id)) ||
    !existsSync(deliveryProjectFolder(root, to, id))
  )
    return null;
  return api
    ? "/api/rays/" + to + "/projects/" + id + (api[3] ?? "") + search
    : "/board/" + page![1] + "/" + to + search;
}
/** A project named (by ID or title) in the workspace it moved away from: where it is now. */
export function movedProject(
  root: string,
  from: string,
  named: string,
): { id: string; to: string } | null {
  const moves = readJson<Record<string, Move>>(movesFile(root)) ?? {};
  const hit = Object.entries(moves).find(
    ([id, m]) =>
      nowCalled(root, m.from) === nowCalled(root, from) &&
      (id === named || m.title?.toLowerCase() === named.toLowerCase()),
  );
  return hit ? { id: hit[0], to: nowCalled(root, hit[1].to) } : null;
}
