import { nameResults } from "./result-paths.ts";
import { markedProcess, processMark } from "./process-identity.ts";
import { checkRefusal } from "./check-rule.ts";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  DELIVERY_ID,
  DeliveryError,
  deliveryProjectFolder,
  deliveryStore,
  getBoardProject,
  projectCodeRepository,
} from "./delivery-projects.ts";
import { atomicWrite, spawnAsync } from "./harness/tasks.ts";
import { memoryCause, watchCommand } from "./harness/command-guard.ts";
import { laneTitle, taskLane } from "./card-lane.ts";

export type TaskVerdict = {
  at: string;
  exit: number;
  output: string;
  agent?: string;
  commit?: string;
  ms?: number;
};
export type BoardTask = {
  target?: import("./branch-target.ts").BranchTarget;
  id: string;
  project: string;
  text: string;
  /** A few words that stand for it in the tree and in lists. */
  name?: string;
  at: string;
  script?: string;
  /** What a passing run shows, in plain words, for an owner who does not read commands. */
  proves?: string;
  /** The board read these words from an older check afterwards, so no later check is measured by them. */
  explained?: boolean;
  /** How it will be tested once it is built, in plain words. The check written later has to show at least this. */
  plan?: string;
  /** When its check last passed. It outlives the kept runs, so what worked once is never called not built. */
  worked?: string;
  reason?: string;
  verdict?: TaskVerdict;
  error?: string;
  /** Detail the owner added when the check writer asked for it; the writer reads it with the task's words. */
  details?: string;
  /** The check writer's one-line question when it could not guess what to measure. */
  question?: string;
  /** Every run of the check, newest last (time, exit code, duration, output). */
  runs?: TaskRun[];
  /** When the owner archived the card: kept, but out of the lanes, the check queue and the agent's board. */
  archived?: string;
  /** The GOALS.md check line this card's script came from (plan-cards.ts); the script follows that line while unchanged. */
  planCheck?: string;
  failures: { id: string; at: string; output: string }[];
  /** A new branch until its first merge (branch-stage.ts): the step it is at, its chat, and the message after which the
   * agent asked for the next yes. */
  branch?: { stage: "goal" | "build" | "merge"; chat: string; asked?: string };
  /** The person's message that said yes to merging a new branch: they agreed to its goal and test, so the test stays. */
  agreed?: string;
};
/** Owner 27 Dec: a requirement has a short name, so its whole row fits in the tree. Anything longer is not a name. */
export const NAME_MOST = 40;
export function requirementName(value: unknown) {
  const name =
    typeof value === "string"
      ? value.split(/\s+/).join(" ").trim().replace(/[.]+$/, "")
      : "";
  return name && name.length <= NAME_MOST ? name : undefined;
}
/** The words a later check is compared with: the test described before the work, else what the check's writer said. */
export const describedTest = (
  task: Pick<BoardTask, "plan" | "proves" | "explained">,
) => task.plan ?? (task.explained ? undefined : task.proves);
/** The plain words of a check as one line, or nothing when nobody gave any. */
export function provesLine(value: unknown) {
  const line =
    typeof value === "string" ? value.split(/\s+/).join(" ").trim() : "";
  if (line.length <= 700) return line || undefined;
  // A long answer ends with a whole sentence.
  const end = line.slice(0, 700).lastIndexOf(". ");
  return end > 0
    ? line.slice(0, end + 1)
    : line.slice(0, 700).replace(/\s+\S*$/, "") + "…";
}
export type TaskRun = { at: string; exit: number; ms?: number; output: string };
/** Runs kept per task. */
export const TASK_RUNS = 15;
/** Owner 21 Dec: a check that printed nothing still tells the owner something. */
const silentLine = (exit: number) =>
  exit
    ? "The check failed (exit " + exit + ") without printing what it found."
    : "The check passed without printing what it found.";
const withRun = (task: BoardTask, verdict: TaskVerdict): TaskRun[] =>
  [
    ...(task.runs ?? []),
    {
      at: verdict.at,
      exit: verdict.exit,
      ...(verdict.ms == null ? {} : { ms: verdict.ms }),
      output: verdict.output.trim() ? verdict.output : silentLine(verdict.exit),
    },
  ].slice(-TASK_RUNS);

