/**
 * Checks after every turn (owner 6 Dec, revised the same night: "rerunning the same turn rarely helps"). When a project
 * agent's turn ends with a reply, the board runs every requirement of that project (the result's own check line, each
 * card that has a saved check) and records the results where the board
 * shows them: each card's lane, and the project's "after the last turn" line (lastTurnChecks). It never starts a turn
 * by itself: a failure is information for the owner, not a reason to spend another turn.
 *
 * Every check runs as a child process or on the spawn worker thread; the watcher only stats folders on the event loop.
 */
import { replyRuns } from "./process-identity.ts";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  applyBoardVerdict,
  lacksPassedWork,
  boardTasks,
  runBoardValidation,
  saveBoardTask,
  withTaskCheck,
} from "./board-tasks.ts";
import {
  parseCheckDeclaration,
  type CheckService,
  type CheckSpec,
} from "./checks.ts";
import { projectCodeRepository } from "./delivery-projects.ts";
import { readRayGoals } from "./goals.ts";
import { atomicWrite, spawnAsync } from "./harness/tasks.ts";
import {
  CHAT_ID,
  checkoutPath,
  getProjectChat,
  gitCommonDir,
  listProjectChats,
  prepareProjectCheckout,
} from "./harness/project-chats.ts";
import { projectNames } from "./projects.ts";
import { syncPlanCardsIfChanged } from "./plan-cards.ts";

export type Requirement = {
  name: string;
  declaration: string;
  run: () => Promise<{ pass: boolean; output: string }>;
};
export type CheckOutcome = {
  name: string;
  declaration: string;
  pass: boolean;
  output: string;
};
export type TurnCheckState = {
  /** The last turn whose end was handled. */
  checked?: string;
  at?: string;
  results?: { name: string; pass: boolean; line: string }[];
};
type Turn = {
  id: string;
  at: string;
  pid?: number;
  birth?: string;
  answer?: string;
  error?: string;
  endedAt?: string;
};

const chatsDir = (root: string, ray: string) =>
  path.join(root, ray, ".board", "harness", "chats");
const stateFile = (root: string, ray: string, id: string) =>
  path.join(chatsDir(root, ray), id, "turn-checks.json");
const emptyState = (): TurnCheckState => ({});
const firstLine = (text: string) =>
  text.trim().split(/\r?\n/)[0]?.slice(0, 120) ?? "";

export function readTurnCheckState(
  root: string,
  ray: string,
  id: string,
): TurnCheckState | undefined {
  try {
    return {
      ...emptyState(),
      ...JSON.parse(readFileSync(stateFile(root, ray, id), "utf8")),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    return emptyState();
  }
}
function writeState(
  root: string,
  ray: string,
  id: string,
  state: TurnCheckState,
) {
  atomicWrite(stateFile(root, ray, id), JSON.stringify(state));
}

/** The newest turn of a chat, found by file time so only one file is parsed. */
export function newestTurn(
  root: string,
  ray: string,
  id: string,
): Turn | undefined {
  const dir = path.join(chatsDir(root, ray), id, "turns");
  let best: { file: string; at: number } | undefined;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return undefined;
  }
  for (const name of names) {
    if (!name.endsWith(".json") || !CHAT_ID.test(name.slice(0, -5))) continue;
    try {
      const at = statSync(path.join(dir, name)).birthtimeMs || 0;
      if (!best || at > best.at) best = { file: name, at };
    } catch {}
  }
  if (!best) return undefined;
  try {
    return JSON.parse(readFileSync(path.join(dir, best.file), "utf8"));
  } catch {
    return undefined;
  }
}

