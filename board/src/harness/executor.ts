/** The built-in role executor (owner, 1 Dec: "a planned task only has a validation script, name and description ... the
 * role executor takes it into Running ... pushes a result which passes validation or fails"). It runs in its own
 * process, one task per project at a time, and works IN PLACE: the agent edits the project folder and
 * its repos directly, so a task that passes validation is already applied (status done, then applied, at once); the
 * harness only reviews, commits and plans the next cards. Disk contract (shared with external workers):
 *   .board/tasks/<id>/ task.json, input.md, validate.ts, claim, progress.jsonl, output/<n>/reply.md, validation/<n>.log
 * Nothing here depends on a particular model runtime: the agent and the validator are injected. */
import { isAlive, processBirth, type Alive } from "../process-identity.ts";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  atomicWrite,
  listTasks,
  readTask,
  spawnAsync,
  tsRuntimeArgs,
  taskDir,
  updateTask,
  type AttemptUsage,
  type Status,
  type Task,
} from "./tasks.ts";
import { waitForAttemptJobs } from "./background-jobs.ts";
import { builtIn, readRoles, type RoleSpec } from "./roles.ts";

export type Progress = {
  at: string;
  n?: number;
  callId?: string;
  tool?: string;
  input?: string;
  failed?: boolean;
  kind: "status" | "text" | "tool" | "tool_end" | "validation" | "error";
  text: string;
};
export type Verdict = { exit: number; ms: number; output: string };
export type AttemptInput = {
  root: string;
  ray: string;
  task: Task;
  folder: string;
  n: number;
  prompt: string;
  validate: string;
  role: { provider: "claude" | "codex"; model: string };
  progress: (p: Omit<Progress, "at" | "n">) => void;
};
export type ExecutorDeps = {
  attempt: (a: AttemptInput) => Promise<{ text: string; usage?: AttemptUsage }>;
  validate?: (folder: string, output: string) => Promise<Verdict>;
  markCard?: (
    projectDir: string,
    card: string,
    mark: "running" | "done" | "open",
    proof?: string,
    expectedAcceptance?: string,
  ) => Promise<string>;
  /** Called after every status change (the CLI prints it so the board wakes the project at once). */
  changed?: (task: Task) => void;
  alive?: Alive;
  pid?: number;
};

const ACTIVE: Status[] = ["running", "validating", "fixing"];
export const progressFile = (folder: string) =>
  path.join(folder, "progress.jsonl");

/** The claim file is the same one the external ChatGPT worker uses: whoever creates it first owns the task. */
export function claimed(
  folder: string,
  alive = isAlive,
): { worker: string; pid: number } | null {
  try {
    const c = JSON.parse(readFileSync(path.join(folder, "claim"), "utf8"));
    return Number.isInteger(c.pid) && c.pid > 0 && alive(c.pid, c) ? c : null;
  } catch {
    return null;
  }
}
function claim(
  folder: string,
  worker: string,
  pid: number,
  alive: Alive,
): boolean {
  const f = path.join(folder, "claim");
  try {
    writeFileSync(
      f,
      JSON.stringify({
        worker,
        pid,
        birth: processBirth(pid),
        at: new Date().toISOString(),
      }),
      { flag: "wx" },
    );
    return true;
  } catch (e: any) {
    if (e?.code !== "EEXIST") throw e;
  }
  if (claimed(folder, alive)) return false;
  rmSync(f, { force: true });
  try {
    writeFileSync(
      f,
      JSON.stringify({
        worker,
        pid,
        birth: processBirth(pid),
        at: new Date().toISOString(),
      }),
      { flag: "wx" },
    );
    return true;
  } catch {
    return false;
  }
}

/** The next task the built-in executor should take for this project: none while one of its tasks is active and claimed by a
 * live process; otherwise an active built-in task left by a dead executor (resumed), then the planned ones by their
 * planner-given order, oldest first. Roles served by external workers are left to them. */