const dirFor = (root: string, ray: string, project: string) =>
  path.join(deliveryProjectFolder(root, ray, project), "tasks");
const fileFor = (root: string, ray: string, project: string, id: string) =>
  path.join(dirFor(root, ray, project), id + ".json");
function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
/** A card file written without its list of failures reads as one that never failed. */
const withFailures = (task: BoardTask): BoardTask =>
  task.failures ? task : { ...task, failures: [] };
export function boardTask(
  root: string,
  ray: string,
  project: string,
  id: string,
  includeArchived = false,
): BoardTask {
  getBoardProject(root, ray, project);
  const task =
    DELIVERY_ID.test(id) && read<BoardTask>(fileFor(root, ray, project, id));
  if (!task || (!includeArchived && task.archived))
    throw new DeliveryError("Task not found.", 404);
  return withFailures(task);
}
/** A deleted branch may leave a standalone chat. An archived one hides every topic
 * attached to it, without moving its worktree or rewriting its history. */
export function archivedTopic(
  workspace: string,
  chat: { projectId?: string; topic?: { card?: string } } | undefined,
) {
  const card = chat?.topic?.card,
    project = chat?.projectId;
  if (
    !project ||
    !card ||
    !DELIVERY_ID.test(card) ||
    !/^[a-z0-9-]+$/.test(project)
  )
    return false;
  return !!read<BoardTask>(fileFor(workspace, "", project, card))?.archived;
}

export function archivedChat(workspace: string, id?: string) {
  return (
    !!id &&
    DELIVERY_ID.test(id) &&
    archivedTopic(
      workspace,
      read(path.join(workspace, ".board", "harness", "chats", id, "chat.json")),
    )
  );
}