/** Every requirement of one project: its result check and each card with a saved check. */
export function projectRequirements(
  root: string,
  ray: string,
  project: string,
  checks: CheckService,
  agent?: { id: string; checkout: string },
): Requirement[] {
  syncPlanCardsIfChanged(root, ray);
  const out: Requirement[] = [];
  const workspace = path.join(root, ray);
  const record = (id: string, spec: CheckSpec) => async () => {
    const r = await checks.runSpec(ray, id, spec);
    return { pass: r.status === "pass", output: r.output };
  };
  if (
    /^\d{1,12}$/.test(project) &&
    existsSync(path.join(workspace, "GOALS.md"))
  ) {
    const goal = readRayGoals(root, ray).goals.find((g) => g.id === project);
    if (goal?.off) return [];
    const declaration = (goal?.checkDeclarations ?? []).join("\n");
    const spec = parseCheckDeclaration(declaration);
    if (goal && spec && spec.kind !== "manual")
      out.push({
        name: "Result: " + goal.title,
        declaration,
        run: record(goal.id, spec),
      });
    // A plan line's own check line is its card's script (plan-cards.ts); the cards run below.
  }
  for (const task of boardTasks(root, ray, project)) {
    // A new branch is not merged yet, so only its own checkout has what its check looks for.
    if (!task.script || (task.branch && task.branch.chat !== agent?.id))
      continue;
    out.push({
      name: "Card: " + firstLine(task.text),
      declaration: "the card's saved validator",
      run: async () => {
        const cwd =
          agent && existsSync(path.join(agent.checkout, ".git"))
            ? agent.checkout
            : projectCodeRepository(root, ray, project) || workspace;
        return withTaskCheck(root, ray, project, task.id, async (current) => {
          const verdict = await runBoardValidation(
            current.script!,
            cwd,
            agent && cwd === agent.checkout ? agent.id : undefined,
          );
          const lacks = await lacksPassedWork(current, verdict, cwd);
          saveBoardTask(root, ray, applyBoardVerdict(current, verdict, lacks));
          return { pass: verdict.exit === 0, output: verdict.output };
        });
      },
    });
  }
  return out;
}

// All workspaces and chats take turns one requirement at a time. A slow project
// cannot reserve the next hundred slots. Preparation also uses this lane: a
// restart must not fan out into hundreds of git processes before checking.
let tail = Promise.resolve();
const activity = {
  limit: 1,
  waiting: 0,
  active: 0,
  peak: 0,
  completed: 0,
  shared: 0,
};
export const turnCheckActivity = () => ({ ...activity });
function inLane<T>(work: () => Promise<T>, check = false): Promise<T> {
  if (check) activity.waiting++;
  const job = tail.then(async () => {
    if (check) {
      activity.waiting--;
      activity.peak = Math.max(activity.peak, ++activity.active);
    }
    try {
      return await work();
    } finally {
      if (check) {
        activity.active--;
        activity.completed++;
      }
    }
  });
  tail = job.then(
    () => {},
    () => {},
  );
  return job;
}

// A dirty, missing or unreadable checkout never supplies another chat's result.
async function cleanHead(cwd: string) {
  const common = gitCommonDir(cwd);
  if (!common) return;
  const r = await spawnAsync(
    "git",
    ["status", "--porcelain=v2", "--branch", "--untracked-files=normal"],
    { cwd, timeout: 10000, max: 4096 },
  );
  if (
    r.status !== 0 ||
    !r.stdout
      .trimEnd()
      .split("\n")
      .every((line) => line.startsWith("# "))
  )
    return;
  const revision = /^# branch\.oid ([a-f0-9]+)$/m.exec(r.stdout)?.[1];
  if (revision) return common + ":" + revision;
}

export async function runRequirements(
  requirements: Requirement[],
  parallel = 1,
): Promise<CheckOutcome[]> {
  const out: CheckOutcome[] = new Array(requirements.length);
  let next = 0;
  const worker = async () => {
    while (next < requirements.length) {
      const i = next++,
        req = requirements[i]!;
      try {
        out[i] = {
          name: req.name,
          declaration: req.declaration,
          ...(await inLane(req.run, true)),
        };
      } catch (error) {
        out[i] = {
          name: req.name,
          declaration: req.declaration,
          pass: false,
          output: "The check could not run: " + (error as Error).message,
        };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(parallel, requirements.length) }, worker),
  );
  return out;
}

/** What a finished turn's checks leave behind. Pure: the tests drive it directly. Nothing is queued. */
export function recordOutcomes(
  prev: TurnCheckState,
  turnId: string,
  outcomes: CheckOutcome[],
): TurnCheckState {
  const results = outcomes.map((o) => ({
    name: o.name,
    pass: o.pass,
    line: o.output.trim().split(/\r?\n/).at(-1)?.slice(0, 200) ?? "",
  }));
  return { ...prev, checked: turnId, at: new Date().toISOString(), results };
}

