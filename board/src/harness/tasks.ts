/** Shared disk protocol. Workers own attempts/claims; the harness owns planning and application. */
import { awakeTimeout } from "./awake.ts";
import * as fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import { projectDirs } from "../repos-tab.ts";
import { readRoles } from "./roles.ts";
export type Status =
  | "planned"
  | "running"
  | "validating"
  | "fixing"
  | "done"
  | "applied"
  | "failed";
export type Attachment = string | { repo: string; ref: string };
/** Tokens one executor attempt used (summed over its steps), its model and steps; ctxMax is the largest request. */
export type AttemptUsage = {
  model: string;
  steps: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  ctxMax: number;
};
export type Task = {
  id: string;
  title: string;
  role: string;
  card: string;
  acceptance?: string;
  checks?: string;
  status: Status;
  createdAt: string;
  worker?: string;
  conversation?: string;
  attempts: {
    at: string;
    sent: string;
    replyAt?: string;
    validation?: { exit: number; ms: number };
    usage?: AttemptUsage;
  }[];
  doneAt?: string;
  appliedAt?: string;
  maxAttempts: 3;
  order?: number;
  inPlace?: boolean;
  precheck?: Precheck;
  recheck?: Precheck;
};
export type Precheck = { at: string; exit: number; ms: number; output: string };
export type Plan = {
  title: string;
  role: string;
  card: string;
  acceptance?: string;
  checks?: string;
  message: string;
  files: Attachment[];
  validate: string;
  order?: number;
  precheck?: Precheck;
};
const transitions: Record<Status, Status[]> = {
  planned: ["running"],
  running: ["validating"],
  validating: ["fixing", "done", "failed"],
  fixing: ["validating"],
  done: ["applied"],
  applied: [],
  failed: [],
};
const read = (f: string) => fs.readFileSync(f, "utf8");
const optional = (f: string) => {
  try {
    return read(f);
  } catch {
    return "";
  }
};
export function atomicWrite(f: string, text: string) {
  const tmp = f + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, text, { flag: "wx" });
    fs.renameSync(tmp, f);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