/** The project's tasks, oldest first; archived ones only when asked for (the board's Archived filter). */
export function boardTasks(
  root: string,
  ray: string,
  project: string,
  archived = false,
) {
  const dir = dirFor(root, ray, project);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(
      (file) => file.endsWith(".json") && DELIVERY_ID.test(file.slice(0, -5)),
    )
    .flatMap((file) => read<BoardTask>(path.join(dir, file)) ?? [])
    .map(withFailures)
    .filter((task) => archived || !task.archived)
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Delete a card (owner 7 Dec): the task file holds its check and its run history, so both go with it. A check that is
 * running right now refuses the delete. */
export async function deleteBoardTask(
  root: string,
  ray: string,
  project: string,
  id: string,
) {
  return withTaskCheck(root, ray, project, id, async (task) => {
    rmSync(fileFor(root, ray, project, id), { force: true });
    return { id: task.id, deleted: true };
  });
}

/** Owner 31 Dec: branches have a delete button. An agent still at work would go on changing the project for a branch that
 * is gone, so its reply ends or is stopped first. */
export async function refuseWorkingBranch(
  root: string,
  ray: string,
  project: string,
  card: string,
  action: "archive" | "delete",
) {
  const { listProjectChats } = await import("./harness/project-chats.ts");
  const working = listProjectChats(root, ray).some(
    (chat) =>
      chat.projectId === project &&
      chat.topic?.card === card &&
      (chat.busy || chat.queued),
  );
  if (working)
    throw new DeliveryError(
      "This branch's agent is still working or has a message waiting. Stop it or let it finish, then " +
        action +
        " the branch.",
      409,
    );
}

/** Archive without losing the check, its runs or the branch chat. */
export async function archiveBoardTask(
  root: string,
  ray: string,
  project: string,
  id: string,
  archived: boolean,
) {
  // The same guard applies when an order is moved outside the browser.
  if (archived) await refuseWorkingBranch(root, ray, project, id, "archive");
  return withTaskCheck(
    root,
    ray,
    project,
    id,
    async (task) => {
      const next: BoardTask = {
        ...task,
        archived: archived ? new Date().toISOString() : undefined,
      };
      atomicWrite(fileFor(root, ray, project, id), JSON.stringify(next));
      return next;
    },
    !archived,
  );
}

/** A card named by its ID or by the start of its text (including archived ones only to restore). */
export function findBoardTask(
  root: string,
  ray: string,
  project: string,
  card: string,
  includeArchived = false,
) {
  const key = card.trim();
  if (!key)
    throw new DeliveryError(
      "Name the card by its ID or the start of its text.",
    );
  const tasks = boardTasks(root, ray, project, includeArchived);
  const byId = tasks.find((task) => task.id === key);
  if (byId) return byId;
  const named = tasks.filter(
    (task) => task.name?.toLowerCase() === key.toLowerCase(),
  );
  if (named.length === 1) return named[0]!;
  const found = tasks.filter((task) => task.text.startsWith(key));
  if (found.length !== 1)
    throw new DeliveryError(
      found.length
        ? "Several cards start with these words; give more of the text."
        : "No card starts with these words.",
      found.length ? 409 : 404,
    );
  return found[0]!;
}

export function taskToolTitle(
  root: string,
  ray: string,
  project: string | undefined,
  name: string,
  input: unknown,
  description?: string,
) {
  const title = (text: string) =>
    text.trim().replace(/\s+/g, " ").slice(0, 120) || undefined;
  if (typeof input !== "object" || !input)
    return description && title(description);
  const { text, card, task } = input as Record<string, unknown>;
  if (name === "board_requirement_add" && typeof text === "string")
    return title(text);
  if (name === "task_check" && project && typeof task === "string") {
    try {
      return title(boardTask(root, ray, project, task).text);
    } catch {}
  }
  if (name === "check_save" && !description && typeof card === "string") {
    try {
      if (project)
        return title(
          "Update check · " + findBoardTask(root, ray, project, card).text,
        );
    } catch {}
    return title("Update check");
  }
  return description && title(description);
}

export function addBoardTask(
  root: string,
  ray: string,
  project: string,
  body: Record<string, unknown>,
  branch?: BoardTask["branch"],
  target?: BoardTask["target"],
) {
  const parent = getBoardProject(root, ray, project);
  const { id } = body,
    text = taskText(body.text),
    name = requirementName(body.name);
  if (typeof id !== "string" || !DELIVERY_ID.test(id))
    throw new DeliveryError("Invalid task ID.");
  const file = fileFor(root, ray, project, id),
    existing = read<BoardTask>(file);
  if (existing?.text === text && !existing.archived) return existing;
  if (existing) throw new DeliveryError("This task ID already exists.", 409);
  const task: BoardTask = {
    id,
    project,
    text,
    ...(name ? { name } : {}),
    at: new Date().toISOString(),
    failures: [],
    ...(branch ? { branch } : {}),
    ...(target ? { target } : {}),
  };
  mkdirSync(path.dirname(file), { recursive: true });
  try {
    writeFileSync(
      path.join(deliveryStore(path.join(root, ray)), ".gitignore"),
      "*\n",
      { flag: "wx" },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  nameResults(root, ray, parent, [task], () =>
    atomicWrite(file, JSON.stringify(task)),
  );
  return task;
}

function taskText(value: unknown) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > 4000 || text.includes("\0"))
    throw new DeliveryError("Enter a task of up to 4,000 characters.");
  return text;
}

/** A task's title is edited in place (owner 7 Dec). Owner 8 Dec ("i just wanted to fix a typo"): editing the words keeps
 * the card's check, its run history and its lane; only an explicit Regenerate replaces the check. A card without a check
 * drops the check writer's failed draft or question about the old words, so the new words can be drafted. */
export function reviseInboxTask(task: BoardTask, value: unknown): BoardTask {
  const text = taskText(value);
  if (text === task.text) return task;
  return task.script
    ? { ...task, text }
    : {
        ...task,
        text,
        error: undefined,
        question: undefined,
        reason: undefined,
      };
}

/** The owner's answer to the check writer's question: appended to the task's details, and the check is written again. */
export function addTaskDetail(task: BoardTask, value: unknown): BoardTask {
  const detail = typeof value === "string" ? value.trim() : "";
  if (!detail || detail.length > 2000 || detail.includes("\0"))
    throw new DeliveryError("Enter a detail of up to 2,000 characters.");
  const details = [task.details, detail].filter(Boolean).join("\n");
  if (details.length > 8000)
    throw new DeliveryError(
      "This task has too much detail; edit its title instead.",
    );
  return {
    ...task,
    details,
    error: undefined,
    question: undefined,
    script: undefined,
    reason: undefined,
  };
}

export function taskColumn(task: BoardTask) {
  return laneTitle(taskLane(task));
}

export function isBoardTaskChecking(
  root: string,
  ray: string,
  project: string,
  id: string,
) {
  try {
    return markedProcess(fileFor(root, ray, project, id) + ".lock") > 0;
  } catch {
    return false;
  }
}
export async function withTaskCheck<T>(
  root: string,
  ray: string,
  project: string,
  id: string,
  action: (task: BoardTask) => Promise<T>,
  includeArchived = false,
) {
  boardTask(root, ray, project, id, includeArchived);
  const file = fileFor(root, ray, project, id),
    lock = file + ".lock";
  // The exclusive file covers checks started by different chat processes.
  const take = () => writeFileSync(lock, processMark(), { flag: "wx" });
  try {
    take();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    let owner = 0;
    try {
      owner = markedProcess(lock);
    } catch (readError) {
      if ((readError as NodeJS.ErrnoException).code !== "ENOENT")
        throw readError;
    }
    if (owner)
      throw new DeliveryError("This task's check is already running.", 409);
    rmSync(lock, { force: true });
    take();
  }
  try {
    return await action(boardTask(root, ray, project, id, includeArchived));
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Owner 25 Dec: why the board refuses this check for this card, or undefined (check-rule.ts). */
export function taskCheckRefusal(
  root: string,
  ray: string,
  task: Pick<BoardTask, "project" | "text">,
  script: string,
) {
  return checkRefusal(
    script,
    task.text,
    projectCodeRepository(root, ray, task.project) || path.join(root, ray),
  );
}
export function assertCheckAllowed(
  root: string,
  ray: string,
  task: Pick<BoardTask, "project" | "text">,
  script: string,
) {
  const refused = taskCheckRefusal(root, ray, task, script);
  if (refused) throw new DeliveryError(refused);
}

export function saveBoardTask(root: string, ray: string, task: BoardTask) {
  // Cards saved before 7 Dec may carry requirementCommit, a leftover of the old review flow; it is dropped on save.
  const { requirementCommit: _, ...next } = task as BoardTask & {
    requirementCommit?: string;
  };
  const file = fileFor(root, ray, task.project, task.id);
  const before = read<BoardTask>(file);
  if (next.script) {
    if (before?.script !== next.script || before.text !== next.text) {
      // A check saved before the rule keeps running until it is replaced; its card can still be reworded.
      const old =
        before?.script === next.script &&
        taskCheckRefusal(root, ray, before, before.script!);
      if (!old) assertCheckAllowed(root, ray, next, next.script);
    }
  }
  const save = () => atomicWrite(file, JSON.stringify(next));
  if ((before?.name || before?.text) !== (next.name || next.text))
    nameResults(
      root,
      ray,
      getBoardProject(root, ray, task.project),
      [next],
      save,
    );
  else save();
  return next as BoardTask;
}

/** The shell a check runs in: Git Bash on Windows (owner 7 Dec: a check is a plain bash command), bash elsewhere. */
export const CHECK_SHELL =
  process.env.BOARD_CHECK_SHELL ||
  (process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash");
/** A check gets this long, then it counts as could not run. */
export const CHECK_TIMEOUT_MS = 40_000;

/** A card's check is a bash command (owner 7 Dec; only a requirement about the tests passing runs a suite). It runs in the
 * project's repository; exit 0 passes, any other exit fails, and its output is kept as is. Exit 2 in the verdict means
 * the command could not run at all (no shell, or it ran out of time): the board keeps the last real verdict then. */
export async function runBoardValidation(
  script: string,
  cwd: string,
  agent?: string,
): Promise<TaskVerdict> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(JSX_AI_|.*(?:_API_KEY|_TOKEN|_SECRET)$)/i.test(key),
    ),
  );
  // A check runs on the Bun that runs the board, not on an older one that stands first in PATH.
  const PATH = Object.keys(env).find((key) => /^path$/i.test(key)) ?? "PATH";
  env[PATH] = [path.dirname(process.execPath), env[PATH]]
    .filter(Boolean)
    .join(path.delimiter);
  const started = Date.now();
  // The whole output is read (a test run prints its summary last) and its last 8,000 characters are kept.
  const watch = await watchCommand({ title: "A requirement check" });
  let result: Awaited<ReturnType<typeof spawnAsync>> | undefined;
  let stopped;
  try {
    result = await spawnAsync(CHECK_SHELL, ["-c", watch.before + script], {
      cwd,
      timeout: CHECK_TIMEOUT_MS,
      env: { ...env, ...watch.env },
      max: 4 * 1024 * 1024,
      onStart: watch.started,
    });
  } finally {
    // Do not release the worker before cleanup, even if starting the shell threw.
    ({ stopped } = await watch.ended(result?.status !== 0, true));
  }
  const ms = Date.now() - started;
  const why = stopped
    ? "The check " + memoryCause(stopped)
    : result.error &&
      (/ timed out$/.test(result.error.message)
        ? "The check ran longer than " +
          CHECK_TIMEOUT_MS / 1000 +
          " s and was stopped."
        : result.error.message);
  const output = [
    result.stdout.trimEnd(),
    result.stderr.trimEnd(),
    why ||
      (result.status == null && "The check was stopped before it finished."),
  ]
    .filter(Boolean)
    .join("\n")
    .trim()
    .slice(-8000);
  const exit =
    stopped || result.error || result.status == null
      ? 2
      : result.status === 0
        ? 0
        : 1;
  if (exit === 0 && agent) {
    const status = await spawnAsync("git", ["status", "--porcelain"], {
      cwd,
      timeout: 4000,
      max: 2000,
    });
    if (status.status !== 0 || status.stdout.trim()) {
      return {
        at: new Date().toISOString(),
        exit: 2,
        output:
          "The check passed. Commit the verified checkout changes and rerun it.",
        agent,
        ms,
      };
    }
  }
  const git = await spawnAsync("git", ["rev-parse", "HEAD"], {
    cwd,
    timeout: 4000,
    max: 1000,
  });
  return {
    at: new Date().toISOString(),
    exit,
    output,
    agent,
    ms,
    commit: git.status === 0 ? git.stdout.trim() : undefined,
  };
}

/** Whether a failing run comes from another checkout that does not have the work that passed yet. Only such a failure says
 * nothing about the requirement. A checkout that has that work, also under a new commit after a rebase, shows that it broke. */
export async function lacksPassedWork(
  task: Pick<BoardTask, "verdict">,
  verdict: TaskVerdict,
  cwd: string,
): Promise<boolean> {
  const passed = task.verdict;
  if (
    passed?.exit !== 0 ||
    !passed.commit ||
    verdict.exit !== 1 ||
    verdict.agent === passed.agent
  )
    return false;
  const git = (...args: string[]) =>
    spawnAsync("git", args, { cwd, timeout: 15_000, max: 1000 });
  const has = await git("merge-base", "--is-ancestor", passed.commit, "HEAD");
  if (has.status === 0) return false;
  const same = await git("cherry", "HEAD", passed.commit, passed.commit + "^");
  return same.status === 0 && same.stdout.startsWith("+");
}

export function applyBoardVerdict(
  task: BoardTask,
  verdict: TaskVerdict,
  /** From lacksPassedWork. */ lacksWork = false,
): BoardTask {
  if (lacksWork) return task;
  const runs = withRun(task, verdict);
  if (![0, 1].includes(verdict.exit)) {
    // Owner 8 Dec ("very long red message which is not even inside of any container"): the error is one line, why it
    // could not run (the run's last line: the time limit, the missing shell); the whole output stays in the run.
    const why = verdict.output?.trim().split(/\r?\n/).at(-1)?.trim() ?? "";
    return {
      ...task,
      runs,
      error: why
        ? why.length > 160
          ? why.slice(0, 159) + "…"
          : why
        : "Validation did not report a verdict. Retry the check.",
    };
  }
  const worked = [
    ...(task.runs ?? []),
    ...(task.verdict ? [task.verdict] : []),
    verdict,
  ].reduce((last, run) => (run.exit === 0 ? run.at : last), task.worked);
  const failures =
    verdict.exit === 1 && task.verdict?.exit !== 1
      ? [
          ...task.failures,
          { id: randomUUID(), at: verdict.at, output: verdict.output },
        ]
      : task.failures;
  return {
    ...task,
    verdict,
    failures,
    runs,
    ...(worked ? { worked } : {}),
    error: undefined,
    question: undefined,
  };
}