export function nextTask(
  root: string,
  ray: string,
  alive = isAlive,
): Task | null {
  let roles: Record<string, RoleSpec>;
  try {
    roles = readRoles(path.join(root, ray));
  } catch {
    return null;
  }
  const mine = listTasks(root, ray).filter(
    (t) =>
      builtIn(roles[t.role]) &&
      (t.status === "planned" || ACTIVE.includes(t.status)),
  );
  const folder = (t: Task) => taskDir(root, ray, t.id);
  if (mine.some((t) => ACTIVE.includes(t.status) && claimed(folder(t), alive)))
    return null;
  const stale = mine.find(
    (t) => ACTIVE.includes(t.status) && t.worker?.startsWith("built-in"),
  );
  if (stale) return stale;
  const planned = mine.filter(
    (t) => t.status === "planned" && !claimed(folder(t), alive),
  );
  planned.sort(
    (a, b) =>
      (a.order ?? 1e9) - (b.order ?? 1e9) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  return planned[0] ?? null;
}

/** Runs validate.ts the way every worker does: `bun validate.ts OUTPUT` in the task folder, 10 min at most. */
export async function runValidation(
  folder: string,
  output: string,
  timeout = 600_000,
): Promise<Verdict> {
  const t0 = Date.now();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("JSX_AI_")),
  );
  const r = await spawnAsync(
    process.execPath,
    [...tsRuntimeArgs(), "validate.ts", output],
    { cwd: folder, env, timeout, max: 1024 * 1024 },
  );
  const timedOut = /timed out/.test(r.error?.message ?? "");
  return {
    exit: timedOut ? 124 : (r.status ?? 1),
    ms: Date.now() - t0,
    output: (
      r.stdout +
      r.stderr +
      (r.error ? "\n" + r.error.message : "")
    ).slice(-20_000),
  };
}

/** Recheck delivered work without consuming a worker attempt or overwriting its proof. */
export async function recheckTask(
  root: string,
  ray: string,
  id: string,
  validate = runValidation,
) {
  const folder = taskDir(root, ray, id);
  const task = readTask(root, ray, id);
  if (!["done", "applied", "failed"].includes(task.status))
    throw new Error(
      "Wait for the worker to finish before rerunning validation.",
    );
  if (!claim(folder, "validation", process.pid, isAlive))
    throw new Error("Validation is already running.");
  try {
    const latest = readTask(root, ray, id);
    const output = path.join(
      folder,
      "output",
      String(latest.attempts.length || 1),
    );
    const result = {
      at: new Date().toISOString(),
      ...(await validate(folder, output)),
    };
    updateTask(root, ray, id, { recheck: result });
    return result;
  } finally {
    rmSync(path.join(folder, "claim"), { force: true });
  }
}

function feedback(log: string, validate: string): string {
  return `Your previous attempt did not pass validation. Fix the work in place so validate.ts exits 0.\n\nValidation output (tail):\n${log.slice(-4000)}\n\nvalidate.ts:\n${validate}`;
}