function json(f: string, value: unknown) {
  atomicWrite(f, JSON.stringify(value, null, 2) + "\n");
}
function rootFor(root: string, ray: string) {
  if (!/^[\w-]+$/.test(ray)) throw Error("bad project name");
  return path.join(root, ray);
}
export function taskDir(root: string, ray: string, id: string) {
  if (!/^\d{8}-\d{4}-[a-z0-9][a-z0-9-]*$/.test(id)) throw Error("bad task id");
  return path.join(rootFor(root, ray), ".board", "tasks", id);
}
export function readTask(root: string, ray: string, id: string): Task {
  const t = JSON.parse(read(path.join(taskDir(root, ray, id), "task.json")));
  if (t.id !== id || !Object.hasOwn(transitions, t.status))
    throw Error("invalid task");
  return t;
}
export function listTasks(root: string, ray: string): Task[] {
  const dir = path.join(rootFor(root, ray), ".board", "tasks");
  try {
    return fs
      .readdirSync(dir)
      .sort()
      .reverse()
      .flatMap((id) => {
        try {
          return [readTask(root, ray, id)];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}
export function updateTask(
  root: string,
  ray: string,
  id: string,
  patch: Partial<Omit<Task, "id" | "createdAt" | "maxAttempts">>,
): Task {
  const t = readTask(root, ray, id);
  if (
    patch.status &&
    patch.status !== t.status &&
    !transitions[t.status].includes(patch.status)
  )
    throw Error(`invalid transition ${t.status} -> ${patch.status}`);
  const next = { ...t, ...patch };
  if (next.status === "failed" && next.attempts.length < next.maxAttempts)
    throw Error("attempts remain");
  if (next.status === "done") next.doneAt ??= new Date().toISOString();
  if (next.status === "applied") next.appliedAt ??= new Date().toISOString();
  json(path.join(taskDir(root, ray, id), "task.json"), next);
  return next;
}
function relative(p: string) {
  return (
    !!p &&
    !path.isAbsolute(p) &&
    !p.includes("\\") &&
    !p
      .split("/")
      .some(
        (x) =>
          !x ||
          x === "." ||
          x === ".." ||
          x.toLowerCase() === ".git" ||
          x.includes(":") ||
          x.includes("\0"),
      )
  );
}
function repoFor(root: string, ray: string, repo: string) {
  const dirs = projectDirs(root, ray);
  const matches = dirs.filter((d) => d === repo || path.basename(d) === repo);
  if (matches.length !== 1) throw Error("unknown or ambiguous repo: " + repo);
  return matches[0]!;
}
export function createTask(
  root: string,
  ray: string,
  plan: Plan,
  now = new Date(),
): Task {
  if (typeof plan.validate !== "string" || !plan.validate.trim())
    throw Error("validation script required");
  for (const key of ["title", "role", "card", "message"] as const)
    if (typeof plan[key] !== "string" || !plan[key].trim())
      throw Error(key + " required");
  const project = rootFor(root, ray);
  const roles = readRoles(project);
  if (!Object.hasOwn(roles, plan.role))
    throw Error(
      "unknown or unassigned role: " +
        plan.role +
        " (roles: " +
        Object.keys(roles).join(", ") +
        ")",
    );
  if (plan.order !== undefined && !Number.isFinite(Number(plan.order)))
    throw Error("order must be a number");
  if (!Array.isArray(plan.files)) throw Error("files must be an array");
  for (const attachment of plan.files) {
    if (typeof attachment === "string") {
      if (!relative(attachment))
        throw Error(
          `Invalid attachment path ${JSON.stringify(attachment)}. Use a workspace-relative path without a trailing slash, or omit attachments for an in-place worker.`,
        );
    } else if (
      attachment &&
      typeof attachment.repo === "string" &&
      typeof attachment.ref === "string" &&
      attachment.ref.trim()
    ) {
      repoFor(root, ray, attachment.repo);
    } else {
      throw Error("invalid attachment");
    }
  }
  const stamp = now
    .toISOString()
    .slice(0, 16)
    .replace(/-/g, "")
    .replace("T", "-")
    .replace(":", "");
  const slug =
    plan.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 70) || "task";
  const base = path.join(project, ".board", "tasks");
  fs.mkdirSync(base, { recursive: true });
  let id = stamp + "-" + slug;
  while (fs.existsSync(taskDir(root, ray, id)))
    id = stamp + "-" + slug + "-" + randomUUID().slice(0, 8);
  const dir = taskDir(root, ray, id),
    temp = fs.mkdtempSync(path.join(base, ".planning-"));
  const t: Task = {
    id,
    title: plan.title,
    role: plan.role,
    card: plan.card,
    ...(plan.acceptance ? { acceptance: plan.acceptance } : {}),
    ...(plan.checks ? { checks: plan.checks } : {}),
    status: "planned",
    createdAt: now.toISOString(),
    attempts: [],
    maxAttempts: 3,
    ...(plan.order !== undefined ? { order: Number(plan.order) } : {}),
    ...(plan.precheck
      ? {
          precheck: {
            ...plan.precheck,
            output: String(plan.precheck.output).slice(-4000),
          },
        }
      : {}),
  };
  try {
    atomicWrite(path.join(temp, "input.md"), plan.message);
    json(path.join(temp, "files.json"), plan.files);
    atomicWrite(path.join(temp, "validate.ts"), plan.validate);
    json(path.join(temp, "task.json"), t);
    if (plan.precheck)
      fs.writeFileSync(
        path.join(temp, "progress.jsonl"),
        JSON.stringify({
          at: plan.precheck.at,
          kind: "validation",
          text: `check before the work: exit ${plan.precheck.exit} in ${plan.precheck.ms} ms (it must fail)\n${String(plan.precheck.output).slice(-2000)}`,
        }) + "\n",
      );
    fs.renameSync(temp, dir);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  return t;
}
export function outputFiles(dir: string): string[] {
  const out: string[] = [];
  function walk(d: string, prefix: string) {
    if (!fs.existsSync(d)) return;
    if (fs.lstatSync(d).isSymbolicLink()) throw Error("symlink output refused");
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = prefix + e.name;
      if (!relative(rel)) throw Error("unsafe output path");
      if (e.isDirectory()) walk(path.join(d, e.name), rel + "/");
      else if (e.isFile()) out.push(rel);
      else throw Error("non-regular output refused");
    }
  }
  walk(dir, "");
  return out.sort();
}
export function taskDetail(root: string, ray: string, id: string) {
  const task = readTask(root, ray, id),
    dir = taskDir(root, ray, id);
  return {
    task,
    input: optional(path.join(dir, "input.md")),
    files: JSON.parse(optional(path.join(dir, "files.json")) || "[]"),
    validate: optional(path.join(dir, "validate.ts")),
    attempts: task.attempts.map((a, i) => {
      const n = i + 1;
      return {
        ...a,
        n,
        reply: optional(path.join(dir, "output", String(n), "reply.md")),
        log: optional(path.join(dir, "validation", n + ".log")),
        files: outputFiles(path.join(dir, "output", String(n), "files")),
      };
    }),
    diff: optional(path.join(dir, "diff.patch")),
  };
}
export function handoffText(root: string, ray: string, id: string) {
  const d = taskDetail(root, ray, id);
  if (d.task.status !== "done") return "";
  const last = d.attempts.at(-1);
  return `Task ${id}: ${d.task.title} is done. Use apply_task to apply the passing output.\n${last?.reply ?? ""}\nOutput files:\n${last?.files.join("\n") ?? ""}`;
}
/** Kills a process and everything it started. On Windows a shell's children outlive it, so a stopped or timed-out
 * command left its programs running (owner 7 Dec: Stop must end what the turn ran): taskkill /T ends the whole tree,
 * then the process itself. Asynchronous, like every command here. Elsewhere its descendants are read from ps and killed with it. */
export function killProcessTree(pid: number): Promise<void> {
  const kill = () => {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  };
  if (process.platform !== "win32")
    return new Promise((resolve) => {
      // Its descendants are listed before it dies: afterwards they belong to init and cannot be told from other programs.
      let table = "",
        ended = false;
      const finish = () => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        const children = new Map<number, number[]>();
        for (const line of table.split("\n")) {
          const [child, parent] = line.trim().split(/\s+/).map(Number);
          if (child && parent)
            children.set(parent, [...(children.get(parent) ?? []), child]);
        }
        const found: number[] = [];
        for (const queue = [pid]; queue.length;)
          for (const child of children.get(queue.pop()!) ?? []) {
            found.push(child);
            queue.push(child);
          }
        kill();
        for (const child of found)
          try {
            process.kill(child, "SIGKILL");
          } catch {}
        resolve();
      };
      const timer = setTimeout(finish, 5000);
      try {
        const ps = spawn("ps", ["-A", "-o", "pid=,ppid="], {
          stdio: ["ignore", "pipe", "ignore"],
        });
        ps.stdout.on("data", (chunk: Buffer) => {
          table += chunk.toString("utf8");
        });
        ps.once("close", finish);
        ps.once("error", finish);
      } catch {
        finish();
      }
    });
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      kill();
      resolve();
    };
    const timer = setTimeout(done, 10_000);
    try {
      const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.once("exit", done);
      killer.once("error", done);
    } catch {
      done();
    }
  });
}
/** Arguments that let the current runtime run a .ts file: Bun runs it as is, Node 22 needs type stripping. */
export const tsRuntimeArgs = (): string[] =>
  process.versions.bun
    ? []
    : ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"];