/** The newest recorded turn-end checks of the chats that work on one project (shown on the project). */
export function lastTurnChecks(
  root: string,
  ray: string,
  project: string,
  chats = listProjectChats(root, ray),
): Pick<TurnCheckState, "at" | "results"> | undefined {
  let best: TurnCheckState | undefined;
  for (const chat of chats) {
    if (chat.projectId !== project) continue;
    const state = readTurnCheckState(root, ray, chat.id);
    if (state?.at && state.results?.length && (!best || state.at > best.at!))
      best = state;
  }
  return best && { at: best.at, results: best.results };
}

export function startTurnChecks(
  root: string,
  checks: CheckService,
  intervalMs = 2000,
) {
  if (!process.versions.bun) return;
  const seen = new Map<string, number>(),
    running = new Set<string>();
  type Batch = Map<string, Promise<CheckOutcome[] | undefined>>;
  const handle = async (
    ray: string,
    id: string,
    turn: Turn,
    prev: TurnCheckState,
    batch: Batch,
  ) => {
    const chat = getProjectChat(root, ray, id),
      project = chat.projectId!;
    const { checkout, head } = await inLane(async () => {
      const checkout = await prepareProjectCheckout(root, ray, chat).catch(() =>
        checkoutPath(root, ray, id),
      );
      return { checkout, head: await cleanHead(checkout) };
    });
    const requirements = () =>
      projectRequirements(root, ray, project, checks, { id, checkout });
    const save = (outcomes: CheckOutcome[]) =>
      writeState(root, ray, id, recordOutcomes(prev, turn.id, outcomes));
    // Only turns already finished in this very scan can share one fresh run.
    // A later reply (even at the same commit) may have changed a live service.
    const key = JSON.stringify([ray, project, head]);
    const pending = head && batch.get(key);
    if (pending) {
      const result = await pending;
      if (result && (await inLane(() => cleanHead(checkout))) === head) {
        activity.shared++;
        save(result);
        return;
      }
    }
    const run = async () => {
      const outcomes = await runRequirements(requirements());
      save(outcomes);
      if (head && (await inLane(() => cleanHead(checkout))) === head)
        return outcomes;
    };
    const result = run();
    if (head && !pending) batch.set(key, result);
    await result;
  };
  const tick = () => {
    const batch: Batch = new Map();
    for (const ray of projectNames(root)) {
      let ids: string[];
      try {
        ids = readdirSync(chatsDir(root, ray)).filter((id) => CHAT_ID.test(id));
      } catch {
        continue;
      }
      for (const id of ids) {
        const key = ray + "/" + id;
        if (running.has(key)) continue;
        let mtime: number;
        try {
          mtime = statSync(path.join(chatsDir(root, ray), id, "turns")).mtimeMs;
        } catch {
          continue;
        }
        if (seen.get(key) === mtime) continue;
        const state = readTurnCheckState(root, ray, id);
        const turn = newestTurn(root, ray, id);
        if (!state) {
          // First sight (board start or a new chat): earlier turns are history, not work to check.
          seen.set(key, mtime);
          writeState(root, ray, id, {
            ...emptyState(),
            checked:
              turn?.answer !== undefined || turn?.error ? turn.id : undefined,
          });
          continue;
        }
        if (!turn || turn.id === state.checked) {
          seen.set(key, mtime);
          continue;
        }
        if (turn.answer === undefined) {
          // Still running, or stopped without a reply: a turn that never replied is not checked.
          if (turn.error || (turn.pid && !replyRuns(turn))) {
            seen.set(key, mtime);
            writeState(root, ray, id, { ...state, checked: turn.id });
          }
          continue;
        }
        let chat;
        try {
          chat = getProjectChat(root, ray, id);
        } catch {
          seen.set(key, mtime);
          continue;
        }
        if (!chat.projectId) {
          seen.set(key, mtime);
          continue;
        }
        running.add(key);
        void handle(ray, id, turn, state, batch)
          .catch((error) => console.error("Turn checks:", ray, id, error))
          .finally(() => {
            running.delete(key);
            seen.delete(key);
          });
      }
    }
  };
  const timer = setInterval(() => {
    try {
      tick();
    } catch (error) {
      console.error("Turn checks:", error);
    }
  }, intervalMs);
  timer.unref?.();
  return { tick, stop: () => clearInterval(timer) };
}