export async function executeTask(
  root: string,
  ray: string,
  id: string,
  deps: ExecutorDeps,
): Promise<Task> {
  const folder = taskDir(root, ray, id),
    project = path.join(root, ray),
    pid = deps.pid ?? process.pid,
    alive = deps.alive ?? isAlive;
  let task = readTask(root, ray, id);
  const role = readRoles(project)[task.role];
  if (!builtIn(role))
    throw new Error(`role ${task.role} is not run by the built-in executor`);
  if (!(task.status === "planned" || ACTIVE.includes(task.status)))
    throw new Error(`task is ${task.status}`);
  const worker = `built-in:${task.role}`;
  if (!claim(folder, worker, pid, alive))
    throw new Error("task is claimed by a live worker");
  const log = (p: Omit<Progress, "at">) => {
    try {
      appendFileSync(
        progressFile(folder),
        JSON.stringify({ at: new Date().toISOString(), ...p }) + "\n",
      );
    } catch {}
  };
  const set = (patch: Partial<Task>) => {
    const before = task.status;
    task = updateTask(root, ray, id, patch as any);
    if (patch.status && patch.status !== before) {
      log({ kind: "status", text: patch.status });
      deps.changed?.(task);
    }
  };
  const card = async (mark: "running" | "done" | "open", proof?: string) => {
    if (!deps.markCard || !task.card) return;
    try {
      log({
        kind: "status",
        text:
          "card: " +
          (
            await deps.markCard(
              project,
              task.card,
              mark,
              proof,
              mark === "done" ? (task.acceptance ?? "") : undefined,
            )
          ).split(/\r?\n/)[0],
      });
    } catch (e) {
      log({
        kind: "error",
        text: "card not moved: " + (e instanceof Error ? e.message : e),
      });
    }
  };
  const validate = readFileSync(path.join(folder, "validate.ts"), "utf8");
  try {
    if (task.status === "planned") {
      set({ status: "running", worker, inPlace: true });
      await card("running");
    }
    for (let n = 1; n <= task.maxAttempts; n++) {
      let attempt = task.attempts[n - 1];
      if (attempt?.validation?.exit === 0) break;
      if (attempt?.validation) continue;
      const output = path.join(folder, "output", String(n));
      if (!attempt) {
        const prev =
          n > 1
            ? (() => {
                try {
                  return readFileSync(
                    path.join(folder, "validation", `${n - 1}.log`),
                    "utf8",
                  );
                } catch {
                  return "";
                }
              })()
            : "";
        const prompt =
          n === 1
            ? readFileSync(path.join(folder, "input.md"), "utf8")
            : feedback(prev, validate);
        attempt = { at: new Date().toISOString(), sent: prompt };
        set({
          attempts: [...task.attempts, attempt],
          ...(n > 1 ? { status: "fixing" as Status } : {}),
        });
        log({ n, kind: "status", text: `attempt ${n} of ${task.maxAttempts}` });
      }
      if (!attempt.replyAt) {
        mkdirSync(output, { recursive: true });
        let text = "",
          usage: AttemptUsage | undefined;
        try {
          ({ text, usage } = await deps.attempt({
            root,
            ray,
            task,
            folder,
            n,
            prompt: attempt.sent,
            validate,
            role,
            progress: (p) => log({ n, ...p }),
          }));
        } catch (e) {
          text =
            "The agent stopped with an error: " +
            (e instanceof Error ? e.message : String(e));
          log({ n, kind: "error", text });
        }
        atomicWrite(path.join(output, "reply.md"), text || "(no final text)");
        task.attempts[n - 1] = attempt = {
          ...attempt,
          replyAt: new Date().toISOString(),
          ...(usage ? { usage } : {}),
        };
        set({ attempts: task.attempts });
      }
      const jobErrors = await waitForAttemptJobs(project, task.id, (text) =>
        log({ n, kind: "status", text }),
      );
      if (task.status !== "validating") set({ status: "validating" });
      const v = await (deps.validate ?? runValidation)(folder, output);
      if (jobErrors && v.exit !== 0)
        v.output += "\nBackground setup:\n" + jobErrors.slice(-1500);
      mkdirSync(path.join(folder, "validation"), { recursive: true });
      atomicWrite(
        path.join(folder, "validation", `${n}.log`),
        `exit: ${v.exit}\nms: ${v.ms}\n${v.output}`,
      );
      log({
        n,
        kind: "validation",
        text: `exit ${v.exit} in ${v.ms} ms\n${v.output.slice(-2000)}`,
      });
      task.attempts[n - 1] = {
        ...attempt,
        validation: { exit: v.exit, ms: v.ms },
      };
      set({ attempts: task.attempts });
      if (v.exit === 0) {
        set({ status: "done" });
        set({ status: "applied" }); // worked in place: nothing left to copy
        const last =
          v.output.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "";
        await card(
          "done",
          `task ${id} passed validation (attempt ${n}, ${v.ms} ms)${last ? ": " + last.slice(0, 160) : ""}`,
        );
        return task;
      }
    }
    set({ status: "failed" });
    return task;
  } catch (e) {
    log({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    // A crash before all attempts ran: count them as used so the task can close as failed.
    try {
      while (task.attempts.length < task.maxAttempts)
        task.attempts.push({
          at: new Date().toISOString(),
          sent: "(not run: executor error)",
        });
      if (task.status === "running" || task.status === "fixing")
        set({ status: "validating", attempts: task.attempts });
      if (task.status === "validating")
        set({ status: "failed", attempts: task.attempts });
    } catch {}
    return task;
  } finally {
    rmSync(path.join(folder, "claim"), { force: true });
  }
}

/** Progress lines after a byte offset, for the running card's window (polled every 1-2 s). */
export function readProgress(
  folder: string,
  from = 0,
): { next: number; items: Progress[] } {
  const f = progressFile(folder);
  if (!existsSync(f)) return { next: 0, items: [] };
  const buf = readFileSync(f);
  const start = from > buf.length ? 0 : from;
  const text = buf.subarray(start).toString("utf8"),
    cut = text.lastIndexOf("\n") + 1;
  const items = text
    .slice(0, cut)
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Progress];
      } catch {
        return [];
      }
    });
  return { next: start + Buffer.byteLength(text.slice(0, cut)), items };
}