/** 1 Dec: spawnSync here froze the board for 94 s; every command is async, with a timeout and an output cap. */
export function spawnAsync(
  cmd: string,
  args: string[],
  opts: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeout: number;
    shell?: boolean;
    max?: number;
    signal?: AbortSignal;
    /** Every chunk of stdout and stderr as it arrives, for the live view of a running command (owner 7 Dec). */
    onData?: (chunk: string) => void;
    /** Told the main process as soon as it runs, with the way to stop the command and give the reason. */
    onStart?: (pid: number, stop: (error: Error) => void) => void;
    /** 7 Dec (fastsh): a background child that inherited stdout or stderr kept the pipes open, so a command that had
     * exited waited for its whole timeout. With settleMs, output is collected for at most that long after the main
     * process exits; then the pipes are closed and `lingering` is set. The background child keeps running. */
    settleMs?: number;
  },
): Promise<{
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
  lingering?: boolean;
  pid?: number;
}> {
  return new Promise((resolve) => {
    const group = process.platform !== "win32";
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      shell: opts.shell,
      windowsHide: true,
      detached: group,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [],
      stderr: Buffer[] = [];
    const max = opts.max ?? 32 * 1024 * 1024;
    let received = 0;
    const collect = (chunks: Buffer[]) => (chunk: Buffer) => {
      if (opts.onData) {
        try {
          opts.onData(chunk.toString("utf8"));
        } catch {}
      }
      const left = max - received;
      if (left > 0) chunks.push(chunk.subarray(0, left));
      received += chunk.length;
    };
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));
    let ended = false,
      settle: ReturnType<typeof setTimeout> | undefined;
    const finish = (
      status: number | null,
      error?: Error,
      lingering?: boolean,
    ) => {
      if (ended) return;
      ended = true;
      cancel();
      clearTimeout(settle);
      opts.signal?.removeEventListener("abort", abort);
      resolve({
        status,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        error,
        pid: child.pid,
        ...(lingering ? { lingering } : {}),
      });
    };
    const stop = (error: Error) => {
      if (group && child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      } else if (child.pid) void killProcessTree(child.pid);
      else child.kill("SIGKILL");
      child.stdout.destroy();
      child.stderr.destroy();
      finish(null, error);
    };
    const abort = () => stop(new Error(cmd + " cancelled"));
    // The limit counts only time awake: a command goes on after the computer slept.
    const cancel = awakeTimeout(
      () => stop(new Error(cmd + " timed out")),
      opts.timeout,
    );
    child.once("error", (error) => finish(null, error));
    child.once("close", (status) => finish(status));
    if (child.pid) opts.onStart?.(child.pid, stop);
    if (opts.settleMs != null)
      child.once("exit", (status) => {
        settle = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
          finish(status, undefined, true);
        }, opts.settleMs);
      });
    if (opts.signal?.aborted) {
      abort();
      return;
    }
    opts.signal?.addEventListener("abort", abort, { once: true });
  });
}
async function git(dir: string, args: string[]) {
  const r = await spawnAsync("git", ["-C", dir, ...args], { timeout: 30000 });
  if (r.status !== 0) throw Error(r.stderr || r.error?.message || "git failed");
  return r.stdout;
}
function safeTarget(base: string, rel: string) {
  if (!relative(rel) || rel.split("/")[0] === ".board")
    throw Error("unsafe destination");
  let current = base;
  for (const part of rel.split("/")) {
    current = path.join(current, part);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error("symlink destination refused");
  }
  return current;
}
export async function applyTask(
  root: string,
  ray: string,
  id: string,
): Promise<Task> {
  const t = readTask(root, ray, id);
  if (t.status !== "done") throw Error("task must be done");
  const dir = taskDir(root, ray, id);
  const last = t.attempts.length;
  if (!last || t.attempts[last - 1]?.validation?.exit !== 0)
    throw Error("no passing attempt");
  const source = path.join(dir, "output", String(last), "files"),
    files = outputFiles(source);
  const attachments: Attachment[] = JSON.parse(
    read(path.join(dir, "files.json")),
  );
  const repos = attachments.filter(
    (a): a is { repo: string; ref: string } => typeof a !== "string",
  );
  if (repos.length > 1) throw Error("ambiguous output: multiple repo targets");
  let target = rootFor(root, ray);
  let worktree = false;
  if (repos.length) {
    const repo = repoFor(root, ray, repos[0]!.repo);
    target = path.join(dir, "worktree");
    if (fs.existsSync(target))
      throw Error("worktree already exists; inspect previous application");
    await git(repo, [
      "worktree",
      "add",
      "-b",
      "task/" + id,
      target,
      repos[0]!.ref,
    ]);
    worktree = true;
  }
  // Snapshot only the returned paths in an isolated temporary Git index, preserving the real index and unrelated edits.
  const scratch = fs.mkdtempSync(path.join(dir, ".apply-"));
  const saved = new Map<string, Buffer | null>();
  try {
    await git(scratch, ["init", "-q"]);
    for (const rel of files) {
      const dest = safeTarget(target, rel);
      const before = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
      saved.set(rel, before);
      if (before) {
        const f = path.join(scratch, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, before);
      }
    }
    await git(scratch, ["add", "-A"]);
    await git(scratch, [
      "-c",
      "user.name=Board",
      "-c",
      "user.email=board@local",
      "commit",
      "--allow-empty",
      "-qm",
      "before",
    ]);
    for (const rel of files) {
      const bytes = fs.readFileSync(path.join(source, rel));
      for (const base of [target, scratch]) {
        const dest = safeTarget(base, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, bytes);
      }
    }
    const pkg = JSON.parse(optional(path.join(target, "package.json")) || "{}");
    if (pkg.scripts?.test) {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("JSX_AI_")),
      );
      const r = await spawnAsync("npm", ["test"], {
        cwd: target,
        timeout: 120000,
        env,
        shell: process.platform === "win32",
      });
      if (r.status !== 0)
        throw Error(
          "project tests failed: " +
            (r.stdout || "") +
            (r.stderr || "") +
            (r.error?.message || ""),
        );
    }
    await git(scratch, ["add", "-A"]);
    const diff = await git(scratch, ["diff", "--cached", "--binary", "HEAD"]);
    atomicWrite(path.join(dir, "diff.patch"), diff);
    return updateTask(root, ray, id, { status: "applied" });
  } catch (e) {
    for (const [rel, before] of saved) {
      const dest = safeTarget(target, rel);
      if (before === null) fs.rmSync(dest, { force: true });
      else fs.writeFileSync(dest, before);
    }
    throw e;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
export function listWorkers(home = workersHome(), now = Date.now()) {
  const dir = path.join(home, ".board-workers");
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .flatMap((f) => {
        try {
          const w = JSON.parse(read(path.join(dir, f)));
          if (
            typeof w.worker !== "string" ||
            !Array.isArray(w.roles) ||
            !Number.isFinite(Date.parse(w.at))
          )
            return [];
          return [
            {
              worker: w.worker,
              roles: w.roles,
              task: w.task,
              status: w.status,
              at: w.at,
              done: w.done,
              failed: w.failed,
              ageMs: Math.max(0, now - Date.parse(w.at)),
            },
          ];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}
/** 1 Dec: in the kit nothing runs worker tasks, so a planned task waited forever and the user's app was never built.
 * Delegation is offered only while a worker heartbeats (<workspace>/.board-workers/<worker>.json, the Workers tab's source). */
export const WORKER_FRESH_MS = 10 * 60_000;
export const workersHome = () =>
  path.resolve(process.env.HOME || process.env.USERPROFILE || homedir());
export function liveRoles(home = workersHome(), now = Date.now()): string[] {
  return [
    ...new Set(
      listWorkers(home, now)
        .filter((w) => w.ageMs <= WORKER_FRESH_MS)
        .flatMap((w) =>
          w.roles.filter((r: unknown): r is string => typeof r === "string"),
        ),
    ),
  ].sort();
}
/** Planned tasks no live worker serves, waiting over 10 minutes: the project's own session must do their cards. */
export function orphanTasks(
  root: string,
  ray: string,
  roles: readonly string[] = servedRoles(root, ray),
  now = Date.now(),
): Task[] {
  return listTasks(root, ray).filter(
    (t) =>
      t.status === "planned" &&
      !roles.includes(t.role) &&
      now - Date.parse(t.createdAt) > WORKER_FRESH_MS,
  );
}
/** Roles a planned task can be served by: live heartbeating workers, plus roles that .board/roles.json gives to a
 * built-in local worker (any assignee other than the external "chatgpt" bridge, which needs a live worker). */
/** Roles a planned task can be picked up for now: a built-in role (the board's own executor runs it) or an external role a live worker serves. */
export function servedRoles(
  root: string,
  ray: string,
  home = root,
  now = Date.now(),
): string[] {
  let builtin: string[] = [];
  try {
    builtin = Object.entries(readRoles(rootFor(root, ray)))
      .filter(([, v]) => v.provider !== "external")
      .map(([k]) => k);
  } catch {}
  return [...new Set([...liveRoles(home, now), ...builtin])].sort();
}
