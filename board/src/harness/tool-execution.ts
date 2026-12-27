/** The harness tools (SPEC "Tools"): confined to the project folder and the repos its README lists. */
import { COMPUTER, sleepMark, sleptSince } from "./awake.ts";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { CanonicalToolCall } from "jsx-ai";
import {
  createTask,
  applyTask,
  listTasks,
  readTask,
  spawnAsync,
} from "./tasks.ts";
import { runValidation } from "./executor.ts";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";

/** Runs a planned validate.ts once in a throwaway folder at a task folder's depth, with an empty output folder. */
export async function precheck(
  raysRoot: string,
  ray: string,
  validate: string,
  timeout = 120_000,
) {
  const dir = path.join(
    raysRoot,
    ray,
    ".board",
    "tasks",
    ".precheck-" + randomUUID().slice(0, 8),
  );
  mkdirSync(path.join(dir, "output", "0"), { recursive: true });
  const at = new Date().toISOString();
  try {
    writeFileSync(path.join(dir, "validate.ts"), validate);
    return {
      at,
      ...(await runValidation(dir, path.join(dir, "output", "0"), timeout)),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
import { projectDirs } from "../repos-tab.ts";
import {
  askDecision,
  cardAcceptance,
  cardAdd,
  resultAdd,
  cardList,
  cardMark,
  decisionAnswerRead,
  insightWrite,
  noteToProject,
  resultNow,
  rpmReport,
  resolveTaskCard,
  scratchDir,
  statusWrite,
} from "./board-tools.ts";
import {
  imageAttachment,
  pageTarget,
  screenshot,
  webFetch,
} from "./extra-tools.ts";
import { jobStatus, runBackground, type JobOwner } from "./background-jobs.ts";
import type { MessageAttachment } from "jsx-ai";
import { serviceAdd, serviceRestart, statusText } from "./service-tools.ts";
import { skillRead } from "./skills.ts";
import { keepUntilTurnEnds, leftovers } from "./run-background.ts";
import { memoryReport, watchCommand } from "./command-guard.ts";

const OUT_MAX = 8_000;
const tail = (s: string) => (s.length > OUT_MAX ? "…" + s.slice(-OUT_MAX) : s);

export class Confined {
  readonly roots: string[];
  readonly raysRoot: string;
  readonly ray: string;
  readonly jobOwner?: JobOwner;
  constructor(
    raysRoot: string,
    ray: string,
    jobOwner?: JobOwner,
    roots = projectDirs(raysRoot, ray),
  ) {
    this.jobOwner = jobOwner;
    this.raysRoot = raysRoot;
    this.ray = ray;
    this.roots = roots;
  }
  resolve(p: string): string {
    const abs = path.resolve(
      path.isAbsolute(p) ? p : path.join(this.roots[0]!, p),
    );
    const low = abs.toLowerCase();
    if (
      !this.roots.some(
        (r) =>
          low === r.toLowerCase() || low.startsWith(r.toLowerCase() + path.sep),
      )
    )
      throw new Error(`outside the project: ${p}`);
    return abs;
  }
}

/** Owner 7 Dec: a turn sat 6 minutes on a spellchecker install the agent gave 600 s. Commands get 60 s or less; a
 * longer timeout names the build or test it is for (reason). The agent still chooses its own timeout. */
export const RUN_DEFAULT_S = 60,
  RUN_SHORT_S = 60,
  RUN_MAX_S = 1800;
/** How long output is still collected after bash exits while a background child holds the pipes (fastsh: 150 ms). */
export const RUN_SETTLE_MS = 150;
/** 7 Dec (after fastsh): a Git Bash login shell (-lc) spent about 250 ms of every run on /etc/profile, and the only
 * thing the profile gives a command is its environment (PATH, MSYSTEM, ...; the rest is prompt and completion
 * functions). So the login environment is read once per process, as a native program sees it, and later commands
 * start as plain `bash -c` with it (about 30 ms). Until it is ready a command runs as a login shell, as before.
 * A persistent bash per chat was measured at about 11 ms but let a background job's later output land in the next
 * command's output and could not name the job, so each command keeps its own process. */
let login: { base: string; env?: NodeJS.ProcessEnv } | undefined;
export function loginEnv(
  shell: string,
  base: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv | undefined {
  const key = JSON.stringify(base);
  if (login?.base === key) return login.env;
  const entry: NonNullable<typeof login> = (login = { base: key });
  const dump = `'${process.execPath.replace(/'/g, "'\\''")}' -e 'process.stdout.write(JSON.stringify(process.env))'`;
  void spawnAsync(shell, ["-lc", dump], { env: base, timeout: 30_000 }).then(
    (r) => {
      try {
        if (r.status === 0) {
          const env = JSON.parse(r.stdout);
          delete env.PWD;
          delete env.OLDPWD;
          delete env.SHLVL;
          delete env._;
          entry.env = env;
        }
      } catch {}
    },
  );
  return undefined;
}
async function runCommand(
  command: string,
  cwd: string,
  timeout: number,
  signal?: AbortSignal,
  onOutput?: (chunk: string) => void,
  about: { title?: string; heavy?: boolean } = {},
): Promise<ToolOutput> {
  const gitBash = "C:/Program Files/Git/bin/bash.exe";
  const shell =
    process.platform === "win32" && existsSync(gitBash) ? gitBash : "bash";
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("JSX_AI_")),
  );
  // On every system: a login shell would re-read the profile, and repeat whatever it prints, for each command.
  const loginVars = loginEnv(shell, env);
  // Git Bash notes its own pid (the process group its background jobs keep) so a leftover can be told from the many
  // other sleeps and servers on the machine; on one line, so the command's own line numbers stay the same.
  const pidFile =
    shell === gitBash
      ? path
          .join(tmpdir(), "apetown-run-" + randomUUID() + ".pid")
          .replace(/\\/g, "/")
      : "";
  const watch = await watchCommand({ ...about, signal, say: onOutput });
  const script = pidFile
    ? `printf %s $$ >'${pidFile}' 2>/dev/null; ${command}`
    : watch.before + command;
  const started = performance.now(),
    since = Date.now(),
    mark = sleepMark();
  const { status, stdout, stderr, error, lingering, pid } = await spawnAsync(
    shell,
    [loginVars ? "-c" : "-lc", script],
    {
      cwd,
      env: { ...(loginVars ?? env), ...watch.env },
      timeout,
      max: OUT_MAX * 4,
      signal,
      onData: onOutput,
      onStart: watch.started,
      settleMs: RUN_SETTLE_MS,
    },
  );
  const elapsed = ((performance.now() - started) / 1000).toFixed(1) + " s";
  const timedOut = !!error?.message.endsWith(" timed out");
  // Found wherever its output goes; a command that was stopped leaves nothing behind.
  const after = await watch.ended(status !== 0, !!error);
  const code = after.stopped ? 137 : timedOut ? 124 : (status ?? 1);
  let detail = tail(stdout + stderr);
  if (after.left.length || (lingering && process.platform !== "win32"))
    detail +=
      (detail && !detail.endsWith(String.fromCharCode(10))
        ? String.fromCharCode(10)
        : "") +
      (lingering
        ? "A background process the command started still holds its output open, so output after the command exited is not shown. "
        : "") +
      (after.left.length
        ? `Still running: ${after.left.map((p) => `${p.name} (PID ${p.pid})`).join(", ")}; it ends when the turn ends or is stopped. What must go on after the turn belongs in serve_preview or bgrun.`
        : "");
  if (process.platform === "win32" && lingering && pid) {
    let msysPid: number | undefined;
    try {
      msysPid = Number(readFileSync(pidFile, "utf8")) || undefined;
    } catch {}
    const { sure, likely } = await leftovers(pid, since, msysPid);
    keepUntilTurnEnds(sure, signal);
    const names = (l: typeof sure) =>
      l.map((f) => `${f.name} (PID ${f.pid})`).join(", ");
    detail +=
      (detail && !detail.endsWith("\n") ? "\n" : "") +
      "A background process the command started still holds its output open, so output after the command exited is not shown. " +
      (sure.length
        ? `Still running: ${names(sure)}; it ends when the turn ends or is stopped.`
        : likely.length
          ? `Probably: ${names(likely)} (not stopped at the end of the turn; end it yourself when you are done).`
          : "");
  }
  const asleep = sleptSince(mark);
  if (asleep)
    detail +=
      (detail && !detail.endsWith(String.fromCharCode(10))
        ? String.fromCharCode(10)
        : "") +
      "The " +
      COMPUTER +
      " was asleep for " +
      Math.max(1, Math.round(asleep / 60_000)) +
      " min while this command ran. That time did not count towards its limit.";
  if (pidFile) rmSync(pidFile, { force: true });
  const head = after.stopped
    ? `exit 137 · stopped after ${elapsed}: ${memoryReport(after.stopped)}`
    : timedOut
      ? `exit 124 · timed out after ${elapsed}: the command reached its ${timeout / 1000} s timeout and was stopped. If it is a build or test, run it again with a larger timeout_seconds (up to ${RUN_MAX_S}) and reason; if it was installing or downloading a tool for a small question, stop and reply with what you found or ask the owner.`
      : `exit ${code} · ${elapsed}`;
  return {
    content: [
      head,
      detail,
      timedOut || after.stopped ? "" : error?.message,
      ...after.earlier,
    ]
      .filter(Boolean)
      .join("\n"),
    ...(code !== 0 ? { isError: true } : {}),
  };
}

/** A number a tool was given, also when the model wrote it as text ("180"); anything else is undefined. 26 Dec: 262
 * commands were refused, most of them only because their time limit came in quotes. */
export function numberArg(value: unknown): number | undefined {
  const n =
    typeof value === "string" && /^[0-9]+([.][0-9]+)?$/.test(value.trim())
      ? Number(value)
      : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}
export const runReasonLine = (seconds: number) =>
  `not run: timeout_seconds ${seconds} is over ${RUN_SHORT_S} s, so name the build or test it is for in reason (for example "bun test" or "cargo build --release"). Anything else runs in ${RUN_SHORT_S} s or less. Installing or downloading a large tool to answer a small question is a reason to stop and ask instead.`;

const isGoals = (root: string, f: string) =>
  path.resolve(f).toLowerCase() === path.join(root, "GOALS.md").toLowerCase();
export type ToolOutput = {
  content: string;
  isError?: boolean;
  attachments?: MessageAttachment[];
};
/** Decisions, insights and the status document have their own tools; hand edits got them wrong (1 Dec). GOALS.md stays
 * editable by hand for what the card tools do not cover (a new result, the week line), checked by the RPM rules. */
function guardBoardFile(root: string, f: string): void {
  const rel = path.relative(root, f).split(path.sep).join("/").toLowerCase();
  const tool = rel.startsWith("decisions/")
    ? "ask_decision"
    : rel.startsWith("insights/")
      ? "insight_write"
      : rel === ".board/status.md"
        ? "status_write"
        : "";
  if (tool)
    throw new Error(
      `${rel} is a board file: use ${tool} instead of editing it by hand`,
    );
}

/** onOutput receives a running command's output as it arrives (the live view in the turn, owner 7 Dec). */
export async function executeTool(
  c: Confined,
  call: CanonicalToolCall,
  signal?: AbortSignal,
  onOutput?: (chunk: string) => void,
): Promise<ToolOutput> {
  const a = call.args as Record<string, unknown>;
  const root = c.roots[0]!;
  try {
    switch (call.name) {
      case "card_acceptance":
        return {
          content: await cardAcceptance(
            root,
            a as Parameters<typeof cardAcceptance>[1],
          ),
        };
      case "card_add":
        return { content: await cardAdd(root, a as any) };
      case "result_add":
        return { content: await resultAdd(root, a as any) };
      case "card_mark":
        return { content: await cardMark(root, a as any) };
      case "card_list":
        return { content: cardList(root, a.result) };
      case "result_now":
        return { content: await resultNow(root, a as any) };
      case "ask_decision":
        return { content: askDecision(root, a as any) };
      case "decision_answer_read":
        return { content: decisionAnswerRead(root, a.id) };
      case "insight_write":
        return { content: insightWrite(root, a as any) };
      case "status_write":
        return { content: statusWrite(root, a.body) };
      case "note_to_project":
        return { content: await noteToProject(c.raysRoot, c.ray, a as any) };
      case "web_fetch":
        return {
          content: await webFetch({
            url: a.url,
            max_chars: a.max_chars,
            offset: a.offset,
          }),
        };
      case "view_image":
        return imageAttachment(c.resolve(String(a.path ?? "")));
      case "screenshot": {
        const file = await screenshot(
          root,
          pageTarget(String(a.url ?? ""), (p) => c.resolve(p)),
          a,
        );
        const img = imageAttachment(file);
        return {
          ...img,
          content: `saved ${path.relative(root, file).split(path.sep).join("/")}; ${img.content}`,
        };
      }
      case "service_add":
        return { content: await serviceAdd(c.raysRoot, c.ray, a) };
      case "service_restart":
        return { content: await serviceRestart(c.raysRoot, c.ray, a.name) };
      case "service_status":
        return {
          content: await statusText(
            root,
            a.name ? String(a.name) : undefined,
            Math.min(Math.max(Number(a.lines ?? 20) || 20, 1), 200),
          ),
        };
      case "skill_read":
        return {
          content: skillRead(
            root,
            String(a.name ?? ""),
            undefined,
            a.file ? String(a.file) : undefined,
          ),
        };
      case "run_background":
        return {
          content: runBackground(
            root,
            String(a.command ?? ""),
            c.resolve(String(a.cwd ?? root)),
            c.jobOwner,
          ),
        };
      case "job_status":
        return { content: jobStatus(root, a.id, a.lines) };
      case "validate_task": {
        const { recheckTask } = await import("./executor.ts");
        const result = await recheckTask(c.raysRoot, c.ray, String(a.id ?? ""));
        return { content: JSON.stringify(result), isError: result.exit !== 0 };
      }
      case "plan_task": {
        // Demo fleet 2 Dec: a planner planned the same task twice (one turn apart) and the role built it twice.
        const norm = (s: unknown) =>
          String(s ?? "")
            .trim()
            .toLowerCase();
        const twin = listTasks(c.raysRoot, c.ray).find(
          (t) =>
            ["planned", "running", "validating", "fixing"].includes(t.status) &&
            norm(t.title) === norm(a.title),
        );
        if (twin)
          return {
            content: `not planned: task ${twin.id} "${twin.title}" is already ${twin.status}; it wakes you when it passes or fails`,
            isError: true,
          };
        const { card } = resolveTaskCard(root, String(a.card ?? ""));
        const checks = typeof a.checks === "string" ? a.checks.trim() : "";
        if (checks.length > 2000)
          return {
            content: "Describe the checks in 2000 characters or less.",
            isError: true,
          };
        if (card.acceptance && !checks)
          return {
            content:
              "Describe how validate.ts checks the card's acceptance criteria:\n" +
              card.acceptance,
            isError: true,
          };
        // Owner 1 Dec "check the check": validate.ts must fail before any work, or the task or the check is wrong.
        if (typeof a.validate === "string" && a.validate.trim()) {
          const pre = await precheck(c.raysRoot, c.ray, a.validate);
          if (pre.exit === 0)
            return {
              content: `not planned: the check already passes, so the task or the check is wrong. validate.ts exited 0 before any work was done:
${pre.output.slice(-2000)}`,
              isError: true,
            };
          if (
            pre.exit !== 1 ||
            /^(?:CANNOT CHECK:|error:|SyntaxError:)/im.test(pre.output)
          ) {
            return {
              content:
                "not planned: validate.ts could not run. Fix the check and submit it again:\n" +
                pre.output.slice(-2000),
              isError: true,
            };
          }
          const t = createTask(c.raysRoot, c.ray, {
            title: a.title,
            role: a.role,
            card: a.card,
            acceptance: card.acceptance,
            checks,
            message: a.message,
            files: typeof a.files === "string" ? JSON.parse(a.files) : a.files,
            validate: a.validate,
            precheck: {
              at: pre.at,
              exit: pre.exit,
              ms: pre.ms,
              output: pre.output,
            },
            ...(a.order !== undefined && a.order !== ""
              ? { order: Number(a.order) }
              : {}),
          } as any);
          return {
            content: JSON.stringify({
              ...t,
              precheck: `validate.ts fails before the work, as it should (exit ${pre.exit})`,
            }),
          };
        }
        return {
          content: JSON.stringify(
            createTask(c.raysRoot, c.ray, {
              title: a.title,
              role: a.role,
              card: a.card,
              acceptance: card.acceptance,
              checks,
              message: a.message,
              files:
                typeof a.files === "string" ? JSON.parse(a.files) : a.files,
              validate: a.validate,
            } as any),
          ),
        };
      }
      case "apply_task": {
        // 1 Dec: a wake turn applied four tasks still running; a task that is not done is refused without side effects.
        const status = readTask(c.raysRoot, c.ray, String(a.id)).status;
        if (status === "applied")
          return {
            content: `not applied again: task ${a.id} is already applied`,
          };
        if (status !== "done")
          return {
            content: `not applied: task ${a.id} is ${status}, not done; its handoff event wakes you when it is done`,
          };
        return {
          content: JSON.stringify(
            await applyTask(c.raysRoot, c.ray, String(a.id)),
          ),
        };
      }
      case "read_file": {
        const f = c.resolve(String(a.path ?? ""));
        const lines = readFileSync(f, "utf8").split(/\r?\n/);
        const from = Math.max(1, Number(a.offset ?? 1)),
          n = Number(a.limit ?? 400);
        return {
          content: tail(
            lines
              .slice(from - 1, from - 1 + n)
              .map((l, i) => `${from + i}\t${l}`)
              .join("\n"),
          ),
        };
      }
      case "list_dir": {
        const d = c.resolve(String(a.path ?? "."));
        return {
          content: readdirSync(d)
            .map((n) => (statSync(path.join(d, n)).isDirectory() ? n + "/" : n))
            .join("\n"),
        };
      }
      case "write_file": {
        if (!String(a.path ?? "").trim() || a.content === undefined)
          return {
            content:
              "not written: the call arrived without a path or content (it was probably cut off for length). Write the file in smaller parts: write_file with the first part, then edit_file to add the rest.",
            isError: true,
          };
        const f = c.resolve(String(a.path ?? ""));
        guardBoardFile(root, f);
        if (
          f
            .toLowerCase()
            .startsWith(path.join(root, ".board", "scratch").toLowerCase())
        )
          scratchDir(root);
        mkdirSync(path.dirname(f), { recursive: true });
        const before =
          isGoals(root, f) && existsSync(f) ? readFileSync(f, "utf8") : "";
        writeFileSync(f, String(a.content ?? ""));
        return {
          content: `wrote ${f}${isGoals(root, f) ? await rpmReport(before, String(a.content ?? "")) : ""}`,
        };
      }
      case "edit_file": {
        const f = c.resolve(String(a.path ?? "")),
          text = readFileSync(f, "utf8"),
          old = String(a.old ?? "");
        guardBoardFile(root, f);
        const n = old ? text.split(old).length - 1 : 0;
        if (n !== 1)
          return {
            content: `the old text occurs ${n} times; it must occur exactly once`,
            isError: true,
          };
        writeFileSync(
          f,
          text.replace(old, () => String(a.new ?? "")),
        );
        return {
          content: `edited ${f}${isGoals(root, f) ? await rpmReport(text, readFileSync(f, "utf8")) : ""}`,
        };
      }
      case "run": {
        const cwd = c.resolve(String(a.cwd ?? c.roots[0]));
        // Owner 6 Dec: the model chooses the timeout (seconds, up to 30 minutes). timeout_ms is still read for older callers.
        const given = a.timeout_seconds ?? a.timeout_ms,
          asked = numberArg(given);
        const seconds =
          given == null
            ? RUN_DEFAULT_S
            : a.timeout_seconds == null && asked !== undefined
              ? asked / 1000
              : asked;
        if (seconds === undefined || seconds <= 0 || seconds > RUN_MAX_S) {
          return {
            content:
              "timeout_seconds must be a positive number up to " +
              RUN_MAX_S +
              ", for example 180; received " +
              JSON.stringify(given).slice(0, 80) +
              ".",
            isError: true,
          };
        }
        if (seconds > RUN_SHORT_S && !String(a.reason ?? "").trim())
          return { content: runReasonLine(seconds), isError: true };
        return runCommand(
          String(a.command ?? ""),
          cwd,
          Math.round(seconds * 1000),
          signal,
          onOutput,
          {
            title: String(a.description ?? ""),
            heavy: seconds > RUN_SHORT_S,
          },
        );
      }
      default:
        return { content: `unknown tool ${call.name}`, isError: true };
    }
  } catch (e) {
    return {
      content: e instanceof Error ? e.message : String(e),
      isError: true,
    };
  }
}
