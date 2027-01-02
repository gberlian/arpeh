import { repositoryLink, repositoryPosition } from "../repository-link.ts";
import { resultRelative } from "../result-paths.ts";
import { branchReviews } from "./review-schedules.ts";
import { withFacts } from "./opening-blocks.ts";
import {
  boardFull,
  admitReply,
  backgroundRequest,
  forgetReply,
  noteReply,
  REPLIES_AT_ONCE,
  repliesRunning,
} from "./reply-limit.ts";
import {
  conversations,
  messageName,
  threadOf,
  threadText,
} from "../message-thread.ts";
import { findProjectItem, itemId, type ItemRef } from "../project-items.ts";
import { serviceCommand } from "../approved-services.ts";
import { processBirth, replyRuns } from "../process-identity.ts";
import {
  MAX_QUOTES,
  settleParts,
  withQuotes,
  type ChatQuote,
} from "../chat-quote-text.ts";
import { QuoteError, settleQuotes } from "./chat-quotes.ts";
import {
  pageNote,
  quoteSources,
  seenPage,
  type SeenPage,
} from "./page-seen.ts";
import { replyReader, settledText } from "./reply-access.ts";
import { repliesForAgent } from "../reply-embeds.ts";
import {
  replyRefs,
  withoutPointers,
  withoutReplies,
} from "../reply-embed-ref.ts";
import { traceText, traceValue, safePayload } from "./trace-privacy.ts";
import { readFile as readText } from "node:fs/promises";
import {
  changedCards,
  mainChange,
  type RequirementChange,
} from "./requirement-changes.ts";
import { statfsSync } from "node:fs";
import {
  depthReview,
  lengthReview,
  outsideReview,
  opinionReview,
  researched,
  reviews,
} from "./depth-review.ts";
import { isPersonal, passFollowUp } from "./personal-agent.ts";
import { missedRequestReview } from "./conversation-rules.ts";
import { followThrough } from "./follow-through.ts";
import { handOver } from "./hand-over.ts";
import { workerChannel } from "./interactive.ts";
import { messageSender, agentLabel, forwardedFrom } from "./message-sender.ts";
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  closeSync,
  openSync,
  readSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  boardProjects,
  getBoardProject,
  projectCodeRepository,
  projectMainBranch,
  projectMainRef,
  projectRepository,
  type DeliveryProject,
} from "../delivery-projects.ts";
import { parseRpm } from "../rpm.ts";
import { applySubscriptionEnv, subscriptionInUse } from "./subscriptions.ts";
import { providerOfModel } from "./model-catalog.ts";
import { quotaReading } from "./subscription-usage.ts";
import {
  readConfig,
  CLAUDE_CODE_EFFORTS,
  responsesEfforts,
  usesClaudeCode,
  type HarnessConfig,
  type ThinkingEffort,
} from "./provider.ts";
import { spawn, spawnSync } from "node:child_process";
import { chatConnection } from "./chat-models.ts";
import { subscriptionsKey } from "./chat-models.ts";
import {
  askedSubscriptions,
  availableForTurn,
  RECHECK,
  quotaOutOf,
  type RouteUpdate,
} from "./turn-routing.ts";
import { restartHold } from "./restart-hold.ts";
import type { RouteState } from "./turn-routing.ts";
import { killProcessTree, spawnAsync } from "./tasks.ts";
import { openCommandsNote, sweepCommands } from "./command-guard.ts";
import { memoryKills, memoryOut } from "./claude-code.ts";
import {
  capturedUsage,
  modelUsage,
  turnDetails,
  type RuntimeCapture,
} from "./turn-trace.ts";
import type { TurnRecord } from "./runner.tsx";
import {
  appendTurnRecord,
  contextHistory,
  parseContextFile,
  renderContextFile,
  replaceContextSection,
  compactTurnRecords,
  extract,
  type MessageAttachment,
} from "jsx-ai";
import { readWorkspaceSettings } from "../workspace-settings.ts";
import {
  conflictNote,
  mergeAgentBranch,
  readMerges,
  saveMerge,
  type MergeResult,
  withRepositoryLock,
} from "./agent-merge.ts";
import { configuredCodeRoot } from "../doc-build.ts";
import {
  HISTORY_NOTE,
  OLD_HISTORY_NOTE,
  updateHistoryIndex,
} from "./history-search.ts";
import {
  markOutsideSeen,
  outsideCommits,
  outsideCommitsSection,
  recordOwnCommits,
  turnCommitsFile,
  type OutsideCommits,
} from "./outside-commits.ts";
import {
  CONTEXT_MAX_CHARS,
  autoCompact,
  buildChatContext,
  chatBrief,
  contextPath,
  dropSetupHeader,
  ensureChatContext,
  messageHeading,
  oldConversation,
  seedFromChat,
  storedTurnRecord,
  writeContext,
  type StoredTurn,
} from "./chat-context.ts";
import {
  OWNER_WORK_LINE,
  projectChatPrompt,
  projectChatRequest,
} from "./project-chat-prompt.ts";
import { nextRequest, type RequestTokens } from "./request-preview.ts";
import {
  chatFileNote,
  chatImageAttachments,
  chatImageView,
  discardChatImages,
  saveChatImages,
  type ChatImage,
  type ChatImageUpload,
} from "./chat-images.ts";
import { taskToolTitle } from "../board-tasks.ts";
import { turnErrorSummary } from "./model-fetch.ts";
import { isDocument, turnProduced, type Changed } from "./turn-produced.ts";
import { archivedTopic, boardTask, boardTasks } from "../board-tasks.ts";
import { branchMerged, newBranch, waitsForYes } from "../branch-stage.ts";

export const CHAT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Card = {
  project: string;
  result: string;
  title: string;
  acceptance?: string;
};
/** Where a topic came from: who started it and, when it began at a message, only that message and its reply. */
export type ChatTopic = {
  /** The requirement card this topic is about (owner 26 Dec). */
  card?: string;
  /** The document this agent improves (owner 29 Dec). */
  item?: ItemRef;
  by?: string;
  author?: string;
  from?: {
    chat: string;
    turn: string;
    sender: string;
    text: string;
    reply?: string;
  };
};
export type ProjectChat = {
  /** A named topic of a project (owner 25 Dec). The project's first chat has none and is shown as General. */
  topic?: ChatTopic;
  id: string;
  title: string;
  createdAt: string;
  branch: string;
  base: string;
  card?: Card;
  model?: string;
  effort?: ThinkingEffort;
  projectId?: string;
  /** The workspace's own agent (owner 19 Dec): answers on the workspace page and forwards work to projects. */
  workspace?: true;
  /** Older chats saved a "lean" harness choice; every chat now uses the context file, so it is ignored. */
  harness?: "lean";
};
/** A turn the owner (or a session, through the stop command) stopped: who, when, and the steps that had run. */
export type TurnStop = {
  by: string;
  at: string;
  ran: string[];
  killed?: boolean;
};
type Turn = RouteState & {
  keepModel?: boolean;
  /** Its process goes on when the board restarts (hand-over.ts). */
  outlives?: true;
  /** A decision answer the owner gave. */ byOwner?: true;
  /** Its words were changed while it waited. */ edited?: Edited;
  /** Its file name in the queue, so a turn that goes back there keeps its place. */ place?: string;
  author?: string;
  id: string;
  at: string;
  text: string;
  pid?: number;
  /** When that program was born (process-identity.ts). */
  birth?: string;
  answer?: string;
  error?: string;
  model?: string;
  effort?: ThinkingEffort;
  provider?: TurnRecord["provider"];
  auth?: TurnRecord["auth"];
  endedAt?: string;
  source?: "restart" | "event";
  resumedBy?: string;
  /** Set when its AI program was ended because memory ran out; the board continues it. */ memoryOut?: true;
  continuedFrom?: string;
  originTurn?: string;
  stopped?: TurnStop;
  images?: ChatImage[];
  /** Parts of earlier messages it answers, never the writer's own words. */ quotes?: ChatQuote[];
  /** The page the person was looking at, for their personal agent. */ seen?: SeenPage;
  /** The message it carries on from, in the same chat. */ follows?: string;
  /** The person who wrote it, when not the owner. */ by?: string;
  ownerAccess?: true;
  /** Sent from the workspace view's own chat. */ via?: "workspace";
  /** It used the research tool, and its reply was checked for opinions and missing sources before it was sent. */
  researched?: true;
};
export type ChatTrace = Pick<TurnRecord, "provider" | "auth" | "model"> & {
  ms?: number;
  usage?: TurnRecord["usage"];
  reason?: import("jsx-ai").AgentStopReason;
  /** Set when more than one model answered: the sum of its requests at their own rates, null when one is unknown. */
  estimate?: number[] | null;
  toolExecution?: "inside-codex-turn" | "after-runtime-response";
  steps: {
    index: number;
    ms?: number;
    modelStartedMs?: number;
    modelMs?: number;
    responseText?: string;
    capture: RuntimeCapture;
    rawVersion?: string;
    responsesApi?: boolean;
    /** The model response's own usage, for the step's token line and cost (owner 7 Dec). */
    modelTokens?: TurnRecord["usage"];
    model?: string;
    provider?: string;
  }[];
};
export type ChatEvent =
  | {
      kind: "start";
      id: string;
      at?: string;
      name: string;
      input: unknown;
      step?: number;
      title?: string;
    }
  | {
      kind: "end";
      id: string;
      at?: string;
      durationMs?: number;
      output: string;
      failed: boolean;
      /** full output length */ size?: number;
      /** Pictures the tool returned, kept in chat-images (owner 20 Dec). */ images?: {
        file: string;
        name: string;
      }[];
    }
  /** Owner 10 Dec: what the model said with a step that also called tools, shown above that step's tools in the chat. */
  | { kind: "say"; id: string; at?: string; step?: number; text: string };

export class ChatError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const chatRoot = (root: string, ray: string) =>
  path.join(root, ray, ".board", "harness", "chats");
const directory = (root: string, ray: string, id: string) =>
  path.join(chatRoot(root, ray), id);
export const checkoutPath = (root: string, ray: string, id: string) =>
  path.join(directory(root, ray, id), "checkout");
const turnFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".json");
const eventFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".jsonl");
const traceFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".trace.json");
/** Owner 23 Dec ("why its taking so long to load any page"): a trace holds every request a turn sent, 7 MB on average. The
 * chat needs only its model, time and token use, so those are kept beside it and the trace is read when a turn is opened. */
export type TraceFacts = Pick<
  ChatTrace,
  "provider" | "auth" | "model" | "ms" | "usage" | "estimate"
>;
const factsFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".facts.json");
const factsOf = ({
  provider,
  auth,
  model,
  ms,
  usage,
  estimate,
}: ChatTrace): TraceFacts => ({ provider, auth, model, ms, usage, estimate });
function traceFacts(dir: string, id: string): TraceFacts | undefined {
  const kept = read<TraceFacts>(factsFile(dir, id));
  if (kept) return kept;
  const trace = read<ChatTrace>(traceFile(dir, id));
  if (!trace) return;
  save(factsFile(dir, id), factsOf(trace));
  return factsOf(trace);
}
/** Owner 23 Dec (turn details timed out): nearly all of a trace is the raw requests and responses. Its steps without them are
 * kept beside it, so turn details opens from a few KB and reads the trace only for one step's raw data. */
type TraceSteps = Omit<ChatTrace, "steps"> & {
  steps: Omit<ChatTrace["steps"][number], "capture">[];
};
// A running worker replaces one sanitized capture and the small index, never the whole growing trace.
const runningCapture = (dir: string, id: string, index: number) =>
  path.join(dir, "turns", id + ".capture-" + index + ".json");
const stepsFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".steps.json");
const stepsOf = (trace: ChatTrace): TraceSteps => ({
  ...trace,
  steps: (trace.steps ?? []).map(({ capture, ...step }) => ({
    ...step,
    modelTokens: step.modelTokens ?? capturedUsage(capture?.response),
  })),
});
function traceSteps(dir: string, id: string): TraceSteps | undefined {
  const kept = read<TraceSteps>(stepsFile(dir, id));
  if (kept) return kept;
  const trace = read<ChatTrace>(traceFile(dir, id));
  if (!trace) return;
  const steps = stepsOf(trace);
  save(stepsFile(dir, id), steps);
  return steps;
}
/** Owner 20 Dec: what a turn changed (merged files, Result files), for the links under its reply. */
const changedFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".changed.jsonl");
function readChanged(dir: string, id: string): Changed[] {
  try {
    return readFileSync(changedFile(dir, id), "utf8")
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as Changed];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}
/** The turn a workspace agent's request started in a project's chat, found by its text. */
function forwardedTurn(
  root: string,
  ray: string,
  projectId: string,
  text: string,
) {
  for (const id of entries(chatRoot(root, ray)).filter((id) =>
    CHAT_ID.test(id),
  )) {
    const dir = directory(root, ray, id),
      chat = activeChat(root, ray, dir);
    if (chat?.projectId !== projectId || chat.workspace) continue;
    const found = getTurns(dir).find((t) => t.text === text);
    if (found) return found.id;
  }
}
/** Owner 21 Dec: which files a merge added and deleted (the rest it edited), and its commits, so a reply's document
 * links say what the turn did and open History at that change. */
export function changeKinds(repo: string, from?: string, to?: string) {
  if (!from || !to) return {};
  const git = (args: string[]) =>
    spawnSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      timeout: 15_000,
      windowsHide: true,
    }).stdout ?? "";
  const added: string[] = [],
    deleted: string[] = [];
  for (const line of git([
    "diff",
    "--name-status",
    "--no-renames",
    from,
    to,
  ]).split("\n")) {
    const [kind, file] = line.split("\t");
    if (file && kind === "A") added.push(file);
    else if (file && kind === "D") deleted.push(file);
  }
  return {
    added,
    deleted,
    from,
    to,
    commits: git(["rev-list", from + ".." + to])
      .split("\n")
      .filter(Boolean)
      .slice(0, 200),
  };
}
/** Notes files a merge brought to main against the chat's running turn. */
function noteChanged(dir: string, entry: Changed) {
  const turn = getTurns(dir).at(-1);
  if (turn && busy(turn))
    appendFileSync(changedFile(dir, turn.id), JSON.stringify(entry) + "\n");
}
/** Owner 31 Dec: documents belong to the workspace. Notes the dated ones this turn wrote in its repository. Other chats
 * write there at the same time, so one counts only when a step of this turn names it. */
export function noteWorkspaceDocuments(
  root: string,
  ray: string,
  dir: string,
  turnId: string,
  since: number,
) {
  const steps = eventFile(dir, turnId);
  if (!existsSync(steps)) return;
  const named = readFileSync(steps, "utf8")
      .split("\n")
      .filter((line) => line.includes('"kind":"start"'))
      .join("\n"),
    files: string[] = [],
    added: string[] = [];
  for (const folder of ["docs/reports", "docs/research"])
    for (const name of entries(path.join(root, ray, folder))) {
      if (!/^\d{4}-\d{2}-\d{2}-.+\.md$/.test(name) || !named.includes(name))
        continue;
      const st = statSync(path.join(root, ray, folder, name), {
        throwIfNoEntry: false,
      });
      if (!st?.isFile() || st.mtimeMs < since) continue;
      files.push(folder + "/" + name);
      if (st.birthtimeMs >= since) added.push(folder + "/" + name);
    }
  if (files.length)
    appendFileSync(
      changedFile(dir, turnId),
      JSON.stringify({ workspace: true, files, added, deleted: [] }) + "\n",
    );
}
/** Notes the project's Result files written since the turn began. */
function noteResultChanges(
  root: string,
  ray: string,
  dir: string,
  projectId: string,
  turnId: string,
  since: number,
) {
  const base = path.join(root, ray, resultRelative(root, ray, projectId)),
    found: string[] = [];
  const walk = (rel: string, depth: number) => {
    for (const name of entries(path.join(base, rel))) {
      if (name.startsWith(".") || name === "node_modules") continue;
      const r = rel ? rel + "/" + name : name,
        st = statSync(path.join(base, r), { throwIfNoEntry: false });
      if (st?.isDirectory()) {
        if (depth < 3) walk(r, depth + 1);
      } else if (st && st.mtimeMs >= since) found.push(r);
    }
  };
  walk("", 0);
  if (found.length)
    appendFileSync(
      changedFile(dir, turnId),
      JSON.stringify({ result: found.slice(0, 20) }) + "\n",
    );
}
const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};
/** Owner 20 Dec: the pictures a tool returned, for its step in turn details. Turns before 20 Dec kept only the path,
 * so their picture shows while the file is still in the workspace. */
function toolImages(
  root: string,
  ray: string,
  id: string,
  start: Extract<ChatEvent, { kind: "start" }>,
  end?: ChatEvent,
) {
  if (end?.kind !== "end" || end.failed) return undefined;
  if (end.images?.length)
    return end.images.map((image) => ({
      src:
        (isPersonal(root)
          ? "/api/personal"
          : "/api/rays/" + encodeURIComponent(ray)) +
        "/chat-images/" +
        encodeURIComponent(image.file),
      name: image.name,
    }));
  if (start.name !== "view_image") return undefined;
  const workspace = path.join(root, ray),
    file = path.resolve(
      checkoutPath(root, ray, id),
      String((start.input as { path?: unknown } | null)?.path ?? ""),
    );
  const mime = IMAGE_MIME[path.extname(file).toLowerCase()],
    rel = path.relative(workspace, file);
  if (!mime || !rel || rel.startsWith("..") || path.isAbsolute(rel))
    return undefined;
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > 5 * 1024 * 1024) return undefined;
    return [
      {
        src:
          "data:" + mime + ";base64," + readFileSync(file).toString("base64"),
        name: path.basename(file),
      },
    ];
  } catch {
    return undefined;
  }
}
/** The running commands' last output lines while the turn works (turn-progress.ts LiveOutput; owner 7 Dec). */
const liveFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".live.json");
const outputFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".output.json");
export function saveProgress(
  dir: string,
  id: string,
  map: import("./turn-progress").LiveMap,
) {
  const brief: typeof map = {},
    output: Record<string, string> = {};
  for (const [key, { detail, ...entry }] of Object.entries(map)) {
    brief[key] = entry;
    if (detail) output[key] = detail;
  }
  for (const [file, data] of [
    [liveFile, brief],
    [outputFile, output],
  ] as const) {
    if (Object.keys(data).length) save(file(dir, id), data);
    else rmSync(file(dir, id), { force: true });
  }
}
function liveCommands(dir: string, id: string) {
  return read<Record<string, string>>(outputFile(dir, id)) ?? {};
}

/** A request to stop a running turn; the turn's process acknowledges it by adding `ack` (owner 7 Dec). */
const stopFile = (dir: string, id: string) =>
  path.join(dir, "turns", id + ".stop.json");
type StopRequest = { at: string; by: string; ack?: string };
function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
function save(file: string, data: unknown) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}
/** Below this a reply cannot save its work: on 27 Dec a full disk ended three replies without an answer. */
const DISK_FLOOR = 200 * 1024 * 1024;
export const disk = { checked: 0, full: false, seen: 0 };
/** Whether the disk that holds the chats is full; asked at most every 5 s. */
export function diskFull(dir: string, now = Date.now()) {
  if (now - disk.checked < 5000) return disk.full;
  disk.checked = now;
  try {
    const { bavail, bsize } = statfsSync(dir);
    disk.full = bavail * bsize < DISK_FLOOR;
  } catch {
    disk.full = false;
  }
  if (disk.full) disk.seen = now;
  return disk.full;
}
const noRoom = (error: unknown) =>
  (error as NodeJS.ErrnoException)?.code === "ENOSPC" ||
  /ENOSPC|no space left/i.test(String((error as Error)?.message ?? error));
/** A record of the work may be missing after a full disk; the reply itself goes on. */
function unlessFull(write: () => void) {
  try {
    write();
  } catch (error) {
    if (!noRoom(error)) throw error;
    console.warn("The disk is full; a record of this reply was not saved.");
  }
}
const appendUnlessFull = (file: string, text: string) =>
  unlessFull(() => appendFileSync(file, text));
/** A finished reply waits for free space instead of being lost. */
async function saveWhenRoom(file: string, data: unknown, waitMs = 1_800_000) {
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      return save(file, data);
    } catch (error) {
      if (!noRoom(error) || Date.now() > until) throw error;
      await Bun.sleep(5000);
    }
  }
}
function entries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
/** Owner 7 Dec: git's raw output (progress such as "Updating files: 28% (1057/3658)", hints) never reaches the page.
 * A failure reads as one plain line: what failed, and git's own fatal or error line when it gave one. */
export function plainGitError(stderr: string, what = "Git command failed") {
  const line = stderr
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => /^(fatal|error):/i.test(l))
    .at(-1);
  return line
    ? what + ": " + line.replace(/^(fatal|error):\s*/i, "")
    : what + ".";
}
async function git(dir: string, args: string[]) {
  const r = await spawnAsync("git", args, {
    cwd: dir,
    timeout: 30_000,
    max: 3000,
  });
  if (r.status !== 0)
    throw new ChatError(
      r.error ? "Git did not finish in time." : plainGitError(r.stderr),
      409,
    );
  return r.stdout.trim();
}

const preparingDir = (root: string, ray: string) =>
  path.join(root, ray, ".board", "harness", "preparing");
/** Working copies being made right now, by project (or chat) ID, with git's progress in percent. */
export function preparingProjects(
  root: string,
  ray: string,
): Record<string, { percent: number; at: string }> {
  const out: Record<string, { percent: number; at: string }> = {};
  for (const name of entries(preparingDir(root, ray))) {
    if (!name.endsWith(".json")) continue;
    const item = read<{ percent: number; at: string }>(
      path.join(preparingDir(root, ray), name),
    );
    if (item && Date.now() - Date.parse(item.at) < 30 * 60_000)
      out[name.slice(0, -5)] = item;
  }
  return out;
}
/** git worktree add, reporting its progress ("Updating files: 70%") in .board/harness/preparing/<key>.json, which the
 * page shows as "Preparing working copy · 70%". A large repository may take minutes. One at a time in a repository: git
 * refuses to add one while it reads another that is only half made. */
async function addWorktree(
  root: string,
  ray: string,
  key: string,
  repo: string,
  args: string[],
) {
  const file = path.join(preparingDir(root, ray), key + ".json"),
    at = new Date().toISOString();
  mkdirSync(path.dirname(file), { recursive: true });
  save(file, { percent: 0, at });
  let percent = 0,
    stderr = "";
  try {
    const add = () =>
      new Promise<number | null>((resolve) => {
        const child = spawn("git", ["worktree", "add", ...args], {
          cwd: repo,
          windowsHide: true,
          stdio: ["ignore", "ignore", "pipe"],
        });
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve(null);
        }, 15 * 60_000);
        child.stderr.on("data", (chunk: Buffer) => {
          stderr = (stderr + chunk.toString("utf8")).slice(-4000);
          const all = [...stderr.matchAll(/(\d{1,3})%/g)],
            next = all.length ? Math.min(100, Number(all.at(-1)![1])) : percent;
          if (next !== percent) {
            percent = next;
            try {
              save(file, { percent, at });
            } catch {}
          }
        });
        child.once("error", () => {
          clearTimeout(timer);
          resolve(null);
        });
        child.once("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
    const status = await withRepositoryLock(
      repo,
      "worktree",
      new ChatError(
        "Other working copies of this project are still being prepared. Try again in a moment.",
        409,
      ),
      add,
      15 * 60_000,
    );
    if (status !== 0)
      throw new ChatError(
        plainGitError(stderr, "Could not prepare the working copy"),
        409,
      );
  } finally {
    rmSync(file, { force: true });
  }
}

/** The repository a project's agent works in: the project's own (a delivery project's repository, or a numbered
 * project's entry in .board/project-repos.json), else the workspace. Any project ID, numbered or not (7 Dec: project 5's
 * agent got a checkout of the workspace while its repository was C:/Code/arpe-site). */
export function projectAgentRepository(
  root: string,
  ray: string,
  project: string,
) {
  return projectCodeRepository(root, ray, project);
}

/** The shared Git folder (.git of the main working tree) behind a working tree, read from files: a worktree's .git file
 * points at <repo>/.git/worktrees/<name>, whose commondir names the shared folder. */
export function gitCommonDir(dir: string): string | undefined {
  try {
    const dotGit = path.join(dir, ".git");
    if (statSync(dotGit).isDirectory()) return realpathSync.native(dotGit);
    const gitdir = path.resolve(
      dir,
      /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))![1]!.trim(),
    );
    let common = gitdir;
    try {
      common = path.resolve(
        gitdir,
        readFileSync(path.join(gitdir, "commondir"), "utf8").trim(),
      );
    } catch {}
    return realpathSync.native(common);
  } catch {
    return undefined;
  }
}

/** Whether a checkout belongs to a repository (the same shared Git folder). */
export function checkoutOfRepository(checkout: string, repo: string) {
  const a = gitCommonDir(checkout),
    b = gitCommonDir(repo);
  const norm = (p: string) =>
    process.platform === "win32" ? p.toLowerCase() : p;
  return !!a && !!b && norm(a) === norm(b);
}

/** Moves a checkout aside by renaming it; it stays a working tree of its old repository with its branch and uncommitted
 * edits. Never `git worktree remove --force`, which follows junctions such as node_modules (23 Nov: it wiped the live proxy). */
export async function setCheckoutAside(checkout: string) {
  const backup =
    checkout +
    "-old-" +
    new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const common = gitCommonDir(checkout);
  const main =
    common && path.basename(common) === ".git"
      ? path.dirname(common)
      : undefined;
  if (main && !samePath(main, checkout)) {
    try {
      await git(main, ["worktree", "move", checkout, backup]);
      return backup;
    } catch {}
  }
  renameSync(checkout, backup);
  if (main && !samePath(main, backup))
    await git(main, ["worktree", "repair", backup]).catch(() => {});
  return backup;
}

/** The chat's checkout of its own project's repository (one agent per project), made or re-made before a turn. */
export async function prepareProjectCheckout(
  root: string,
  ray: string,
  chat: ProjectChat,
) {
  const project = chat.projectId,
    checkout = checkoutPath(root, ray, chat.id);
  const repo = project && projectAgentRepository(root, ray, project);
  // The workspace agent reads and continues the newest documents: its checkout follows the workspace's branch.
  if (
    chat.workspace &&
    !isPersonal(root) &&
    existsSync(path.join(checkout, ".git")) &&
    !samePath(path.join(root, ray), checkout) &&
    checkoutOfRepository(checkout, path.join(root, ray))
  )
    await git(path.join(root, ray), ["rev-parse", "HEAD"])
      .then((head) => git(checkout, ["merge", "--ff-only", head]))
      .catch(() => {});
  // A delivery project made before repositories were provisioned works in the chat's own checkout.
  if (!repo || (existsSync(checkout) && samePath(repo, checkout)))
    return checkout;
  const pair = repositoryLink(root, ray, project!);
  if (
    pair?.side === "local" &&
    pair.retiredTip &&
    (await git(repo, ["rev-parse", projectMainRef(root, ray, project!)])) ===
      pair.retiredTip
  ) {
    throw new ChatError(
      "Select the linked branch before working on this project.",
      409,
    );
  }
  const head = await git(repo, [
    "rev-parse",
    "--verify",
    projectMainRef(root, ray, project!),
  ]);
  if (existsSync(checkout) && !checkoutOfRepository(checkout, repo)) {
    // The project's repository changed, or the checkout was made from the workspace (7 Dec): set the old checkout aside
    // and make a new one from the project's repository before this turn, with no restart.
    await setCheckoutAside(checkout);
  }
  if (!existsSync(path.join(checkout, ".git"))) {
    mkdirSync(path.dirname(checkout), { recursive: true });
    const branch = chat.branch;
    const exists = await git(repo, [
      "rev-parse",
      "--verify",
      "--quiet",
      "refs/heads/" + branch,
    ]).then(
      () => true,
      () => false,
    );
    await addWorktree(
      root,
      ray,
      project,
      repo,
      exists ? [checkout, branch] : ["-b", branch, checkout, head],
    );
    // The chat records its base in this repository.
    const file = path.join(directory(root, ray, chat.id), "chat.json"),
      saved = read<ProjectChat>(file);
    if (saved)
      save(file, {
        ...saved,
        base: exists ? await git(checkout, ["rev-parse", "HEAD"]) : head,
      });
  } else if (!(await git(checkout, ["status", "--porcelain"]))) {
    // An explicitly retired local tip must never be replayed into the new shared lineage.
    // Only start a fresh branch for an exact clean match. Keep the old branch as history.
    if (
      pair?.side === "local" &&
      pair.retiredTip &&
      pair.retiredTip !== head &&
      (await git(checkout, ["rev-parse", "HEAD"])) === pair.retiredTip
    ) {
      const branch = "apetown-chat/" + chat.id + "-linked";
      const file = path.join(directory(root, ray, chat.id), "chat.json");
      const saved = read<ProjectChat>(file);
      if (!saved) throw new ChatError("Could not locate this branch.", 409);
      await git(checkout, [
        "switch",
        "--no-overwrite-ignore",
        "-c",
        branch,
        head,
      ]);
      save(file, { ...saved, branch, base: head });
      return checkout;
    }
    // The chat may already have its own commits. Keep them when it needs to rebase.
    await git(checkout, ["merge", "--ff-only", head]).catch(() => {});
  }
  return checkout;
}

/** Owner 7 Dec: the agent merges its own branch. At the end of a turn (and when it calls merge) the chat's checkout of
 * its project is committed, rebased onto the repository's main branch and fast-forwarded into it (agent-merge.ts).
 * Returns the outcome (none for a chat without a separate checkout); it is kept in the chat's merge.json. */
export async function mergeChatProjects(
  root: string,
  ray: string,
  id: string,
  summary: string,
): Promise<MergeResult[]> {
  const chat = getProjectChat(root, ray, id),
    dir = directory(root, ray, id);
  const results: MergeResult[] = [],
    hold = waitsForYes(newBranch(root, ray, chat));
  for (const project of chat.projectId ? [chat.projectId] : []) {
    const repo = projectAgentRepository(root, ray, project),
      checkout = checkoutPath(root, ray, chat.id);
    if (
      !repo ||
      !existsSync(path.join(checkout, ".git")) ||
      samePath(repo, checkout) ||
      !checkoutOfRepository(checkout, repo)
    )
      continue;
    const result = await mergeAgentBranch({
      repo,
      checkout,
      summary,
      project,
      hold,
      mainBranch: projectMainBranch(root, ray, project),
      docs: {
        workspace: path.join(root, ray),
        repoName: path.basename(repo),
        opts: { codeRoot: configuredCodeRoot() },
      },
    });
    if (
      result.status !== "nothing" ||
      readMerges(dir)[project]?.status !== "nothing"
    )
      saveMerge(dir, project, result);
    // The agent's own commits never show as "commits by others" at the start of its next turn.
    if (result.status === "merged" && result.from && result.to)
      await recordOwnCommits(dir, repo, result.from, result.to).catch(() => {});
    if (result.status === "merged" && result.files?.length)
      noteChanged(dir, {
        project,
        files: result.files.slice(0, 200),
        ...changeKinds(repo, result.from, result.to),
      });
    results.push(result);
  }
  if (
    !hold &&
    results.every(({ status }) => status === "merged" || status === "nothing")
  )
    await branchMerged(root, ray, chat);
  const repo = path.join(root, ray),
    checkout = checkoutPath(root, ray, chat.id);
  // Owner 29 Dec: findings of the workspace agent become a document of the workspace, linked under its reply.
  if (
    chat.workspace &&
    !isPersonal(root) &&
    existsSync(path.join(checkout, ".git")) &&
    !samePath(repo, checkout) &&
    checkoutOfRepository(checkout, repo)
  ) {
    const result = await mergeAgentBranch({
      repo,
      checkout,
      summary,
      documentsOnly: true,
    });
    if (
      result.status !== "nothing" ||
      (readMerges(dir).workspace?.status ?? "nothing") !== "nothing"
    )
      saveMerge(dir, "workspace", result);
    if (result.status === "merged" && result.files?.length)
      noteChanged(dir, {
        workspace: true,
        files: result.files.slice(0, 200),
        ...changeKinds(repo, result.from, result.to),
      });
    results.push(result);
  }
  return results;
}

/** Git prints long Windows paths (a long username); a workspace under the temp folder may be named by its 8.3 short form
 * (NAME~1). realpathSync keeps the short form, realpathSync.native expands it. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => {
    const r = realpathSync.native(p);
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

export async function createProjectChat(
  root: string,
  ray: string,
  body: {
    title?: unknown;
    result?: unknown;
    index?: unknown;
    model?: string;
    effort?: ThinkingEffort;
    workspace?: boolean;
    topic?: ChatTopic;
  },
  project?: DeliveryProject,
) {
  if (!readConfig(root, ray))
    throw new ChatError("Connect an AI account for this workspace first.", 409);
  const source =
    (project && projectRepository(root, ray, project.id)) ||
    path.join(root, ray);
  // The agent's checkout comes from the project's own repository (numbered projects map theirs in project-repos.json).
  const repository =
    (project && projectAgentRepository(root, ray, project.id)) || source;
  let card: Card | undefined;
  if (body.result !== undefined || body.index !== undefined) {
    const rpm = parseRpm(
      readFileSync(path.join(source, "GOALS.md"), "utf8"),
      ray,
    );
    const result = rpm.results.find((r) => r.id === body.result);
    const step = result?.steps.find((s) => s.index === body.index);
    if (!result || !step)
      throw new ChatError("This card is no longer on the board.", 404);
    card = {
      project: result.title,
      result: result.id,
      title: step.text,
      acceptance: step.acceptance,
    };
  }
  const title =
    (body.topic ? undefined : project?.title) ??
    (typeof body.title === "string" ? body.title.trim() : card?.title || "");
  if (!title || title.length > 160)
    throw new ChatError("Enter a chat name of up to 160 characters.");
  if (body.workspace && !project) await ensureWorkspaceRepository(repository);
  const top = await git(repository, ["rev-parse", "--show-toplevel"]).catch(
    () => "",
  );
  if (!top || !samePath(top, repository)) {
    throw new ChatError(
      "Agent chats need a Git repository in this workspace.",
      409,
    );
  }
  const base = await git(repository, [
    "rev-parse",
    "--verify",
    project ? projectMainRef(root, ray, project.id) : "HEAD",
  ]).catch(() => {
    throw new ChatError(
      "Make the first Git commit in this workspace before starting an agent chat.",
      409,
    );
  });
  const id =
      project && !body.topic && CHAT_ID.test(project.id)
        ? project.id
        : body.workspace
          ? workspaceAgentId(ray)
          : randomUUID(),
    branch = "apetown-chat/" + id;
  const dir = directory(root, ray, id),
    checkout = checkoutPath(root, ray, id);
  mkdirSync(path.join(dir, "turns"), { recursive: true });
  try {
    try {
      writeFileSync(path.join(chatRoot(root, ray), ".gitignore"), "*\n", {
        flag: "wx",
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    await addWorktree(
      root,
      ray,
      (!body.topic && project?.id) || id,
      repository,
      ["-b", branch, checkout, base],
    );
    const chat: ProjectChat = {
      id,
      title,
      createdAt: new Date().toISOString(),
      branch,
      base,
      card,
      model: body.model,
      effort: body.effort,
      projectId: project?.id,
      ...(body.workspace ? { workspace: true as const } : {}),
      ...(body.topic ? { topic: body.topic } : {}),
    };
    save(path.join(dir, "chat.json"), chat);
    return chat;
  } catch (error) {
    // The checkout was just made and is clean: a plain remove, never --force (junctions).
    await git(repository, ["worktree", "remove", checkout]).catch(() => {});
    await git(repository, ["branch", "-D", branch]).catch(() => {});
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

/** Both discovery and direct access by a saved chat id use the same rule. */
function activeChat(root: string, ray: string, dir: string) {
  const chat = read<ProjectChat>(path.join(dir, "chat.json"));
  return chat && !archivedTopic(path.join(root, ray), chat) ? chat : undefined;
}

export function getProjectChat(
  root: string,
  ray: string,
  id: string,
): ProjectChat {
  const chat =
    CHAT_ID.test(id) && activeChat(root, ray, directory(root, ray, id));
  if (!chat) throw new ChatError("Chat not found.", 404);
  return chat;
}
export function updateProjectChatModel(
  root: string,
  ray: string,
  id: string,
  model: string,
  effort?: ThinkingEffort,
) {
  const chat = { ...getProjectChat(root, ray, id), model, effort };
  save(path.join(directory(root, ray, id), "chat.json"), chat);
  return { model, effort };
}

/** The workspace's old one-agent conversation, folded into each chat's first context file (owner 6 Dec). */
export const oldConversationFile = (root: string, ray: string) =>
  path.join(root, ray, ".board", "harness", "turns.jsonl");

function chatTurnRecords(dir: string) {
  return getTurns(dir)
    .filter((turn) => !busy(turn))
    .map((turn) =>
      storedTurnRecord(
        turn,
        readEvents(dir, turn.id),
        read<ChatTrace>(traceFile(dir, turn.id)),
      ),
    );
}

/** The chat's context file: the one Markdown document the model sees with each new message. Written from the chat's
 * stored turns (and the workspace's old conversation) the first time it is read. */
export function readChatContext(root: string, ray: string, id: string) {
  const chat = getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  const text = ensureChatContext(dir, () =>
    seedFromChat(
      dir,
      chat,
      chatTurnRecords(dir),
      chat.topic ? undefined : oldConversation(oldConversationFile(root, ray)),
    ),
  );
  // Owner 7 Dec: workspace, project, repository, branch and checkout are in the system text (chatSetup); files written
  // before then carried them as a header and a "Chat: <title>" Brief, dropped here the first time they are read.
  const next = dropSetupHeader(text);
  if (next !== text) writeContext(dir, next);
  return next;
}

export function saveChatContext(
  root: string,
  ray: string,
  id: string,
  value: unknown,
) {
  getProjectChat(root, ray, id);
  if (typeof value !== "string" || value.includes("\0"))
    throw new ChatError("Send the context as text.");
  if (value.length > CONTEXT_MAX_CHARS)
    throw new ChatError(
      "Keep the context under " +
        CONTEXT_MAX_CHARS.toLocaleString("en") +
        " characters.",
    );
  const text = value.replace(/\r\n/g, "\n").trimEnd() + "\n";
  writeContext(directory(root, ray, id), text);
  return { chars: text.length };
}

export function readChatMemory(root: string, ray: string, id: string) {
  return parseContextFile(readChatContext(root, ray, id)).memory;
}

export function writeChatMemory(
  root: string,
  ray: string,
  id: string,
  value: unknown,
) {
  if (typeof value !== "string" || value.length > 12000 || value.includes("\0"))
    throw new ChatError("Write up to 12,000 characters of memory.");
  const text = value.trim();
  writeContext(
    directory(root, ray, id),
    replaceContextSection(readChatContext(root, ray, id), "memory", text),
  );
  return text;
}

/** checkpoint: the agent rewrites its working memory and compacts older turn records of its own context file. */
export function checkpointChatContext(
  root: string,
  ray: string,
  id: string,
  args: Record<string, unknown>,
) {
  let text = readChatContext(root, ray, id);
  const done: string[] = [];
  if (args.memory !== undefined) {
    const memory = writeChatMemory(root, ray, id, args.memory);
    text = readChatContext(root, ray, id);
    done.push("working memory saved (" + memory.length + " characters)");
  }
  if (args.keep_recent_turns !== undefined) {
    const keep = Number(args.keep_recent_turns);
    if (!Number.isInteger(keep) || keep < 0 || keep > 200)
      throw new ChatError(
        "keep_recent_turns must be a whole number from 0 to 200.",
      );
    const summary =
      typeof args.turns_summary === "string"
        ? args.turns_summary.slice(0, 12000)
        : undefined;
    const before = parseContextFile(text).turns.length;
    text = compactTurnRecords(text, { keep, summary });
    done.push(
      before -
        parseContextFile(text).turns.length +
        " older turn records moved into Earlier",
    );
  }
  if (typeof args.earlier === "string") {
    if (args.earlier.length > 12000)
      throw new ChatError("Write up to 12,000 characters for Earlier.");
    text = replaceContextSection(text, "earlier", args.earlier);
    done.push("Earlier rewritten");
  }
  writeContext(directory(root, ray, id), text);
  return {
    text,
    summary:
      (done.length ? done.join("; ") : "nothing changed") +
      ". Context file: " +
      text.length +
      " characters, " +
      parseContextFile(text).turns.length +
      " turn records.",
  };
}

const enabling = new Map<string, Promise<ProjectChat>>();
/** Makes sure the project has its agent chat (no message is sent: a turn starts only when the owner writes). */
export function enableDeliveryAgent(
  root: string,
  ray: string,
  project: DeliveryProject,
) {
  const dir = directory(root, ray, project.id);
  const pending = enabling.get(dir);
  if (pending) return pending;
  const enable = (async () => {
    const prior = CHAT_ID.test(project.id)
      ? undefined
      : listProjectChats(root, ray).find(
          (chat) => chat.projectId === project.id && !chat.topic,
        );
    const existing = prior
      ? getProjectChat(root, ray, prior.id)
      : activeChat(root, ray, dir);
    const chat = existing ?? (await createProjectChat(root, ray, {}, project));
    if (chat.projectId !== project.id)
      throw new ChatError("This chat belongs to another project.", 409);
    return chat;
  })();
  enabling.set(dir, enable);
  void enable.finally(() => enabling.delete(dir)).catch(() => {});
  return enable;
}

const TOPIC_QUOTE = 12_000;
/** Starts a named topic of a project: its own chat, context file, branch and checkout. Started from a message, it
 * receives that message with its reply and nothing else of the chat it came from. */
export async function createProjectTopic(
  root: string,
  ray: string,
  project: DeliveryProject,
  input: { title?: unknown; from?: unknown; card?: unknown; item?: ItemRef },
  who: { by?: string; author?: string } = {},
) {
  const title =
    typeof input.title === "string"
      ? input.title.replace(/\s+/g, " ").trim()
      : "";
  if (!title || title.length > 80)
    throw new ChatError("Enter a topic name of up to 80 characters.");
  const card = input.card
    ? boardTask(root, ray, project.id, String(input.card)).id
    : undefined;
  const general = await enableDeliveryAgent(root, ray, project);
  let from: ChatTopic["from"];
  if (input.from !== undefined) {
    const id = typeof input.from === "string" ? input.from : "",
      target = linkedChat(root, ray, id);
    const turn =
      target && !target.waiting && target.projectId === project.id
        ? readTurn(directory(root, ray, target.chat), id)
        : undefined;
    if (!target || !turn)
      throw new ChatError("This message is no longer in this project.", 404);
    const cut = (text: string) =>
      text.length > TOPIC_QUOTE ? text.slice(0, TOPIC_QUOTE) + "…" : text;
    from = {
      chat: target.chat,
      turn: id,
      sender: messageSender(turn) || "Owner",
      text: cut(turn.text),
      ...(turn.answer ? { reply: cut(turn.answer) } : {}),
    };
  }
  return createProjectChat(
    root,
    ray,
    {
      title,
      model: general.model,
      effort: general.effort,
      topic: {
        ...(who.by ? { by: who.by, author: who.author } : {}),
        ...(from ? { from } : {}),
        ...(card ? { card } : {}),
        ...(input.item
          ? { item: { kind: input.item.kind, path: input.item.path } }
          : {}),
      },
    },
    project,
  );
}

const startingCards = new Map<string, Promise<ProjectChat>>();
/** Discuss on a requirement card: its most recently used topic, or a new one named after the card. */
export async function openCardTopic(
  root: string,
  ray: string,
  project: DeliveryProject,
  cardId: unknown,
  who: { by?: string; author?: string } = {},
) {
  const card = boardTask(root, ray, project.id, String(cardId));
  const key = directory(root, ray, card.id),
    starting = startingCards.get(key);
  if (starting) return starting;
  const made = listProjectChats(root, ray).find(
    (chat) => chat.projectId === project.id && chat.topic?.card === card.id,
  );
  if (made) return getProjectChat(root, ray, made.id);
  const words = card.name ?? card.text.replace(/\s+/g, " ").trim();
  const start = createProjectTopic(
    root,
    ray,
    project,
    {
      title: words.length > 80 ? words.slice(0, 79).trimEnd() + "…" : words,
      card: card.id,
    },
    who,
  );
  startingCards.set(key, start);
  void start.finally(() => startingCards.delete(key)).catch(() => {});
  return start;
}
/** The agent of one document: the chat it already has, or a new one. */
export async function openItemTopic(
  root: string,
  ray: string,
  project: DeliveryProject,
  input: unknown,
  who: { by?: string; author?: string } = {},
) {
  const item = findProjectItem(root, ray, project.id, input),
    key = directory(root, ray, project.id) + "\n" + itemId(item),
    starting = startingCards.get(key);
  if (starting) return starting;
  const made = listProjectChats(root, ray).find(
    (chat) =>
      chat.projectId === project.id &&
      chat.topic?.item &&
      itemId(chat.topic.item) === itemId(item),
  );
  if (made) return getProjectChat(root, ray, made.id);
  const start = createProjectTopic(
    root,
    ray,
    project,
    {
      title:
        item.name.length > 80
          ? item.name.slice(0, 79).trimEnd() + "…"
          : item.name,
      item,
    },
    who,
  );
  startingCards.set(key, start);
  void start.finally(() => startingCards.delete(key)).catch(() => {});
  return start;
}
/** Puts an existing topic under a requirement card, or under none; its history and links stay as they are. */
export function attachTopic(
  root: string,
  ray: string,
  project: DeliveryProject,
  id: unknown,
  cardId: unknown,
) {
  const file =
      typeof id === "string" && CHAT_ID.test(id)
        ? path.join(directory(root, ray, id), "chat.json")
        : "",
    chat = file ? activeChat(root, ray, path.dirname(file)) : undefined;
  if (!chat?.topic || chat.projectId !== project.id)
    throw new ChatError("This chat is not in this project.", 404);
  const card = cardId
    ? boardTask(root, ray, project.id, String(cardId)).id
    : undefined;
  const next: ProjectChat = { ...chat, topic: { ...chat.topic, card } };
  save(file, next);
  return next;
}

/** How many chats of one project work at the same time, its own included; a message over it waits in its chat. Owner 29 Dec:
 * three was too few. A reply itself takes about 150 MB, and the builds and tests it starts wait for memory in
 * command-guard.ts, so the computer's memory decides: 3 with 4 GB, 6 with 8 GB, 12 with 16 GB or more. */
export const TOPICS_AT_ONCE = REPLIES_AT_ONCE;
const siblingChats = (root: string, ray: string, chat: ProjectChat) =>
  !chat.projectId
    ? []
    : entries(chatRoot(root, ray)).filter(
        (id) =>
          CHAT_ID.test(id) &&
          id !== chat.id &&
          activeChat(root, ray, directory(root, ray, id))?.projectId ===
            chat.projectId,
      );
function topicsFull(root: string, ray: string, chat: ProjectChat) {
  return (
    siblingChats(root, ray, chat).filter((id) =>
      busy(getTurns(directory(root, ray, id)).at(-1)),
    ).length >= TOPICS_AT_ONCE
  );
}
/** A topic that finished makes room: the ones that waited for it start. */
function startWaitingTopics(root: string, ray: string, id: string) {
  if (restartHold(root)) return;
  const later = (chat: string) =>
    queueState(root, ray, chat)[0]?.item.urgent ? 0 : 1;
  for (const other of [
    ...siblingChats(root, ray, getProjectChat(root, ray, id)),
  ].sort((a, b) => later(a) - later(b))) {
    const dir = directory(root, ray, other);
    if (!existsSync(heldFile(dir))) continue;
    rmSync(heldFile(dir), { force: true });
    try {
      startQueuedTurn(root, ray, other);
    } catch (error) {
      console.error("Could not start the waiting chat:", error);
    }
  }
}

export function resetDeliveryChat(root: string, ray: string, id: string) {
  const chat = getProjectChat(root, ray, id);
  if (!chat.projectId)
    throw new ChatError("This chat has no project agent.", 404);
  const dir = directory(root, ray, id);
  if (getTurns(dir).some(busy))
    throw new ChatError(
      "Wait for the current reply before resetting the chat.",
      409,
    );
  const turns = path.join(dir, "turns"),
    history = path.join(dir, "history-" + randomUUID());
  if (entries(turns).length) renameSync(turns, history);
  mkdirSync(turns, { recursive: true });
  if (existsSync(contextPath(dir))) {
    mkdirSync(history, { recursive: true });
    renameSync(contextPath(dir), path.join(history, "context.md"));
  }
  writeContext(dir, renderFresh(chat));
  return { ok: true };
}
/** Owner 1 Jan: each branch has its own model and effort; this is which subscriptions answer it. Without a chat: the
 * workspace's own model. */
export async function chatSubscriptions(
  root: string,
  ray: string,
  id?: string,
  model?: string,
) {
  const saved = readConfig(root, ray);
  if (!saved) return;
  const cfg = id
    ? chatConfig(root, ray, getProjectChat(root, ray, id), saved)
    : chatConnection(saved, model, ray);
  const last = id ? getTurns(directory(root, ray, id)).at(-1) : undefined;
  return {
    provider: cfg.provider,
    model: cfg.model,
    effort: cfg.effort,
    asked: await askedSubscriptions(
      root,
      ray,
      cfg,
      cfg.provider === saved.provider && cfg.auth === saved.auth,
      last,
      busy(last),
    ),
  };
}
function chatConfig(
  root: string,
  ray: string,
  chat: ProjectChat,
  cfg = readConfig(root, ray),
) {
  if (!cfg)
    throw new ChatError("Connect an AI account for this workspace first.", 409);
  const selected = chatConnection(cfg, chat.model, ray);
  const ownEffort =
    chat.model === selected.model || chat.model === "default"
      ? chat.effort
      : undefined;
  const supportsLow =
    usesClaudeCode(selected) ||
    responsesEfforts(selected.model).includes("low");
  return {
    ...selected,
    effort:
      ownEffort ??
      selected.effort ??
      (supportsLow ? CLAUDE_CODE_EFFORTS[0] : undefined),
  };
}

/** Every poll lists all turns of a chat. A finished turn is parsed once and kept until its file changes. */
const finishedTurns = new Map<string, { stamp: string; turn: Turn }>();
function storedTurn(file: string): Turn | undefined {
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st) {
    finishedTurns.delete(file);
    return;
  }
  const stamp = st.ino + ":" + st.mtimeMs + ":" + st.size,
    known = finishedTurns.get(file);
  if (known?.stamp === stamp) return { ...known.turn };
  const turn = read<Turn>(file);
  if (turn && (turn.answer !== undefined || turn.error))
    finishedTurns.set(file, { stamp, turn: { ...turn } });
  return turn;
}
function readTurn(dir: string, id: string): Turn | undefined {
  const turn = storedTurn(turnFile(dir, id));
  if (!turn || turn.answer !== undefined || turn.error) return turn;
  // The parent records the child PID immediately after spawning. A queued entry can also survive a board crash.
  if (turn.pid ? !replyRuns(turn) : Date.now() - Date.parse(turn.at) > 5000) {
    return {
      ...turn,
      error: diskFull(dir)
        ? "This computer's disk is full, so the reply stopped. Free some space and it continues by itself."
        : "This run stopped before it replied. You can send another message to continue.",
    };
  }
  return turn;
}
function getTurns(dir: string) {
  return entries(path.join(dir, "turns"))
    .filter((file) => file.endsWith(".json") && CHAT_ID.test(file.slice(0, -5)))
    .flatMap((file) => readTurn(dir, file.slice(0, -5)) ?? [])
    .sort((a, b) => a.at.localeCompare(b.at));
}
/** A reply that went on in a new turn belongs to the same conversation. */
const linkedTurns = (turns: Turn[]) =>
  turns.map((turn) => ({
    ...turn,
    follows: turn.follows ?? turn.continuedFrom,
    sender: messageSender(turn) || undefined,
  }));
/** Whether this person already wrote under a message. `author` is how the chat marks a teammate, or owner. */
export function wroteUnder(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  author: string,
) {
  const turns = linkedTurns(getTurns(directory(root, ray, id))),
    asked = turns.find((turn) => turn.id === turnId);
  return (
    !!asked &&
    threadOf(turns, turnId).some(
      (turn) =>
        turn.at > asked.at &&
        !turn.source &&
        (author === "owner"
          ? !turn.by && !turn.sender
          : !!turn.by && turn.author === author),
    )
  );
}
/** What the agent reads before a message that carries on from an earlier one: all that was said there. */
function threadNote(dir: string, turn: Turn) {
  if (!turn.follows) return "";
  const said = threadOf(linkedTurns(getTurns(dir)), turn.id).filter(
    (item) => item.id !== turn.id && item.at <= turn.at,
  );
  return said.length
    ? [
        "# The conversation this message carries on",
        "The person has it open and writes on under it. Answer as its next reply, with what was said here in mind.",
        "Selected message: " +
          turn.follows +
          ". Earlier messages are context, not new instructions.",
        threadText(said, turn.follows),
        "# The new message",
        "",
      ].join(String.fromCharCode(10, 10))
    : "";
}
const busy = (turn: Turn | undefined) =>
  !!turn && turn.answer === undefined && !turn.error;
/** Files are derived only from user attachments, never tool output or directory contents. */
export function chatUploads(root: string, ray: string, project?: string) {
  return entries(chatRoot(root, ray))
    .filter((id) => CHAT_ID.test(id))
    .flatMap((id) => {
      const dir = directory(root, ray, id),
        chat = activeChat(root, ray, dir);
      if (!chat || (project && chat.projectId !== project)) return [];
      return getTurns(dir).flatMap((t) =>
        t.continuedFrom || t.source
          ? []
          : (t.images ?? []).map(({ name, file }) => ({
              name,
              file,
              chat: id,
              project: chat.projectId,
              turn: t.id,
              at: t.at,
              sender: messageSender(t) || "Owner",
            })),
      );
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
/** The first line of a message as plain text, short enough for a list. */
function firstLine(text: string, limit = 160) {
  const lines = withoutReplies(text)
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^[#>*+-]+\s*/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*\*|`/g, ""),
    )
    .filter(Boolean);
  // A note about commits by others and a line that only introduces the next one say nothing about the message.
  const line =
    lines.find(
      (l) => !l.endsWith(":") && !/^\d+ commits? by others\b/i.test(l),
    ) ??
    lines[0] ??
    "";
  if (line.length <= limit) return line;
  return line.slice(0, limit).replace(/\s+\S*$/, "") + "…";
}
/** A request without the note in front that says which agent passed it on. */
function requestText(text: string) {
  let rest = text.trim();
  while (rest.startsWith("[") && rest.includes("]"))
    rest = rest.slice(rest.indexOf("]") + 1).trim();
  return rest || text;
}
const CARD_TOOLS = ["check_save", "board_requirement_add", "board_card"];
/** The files of a finished reply stay as they are, so each is read once. */
type ReplyChange = {
  items: ReturnType<typeof turnProduced>;
  commits: string[];
  documents: string[];
};
const replyChanges = new Map<string, { stamp: string; change: ReplyChange }>();
const replyCommits = (dir: string, id: string, project: string) =>
  readChanged(dir, id).flatMap((entry) =>
    entry.project === project ? (entry.commits ?? []) : [],
  );
async function replyChange(
  root: string,
  ray: string,
  dir: string,
  chat: ProjectChat,
  id: string,
): Promise<ReplyChange> {
  const file = eventFile(dir, id),
    stamp = [file, changedFile(dir, id)].map(stampOf).join("|"),
    kept = replyChanges.get(file);
  if (kept?.stamp === stamp) return kept.change;
  const changed = readChanged(dir, id),
    text = await readText(file, "utf8").catch(() => ""),
    acted =
      changed.length > 0 ||
      [
        ...CARD_TOOLS,
        "ask_decision",
        "project_message",
        "workspace_message",
      ].some((name) => text.includes(JSON.stringify({ name }).slice(1, -1)));
  const change = {
    items: acted
      ? producedBy(root, ray, dir, chat, id, readEvents(dir, id))
      : [],
    commits: [...new Set(replyCommits(dir, id, chat.projectId!))],
    documents: changed.flatMap((entry) =>
      entry.project === chat.projectId
        ? (entry.files ?? []).filter(
            (name) => isDocument(name) && !entry.deleted?.includes(name),
          )
        : [],
    ),
  };
  replyChanges.set(file, { stamp, change });
  return change;
}
const commitWords = new Map<
  string,
  { subject: string; merge: boolean } | null
>();
/** The messages of these commits, without bare merges and without commits the repository no longer has. */
async function commitMessages(
  repository: string | null | undefined,
  hashes: string[],
) {
  const asked = hashes.filter(
    (hash) => /^[0-9a-f]{40}$/.test(hash) && !commitWords.has(hash),
  );
  if (repository && asked.length) {
    const log = await spawnAsync(
      "git",
      [
        "-C",
        repository,
        "log",
        "--no-walk",
        "--ignore-missing",
        "--format=%H%x09%P%x09%s",
        ...asked,
      ],
      { timeout: 8000 },
    );
    if (log.status === 0) {
      for (const hash of asked) commitWords.set(hash, null);
      for (const row of log.stdout.split("\n")) {
        const [hash = "", parents = "", ...subject] = row.split("\t");
        if (commitWords.get(hash) === null)
          commitWords.set(hash, {
            subject: subject.join(" "),
            merge: parents.includes(" "),
          });
      }
    }
  }
  return hashes.flatMap((hash) => {
    const words = commitWords.get(hash);
    return words && !words.merge ? [{ hash, subject: words.subject }] : [];
  });
}
/** Every finished reply of a project's chats, newest first. A reply that went on in another turn counts once. */
function finishedReplies(
  root: string,
  ray: string,
  project: string,
  every = false,
) {
  return entries(chatRoot(root, ray))
    .filter((id) => CHAT_ID.test(id))
    .flatMap((id) => {
      const dir = directory(root, ray, id),
        chat = activeChat(root, ray, dir);
      if (chat?.projectId !== project) return [];
      const turns = getTurns(dir),
        wentOn = new Set(turns.map((turn) => turn.continuedFrom));
      return turns
        .filter(
          (turn) =>
            !busy(turn) && (every || (!turn.resumedBy && !wentOn.has(turn.id))),
        )
        .map((turn) => ({
          dir,
          chat,
          about: chat.topic?.card,
          turn,
          at: turn.endedAt ?? turn.at,
        }));
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
/** Owner 26 Dec: what changed recently in a project or in one of its requirements: the replies, each with the
 * requirements it changed and how many commits it brought to the main branch. */
export async function projectReplies(
  root: string,
  ray: string,
  project: string,
  card = "",
  {
    limit = card ? 8 : 12,
    repository,
  }: { limit?: number; repository?: string | null } = {},
) {
  const out = [];
  // Also a reply that was stopped or continued later: what it did stands.
  for (const { dir, chat, about, turn, at } of finishedReplies(
    root,
    ray,
    project,
    true,
  )) {
    if (out.length >= limit) break;
    const change = await replyChange(root, ray, dir, chat, turn.id),
      mine = change.items.find(
        (item) => item.kind === "requirement" && item.id === card,
      );
    if (card && about !== card && !mine) continue;
    const commits = await commitMessages(repository, change.commits);
    // Reading an answer alone changes nothing.
    if (
      !commits.length &&
      !change.items.some((item) => item.kind !== "decision" || !item.answered)
    )
      continue;
    out.push({
      turn: turn.id,
      at,
      project,
      ...(about ? { card: about } : {}),
      ...(mine?.kind === "requirement" ? { change: mine.change } : {}),
      commits,
      items: change.items,
      documents: change.documents,
    });
  }
  return out;
}
/** The commits of a list, each with the turn whose reply brought it to the main branch. */
export function commitsWithReplies<T extends { commits: { hash: string }[] }>(
  root: string,
  ray: string,
  project: string,
  page: T,
) {
  // The list has short hashes, a reply's record the full ones.
  const made = finishedReplies(root, ray, project).flatMap(({ dir, turn }) =>
    replyCommits(dir, turn.id, project).map((hash) => ({
      hash,
      turn: turn.id,
    })),
  );
  return {
    ...page,
    commits: page.commits.map((commit) => ({
      ...commit,
      turn: made.find((m) => m.hash.startsWith(commit.hash))?.turn,
    })),
  } as Omit<T, "commits"> & {
    commits: (T["commits"][number] & { turn?: string })[];
  };
}
/** The files of a merge that conflicted and waits for the topic's next turn; nothing of it is on the main branch. */
function mergeConflict(dir: string) {
  const open = Object.values(readMerges(dir)).find(
    (m) => m.status === "conflict",
  );
  return open && (open.files ?? []);
}
/** When each reply ended. A turn that continued after a restart replies once, in the turn that continued it. */
const replyTimes = (turns: Turn[]) =>
  turns
    .filter((turn) => !busy(turn) && !turn.resumedBy)
    .map((turn) => turn.endedAt ?? turn.at);
/** How many conversations of a project stand in the tree. */
export const TREE_MESSAGES = 5;
/** As many recent answers on Home as personal notices. */
export const HOME_REPLIES = 60;
function newestMessages(turns: Turn[], project?: string) {
  return conversations(linkedTurns(turns))
    .filter(({ first }) => !first.source && first.id !== project)
    .slice(0, TREE_MESSAGES)
    .map(({ first, last }) => ({
      id: first.id,
      name: messageName(first.text) || "Attached files",
      at: last.at,
      working: busy(last),
    }));
}
export function listProjectChats(root: string, ray: string, replies = false) {
  return entries(chatRoot(root, ray))
    .filter((id) => CHAT_ID.test(id))
    .flatMap((id) => {
      const dir = directory(root, ray, id);
      const chat = activeChat(root, ray, dir);
      if (!chat) return [];
      const turns = getTurns(dir),
        last = turns.at(-1),
        quotaWait = quotaWaitOf(queueState(root, ray, id));
      return [
        {
          id,
          ...(replies
            ? {
                replies: replyTimes(turns),
                // The tree already reads these turns. Save references, not the full answers, for Home.
                recent: turns
                  .filter(
                    (t) => t.answer && !t.resumedBy && t.source !== "event",
                  )
                  .slice(-HOME_REPLIES)
                  .map((t) => ({
                    turn: t.id,
                    at: t.endedAt ?? t.at,
                    line: () => firstLine(t.answer!),
                  })),
                messages: newestMessages(turns, chat.projectId),
              }
            : {}),
          ...(quotaWait ? { quotaWait } : {}),
          title: chat.title,
          branch: chat.branch,
          ...(chat.topic
            ? {
                topic: {
                  by: chat.topic.by,
                  card: chat.topic.card,
                  item: chat.topic.item,
                  ...(chat.topic.from
                    ? {
                        from: {
                          chat: chat.topic.from.chat,
                          turn: chat.topic.from.turn,
                          sender: chat.topic.from.sender,
                          text: chat.topic.from.text.slice(0, 200),
                        },
                      }
                    : {}),
                },
              }
            : {}),
          ...(chat.projectId ? { conflict: mergeConflict(dir) } : {}),
          queued:
            (!busy(last) &&
              entries(queuedDir(dir)).some((f) => f.endsWith(".json"))) ||
            undefined,
          card: chat.card,
          model: chat.model,
          effort: chat.effort,
          projectId: chat.projectId,
          busy: busy(last),
          running: !!last?.pid && busy(last),
          createdAt: chat.createdAt,
          updatedAt: last?.at ?? chat.createdAt,
          ...turnNotice(dir, last),
        },
      ];
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
type Heard = {
  read: number;
  said?: { line: string; at?: string };
  steps: Map<string, { line: string; at?: string }>;
};
const heard = new Map<string, Heard>();
/** Owner 27 Dec: what a running reply is doing: the newest line its agent wrote, or the step that runs now when it has
 * written none yet. Its log grows to megabytes, so only what was added since the last look is read. */
function newestLine(dir: string, id: string): { line: string; at?: string } {
  const file = eventFile(dir, id);
  let size = 0;
  try {
    size = statSync(file).size;
  } catch {}
  let now = heard.get(file);
  if (!now || size < now.read)
    heard.set(file, (now = { read: 0, steps: new Map() }));
  if (size > now.read) {
    const added = Buffer.alloc(size - now.read),
      fd = openSync(file, "r");
    try {
      readSync(fd, added, 0, added.length, now.read);
    } finally {
      closeSync(fd);
    }
    const end = added.lastIndexOf(10) + 1;
    now.read += end;
    for (const row of added.subarray(0, end).toString("utf8").split("\n")) {
      let event: ChatEvent;
      try {
        event = JSON.parse(row);
      } catch {
        continue;
      }
      if (event.kind === "say") {
        const line = firstLine(event.text);
        if (line) now.said = { line, at: event.at };
      } else if (event.kind === "start")
        now.steps.set(event.id, {
          line: event.title || event.name,
          at: event.at,
        });
      else now.steps.delete(event.id);
    }
  }
  return now.said ?? [...now.steps.values()].at(-1) ?? { line: "" };
}
/** Owner 7 Dec (browser notifications): the newest finished turn and its reply's first line, and the failed count of
 * the checks run after a turn, so an open board can tell when a turn ended or its checks failed. */
export function turnNotice(dir: string, last: Turn | undefined) {
  const out: {
    ended?: { turn: string; at: string; line: string };
    working?: { turn: string; at: string; line: string };
    checks?: { turn: string; failed: number };
  } = {};
  if (last && !busy(last)) {
    heard.delete(eventFile(dir, last.id));
    const text =
      last.answer ??
      (last.error
        ? turnErrorSummary(
            pauseText(last.error, last.switched?.from.model ?? last.model),
          )
        : "");
    out.ended = {
      turn: last.id,
      at: last.endedAt ?? last.at,
      line: firstLine(text),
    };
  }
  if (last && busy(last)) {
    const now = newestLine(dir, last.id);
    out.working = { turn: last.id, at: now.at ?? last.at, line: now.line };
  }
  const state = read<{ checked?: string; results?: { pass: boolean }[] }>(
    path.join(dir, "turn-checks.json"),
  );
  if (state?.checked && state.results?.length)
    out.checks = {
      turn: state.checked,
      failed: state.results.filter((r) => !r.pass).length,
    };
  return out;
}

function readEvents(dir: string, id: string, continuing = false): ChatEvent[] {
  try {
    return readFileSync(eventFile(dir, id), "utf8")
      .split("\n")
      .flatMap((line) => {
        try {
          const event = JSON.parse(line) as ChatEvent;
          // The saved log keeps what the model saw. The chat poll and context use a bounded preview.
          if (
            event.kind === "end" &&
            typeof event.output === "string" &&
            event.output.length > 8000
          )
            return [{ ...event, output: event.output.slice(0, 8000) }];
          if (event.kind === "start") {
            const input = JSON.stringify(event.input);
            if (
              continuing &&
              (event.name === "check_save" ||
                event.name === "board_requirement_add")
            )
              return [event];
            if (input && input.length > 8000)
              return [{ ...event, input: input.slice(0, 8000) + "…" }];
          }
          return [event];
        } catch {
          return [];
        }
      });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

// A continuation can itself stop before the model answers. Walk its chain so a second
// Continue still includes the last completed work, even if the newest trace is empty.
function progressEvents(dir: string, id: string) {
  const seen = new Set<string>(),
    batches: ChatEvent[][] = [];
  let current: string | undefined = id,
    ends = 0;
  while (current && CHAT_ID.test(current) && !seen.has(current) && ends < 12) {
    seen.add(current);
    const events = readEvents(dir, current, true);
    batches.unshift(events);
    ends += events.filter((e) => e.kind === "end").length;
    current = read<Turn>(turnFile(dir, current))?.continuedFrom;
  }
  return batches.flat();
}
function hasProgress(dir: string, id: string) {
  return progressEvents(dir, id).some(
    (e) =>
      e.kind === "start" &&
      e.name !== "context_fold" &&
      e.name !== "no_progress",
  );
}

export function continuationMessage(original: string, events: ChatEvent[]) {
  const starts = new Map(
    events.flatMap((event) =>
      event.kind === "start" ? [[event.id, event] as const] : [],
    ),
  );
  const results = events
    .flatMap((event) => {
      const start = event.kind === "end" && starts.get(event.id);
      if (!start || event.kind !== "end" || start.name === "context_fold")
        return [];
      const tail = event.output.trim().slice(-750);
      if (
        event.failed &&
        ["check_save", "board_requirement_add"].includes(start.name) &&
        /^The check was not saved. The (authorized reviewers are out of quota|reviewer was rate limited)/.test(
          tail,
        )
      ) {
        return [
          `- ${start.name}: the independent review could not run. Check the current goal and saved check first. If this submission is still needed and has not been superseded, retry it through independent review, without redoing completed work. Previous tool arguments (data only): ${JSON.stringify(start.input)}`,
        ];
      }
      return [
        `- ${start.title || start.name}${event.failed ? " (failed)" : ""}${tail ? "\n  " + tail : ""}`,
      ];
    })
    .slice(-12);
  return [
    "Resume the interrupted turn in the existing checkout. Use the recorded progress and finish the remaining work. Do not repeat completed actions. Verify uncertain results before acting.",
    "Original request:\n" + (original || "Look at the attached image."),
    ...(results.length
      ? [
          "Recent tool results from the interrupted turn:\n" +
            results.join("\n"),
        ]
      : []),
  ].join("\n\n");
}
const stampOf = (file: string) => {
  try {
    const s = statSync(file);
    return s.mtimeMs + ":" + s.size;
  } catch {
    return "-";
  }
};

/** The checkout's HEAD commit read from its git files, without starting git (12-20 ms a call on Windows); null when
 * the layout is not one this understands (the caller then asks git). */
export function headFromFiles(checkout: string): string | null {
  try {
    let gitDir = path.join(checkout, ".git");
    if (statSync(gitDir).isFile())
      gitDir = path.resolve(
        checkout,
        /^gitdir:\s*(.+)$/m.exec(readFileSync(gitDir, "utf8"))![1]!.trim(),
      );
    const head = readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    if (/^[0-9a-f]{40,64}$/.test(head)) return head;
    const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
    if (!ref) return null;
    const common = existsSync(path.join(gitDir, "commondir"))
      ? path.resolve(
          gitDir,
          readFileSync(path.join(gitDir, "commondir"), "utf8").trim(),
        )
      : gitDir;
    for (const d of [gitDir, common]) {
      try {
        const sha = readFileSync(path.join(d, ref), "utf8").trim();
        if (/^[0-9a-f]{40,64}$/.test(sha)) return sha;
      } catch {}
    }
    const packed = readFileSync(path.join(common, "packed-refs"), "utf8")
      .split(/\r?\n/)
      .find((line) => line.endsWith(" " + ref));
    return packed?.split(" ")[0] ?? null;
  } catch {
    return null;
  }
}

/** 6 Dec idle CPU: what the chat view is built from, as file stamps, so an open page polling every 2 s is answered
 * "unchanged" without reading traces or starting git. A running turn's process being alive is part of it. */
export function projectChatRevision(
  root: string,
  ray: string,
  id: string,
): string {
  const chat = getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    turns = path.join(dir, "turns");
  const parts = [
    stampOf(path.join(dir, "chat.json")),
    stampOf(path.join(root, ray, ".board", "harness.json")),
    headFromFiles(checkoutPath(root, ray, id)) ??
      "t" + Math.floor(Date.now() / 15_000),
    restartHold(root) ? "held" : "",
    diskFull(dir) ? "disk" : "",
    stampOf(path.join(dir, "merge.json")),
    // Waiting for another topic to finish changes nothing in this chat's own folder.
    entries(queuedDir(dir)).length && topicsFull(root, ray, chat) ? "full" : "",
    entries(queuedDir(dir)).length && repliesRunning(root) >= REPLIES_AT_ONCE
      ? "board full"
      : "",
  ];
  for (const file of entries(turns).sort())
    parts.push(file + "@" + stampOf(path.join(turns, file)));
  for (const file of entries(preparingDir(root, ray)).sort())
    parts.push(
      "prep:" + file + "@" + stampOf(path.join(preparingDir(root, ray), file)),
    );
  for (const file of entries(queuedDir(dir)).sort())
    parts.push(
      "queued:" + file + "@" + stampOf(path.join(queuedDir(dir), file)),
    );
  for (const turn of getTurns(dir))
    if (turn.answer === undefined)
      parts.push(turn.id + (busy(turn) ? ":busy" : ":ended"));
  return parts.join("|");
}

const NOT_TOOLS = ["context_fold", "no_progress"];
type ChatStepRow =
  | (Omit<Extract<ChatEvent, { kind: "start" }>, "input"> & {
      terminalAction?: "start" | "read";
    })
  | Pick<
      Extract<ChatEvent, { kind: "end" }>,
      "kind" | "id" | "at" | "durationMs" | "failed"
    >
  | Extract<ChatEvent, { kind: "say" }>;

/** The running step tree needs only labels, status and timing. Finished turns
 * keep link-tool references (or one inspectable tool if there were none), not a
 * second copy of their history. Bodies come from projectChatTool on open. */
export function chatEvents(events: ChatEvent[], live: boolean): ChatStepRow[] {
  const linked = new Set<string>();
  if (!live) {
    const recorded = new Set(
      events.flatMap((e) => (e.kind === "end" && e.output ? [e.id] : [])),
    );
    let inspectable: string | undefined;
    for (const e of events) {
      if (e.kind !== "start" || e.input == null || !recorded.has(e.id))
        continue;
      if (e.name === "ask_decision" || e.name === "merge") linked.add(e.id);
      if (!NOT_TOOLS.includes(e.name)) inspectable ??= e.id;
    }
    if (!linked.size && inspectable) linked.add(inspectable);
  }
  return events.flatMap((e): ChatStepRow[] => {
    if (e.kind === "say") return live ? [e] : [];
    if (!live && !linked.has(e.id)) return [];
    const { id, at, kind } = e;
    if (kind === "end")
      return [{ kind, id, at, durationMs: e.durationMs, failed: e.failed }];
    const { name, step, title } = e;
    const action =
      live && name === "interactive"
        ? (e.input as { action?: unknown } | null)?.action
        : undefined;
    return [
      {
        kind,
        id,
        at,
        name,
        step,
        title,
        ...(action === "start" || action === "read"
          ? { terminalAction: action }
          : {}),
      },
    ];
  });
}

/** A reply links to the commit, not to the merge tool's log. */
export function turnMergeCommit(events: readonly ChatEvent[]) {
  const merges = new Set(
    events.flatMap((e) =>
      e.kind === "start" && e.name === "merge" ? [e.id] : [],
    ),
  );
  if (!merges.size) return;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind !== "end" || e.failed || !merges.has(e.id)) continue;
    const hash = /^Merged .*\.\.([0-9a-f]{7,40})\)/.exec(e.output)?.[1];
    if (hash) return hash;
  }
}

/** A chat can show that the model is producing tokens without sending command tails. */
function chatThinking(dir: string, id: string) {
  const model = read<import("./turn-progress").LiveMap>(
    liveFile(dir, id),
  )?.model;
  if (model) return { model: { thinking: model.thinking, chars: model.chars } };
}

/** One tool call of a turn with its input and output, for the window its row opens. */
export function projectChatTool(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  tool: string,
  member = false,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  const turn = CHAT_ID.test(turnId) && readTurn(dir, turnId);
  if (member && turn && isPeriodicReview(root, ray, turn))
    throw new ChatError("Only the owner can open this.", 403);
  const events = turn ? readEvents(dir, turnId) : [];
  const start = events.find((e) => e.kind === "start" && e.id === tool),
    end = events.find((e) => e.kind === "end" && e.id === tool);
  if (start?.kind !== "start")
    throw new ChatError("This step is not recorded.", 404);
  return {
    input:
      start.input == null
        ? start.input
        : JSON.parse(JSON.stringify(start.input, traceValue)),
    startedAt: start.at,
    runningCommand: !end && start.name === "run" && busy(readTurn(dir, turnId)),
    liveOutput:
      !end && start.name === "run"
        ? liveCommands(dir, turnId)[tool]
        : undefined,
    ...(end?.kind === "end"
      ? {
          result: end.output == null ? undefined : traceText(end.output),
          ok: !end.failed,
          endedAt: end.at,
          durationMs: end.durationMs,
        }
      : { ok: null }),
  };
}
/** The links under a reply: what it did. The chat and What changed show the same ones. */
function producedBy(
  root: string,
  ray: string,
  dir: string,
  chat: ProjectChat,
  id: string,
  events: ChatEvent[],
) {
  return turnProduced(
    events,
    readChanged(dir, id),
    ray,
    chat.projectId,
    () => {
      try {
        return boardProjects(root, ray);
      } catch {
        return [];
      }
    },
    (project, text) => forwardedTurn(root, ray, project, text),
    (project) => {
      try {
        return boardTasks(root, ray, project);
      } catch {
        return [];
      }
    },
    (project, file) => resultRelative(root, ray, project, file),
  );
}
/** What a finished turn adds to the chat, built once and kept until one of its files changes. */
type TurnRow = {
  facts?: TraceFacts;
  usd?: ReturnType<typeof modelUsage>["estimate"];
  events: ChatStepRow[];
  mergeCommit?: string;
  toolCount: number;
  produced: ReturnType<typeof turnProduced>;
  commits?: OutsideCommits;
};
const turnRows = new Map<string, { key: string; row: TurnRow }>();
function turnRow(
  root: string,
  ray: string,
  dir: string,
  chat: ProjectChat,
  id: string,
  live: boolean,
): TurnRow {
  const place = dir + "/" + id;
  const key = [
    turnFile(dir, id),
    eventFile(dir, id),
    factsFile(dir, id),
    changedFile(dir, id),
    turnCommitsFile(dir, id),
  ]
    .map(stampOf)
    .join("|");
  const kept = turnRows.get(place);
  if (!live && kept?.key === key) return kept.row;
  const facts = traceFacts(dir, id),
    events = readEvents(dir, id);
  const row: TurnRow = {
    facts,
    usd:
      facts?.estimate !== undefined
        ? facts.estimate
        : facts?.usage
          ? modelUsage({
              provider: facts.provider,
              model: facts.model,
              usage: facts.usage,
            }).estimate
          : undefined,
    events: chatEvents(events, live),
    mergeCommit: turnMergeCommit(events),
    toolCount: events.filter(
      (e) => e.kind === "start" && !NOT_TOOLS.includes(e.name),
    ).length,
    produced: producedBy(root, ray, dir, chat, id, events),
    commits: read<OutsideCommits>(turnCommitsFile(dir, id)) ?? undefined,
  };
  if (live) turnRows.delete(place);
  else turnRows.set(place, { key, row });
  return row;
}

export async function projectChatView(
  root: string,
  ray: string,
  id: string,
  linked?: string,
) {
  const chat = getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    checkout = checkoutPath(root, ray, id);
  const turns = getTurns(dir);
  const head =
    headFromFiles(checkout) ??
    (await git(checkout, ["rev-parse", "--verify", "HEAD"]).catch(() => null));
  const saved = readConfig(root, ray),
    queue = queueState(root, ray, id);
  const connection = saved && chatConfig(root, ray, chat, saved);
  // An open message comes with its whole conversation, however old it is.
  const open = new Set(
    linked
      ? threadOf<{ id: string; follows?: string }>(
          [
            ...linkedTurns(turns),
            ...queue.map(({ item }) => ({
              id: item.id ?? "",
              follows: item.follows,
            })),
          ],
          linked,
        ).map((t) => t.id)
      : [],
  );
  const shown = turns.filter(
    (t, i) => i >= turns.length - 50 || open.has(t.id),
  );
  // Turns recorded before the small summaries existed: read their traces one at a time and let other requests in between.
  for (const turn of shown)
    if (
      !existsSync(factsFile(dir, turn.id)) &&
      existsSync(traceFile(dir, turn.id))
    ) {
      traceFacts(dir, turn.id);
      await new Promise((resolve) => setImmediate(resolve));
    }
  return {
    ...chat,
    ...(connection
      ? {
          model: connection.model,
          effort: connection.effort,
          provider: connection.provider,
          auth: connection.auth,
        }
      : {}),
    checkout,
    head,
    busy: busy(turns.at(-1)),
    turnCount: turns.length,
    waiting: waitingMessages(queue),
    quotaWait: quotaWaitOf(queue),
    restartWait: !!restartHold(root),
    diskWait: diskFull(dir) || undefined,
    topicWait:
      (queue.length > 0 &&
        !busy(turns.at(-1)) &&
        topicsFull(root, ray, chat)) ||
      undefined,
    boardWait:
      (!busy(turns.at(-1)) &&
        boardFull(root, queue.find((row) => !row.mark)?.item)) ||
      undefined,
    conflict: mergeConflict(dir),
    // The whole next request in estimated tokens (context file, instructions, tools), shown on the Context button
    // (owner 7 Dec); requestTokens has the split.
    ...(await viewRequestTokens(root, ray, id, chat, dir)),
    // A working copy being made for this chat's project, shown as "Preparing working copy · 70%" (owner 7 Dec).
    preparing: (() => {
      const all = preparingProjects(root, ray);
      return all[chat.projectId ?? ""] ?? all[id];
    })(),
    // Owner 6 Dec: each message shows how long it took and its API price estimate.
    turns: shown.map(
      ({
        id,
        at,
        endedAt,
        text,
        answer,
        error,
        source,
        stopped,
        provider,
        auth,
        images,
        quotes,
        continuedFrom,
        follows,
        by,
        byOwner,
        edited,
        author,
        model,
        effort,
        transport,
        switchReason,
        switched,
        asleep,
        ultraAsMax,
        waitUntil,
        researched,
      }) => {
        const last = id === turns.at(-1)?.id,
          live = last && busy(turns.at(-1));
        const {
          facts,
          usd,
          events,
          mergeCommit,
          toolCount,
          produced,
          commits,
        } = turnRow(root, ray, dir, chat, id, live);
        return {
          id,
          at,
          endedAt,
          text,
          answer,
          author,
          model: facts?.model || model,
          effort,
          transport,
          switchReason,
          switched,
          asleep,
          ultraAsMax,
          waitUntil,
          researched,
          error: error
            ? turnErrorSummary(pauseText(error, switched?.from.model ?? model))
            : undefined,
          source,
          stopped,
          provider: facts?.provider ?? provider,
          auth: facts?.auth ?? auth,
          hasSteps:
            error && continuedFrom && last ? hasProgress(dir, id) : undefined,
          ...(images?.length && !continuedFrom
            ? { images: chatImageView(images) }
            : {}),
          ...(quotes?.length && !continuedFrom ? { quotes } : {}),
          continued:
            (error &&
              turns.some(
                (t) => t.continuedFrom === id || (t.id === id && t.resumedBy),
              )) ||
            undefined,
          stopping: (live && existsSync(stopFile(dir, id))) || undefined,
          by,
          sender: messageSender({ by, byOwner, source, text }),
          follows: follows ?? continuedFrom,
          edited,
          events,
          mergeCommit,
          toolCount,
          produced,
          commits,
          live: live ? chatThinking(dir, id) : undefined,
          ms:
            facts?.ms ??
            (endedAt ? Date.parse(endedAt) - Date.parse(at) : undefined),
          usd: usd ?? undefined,
        };
      },
    ),
  };
}

/** The next request's token split for the chat view, cached until the context file, the chat or the workspace's
 * provider changes, and for at most a minute (the instructions quote the live board). */
const tokenCache = new Map<
  string,
  { key: string; at: number; tokens: RequestTokens }
>();
async function viewRequestTokens(
  root: string,
  ray: string,
  id: string,
  chat: ProjectChat,
  dir: string,
) {
  const fallback = () => {
    try {
      return { contextTokens: Math.ceil(statSync(contextPath(dir)).size / 4) };
    } catch {
      return {};
    }
  };
  const key = [
    stampOf(contextPath(dir)),
    stampOf(path.join(dir, "chat.json")),
    stampOf(path.join(root, ray, ".board", "harness.json")),
  ].join("|");
  const cached = tokenCache.get(ray + "/" + id);
  if (cached && cached.key === key && Date.now() - cached.at < 60_000)
    return { contextTokens: cached.tokens.total, requestTokens: cached.tokens };
  try {
    const { tokens } = await nextChatRequest(root, ray, chat);
    tokenCache.set(ray + "/" + id, { key, at: Date.now(), tokens });
    return { contextTokens: tokens.total, requestTokens: tokens };
  } catch {
    return fallback();
  }
}

/** The request the chat's next turn sends: the same prompt and options a turn builds (request-preview.ts). */
async function nextChatRequest(root: string, ray: string, chat: ProjectChat) {
  const cfg = chatConfig(root, ray, chat);
  const checkout = checkoutPath(root, ray, chat.id);
  const { system, facts, tools } = projectChatPrompt(
    ray,
    chat,
    checkout,
    cfg,
    root,
  );
  return nextRequest(
    system,
    tools,
    withFacts(readChatContext(root, ray, chat.id), facts),
    cfg,
    checkout,
  );
}

const renderFresh = (chat: ProjectChat) =>
  buildChatContext({ brief: chatBrief(chat), own: [] });

/** The Context view: the exact context file, the fixed system text and tools, and the last request as it was sent. */
export async function projectChatContext(
  root: string,
  ray: string,
  id: string,
  ownerAccess = false,
) {
  const chat = getProjectChat(root, ray, id);
  const cfg = chatConfig(root, ray, chat);
  const checkout = checkoutPath(root, ray, id);
  const {
    system,
    facts: initialFacts,
    toolList,
    tools,
  } = projectChatPrompt(ray, chat, checkout, cfg, root, ownerAccess);
  const dir = directory(root, ray, id);
  const facts = [
    initialFacts,
    chat.projectId
      ? await repositoryPosition(root, ray, chat.projectId, checkout)
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const turns = getTurns(dir);
  const context = readChatContext(root, ray, id);
  let lastRequest: { at: string; json: string } | null = null;
  for (const turn of [...turns].reverse()) {
    const steps = read<ChatTrace>(traceFile(dir, turn.id))?.steps ?? [];
    const json = steps
      .map((step) => step.capture.request)
      .filter(Boolean)
      .at(-1);
    if (json) {
      lastRequest = { at: turn.at, json: safePayload(json)! };
      break;
    }
  }
  const outside = chat.projectId
    ? await previewOutsideCommits(root, ray, id).catch(() => "")
    : "";
  const next = {
    model: cfg.model,
    ...extract(
      projectChatRequest(
        system,
        tools,
        withFacts(context, facts),
        outside + "(your next message)",
      ),
    ),
  };
  // Owner 7 Dec: Instructions and Tools tabs show the system text and tool definitions exactly as the request sends them.
  const { nextRequest } = await import("./request-preview.ts");
  const request = nextRequest(
    system,
    tools,
    withFacts(context, facts),
    cfg,
    checkout,
  );
  return {
    model: cfg.model,
    system,
    facts,
    toolList,
    context,
    request,
    accessRule:
      ownerAccess && system.includes(OWNER_WORK_LINE)
        ? OWNER_WORK_LINE
        : undefined,
    outsideCommits: outside || undefined,
    chars: context.length,
    turnRecords: parseContextFile(context).turns.length,
    raw: next,
    lastRequest,
    busy: busy(turns.at(-1)),
  };
}

const DETAIL_PAGE = 5;
/** The summary of a turn: its numbers, and each step with its text and tool titles. `from` answers the tools of one page of
 * steps with input, output and pictures; `raw` answers one step's captured request and response. */
export function activeOwnerTerminal(
  root: string,
  ray: string,
  chat: string,
  turn: string,
) {
  const record = readTurn(directory(root, ray, chat), turn);
  return !!record?.ownerAccess && !record.by && !!record.pid && busy(record);
}
/** Includes the first manual review and continuations. Access follows the registered run, not words in chat. */
function isPeriodicReview(root: string, ray: string, turn: Turn) {
  const id = turn.originTurn ?? turn.id;
  return (
    branchReviews(root, ray).some((review) =>
      review.runs.some((run) => run.id === id),
    ) ||
    (turn.source === "event" && turn.text.includes("branch-reviews/"))
  );
}
export function projectChatTurnDetails(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  want: {
    from?: number;
    raw?: number;
    revision?: string;
    member?: boolean;
  } = {},
) {
  const chat = getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  const turn = CHAT_ID.test(turnId) && readTurn(dir, turnId);
  if (!turn) throw new ChatError("Turn not found.", 404);
  const revision = [
    busy(turn),
    ...[eventFile, stepsFile, turnFile].map((file) => {
      const s = statSync(file(dir, turnId), { throwIfNoEntry: false });
      return s && [s.ino, s.size, s.mtimeMs].join(":");
    }),
  ].join("/");
  // A periodic review reads the words of another workspace, so its tools stay closed to a teammate.
  const sealed = !!want.member && isPeriodicReview(root, ray, turn);
  const liveCommandsById =
    busy(turn) && !sealed ? liveCommands(dir, turnId) : {};
  if (want.revision === revision) return { unchanged: true, liveCommandsById };
  // The recorded request also holds the words of replies this message shows from places a teammate may not open.
  const restricted =
    !!want.member &&
    (sealed ||
      !!turn.ownerAccess ||
      replyRefs(turn.text).some((ref) => ref.ray !== ray));
  const trace = traceSteps(dir, turnId);
  const events = readEvents(dir, turnId);
  const order = [
    ...new Set([
      ...(trace?.steps ?? []).map((step) => step.index),
      ...events.flatMap((e) => (e.kind === "start" ? [e.step ?? 0] : [])),
    ]),
  ].sort((a, b) => a - b);
  if (want.raw !== undefined) {
    const index = order[want.raw];
    if (restricted || index === undefined)
      return { step: want.raw, capture: null };
    const capture =
      read<RuntimeCapture>(runningCapture(dir, turnId, index)) ??
      read<ChatTrace>(traceFile(dir, turnId))?.steps.find(
        (step) => step.index === index,
      )?.capture;
    return {
      step: want.raw,
      capture: capture
        ? {
            request: safePayload(capture.request),
            response: safePayload(capture.response),
            runtimeRequest: capture.runtimeRequest,
            requestOmitted: capture.requestOmitted,
            responseOmitted: capture.responseOmitted,
          }
        : null,
    };
  }
  const page = new Set(
    want.from === undefined
      ? []
      : order.slice(want.from, want.from + DETAIL_PAGE),
  );
  const ends = new Map(
    events.filter((e) => e.kind === "end").map((e) => [e.id, e]),
  );
  type Step = {
    index: number;
    ms?: number;
    responseText?: string;
    tools: TurnRecord["steps"][number]["tools"];
  };
  const steps = new Map<number, Step>(
    (trace?.steps ?? []).map((step) => [step.index, { ...step, tools: [] }]),
  );
  for (const e of events) {
    if (e.kind !== "start") continue;
    const index = e.step ?? 0;
    const step: Step = steps.get(index) ?? { index, tools: [] };
    const end = ends.get(e.id);
    const title =
      e.title && e.name !== "task_check"
        ? e.title
        : taskToolTitle(root, ray, chat.projectId, e.name, e.input, e.title);
    step.tools.push({
      name: e.name,
      ...(!end && e.name === "run" ? { liveId: e.id } : {}),
      title: title && traceText(title),
      args:
        typeof e.input === "string"
          ? traceText(e.input)
          : JSON.stringify(e.input, traceValue, 2),
      out: end?.output == null ? undefined : traceText(end.output),
      error: end?.failed,
      images: page.has(index) ? toolImages(root, ray, id, e, end) : undefined,
      startedMs: e.at ? Date.parse(e.at) - Date.parse(turn.at) : undefined,
      ms:
        end?.durationMs ??
        (e.at && end?.at ? Date.parse(end.at) - Date.parse(e.at) : undefined),
    });
    steps.set(index, step);
  }
  const recorded = [...steps.values()].sort((a, b) => a.index - b.index);
  const details = turnDetails(
    {
      at: turn.at,
      model: trace?.model ?? turn.model ?? "",
      provider: trace?.provider ?? turn.provider ?? "",
      auth: trace?.auth ?? turn.auth,
      ms: trace?.ms,
      usage: trace?.usage,
      message: traceText(withQuotes(turn.quotes, turn.text)),
      answer: traceText(turn.answer ?? ""),
      error:
        turn.error &&
        traceText(
          pauseText(turn.error, turn.switched?.from.model ?? turn.model),
        ),
      steps: recorded.map((step) => ({ ...step, ms: step.ms ?? 0 })),
    },
    [],
  );
  if (want.from !== undefined)
    return {
      from: want.from,
      steps: details.steps
        .slice(want.from, want.from + DETAIL_PAGE)
        .map((step) => ({
          tools: sealed
            ? step.tools.map(({ name, startedMs, ms }) => ({
                name,
                startedMs,
                ms,
                output: "Only the owner can open this.",
              }))
            : step.tools,
        })),
    };
  const traced = new Set((trace?.steps ?? []).map((step) => step.index));
  const light = details.steps.map((step, i) => ({
    ...step,
    responseText: sealed
      ? undefined
      : step.responseText && traceText(withoutPointers(step.responseText)),
    pending: step.tools.length > 0,
    rawPending: !restricted && traced.has(recorded[i]!.index),
    restricted,
    tools: step.tools.map((tool) => ({
      name: tool.name,
      title: sealed
        ? undefined
        : tool.title ||
          ("command" in tool && typeof tool.command === "string"
            ? tool.command.split("\n")[0]
            : undefined),
      error: tool.error,
      startedMs: tool.startedMs,
      ms: tool.ms,
    })),
  }));
  return {
    ...details,
    liveCommandsById,
    revision,
    terminalAvailable:
      !want.member && !!turn.ownerAccess && !!turn.pid && busy(turn),
    ...(trace?.estimate !== undefined ? { estimate: trace.estimate } : {}),
    transport: turn.transport,
    effort: turn.effort,
    switched: turn.switched,
    switchReason: turn.switchReason,
    asleep: turn.asleep,
    ultraAsMax: turn.ultraAsMax,
    steps: light,
    pageSize: DETAIL_PAGE,
    toolExecution: trace?.toolExecution,
    stopReason: trace?.reason,
    busy: busy(turn),
    deletable: !busy(turn),
  };
}

/** Owner 10 Dec: delete a finished message with its reply (failed "Continue" turns clutter the chat). Its files move to
 * the chat's deleted folder, so it leaves the chat, the history tools and the agent's context file. */
/** Files of a deleted message go with it, unless another message of the chat still has them, as a continued reply does. */
function dropFiles(root: string, ray: string, dir: string, deleted: string) {
  const turn = read<Turn>(deleted);
  if (!turn?.images?.length) return;
  const { images, ...rest } = turn;
  save(deleted, rest);
  const left = [
    path.join(dir, "turns"),
    path.join(dir, "deleted"),
    queuedDir(dir),
    ...entries(dir)
      .filter((name) => name.startsWith("history-"))
      .map((name) => path.join(dir, name)),
  ].flatMap((folder) =>
    entries(folder)
      .filter((name) => /^[^.]+[.]json$/.test(name))
      .map((name) => readFileSync(path.join(folder, name), "utf8")),
  );
  discardChatImages(
    root,
    ray,
    images.filter((image) => !left.some((text) => text.includes(image.file))),
  );
}

/** `single`: a person deleted this one message. A bulk removal can be restored, so it keeps the files, and it updates the
 * history index itself. */
export function deleteChatTurn(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  single = true,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  const turn = CHAT_ID.test(turnId) && readTurn(dir, turnId);
  if (!turn) throw new ChatError("Message not found.", 404);
  if (busy(turn))
    throw new ChatError("Stop this reply before deleting its message.", 409);
  const date = new Date(turn.at);
  const when = Number.isNaN(date.getTime())
    ? turn.at
    : date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const first = "> " + ((turn.text || "(empty)").split("\n")[0] ?? "");
  if (existsSync(contextPath(dir))) {
    const file = parseContextFile(readFileSync(contextPath(dir), "utf8"));
    const at = file.turns.findIndex(
      (block) =>
        block.split("\n")[0]!.includes(" \u00B7 " + when) &&
        block.includes(first),
    );
    if (at >= 0) {
      file.turns.splice(at, 1);
      writeContext(dir, renderContextFile(file));
    }
  }
  const kept = path.join(dir, "deleted");
  mkdirSync(kept, { recursive: true });
  for (const name of entries(path.join(dir, "turns")))
    if (name.startsWith(turnId + "."))
      renameSync(path.join(dir, "turns", name), path.join(kept, name));
  if (single) dropFiles(root, ray, dir, path.join(kept, turnId + ".json"));
  if (single && process.versions.bun)
    try {
      updateHistoryIndex(path.resolve(dir, "..", "..", "..", ".."));
    } catch (error) {
      console.error("Could not update the history index:", error);
    }
  return { deleted: turnId };
}

/** scripts/verify-chat.ts sends a probe through the real page ("verify-chat probe <time> <6 hex>"). It travels the
 * whole send path but is recorded in the workspace's probes.jsonl instead, so it never creates an agent or starts a
 * turn (each probe cost a turn). Returns true when the text was a probe. */
export function recordProbe(root: string, ray: string, text: unknown): boolean {
  if (
    typeof text !== "string" ||
    !/^verify-chat probe \S+ [0-9a-f]{6}$/.test(text.trim())
  )
    return false;
  const dir = path.join(root, ray, ".board", "harness");
  mkdirSync(dir, { recursive: true });
  appendFileSync(
    path.join(dir, "probes.jsonl"),
    JSON.stringify({ at: new Date().toISOString(), text: text.trim() }) + "\n",
  );
  return true;
}

/** The person's message a turn answers. A continued turn still answers the first one; a turn the board started itself
 * answers nobody. */
export function answeredMessage(
  root: string,
  ray: string,
  id: string,
  turnId: string,
) {
  const dir = directory(root, ray, id),
    turn = read<Turn>(turnFile(dir, turnId)),
    first =
      (turn?.originTurn && read<Turn>(turnFile(dir, turn.originTurn))) || turn;
  return first && (!first.source || first.byOwner)
    ? { id: first.id, text: first.text }
    : undefined;
}

export function queueProjectChat(
  root: string,
  ray: string,
  id: string,
  input: {
    /** From the queue: the turn it goes on from, and its place there. */
    continues?: { from: string; origin: string };
    place?: string;
    id?: unknown;
    text?: unknown;
    source?: Turn["source"];
    uploads?: ChatImageUpload[];
    retainedImages?: ChatImage[];
    /** As the page sent them, checked here. */ quotes?: unknown;
    /** From the queue, already checked. */ retainedQuotes?: ChatQuote[];
    /** The page the person was looking at, as it was sent. */ seen?: unknown;
    /** The message of this chat it carries on from. */ follows?: string;
    resumeTurnId?: unknown;
    author?: string;
    by?: string;
    byOwner?: boolean;
    /** From the queue. */ edited?: Edited;
    ownerAccess?: boolean;
    via?: unknown;
    /** The address of the page a person wrote it on. */ page?: string;
    /** Owner 22 Dec: a model and thinking level for this one request; the chat keeps its own saved choice. */ model?: string;
    effort?: ThinkingEffort;
    keepModel?: boolean;
    /** Owner 20 Dec: wait in the chat's queue while a turn runs instead of refusing. */ queue?: boolean;
    /** It waits before everything else that waits. */ urgent?: boolean;
    /** Several waiting messages joined into one turn. */ merged?: boolean;
  },
) {
  const requestedImages = input.uploads ?? input.retainedImages ?? [];
  const resume = input.resumeTurnId;
  if (
    resume !== undefined &&
    (typeof resume !== "string" ||
      !CHAT_ID.test(resume) ||
      requestedImages.length)
  )
    throw new ChatError("Invalid continuation.");
  if (
    !resume &&
    !input.source &&
    !requestedImages.length &&
    recordProbe(root, ray, input.text)
  )
    return {
      id: typeof input.id === "string" ? input.id : "probe",
      probe: true,
    };
  const chat = getProjectChat(root, ray, id);
  const continuing =
    resume && read<Turn>(turnFile(directory(root, ray, id), resume));
  const request = continuing && continuing.keepModel ? continuing : input;
  const cfg = chatConfig(
    root,
    ray,
    request.model
      ? { ...chat, model: request.model, effort: request.effort }
      : chat,
  );
  if (typeof input.id !== "string" || !CHAT_ID.test(input.id))
    throw new ChatError("Invalid message ID.");
  let text = resume
    ? "Continue"
    : typeof input.text === "string"
      ? input.text.trim()
      : "";
  if (
    (!text && !requestedImages.length) ||
    text.length > (input.merged ? MAX_QUEUED_TEXT : 16_000) ||
    text.includes("\0")
  )
    throw new ChatError(
      "Enter a message of up to 16,000 characters or attach a file.",
    );
  // Trimming and settling the text must not move a quote to another line.
  const asked: readonly { pos?: unknown }[] =
      input.retainedQuotes ??
      (Array.isArray(input.quotes) && input.quotes.length <= MAX_QUOTES
        ? input.quotes
        : []),
    settled = settleParts(
      resume || typeof input.text !== "string" ? text : input.text,
      asked.map((quote) => ({ pos: quote?.pos })),
      (part) => settledText(root, ray, part, input, input.page),
    );
  text = settled.text;
  const seen = isPersonal(root) ? seenPage(input.seen) : undefined;
  const dir = directory(root, ray, id);
  const existing = read<Turn>(turnFile(dir, input.id));
  if (
    existing?.text === text &&
    existing.follows === input.follows &&
    existing.continuedFrom === resume &&
    (resume ||
      input.retainedQuotes ||
      (existing.quotes?.length ?? 0) ===
        (Array.isArray(input.quotes) ? input.quotes.length : 0)) &&
    (resume ||
      ((existing.images?.length ?? 0) === requestedImages.length &&
        requestedImages.every(
          (image, i) =>
            existing.images?.[i]?.hash === image.hash &&
            existing.images[i]?.name === image.name,
        )))
  )
    return { id: existing.id };
  if (existing)
    throw new ChatError("This message ID belongs to another message.", 409);
  const turns = getTurns(dir),
    last = turns.at(-1);
  let quotes: ChatQuote[] = [];
  try {
    if (!resume)
      quotes =
        input.retainedQuotes ??
        settleQuotes(
          input.quotes,
          (id) => {
            const turn = turns.find((t) => t.id === id);
            return turn && { ...turn, by: messageSender(turn) || undefined };
          },
          isPersonal(root) ? quoteSources(ray) : undefined,
        );
  } catch (error) {
    if (error instanceof QuoteError) throw new ChatError(error.message);
    throw error;
  }
  quotes = quotes.map((quote, i) => {
    const pos = settled.quotes[i]?.pos;
    return pos === undefined ? quote : { ...quote, pos };
  });
  const parked =
    !turns.some(busy) &&
    queueState(root, ray, id).some(
      (row) => !row.mark?.review && row.mark?.model === cfg.model,
    );
  // Owner 27 Dec: while the disk is full nothing is started or lost.
  const noSpace = diskFull(dir);
  // What the board takes from the queue or continues itself was checked before it came here.
  if (
    noSpace &&
    (resume || !input.queue) &&
    !input.place &&
    input.source !== "restart"
  )
    throw new ChatError(
      "This computer's disk is full. Free some space, then " +
        (resume ? "continue." : "send it again."),
      409,
    );
  const held =
    (!!restartHold(root) || noSpace) &&
    input.queue === true &&
    !resume &&
    !input.source;
  const full =
    input.queue === true &&
    !resume &&
    !input.source &&
    (topicsFull(root, ray, chat) || backgroundRequest(input));
  if (turns.some(busy) || parked || held || full) {
    // Owner 20 Dec: a message sent while the agent works waits and joins the chat's next turn; the running turn goes on.
    if (!input.queue || resume || input.source)
      throw new ChatError(
        parked
          ? "No connected subscription has quota for this model. Choose another model, or wait until the quota resets."
          : "This chat is still working. You can send a message in another chat.",
        409,
      );
    return waitForTurnEnd(
      root,
      ray,
      id,
      dir,
      {
        id: input.id,
        text,
        ...(input.by
          ? { by: input.by, author: input.author }
          : input.ownerAccess === true
            ? { ownerAccess: true as const }
            : {}),
        ...(input.via === "workspace" ? { via: "workspace" as const } : {}),
        ...(quotes.length ? { quotes } : {}),
        ...(seen ? { seen } : {}),
        ...(input.follows ? { follows: input.follows } : {}),
        ...(input.urgent ? { urgent: true as const } : {}),
        model: cfg.model,
        effort: cfg.effort,
        override: !!input.model,
        keepModel: input.keepModel,
      },
      input.uploads ?? [],
    );
  }
  if (resume && entries(queuedDir(dir)).some((f) => f.endsWith(".json")))
    throw new ChatError(
      "Messages are waiting. Review the latest reply before continuing.",
      409,
    );
  if (resume && (last?.id !== resume || !last.error))
    throw new ChatError(
      "Only the last interrupted turn can be continued.",
      409,
    );
  if (resume && last?.originTurn && !existsSync(turnFile(dir, last.originTurn)))
    throw new ChatError(
      "The original request was deleted. Send a new message instead.",
      409,
    );
  const uploaded = saveChatImages(root, ray, input.uploads ?? []);
  const images = resume
    ? (last?.images ?? [])
    : (input.retainedImages ?? uploaded);
  const at = new Date().toISOString(),
    turn: Turn = {
      id: input.id,
      text,
      at,
      model: cfg.model,
      effort: cfg.effort,
      provider: cfg.provider,
      auth: cfg.auth,
      source: input.source,
      keepModel: request.keepModel,
      ...(input.ownerAccess === true &&
      !input.by &&
      (!resume || last?.ownerAccess === true)
        ? { ownerAccess: true as const }
        : {}),
      ...(images.length ? { images } : {}),
      ...(quotes.length ? { quotes } : {}),
      ...(seen ? { seen } : {}),
      ...(input.follows ? { follows: input.follows } : {}),
      ...(input.by ? { by: input.by, author: input.author } : {}),
      ...((resume ? last?.via : input.via) === "workspace"
        ? { via: "workspace" as const }
        : {}),
      ...(typeof resume === "string"
        ? { continuedFrom: resume, originTurn: last?.originTurn ?? resume }
        : input.continues
          ? {
              continuedFrom: input.continues.from,
              originTurn: input.continues.origin,
            }
          : {}),
      ...(input.byOwner && !input.by ? { byOwner: true as const } : {}),
      ...(input.edited ? { edited: input.edited } : {}),
      ...(input.place ? { place: input.place } : {}),
    };
  const file = turnFile(dir, turn.id);
  try {
    save(file, turn);
  } catch (error) {
    discardChatImages(root, ray, uploaded);
    throw error;
  }
  try {
    const started = handOver(
      [
        process.execPath,
        fileURLToPath(new URL("./project-chat-agent.tsx", import.meta.url)),
        root,
        ray,
        id,
        turn.id,
      ],
      {
        env: applySubscriptionEnv(
          {
            ...process.env,
            ...workerChannel(),
            ...serviceCommand(path.join(root, ray)),
            APETOWN_PIN_SUBSCRIPTIONS: "1",
            APETOWN_CLAUDE_SUBSCRIPTION: subscriptionInUse("claude", ray),
          },
          ray,
        ),
        cwd: checkoutPath(root, ray, id),
      },
    );
    save(file, { ...turn, ...started, birth: processBirth(started.pid) });
    noteReply(root, turn.id, started.pid);
  } catch (error) {
    save(file, {
      ...turn,
      error: "Could not start the chat. " + (error as Error).message,
    });
  }
  return { id: turn.id };
}

/** Waiting messages drain in order. Explicit requests and teammate turns retain their individual identity. */
const queuedDir = (dir: string) => path.join(dir, "queued");
/** by only when someone other than the sender changed it. */
type Edited = { at: string; by?: string };
type Waiting = {
  edited?: Edited;
  /** The person said it is urgent: it starts before everything else that waits. */ urgent?: true;
  byOwner?: true;
  /** Out of quota: it waits here, and every message on the same model with it. */ quota?: QuotaMark;
  continuedFrom?: string;
  originTurn?: string;
  source?: Turn["source"];
  author?: string;
  override?: boolean;
  keepModel?: boolean;
  model?: string;
  effort?: ThinkingEffort;
  id?: string;
  text: string;
  at?: string;
  by?: string;
  ownerAccess?: true;
  via?: "workspace";
  images?: ChatImage[];
  quotes?: ChatQuote[];
  seen?: SeenPage;
  follows?: string;
};
const queueName = (id: string) =>
  new Date().toISOString().replace(/[:.]/g, "-") + "-" + id + ".json";

/** Owner 21 Dec: a request that meets a used-up subscription is never lost. Owner 24 Dec: it never holds the chat either.
 * A turn that finds no quota for its provider goes back to its place in the queue with this mark. Messages on the same model wait
 * with it and the others start. It is tried again at the reset, or at once when a subscription changes. */
type QuotaMark = {
  /** A review wait belongs only to its submission, not to the chat model. */
  review?: true;
  until: number;
  recheckAfter?: number;
  guessed?: true;
  /** Only asked to slow down: the quota is not used up. */ slow?: true;
  model: string;
  accounts: string;
  reason?: string;
};
export const QUOTA_ERROR =
  /reached its usage limit|rate limited|local sign-in|local login|declined this model or authorization/i;
const RESUME_NOTE =
  "(This request stopped when the subscription ran out of quota; what it already did is in your context. Continue it.)\n\n";
type QueueRow = { file: string; item: Waiting; mark?: QuotaMark };
/** The waiting messages in order, each with the quota wait that holds it now. */
function queueState(
  root: string,
  ray: string,
  id: string,
  now = Date.now(),
): QueueRow[] {
  const dir = directory(root, ray, id);
  const rows: QueueRow[] = entries(queuedDir(dir))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .flatMap((file) => {
      const item = read<Waiting>(path.join(queuedDir(dir), file));
      return item ? [{ file, item }] : [];
    })
    .sort((a, b) => Number(!!b.item.urgent) - Number(!!a.item.urgent));
  if (!rows.some((row) => row.item.quota)) return rows;
  const accounts = subscriptionsKey(),
    marks = new Map<string, QuotaMark>(),
    reviews = new Map<Waiting, QuotaMark>();
  for (const { item } of rows)
    if (
      item.quota &&
      now < item.quota.until &&
      item.quota.accounts === accounts
    ) {
      if (item.quota.review) reviews.set(item, item.quota);
      else marks.set(item.quota.model, item.quota);
    }
  if (!marks.size && !reviews.size) return rows;
  let own = "";
  try {
    own = chatConfig(root, ray, getProjectChat(root, ray, id)).model;
  } catch {
    /* No connection: only a named model can match. */
  }
  return rows.map((row) => ({
    ...row,
    mark: reviews.get(row.item) ?? marks.get(row.item.model ?? own),
  }));
}
const quotaProvider = (model: string) =>
  providerOfModel(model) === "claude" ? "Claude" : "ChatGPT";

// Older pauses described a board-wide outage. Correct the display, not the saved record.
function pauseText(error: string, model?: string) {
  return model
    ? error.replace(
        /^No connected subscription has quota left(?=, so this turn paused after )/,
        `This request is waiting for ${quotaProvider(model)} quota`,
      )
    : error;
}
/** What the chat and the project's card say while messages wait for quota. */
function quotaWaitOf(rows: QueueRow[]) {
  const held = rows.flatMap((row) => row.mark ?? []);
  if (!held.length) return undefined;
  const { until, guessed, slow, reason } = held.reduce((a, b) =>
    b.until < a.until ? b : a,
  );
  // A one-off request can use a different provider from the chat default.
  const providers = new Set(
    held.map((mark) => (mark.review ? "reviewer" : quotaProvider(mark.model))),
  );
  const scope = [...providers].sort().join(" and ");
  return {
    resetsAt: until,
    guessed,
    slow,
    reason,
    count: held.length,
    scope,
    ...(providers.has("reviewer") ? { review: true } : {}),
  };
}
/** "-0-" sorts it before a message sent in the same millisecond. */
const queuedAs = (turn: Turn) =>
  turn.place ?? turn.at.replace(/[:.]/g, "-") + "-0-" + turn.id + ".json";
/** Puts a turn without quota back in the queue. One that did nothing yet leaves no trace in the chat (null); one that
 * did keeps its record, and what waits goes on from it. */
function parkForQuota(
  root: string,
  ray: string,
  id: string,
  turn: Turn,
  error: unknown,
): Turn | null {
  const dir = directory(root, ray, id),
    out = quotaOutOf(error),
    said = (error as Error).message;
  const { model, effort } = turn.switched?.from ?? turn;
  const quota: QuotaMark = {
    model: model ?? chatConfig(root, ray, getProjectChat(root, ray, id)).model,
    accounts: subscriptionsKey(),
    until: out?.until ?? Date.now() + RECHECK,
    ...(out && !out.guessed ? {} : { guessed: true as const }),
    ...(out?.review ? { review: true as const } : {}),
    ...(out?.slow ? { slow: true as const } : {}),
    ...(out?.recheckAfter ? { recheckAfter: out.recheckAfter } : {}),
    ...(/sign-in|login|authorization/i.test(said) ? { reason: said } : {}),
  };
  const kept = {
    at: turn.at,
    keepModel: turn.keepModel,
    quota,
    ...(turn.edited ? { edited: turn.edited } : {}),
    ...(turn.byOwner ? { byOwner: true as const } : {}),
    ...(turn.source ? { source: turn.source } : {}),
    ...(model ? { model, effort, override: true } : {}),
    ...(turn.by
      ? { by: turn.by, author: turn.author }
      : turn.ownerAccess
        ? { ownerAccess: true as const }
        : {}),
    ...(turn.via ? { via: turn.via } : {}),
    ...(turn.images?.length ? { images: turn.images } : {}),
    ...(turn.quotes?.length ? { quotes: turn.quotes } : {}),
    ...(turn.follows ? { follows: turn.follows } : {}),
    ...(turn.seen ? { seen: turn.seen } : {}),
  };
  const steps = readEvents(dir, turn.id).filter(
    (event) => event.kind === "start" && !NOT_TOOLS.includes(event.name),
  ).length;
  mkdirSync(queuedDir(dir), { recursive: true });
  if (!steps) {
    save(path.join(queuedDir(dir), queuedAs(turn)), {
      ...kept,
      id: turn.id,
      text: turn.text,
      ...(turn.continuedFrom
        ? { continuedFrom: turn.continuedFrom, originTurn: turn.originTurn }
        : {}),
    } satisfies Waiting);
    for (const file of [turnFile, eventFile, factsFile, stepsFile, traceFile])
      rmSync(file(dir, turn.id), { force: true });
    return null;
  }
  // Someone else may have pressed Continue: the original words are never saved under their name.
  const origin = turn.originTurn ?? turn.id,
    text = turn.text;
  save(path.join(queuedDir(dir), queuedAs(turn)), {
    ...kept,
    id: randomUUID(),
    text:
      turn.continuedFrom || text.startsWith(RESUME_NOTE)
        ? text
        : RESUME_NOTE + text,
    continuedFrom: turn.id,
    originTurn: origin,
  } satisfies Waiting);
  return {
    ...turn,
    endedAt: new Date().toISOString(),
    error:
      (quota.reason
        ? "The subscription could not be used (" +
          quota.reason.replace(/[.]$/, "") +
          ")"
        : quota.review
          ? "This request is waiting for reviewer quota"
          : quota.slow
            ? "The provider is not taking requests for this model right now"
            : `This request is waiting for ${quotaProvider(quota.model)} quota`) +
      ", so this turn paused after " +
      steps +
      (steps === 1 ? " step" : " steps") +
      ". It goes on from there by itself.",
  };
}
/** Starts the waiting messages of every chat whose quota wait has ended (the board checks each minute and on a switch). */
export function resumeQuotaWaits(
  root: string,
  ray: string,
  {
    now = Date.now(),
    start = queueProjectChat,
    heldFor,
  }: {
    now?: number;
    start?: typeof queueProjectChat;
    heldFor?: (id: string, row: QueueRow) => void;
  } = {},
) {
  const resumed: string[] = [];
  for (const id of entries(chatRoot(root, ray)).filter((id) =>
    CHAT_ID.test(id),
  )) {
    // Before 24 Dec one file held the whole chat; its messages are tried like any others.
    const old = path.join(directory(root, ray, id), "quota-wait.json"),
      held = existsSync(old);
    if (held) rmSync(old, { force: true });
    try {
      const rows = queueState(root, ray, id, now);
      if (!held && !rows.some((row) => row.item.quota)) continue;
      if (startQueuedTurn(root, ray, id, start, now)) resumed.push(id);
      else if (heldFor)
        for (const row of rows)
          if (
            row.mark &&
            row.item.quota === row.mark &&
            !row.mark.review &&
            !row.mark.slow &&
            !row.mark.guessed &&
            (row.mark.recheckAfter ?? 0) <= now
          )
            heldFor(id, row);
    } catch (error) {
      console.error("Could not start the waiting message:", error);
    }
  }
  return resumed;
}
/** A provider can recover before another provider's reset without a Settings change.
 * Probe once per model per scan, outside the queue lock. Re-read under the lock:
 * Stop, Switch model or a newer refusal may have won while we were asking. */
export async function scanQuotaWaits(
  root: string,
  ray: string,
  { start = queueProjectChat, available = availableForTurn } = {},
) {
  const held: [string, QueueRow][] = [];
  const resumed = resumeQuotaWaits(root, ray, {
    start,
    heldFor: (id, row) => held.push([id, row]),
  });
  const saved = held.length && readConfig(root, ray);
  if (!saved) return resumed;
  const checked = new Map<string, boolean>();
  for (const [id, { file, item }] of held) {
    const mark = item.quota!;
    try {
      const key = JSON.stringify([mark.model, !!item.keepModel]);
      if (!checked.has(key))
        checked.set(
          key,
          await available(
            root,
            ray,
            saved,
            chatConnection(saved, mark.model, ray),
            item.keepModel,
          ),
        );
      if (!checked.get(key)) continue;
      const dir = directory(root, ray, id);
      const released = withQueueLock(dir, () => {
        const pathName = path.join(queuedDir(dir), file);
        const current = read<Waiting>(pathName);
        if (
          !current?.quota ||
          current.id !== item.id ||
          JSON.stringify(current.quota) !== JSON.stringify(mark)
        )
          return false;
        // Keep it eligible for later scans if another chat has taken the last slot.
        current.quota.until = 0;
        save(pathName, current);
        return true;
      });
      if (released && startQueuedTurn(root, ray, id, start)) resumed.push(id);
    } catch (error) {
      console.error("Could not recheck the waiting message:", error);
    }
  }
  return resumed;
}

/** Switch model on a quota wait: the messages it holds run on the chosen model. The chat's own model stays. */
export function switchWaitingModel(
  root: string,
  ray: string,
  id: string,
  model: string,
  effort?: ThinkingEffort,
  start = queueProjectChat,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    // An agent may be editing one of them in its own process.
    held = withQueueLock(dir, () => {
      const rows = queueState(root, ray, id).filter(
        (row) => row.mark && !row.mark.review,
      );
      for (const { file, item } of rows) {
        const { quota, ...rest } = item;
        save(path.join(queuedDir(dir), file), {
          ...rest,
          model,
          effort,
          override: true,
        } satisfies Waiting);
      }
      return rows;
    });
  return {
    switched: held.length,
    started: startQueuedTurn(root, ray, id, start),
  };
}
/** Stop on a quota wait: the messages it holds stay in the chat as stopped and are never tried again. */
export function stopWaitingForQuota(
  root: string,
  ray: string,
  id: string,
  by = "owner",
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    at = new Date().toISOString(),
    held = withQueueLock(dir, () => {
      const rows = queueState(root, ray, id).filter((row) => row.mark);
      for (const { file, item } of rows) {
        const { quota, override, text, ...rest } = item,
          turnId = item.id && CHAT_ID.test(item.id) ? item.id : randomUUID();
        const turn: Turn = {
          ...rest,
          id: turnId,
          text,
          at: item.at ?? at,
          endedAt: at,
          error: "Stopped by the " + by + " while it waited for quota.",
          stopped: { by, at, ran: [] },
        };
        save(turnFile(dir, turnId), turn);
        rmSync(path.join(queuedDir(dir), file), { force: true });
        try {
          foldChatTurn(dir, turn, []);
        } catch (error) {
          console.error(
            "Could not fold the stopped message into the context file:",
            error,
          );
        }
      }
      return rows;
    });
  return {
    chat: id,
    stopped: held.length > 0,
    killed: false,
    line: held.length
      ? "Stopped " +
        held.length +
        (held.length === 1 ? " waiting message." : " waiting messages.")
      : "Nothing is running in this chat.",
  };
}

/** A message from the board in the owner's name (an answered decision, owner 7 Dec): starts a turn at once, or, while a
 * turn runs, waits for the next one (the running turn starts it when it ends). */
export function sendToChat(
  root: string,
  ray: string,
  id: string,
  text: string,
  start = queueProjectChat,
  turnId?: string,
  choice: { model?: string; effort?: ThinkingEffort; keepModel?: boolean } = {},
  from: {
    by?: string;
    author?: string;
    byOwner?: boolean;
    /** The sending turn was the owner's own; the request keeps those rights while it waits. */ ownerAccess?: boolean;
    urgent?: boolean;
  } = {},
  uploads: ChatImageUpload[] = [],
): "started" | "queued" {
  const chat = getProjectChat(root, ray, id);
  const snapshot =
    turnId && !choice.model ? chatConfig(root, ray, chat) : choice;
  const dir = directory(root, ray, id);
  mkdirSync(queuedDir(dir), { recursive: true });
  const images = saveChatImages(root, ray, uploads);
  save(path.join(queuedDir(dir), queueName(randomUUID())), {
    text,
    at: new Date().toISOString(),
    ...(images.length ? { images } : {}),
    ...(from.urgent ? { urgent: true as const } : {}),
    ...(from.by
      ? { by: from.by, author: from.author }
      : from.byOwner
        ? { byOwner: true as const }
        : from.ownerAccess
          ? { ownerAccess: true as const }
          : {}),
    ...(turnId ? { id: turnId } : {}),
    keepModel: choice.keepModel,
    ...(snapshot.model
      ? { model: snapshot.model, effort: snapshot.effort, override: true }
      : {}),
  } satisfies Waiting);
  return startQueuedTurn(root, ray, id, start) ? "started" : "queued";
}

/** Owner 20 Dec: a message sent from the chat box while the agent works. Saved once (a resend of the same message ID
 * is not queued again), shown in the chat as waiting, and started at once if the turn ended meanwhile. */
function waitForTurnEnd(
  root: string,
  ray: string,
  id: string,
  dir: string,
  item: Waiting & { id: string },
  uploads: ChatImageUpload[],
) {
  if (
    entries(queuedDir(dir)).some((file) =>
      file.endsWith("-" + item.id + ".json"),
    )
  )
    return { id: item.id, queued: true as const };
  const images = saveChatImages(root, ray, uploads);
  mkdirSync(queuedDir(dir), { recursive: true });
  try {
    save(path.join(queuedDir(dir), queueName(item.id)), {
      ...item,
      at: new Date().toISOString(),
      ...(images.length ? { images } : {}),
    } satisfies Waiting);
  } catch (error) {
    discardChatImages(root, ray, images);
    throw error;
  }
  try {
    if (startQueuedTurn(root, ray, id) && existsSync(turnFile(dir, item.id)))
      return { id: item.id };
  } catch (error) {
    console.error("Could not start the waiting message:", error);
  }
  return { id: item.id, queued: true as const };
}

/** The messages waiting in a chat, oldest first, as the chat view shows them. */
// A worker can take the queue in another process while the board saves an edit.
function withQueueLock<T>(dir: string, action: () => T): T {
  const lock = path.join(dir, ".queue-lock");
  const deadline = Date.now() + 500;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const stat = statSync(lock, { throwIfNoEntry: false });
      if (stat && Date.now() - stat.mtimeMs > 60000) {
        rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() > deadline)
        throw new ChatError("Queue busy. Try again.", 409);
      Bun.sleepSync(5);
    }
  }
  try {
    return action();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
function editableQueueItem(m: Waiting) {
  return (
    !!m.id &&
    !m.source &&
    !m.byOwner &&
    !m.continuedFrom &&
    !m.originTurn &&
    !!(m.ownerAccess || m.author || m.by || messageSender(m)?.endsWith("agent"))
  );
}
/** The owner changes any waiting request; a teammate only their own. */
const mayChange = (m: Waiting, owner: boolean, author?: string) =>
  owner || (!!m.author && author === m.author);
export function editQueuedMessage(
  root: string,
  ray: string,
  id: string,
  turn: string,
  previous: unknown,
  value: unknown,
  owner: boolean,
  author?: string,
  page?: string,
  /** Where its quotes stand in the new text. */ places?: unknown,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  return withQueueLock(dir, () => {
    const row = queueState(root, ray, id, Date.now()).find(
      (r) => r.item.id === turn,
    );
    if (!row) throw new ChatError("This message is no longer queued.", 409);
    const m = row.item;
    if (!editableQueueItem(m) || !mayChange(m, owner, author))
      throw new ChatError("You cannot edit this message.", 403);
    if (previous !== m.text)
      throw new ChatError(
        "This message changed. Reopen it before saving.",
        409,
      );
    const text = typeof value === "string" ? value.trim() : "";
    if (!text || text.length > 16000)
      throw new ChatError("Enter 1 to 16,000 characters.");
    if (messageSender({ ...m, text }) !== messageSender(m))
      throw new ChatError("Keep the original sender prefix.");
    const kept = settleParts(
      value as string,
      (m.quotes ?? []).map((quote, i) => ({
        ...quote,
        pos: Array.isArray(places) ? (places[i] as unknown) : quote.pos,
      })),
      (part) => settledText(root, ray, part, m, page),
    );
    if (
      kept.text !== m.text ||
      kept.quotes.some((quote, i) => quote.pos !== m.quotes?.[i]?.pos)
    )
      save(path.join(queuedDir(dir), row.file), {
        ...m,
        text: kept.text,
        ...(kept.quotes.length ? { quotes: kept.quotes } : {}),
        edited: {
          at: new Date().toISOString(),
          ...(owner && messageSender(m) ? { by: "the owner" } : {}),
        },
      } satisfies Waiting);
    return { text: kept.text };
  });
}
/** Inside the queue lock: the message leaves the queue for good, with the files nothing else uses. */
function dropQueued(
  root: string,
  ray: string,
  dir: string,
  file: string,
  turnId: string,
) {
  const out = path.join(dir, "withdrawn-" + turnId + ".json");
  renameSync(path.join(queuedDir(dir), file), out);
  dropFiles(root, ray, dir, out);
  rmSync(out, { force: true });
}
/** A person puts a waiting message before everything else that waits. A running reply is not cut off. */
export function urgentQueuedMessage(
  root: string,
  ray: string,
  id: string,
  turn: string,
  owner: boolean,
  author?: string,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  return withQueueLock(dir, () => {
    const row = queueState(root, ray, id).find(
      // An answered decision waits without an ID of its own; the page names it by its file.
      (r) => (r.item.id ?? r.file.slice(0, -5)) === turn,
    );
    if (!row)
      throw new ChatError(
        "This message is no longer waiting. It may have started.",
        409,
      );
    if (!mayChange(row.item, owner, author))
      throw new ChatError("You cannot put this message first.", 403);
    save(path.join(queuedDir(dir), row.file), {
      ...row.item,
      urgent: true,
    } satisfies Waiting);
    return { urgent: true as const };
  });
}
/** A person removes a waiting message in the chat. It never touches a reply that has started. */
export function removeQueuedMessage(
  root: string,
  ray: string,
  id: string,
  turn: string,
  owner: boolean,
  author?: string,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  return withQueueLock(dir, () => {
    const row = queueState(root, ray, id).find((r) => r.item.id === turn);
    if (!row)
      throw new ChatError(
        "This message is no longer waiting. It may have started.",
        409,
      );
    if (!editableQueueItem(row.item) || !mayChange(row.item, owner, author))
      throw new ChatError("You cannot remove this message.", 403);
    dropQueued(root, ray, dir, row.file, turn);
    return { removed: true as const };
  });
}
function waitingMessages(rows: QueueRow[]) {
  return rows.map(({ file, item, mark }) => ({
    id: item.id ?? file.slice(0, -5),
    editable: editableQueueItem(item),
    ...(item.urgent ? { urgent: true } : {}),
    edited: item.edited,
    at: item.at,
    text: String(item.text ?? ""),
    by: item.by,
    author: item.author,
    sender: messageSender(item),
    model: item.model,
    effort: item.effort,
    ...(mark ? { quota: true } : {}),
    ...(item.images?.length ? { images: chatImageView(item.images) } : {}),
    ...(item.quotes?.length ? { quotes: item.quotes } : {}),
    ...(item.follows ? { follows: item.follows } : {}),
  }));
}

/** One queued message may be a long decision answer with its questions. Short ones start together only up to 64,000
 * characters: a request over the limit was refused and stayed first in the queue, so the chat never went on. */
const MAX_QUEUED_TEXT = 400_000,
  MAX_JOINED_TEXT = 64_000,
  MAX_RESUMED_TEXT = 300_000;
/** Starts the waiting messages as one turn when the chat is idle: their texts in the order sent (each marked with its
 * writer when people differ), all their files, and the first message's ID; false when a turn still runs or nothing waits. */
export function startQueuedTurn(
  root: string,
  ray: string,
  id: string,
  start = queueProjectChat,
  now = Date.now(),
): boolean {
  const dir = directory(root, ray, id);
  if (!existsSync(queuedDir(dir)) || !activeChat(root, ray, dir)) return false;
  return withQueueLock(dir, () => {
    if (getTurns(dir).some(busy)) return false;
    const open = queueState(root, ray, id, now).filter((row) => !row.mark),
      files = open.map((row) => row.file);
    if (!files.length) return false;
    if (
      restartHold(root) ||
      diskFull(dir) ||
      topicsFull(root, ray, getProjectChat(root, ray, id)) ||
      boardFull(root, open[0]?.item)
    ) {
      if (!existsSync(heldFile(dir))) save(heldFile(dir), {});
      return false;
    }
    const items = open.map((row) => row.item);
    const first = items[0]!;
    // Only ordinary, adjacent messages from one sender on the same settings may be coalesced.
    const split = items.findIndex(
      (item, i) =>
        i > 0 &&
        (first.continuedFrom ||
          item.continuedFrom ||
          !!first.urgent !== !!item.urgent ||
          first.source ||
          item.source ||
          first.override ||
          item.override ||
          // Keep each quote with its own comment.
          !!first.quotes ||
          !!item.quotes ||
          !!first.by ||
          !!item.by ||
          first.author ||
          item.author ||
          item.by !== first.by ||
          messageSender(item) !== messageSender(first) ||
          item.ownerAccess !== first.ownerAccess ||
          item.via !== first.via ||
          first.follows ||
          item.follows ||
          first.seen?.turn ||
          item.seen?.turn ||
          // Words about one page are not read as words about another.
          JSON.stringify(item.seen) !== JSON.stringify(first.seen) ||
          (first.model && item.model !== first.model) ||
          (first.effort !== item.effort && first.model)),
    );
    if (split > 0) {
      items.splice(split);
      files.splice(split);
    }
    let joined = 0;
    const full = items.findIndex(
      (item, i) =>
        (joined += String(item.text ?? "").length + 2) > MAX_JOINED_TEXT &&
        i > 0,
    );
    if (full > 0) {
      items.splice(full);
      files.splice(full);
    }
    const text = items
      .map((item) => String(item.text ?? "").trim())
      .filter(Boolean)
      .join("\n\n");
    const images = items.flatMap((item) => item.images ?? []);
    const edited = items.find((item) => item.edited)?.edited;
    const input = {
      id: first.id && CHAT_ID.test(first.id) ? first.id : randomUUID(),
      text,
      merged: items.length > 1 || text.length > 16_000,
      place: files[0],
      keepModel: first.keepModel,
      ...(first.byOwner ? { byOwner: true } : {}),
      ...(edited ? { edited } : {}),
      ...(first.continuedFrom && first.originTurn
        ? { continues: { from: first.continuedFrom, origin: first.originTurn } }
        : {}),
      ...(images.length ? { retainedImages: images } : {}),
      ...(first.quotes ? { retainedQuotes: first.quotes } : {}),
      ...(first.seen ? { seen: first.seen } : {}),
      ...(first.follows ? { follows: first.follows } : {}),
      ...(first.by ? { by: first.by, author: first.author } : {}),
      ...(items.some((item) => item.ownerAccess) &&
      items.every((item) => !item.by)
        ? { ownerAccess: true }
        : {}),
      ...(first.via ? { via: first.via } : {}),
      ...(first.source ? { source: first.source } : {}),
      ...(first.model ? { model: first.model, effort: first.effort } : {}),
    };
    try {
      if (
        !admitReply(root, first, () => {
          start(root, ray, id, input);
        })
      ) {
        if (!existsSync(heldFile(dir))) save(heldFile(dir), {});
        return false;
      }
    } catch (error) {
      if (error instanceof ChatError && error.status === 409) return false;
      throw error;
    }
    // A link or a notice about a message that joined the first one still finds its words.
    if (items.length > 1)
      save(path.join(dir, "joined.json"), {
        ...read<Record<string, string>>(path.join(dir, "joined.json")),
        ...Object.fromEntries(
          items
            .slice(1)
            .flatMap((item) => (item.id ? [[item.id, input.id]] : [])),
        ),
      });
    for (const file of files)
      rmSync(path.join(queuedDir(dir), file), { force: true });
    return true;
  });
}

/** Which waiting messages a pending restart put back, by message ID, so one put back twice keeps its place. */
const heldFile = (dir: string) => path.join(dir, "restart-held.json");
/** A turn launched while the board waits to restart goes back to its chat's queue before it does anything: same ID,
 * writer, model and files. The first one put back came from the head of the queue, so it returns there. */
function stepAside(dir: string, turn: Turn) {
  const names = read<Record<string, string>>(heldFile(dir));
  const name =
    names?.[turn.id] ??
    (names ? "" : "0-") +
      turn.at.replace(/[:.]/g, "-") +
      "-" +
      turn.id +
      ".json";
  mkdirSync(queuedDir(dir), { recursive: true });
  save(path.join(queuedDir(dir), name), {
    id: turn.id,
    text: turn.text,
    keepModel: turn.keepModel,
    at: turn.at,
    ...(turn.edited ? { edited: turn.edited } : {}),
    ...(turn.byOwner ? { byOwner: true as const } : {}),
    ...(turn.continuedFrom
      ? { continuedFrom: turn.continuedFrom, originTurn: turn.originTurn }
      : {}),
    ...(turn.source ? { source: turn.source } : {}),
    ...(turn.model
      ? { model: turn.model, effort: turn.effort, override: true }
      : {}),
    ...(turn.by
      ? { by: turn.by, author: turn.author }
      : turn.ownerAccess
        ? { ownerAccess: true as const }
        : {}),
    ...(turn.via ? { via: turn.via } : {}),
    ...(turn.images?.length ? { images: turn.images } : {}),
    ...(turn.quotes?.length ? { quotes: turn.quotes } : {}),
    ...(turn.follows ? { follows: turn.follows } : {}),
    ...(turn.seen ? { seen: turn.seen } : {}),
  } satisfies Waiting);
  save(heldFile(dir), { ...names, [turn.id]: name });
  rmSync(turnFile(dir, turn.id), { force: true });
}
/** Starts what a pending restart, a full disk or a full board held back (at the board's start, then every minute): urgent messages
 * first, then the one that has waited longest, whichever workspace it is in. */
export function resumeHeldEverywhere(
  places: (readonly [root: string, ray: string])[],
  start = queueProjectChat,
) {
  const held = places.flatMap(([root, ray]) => {
    if (restartHold(root) || diskFull(path.join(root, ray))) return [];
    try {
      return entries(chatRoot(root, ray))
        .filter(
          (id) =>
            CHAT_ID.test(id) && existsSync(heldFile(directory(root, ray, id))),
        )
        .map((id) => {
          const first = queueState(root, ray, id)[0];
          return {
            root,
            ray,
            id,
            later: first?.item.urgent ? 0 : 1,
            since: first?.file ?? "",
          };
        });
    } catch (error) {
      console.error("Held turns in " + ray + ":", error);
      return [];
    }
  });
  return held
    .sort((a, b) => a.later - b.later || a.since.localeCompare(b.since))
    .filter(({ root, ray, id }) => {
      const file = heldFile(directory(root, ray, id));
      try {
        rmSync(file, { force: true });
        return startQueuedTurn(root, ray, id, start);
      } catch (error) {
        try {
          if (!existsSync(file)) save(file, {});
        } catch (retry) {
          console.error("Could not mark held turn:", retry);
        }
        console.error("Could not start the waiting message:", error);
        return false;
      }
    });
}
export const resumeHeldTurns = (
  root: string,
  ray: string,
  start = queueProjectChat,
) => resumeHeldEverywhere([[root, ray]], start).map(({ id }) => id);

export async function runProjectChatTurn(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  reply: (input: {
    ownerAccess: boolean;
    context: string;
    message: string;
    heading: string;
    history: ReturnType<typeof contextHistory>;
    keepModel?: boolean;
    model?: string;
    effort?: ThinkingEffort;
    provider?: HarnessConfig["provider"];
    auth?: HarnessConfig["auth"];
    turnStarted: number;
    attachments: readonly MessageAttachment[];
    record: (event: ChatEvent) => void;
    onNoToolCalls?: ReturnType<typeof followThrough>;
    recordStep: (trace: ChatTrace, index: number) => void;
    recordTrace: (trace: ChatTrace) => void;
    /** Saves the running commands' last output lines for the chat view; an empty map removes them. */
    live: (map: Record<string, { tail: string; at: string }>) => void;
    /** Aborted when the owner stops the turn (stopProjectChatTurn): the model call and running commands end. */
    previous?: RouteState;
    route: (state: RouteUpdate) => void;
    stop: AbortSignal;
  }) => Promise<string>,
) {
  const dir = directory(root, ray, id),
    file = turnFile(dir, turnId);
  let turn = read<Turn>(file);
  // Do not finish a very fast turn before the board has saved the running process information.
  for (let i = 0; turn && !turn.pid && !turn.error && i < 250; i++) {
    await Bun.sleep(20);
    turn = read<Turn>(file);
  }
  if (turn?.pid !== process.pid || !busy(turn)) return;
  if (restartHold(root)) return stepAside(dir, turn);
  const context = readChatContext(root, ray, id),
    heading = messageHeading(turn.source);
  // A merge that conflicted at the end of the last turn: this turn starts by resolving it (owner 7 Dec).
  let traced: ChatTrace | undefined;
  // Owner 7 Dec: Stop on the board (or the stop command) writes a stop request; the turn acknowledges it and aborts.
  const stop = new AbortController();
  const watchStop = () => {
    if (stop.signal.aborted) return;
    try {
      const request = read<StopRequest>(stopFile(dir, turnId));
      if (!request) return;
      save(stopFile(dir, turnId), {
        ...request,
        ack: new Date().toISOString(),
      });
      stop.abort(Error("Stopped by the " + request.by + "."));
    } catch {}
  };
  const stopTimer = setInterval(watchStop, 300);
  watchStop();
  try {
    // Owner 7 Dec: commits that reached the project's main branch outside the board since the agent's last turn.
    // Read after the stop watcher starts, so a Stop during these git calls is still acknowledged at once.
    const outside = await turnOutsideCommits(root, ray, id, dir, turnId);
    if (stop.signal.aborted) throw stop.signal.reason;
    const attachments = chatImageAttachments(root, ray, turn.images),
      reader = replyReader(root, ray, turn);
    const original =
      turn.originTurn && read<Turn>(turnFile(dir, turn.originTurn));
    const request =
      turn.continuedFrom && original
        ? (turn.by ? "[" + turn.by + "] " : "") +
          continuationMessage(
            withQuotes(
              original.quotes,
              original.text,
              original.by ? "[" + original.by + "] " : "",
            ),
            progressEvents(dir, turn.continuedFrom),
          )
        : withQuotes(
            turn.quotes,
            turn.text || "Look at the attached image.",
            turn.by ? "[" + turn.by + "] " : "",
          ); // owner 11 Dec: the agent sees who wrote
    const page = isPersonal(root)
      ? pageNote(ray, (turn.continuedFrom && original ? original : turn).seen)
      : "";
    const message =
      conflictNote(readMerges(dir)) +
      outsideCommitsSection(outside) +
      threadNote(dir, turn.continuedFrom && original ? original : turn) +
      request +
      // The personal agent has no shell: it gets the list of files and a tool that reads them.
      (isPersonal(root)
        ? page && "\n\n" + page
        : chatFileNote(root, ray, turn.images)) +
      repliesForAgent(
        reader.root,
        (turn.continuedFrom && original ? original : turn).text,
        reader.mayRead,
      );
    const earlier = getTurns(dir).filter((t) => t.id !== turnId);
    const maxSteps = readWorkspaceSettings(path.join(root, ray)).maxSteps;
    const submission = turn.continuedFrom && original ? original : turn;
    const receipt =
      isPersonal(root) && submission.seen?.turn && !submission.source
        ? passFollowUp(ray, submission.seen, submission)
        : undefined;
    let answer =
      receipt ??
      (await reply({
        // The workspace agent passes such work on; the project's agent, which makes it, looks at it once more.
        onNoToolCalls: reviews(
          isPersonal(root) && !turn.source && !submission.source
            ? missedRequestReview(submission.text, maxSteps, () =>
                readEvents(dir, turnId),
              )
            : undefined,
          followThrough(turn, earlier, maxSteps) ??
            (getProjectChat(root, ray, id).workspace
              ? undefined
              : depthReview(
                  (turn.continuedFrom && original ? original : turn).text,
                  maxSteps,
                )),
          // The personal agent has no web tools: it sends such a question on instead.
          turn.source || isPersonal(root)
            ? undefined
            : outsideReview(
                (turn.continuedFrom && original ? original : turn).text,
                maxSteps,
                () => readEvents(dir, turnId),
              ),
          isPersonal(root)
            ? undefined
            : opinionReview(maxSteps, () => readEvents(dir, turnId)),
          lengthReview(
            (turn.continuedFrom && original ? original : turn).text,
            maxSteps,
          ),
        ),
        ownerAccess: turn.ownerAccess === true && !turn.by,
        context,
        message,
        heading,
        history: contextHistory(context, message, heading),
        model: turn.model,
        effort: turn.effort,
        keepModel: turn.keepModel,
        provider:
          turn.provider === "claude" || turn.provider === "codex"
            ? turn.provider
            : undefined,
        auth: turn.auth,
        previous: earlier.at(-1),
        route: (state) => {
          Object.assign(turn!, state);
          unlessFull(() => save(file, turn!));
        },
        turnStarted: Date.parse(turn.at),
        attachments,
        stop: stop.signal,
        record: (event) =>
          appendUnlessFull(
            eventFile(dir, turnId),
            JSON.stringify(event) + "\n",
          ),
        recordStep: (trace, index) => {
          try {
            const entry = trace.steps[index]!;
            save(runningCapture(dir, turnId, index), entry.capture);
            entry.rawVersion = randomUUID();
            save(stepsFile(dir, turnId), stepsOf(trace));
          } catch {
            console.warn("Could not save live step", index);
          }
        },
        recordTrace: (trace) => {
          traced = trace;
          unlessFull(() => {
            save(factsFile(dir, turnId), factsOf(trace));
            save(traceFile(dir, turnId), trace);
            save(stepsFile(dir, turnId), stepsOf(trace));
          });
          for (const step of trace.steps)
            if (step.rawVersion)
              rmSync(runningCapture(dir, turnId, step.index), { force: true });
        },
        live: (map) => {
          unlessFull(() => saveProgress(dir, turnId, map));
        },
      }));
    clearInterval(stopTimer);
    try {
      answer = await mergeAtTurnEnd(root, ray, id, dir, turnId, answer);
    } catch (error) {
      if (!noRoom(error)) throw error;
      answer = [
        answer,
        "This computer's disk is full, so the changes of this reply are not merged yet. They are kept.",
      ].join(String.fromCharCode(10, 10));
    }
    try {
      const project = getProjectChat(root, ray, id).projectId;
      if (project) {
        const since = Date.parse(turn.at);
        noteResultChanges(root, ray, dir, project, turnId, since);
        noteWorkspaceDocuments(root, ray, dir, turnId, since);
      }
    } catch (error) {
      console.error(
        "Could not note the Result files this turn changed:",
        error,
      );
    }
    try {
      answer = settledText(root, ray, answer, turn);
    } catch (error) {
      console.error("Could not settle the replies shown in an answer:", error);
    }
    turn = {
      ...turn,
      answer,
      endedAt: new Date().toISOString(),
      ...(!isPersonal(root) && researched(readEvents(dir, turnId))
        ? { researched: true as const }
        : {}),
    };
  } catch (error) {
    clearInterval(stopTimer);
    if (stop.signal.aborted)
      turn = await recordStoppedTurn(
        root,
        ray,
        id,
        dir,
        turn,
        read<StopRequest>(stopFile(dir, turnId)),
      );
    else {
      // Left without an answer, so the board continues it like any reply whose program ended, three times at most.
      if (memoryOut(error)) {
        saveProgress(dir, turnId, {});
        save(file, { ...turn!, memoryOut: true });
        return;
      }
      const said =
        (error as Error).message || "The chat ended before it replied.";
      const parked =
        quotaOutOf(error) || QUOTA_ERROR.test(said)
          ? parkForQuota(root, ray, id, turn!, error)
          : undefined;
      if (parked === null) {
        saveProgress(dir, turnId, {});
        forgetReply(root, turnId);
        try {
          startQueuedTurn(root, ray, id);
        } catch (error) {
          console.error("Could not start the waiting message:", error);
        }
        return;
      }
      turn = parked ?? {
        ...turn!,
        error: said,
        endedAt: new Date().toISOString(),
      };
    }
  }
  if (turn) delete turn.waitUntil;
  unlessFull(() => saveProgress(dir, turnId, {}));
  // Fold the finished turn into the context file before the board sees it finished, so the next turn reads it.
  try {
    foldChatTurn(
      dir,
      turn,
      readEvents(dir, turnId),
      traced ?? read<ChatTrace>(traceFile(dir, turnId)),
    );
  } catch (error) {
    console.error("Could not fold the turn into the context file:", error);
  }
  await saveWhenRoom(file, turn);
  forgetReply(root, turnId);
  // Owner 21 Dec: a rename the workspace agent asked for happens once its turn has ended.
  let here = ray;
  try {
    here = (await import("../workspace-admin.ts")).finishPendingRename(
      root,
      ray,
    );
  } catch (error) {
    console.error("Could not rename the workspace:", error);
  }
  // A message that arrived while this turn ran (an answered decision) is the next turn.
  try {
    // A topic that waited for a free place goes before this topic's own next message.
    if (queueState(root, here, id)[0]?.item.urgent)
      startQueuedTurn(root, here, id);
    startWaitingTopics(root, here, id);
    startQueuedTurn(root, here, id);
  } catch (error) {
    console.error("Could not start the waiting message:", error);
  }
}

/** The outside commits a turn opens with: saved beside the turn for the chat's marker, and the pointer moved on. */
async function turnOutsideCommits(
  root: string,
  ray: string,
  id: string,
  dir: string,
  turnId: string,
): Promise<OutsideCommits | null> {
  try {
    const chat = getProjectChat(root, ray, id);
    const repo =
      chat.projectId && projectAgentRepository(root, ray, chat.projectId);
    if (!repo) return null;
    const found = await outsideCommits(
      dir,
      repo,
      undefined,
      firstLook(root, ray, id, dir, repo, turnId),
      projectMainRef(root, ray, getProjectChat(root, ray, id).projectId ?? id),
    );
    // A message that waited for quota already moved the pointer on: it still opens with those commits.
    const kept = read<OutsideCommits>(turnCommitsFile(dir, turnId));
    if (!found) return kept ?? null;
    if (kept?.commits.length)
      found.commits.push(
        ...kept.commits.filter(
          (commit) =>
            !found.commits.some(
              (other) => JSON.stringify(other) === JSON.stringify(commit),
            ),
        ),
      );
    if (found.commits.length) save(turnCommitsFile(dir, turnId), found);
    markOutsideSeen(dir, found.head);
    return found;
  } catch (error) {
    console.error("Could not read the commits by others:", error);
    return null;
  }
}

/** The section the chat's next turn would open with, without moving the pointer (Context view, previews). */
export async function previewOutsideCommits(
  root: string,
  ray: string,
  id: string,
) {
  const chat = getProjectChat(root, ray, id);
  const repo =
    chat.projectId && projectAgentRepository(root, ray, chat.projectId);
  const dir = directory(root, ray, id);
  return outsideCommitsSection(
    repo
      ? await outsideCommits(
          dir,
          repo,
          undefined,
          firstLook(root, ray, id, dir, repo),
          projectMainRef(
            root,
            ray,
            getProjectChat(root, ray, id).projectId ?? id,
          ),
        )
      : null,
  );
}

/** Owner 7 Dec: a chat with no pointer yet looks back to the end of its last turn (not at the latest 10 commits), leaving
 * out what its own checkout holds (the agent's merged work); a chat with no earlier turn starts from the current head. */
function firstLook(
  root: string,
  ray: string,
  id: string,
  dir: string,
  repo: string,
  currentTurn?: string,
) {
  const last = getTurns(dir)
    .filter((turn) => turn.id !== currentTurn)
    .at(-1);
  if (!last) return {};
  const checkout = checkoutPath(root, ray, id);
  const own =
    !samePath(repo, checkout) && existsSync(path.join(checkout, ".git"))
      ? headFromFiles(checkout)
      : null;
  return { since: last.endedAt ?? last.at, exclude: own ? [own] : [] };
}

/** The steps a turn ran, in plain words (a tool's description, else its name), for a stopped turn's record. */
function ranSteps(dir: string, turnId: string) {
  return readEvents(dir, turnId).flatMap((event) =>
    event.kind === "start" &&
    event.name !== "context_fold" &&
    event.name !== "merge"
      ? [String(event.title || event.name)]
      : [],
  );
}
export const stoppedLine = (by: string, steps: number) =>
  "Stopped by the " +
  by +
  " after " +
  (steps ? steps + (steps === 1 ? " step" : " steps") : "no steps") +
  ". What it changed so far is kept.";

/** Records a stopped turn: who stopped it and what ran, then the end-of-turn merge for what it changed, as for a reply.
 * Called by the turn's own process when it aborts, or by the board when that process had to be killed. */
async function recordStoppedTurn(
  root: string,
  ray: string,
  id: string,
  dir: string,
  turn: Turn,
  request: StopRequest | undefined,
  killed = false,
) {
  const ran = ranSteps(dir, turn.id),
    by = request?.by || "owner";
  const stopped: TurnStop = {
    by,
    at: request?.at ?? new Date().toISOString(),
    ran: ran.slice(-40),
    ...(killed ? { killed } : {}),
  };
  let record: Turn = {
    ...turn,
    error: stoppedLine(by, ran.length),
    stopped,
    endedAt: new Date().toISOString(),
  };
  // Saved before the merge when the board finishes it: a dead turn without a record would be resumed after a restart.
  if (killed) save(turnFile(dir, turn.id), record);
  const summary =
    "Stopped by the " +
    by +
    ": " +
    (turn.text
      .split("\n")
      .find((line) => line.trim())
      ?.trim()
      .slice(0, 120) ?? "turn");
  const merged = await mergeAtTurnEnd(root, ray, id, dir, turn.id, summary);
  const notes = merged.slice(summary.length).trim();
  if (notes) record = { ...record, error: record.error + "\n" + notes };
  return record;
}

/** Owner 7 Dec: stops a chat's running turn without restarting the board. Writes a stop request; the turn's process
 * aborts its model call and running commands, records the turn as stopped with what ran, and merges what it changed.
 * When the process does not acknowledge within `graceMs` (or dies), its whole process tree is killed and the board
 * records and merges the turn itself. Resolves once the turn has ended. */
export async function stopProjectChatTurn(
  root: string,
  ray: string,
  id: string,
  {
    by = "owner",
    graceMs = 15_000,
    finishMs = 5 * 60_000,
    poll = 250,
    only,
  }: {
    by?: string;
    graceMs?: number;
    finishMs?: number;
    poll?: number;
    /** Only this reply: when it has ended meanwhile, nothing else is stopped. */ only?: string;
  } = {},
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    turn = getTurns(dir).at(-1);
  if (only && (turn?.id !== only || !busy(turn)))
    return {
      chat: id,
      stopped: false,
      killed: false,
      line: "It ended before it was stopped.",
    };
  if (!turn || !busy(turn)) return stopWaitingForQuota(root, ray, id, by);
  const file = stopFile(dir, turn.id);
  if (!read<StopRequest>(file))
    save(file, { at: new Date().toISOString(), by } satisfies StopRequest);
  const ended = () => {
    const t = read<Turn>(turnFile(dir, turn.id));
    return t && (t.answer !== undefined || t.error) ? t : undefined;
  };
  const done = (t: Turn, killed = false) => ({
    chat: id,
    turn: turn.id,
    stopped: true,
    killed,
    line: t.error ?? "It replied before it stopped.",
  });
  const started = Date.now();
  for (;;) {
    const t = ended();
    if (t) return done(t);
    const acknowledged = !!read<StopRequest>(file)?.ack,
      dead = !!turn.pid && !replyRuns(turn),
      waited = Date.now() - started;
    if (dead || (!acknowledged && waited > graceMs) || waited > finishMs) break;
    await Bun.sleep(poll);
  }
  if (turn.pid && replyRuns(turn)) await killProcessTree(turn.pid);
  // What its commands started on their own ends too.
  void sweepCommands().catch(() => {});
  const t = ended();
  if (t) return done(t);
  const record = await recordStoppedTurn(
    root,
    ray,
    id,
    dir,
    read<Turn>(turnFile(dir, turn.id)) ?? turn,
    read<StopRequest>(file),
    true,
  );
  try {
    foldChatTurn(
      dir,
      record,
      readEvents(dir, turn.id),
      read<ChatTrace>(traceFile(dir, turn.id)),
    );
  } catch (error) {
    console.error(
      "Could not fold the stopped turn into the context file:",
      error,
    );
  }
  save(turnFile(dir, turn.id), record);
  try {
    startQueuedTurn(root, ray, id);
  } catch (error) {
    console.error("Could not start the waiting message:", error);
  }
  return done(record, true);
}

/** Stops every running turn of a workspace (stop-turn.ts <workspace> all). */
export async function stopAllTurns(
  root: string,
  ray: string,
  options: Parameters<typeof stopProjectChatTurn>[3] = {},
) {
  return Promise.all(
    runningTurns(root, ray).map((t) =>
      stopProjectChatTurn(root, ray, t.chat, options),
    ),
  );
}

/** The end-of-turn merge: one step in the turn per project, and a plain line under the reply when it did not merge. */
async function mergeAtTurnEnd(
  root: string,
  ray: string,
  id: string,
  dir: string,
  turnId: string,
  answer: string,
) {
  let results: MergeResult[] = [];
  const started = new Date().toISOString(),
    t0 = Date.now();
  try {
    results = await mergeChatProjects(root, ray, id, answer);
  } catch (error) {
    results = [
      {
        status: "failed",
        line:
          "Not merged: " +
          (error as Error).message +
          ". It tries again at the end of the next turn.",
      },
    ];
  }
  const notes: string[] = [];
  for (const [i, r] of results.entries()) {
    if (r.status === "nothing") continue;
    const stepId = "merge-" + turnId.slice(0, 8) + "-" + i;
    appendFileSync(
      eventFile(dir, turnId),
      JSON.stringify({
        kind: "start",
        id: stepId,
        at: started,
        name: "merge",
        title:
          r.status === "merged"
            ? "Merge into " + (r.main ?? "main")
            : "Merge not done",
        input: { project: r.project },
      }) + "\n",
    );
    appendFileSync(
      eventFile(dir, turnId),
      JSON.stringify({
        kind: "end",
        id: stepId,
        at: new Date().toISOString(),
        durationMs: Date.now() - t0,
        output: r.line,
        size: r.line.length,
        failed: r.status !== "merged",
      }) + "\n",
    );
    if (r.status !== "merged") notes.push(r.line);
  }
  return notes.length ? answer + "\n\n" + notes.join("\n") : answer;
}

/** Appends a finished turn's record to the context file (re-read now: the agent or the owner may have edited it). */
export function foldChatTurn(
  dir: string,
  turn: StoredTurn,
  events: ChatEvent[],
  trace?: ChatTrace,
) {
  const current = existsSync(contextPath(dir))
    ? readFileSync(contextPath(dir), "utf8")
    : "";
  // dir is <workspace>/.board/harness/chats/<id>: the fold limits are the workspace's own (Settings > Board).
  const workspace = path.resolve(dir, "..", "..", "..", "..");
  writeContext(
    dir,
    withHistoryNote(
      autoCompact(
        appendTurnRecord(current, storedTurnRecord(turn, events, trace)),
        readWorkspaceSettings(workspace),
      ),
    ),
  );
  // The raw logs are the memory; the SQLite index the history tools query is a cache brought up to date here.
  if (process.versions.bun)
    try {
      updateHistoryIndex(workspace);
    } catch (error) {
      console.error("Could not update the history index:", error);
    }
}

/** The Earlier section opens with the line that the full raw history is searchable (owner 7 Dec). */
export function withHistoryNote(text: string) {
  const file = parseContextFile(text);
  if (file.earlier.includes(HISTORY_NOTE)) return text;
  file.earlier = [
    HISTORY_NOTE,
    file.earlier.replace(OLD_HISTORY_NOTE, "").trim(),
  ]
    .filter(Boolean)
    .join("\n\n");
  return renderContextFile(file);
}

/** A project's agent chat carries the project's current title (the board can rename or replace projects). */
export function syncProjectChatTitle(
  root: string,
  ray: string,
  id: string,
  title: string,
) {
  const chat = getProjectChat(root, ray, id);
  if (!title || chat.title === title) return false;
  save(path.join(directory(root, ray, id), "chat.json"), { ...chat, title });
  return true;
}

/** The chat folder, for tools that back up or migrate its files. */
export const projectChatFolder = directory;

/** Turns running right now in a workspace (a live agent process with no reply yet). */
export function runningTurns(root: string, ray: string) {
  return workspaceTurnActivity(root, ray).running;
}

/** Home already reads the newest turn of each chat for the running light.
 * Include the last message or reply without a second scan or reading traces. */
export function workspaceTurnActivity(root: string, ray: string) {
  let lastActivity = 0;
  const running = entries(chatRoot(root, ray))
    .filter((id) => CHAT_ID.test(id))
    .flatMap((id) => {
      const last = getTurns(directory(root, ray, id)).at(-1);
      if (last) {
        const at = Date.parse(last.endedAt ?? last.at);
        if (at > lastActivity) lastActivity = at;
      }
      return last && busy(last) && last.pid
        ? [
            {
              ray,
              chat: id,
              turn: last.id,
              at: last.at,
              ...(last.outlives ? { outlives: true } : {}),
            },
          ]
        : [];
    });
  return { running, lastActivity };
}

/** Owner 7 Dec: a board restart killed a running turn (20 tools in, about to reply). When the board starts again it
 * continues every turn that was cut off that way: the turn is marked as interrupted, and a new turn tells the agent the
 * board restarted, lists what had already run, and asks it to finish. The chat shows "Resumed after a board restart".
 * Only a chat's newest turn younger than `maxAgeMs` is resumed, and only once.
 * Owner 27 Dec: a reply that died while the board kept running was never noticed and its chat stood still. With `died`
 * the board asks every 20 s: the reply goes on with the reason named, and after three deaths what waits starts instead. */
const BROKE_OFF = "This reply broke off";
/** Owner 29 Dec: a program the system ended for memory is told apart. The board looks every 20 s, so a reply that is gone
 * now and a kill counted since the last looks belong together. */
const killed = { count: undefined as number | undefined, at: 0 };
function killedLately(count: number, now: number) {
  if (killed.count !== undefined && count > killed.count) killed.at = now;
  killed.count = count;
  return now - killed.at < 45_000;
}
export function resumeInterruptedTurns(
  root: string,
  ray: string,
  {
    maxAgeMs = 6 * 3_600_000,
    now = Date.now(),
    queue = queueProjectChat,
    died = false,
    full = diskFull(path.join(root, ray)),
    kills = memoryKills.count(),
  } = {},
) {
  const memory = killedLately(kills, now);
  const resumed: string[] = [];
  for (const id of entries(chatRoot(root, ray)).filter((id) =>
    CHAT_ID.test(id),
  )) {
    const dir = directory(root, ray, id);
    const files = entries(path.join(dir, "turns")).filter(
      (file) => file.endsWith(".json") && CHAT_ID.test(file.slice(0, -5)),
    );
    const turns = files
      .flatMap((file) => storedTurn(path.join(dir, "turns", file)) ?? [])
      .sort((a, b) => a.at.localeCompare(b.at));
    const raw = turns.at(-1);
    if (
      !raw ||
      raw.answer !== undefined ||
      raw.error ||
      raw.resumedBy ||
      !raw.pid ||
      replyRuns(raw)
    )
      continue;
    if (now - Date.parse(raw.at) > maxAgeMs) continue;
    // No room to go on yet: the board looks again every 20 s.
    if (full) continue;
    const why =
      disk.seen >= Date.parse(raw.at)
        ? "this computer's disk was full"
        : raw.memoryOut || (died && memory)
          ? "memory ran out on the board's computer"
          : "its program ended unexpectedly";
    if (died) {
      // It may have replied a moment ago or be stopped by the owner.
      const last = storedTurn(turnFile(dir, raw.id));
      if (
        !last ||
        last.answer !== undefined ||
        last.error ||
        existsSync(stopFile(dir, raw.id)) ||
        restartHold(root)
      )
        continue;
      let deaths = 1;
      for (let turn: Turn | undefined = raw; turn;) {
        const next: Turn = turn;
        turn = turns.find(
          (t) => t.resumedBy === next.id && t.error?.startsWith(BROKE_OFF),
        );
        if (turn) deaths++;
      }
      if (deaths >= 3) {
        save(turnFile(dir, raw.id), {
          ...raw,
          error:
            BROKE_OFF +
            " three times because " +
            why +
            ". What it changed so far is kept.",
          endedAt: new Date(now).toISOString(),
        });
        startQueuedTurn(root, ray, id, queue);
        continue;
      }
    }
    const ran = readEvents(dir, raw.id)
      .filter(
        (event) => event.kind === "start" && event.name !== "context_fold",
      )
      .map(
        (event) =>
          "- " +
          String(
            (event as { title?: string }).title ||
              (event as { name?: string }).name,
          ),
      )
      .slice(-40);
    const text = [
      died
        ? "Your previous turn broke off before it replied because " + why + "."
        : "The board restarted while your previous turn was running, so that turn stopped before it replied.",
      ran.length
        ? "What had already run in it (" +
          ran.length +
          " steps):\n" +
          ran.join("\n")
        : "Nothing had run in it yet.",
      ...[openCommandsNote(raw.id)].filter(Boolean),
      "Check what is already done, finish the work, and reply to the message it was answering:",
      raw.text.length > MAX_RESUMED_TEXT
        ? raw.text.slice(0, MAX_RESUMED_TEXT) +
          "… (shortened; turn_read " +
          raw.id +
          " gives it in full)"
        : raw.text,
    ].join("\n\n");
    const next = randomUUID();
    save(turnFile(dir, raw.id), {
      ...raw,
      error: died
        ? BROKE_OFF + " because " + why + "; it continues in the next turn."
        : "Interrupted by a board restart; it continues in the next turn.",
      resumedBy: next,
    });
    try {
      queue(root, ray, id, {
        id: next,
        text,
        merged: true,
        source: "restart",
        model: (raw.switched?.from ?? raw).model,
        effort: (raw.switched?.from ?? raw).effort,
        keepModel: raw.keepModel,
        author: raw.author,
        by: raw.by,
        ownerAccess: raw.ownerAccess === true && !raw.by,
        ...(raw.images?.length ? { retainedImages: raw.images } : {}),
      });
      resumed.push(id);
    } catch (error) {
      console.error(
        "Resuming " + ray + "/" + id + ":",
        (error as Error).message,
      );
    }
  }
  return resumed;
}

/** Owner 19 Dec: the workspace chat is separate from the projects' chats: only the turns sent from the workspace view, oldest first. */
export function workspaceFeed(root: string, ray: string, limit = 60) {
  return entries(chatRoot(root, ray))
    .filter((id) => CHAT_ID.test(id))
    .flatMap((id) => {
      const dir = directory(root, ray, id),
        chat = activeChat(root, ray, dir);
      if (!chat?.projectId) return [];
      const projectId = chat.projectId,
        turns = getTurns(dir),
        last = turns.at(-1);
      // Eligibility belongs to the complete source chat, not the filtered feed or Mine.
      const pending = turns.some(busy)
        ? "busy"
        : quotaWaitOf(queueState(root, ray, id))
          ? "quota"
          : entries(queuedDir(dir)).some((f) => f.endsWith(".json"))
            ? "queued"
            : undefined;
      return turns
        .filter((t) => t.via === "workspace")
        .slice(-limit)
        .map((t) => ({
          chat: id,
          projectId,
          turn: t.id,
          at: t.at,
          endedAt: t.endedAt,
          text: t.text,
          by: t.by,
          author: t.author,
          sender: messageSender(t),
          latest: last?.id,
          pending,
          continued:
            t.error &&
            (t.resumedBy || turns.some((next) => next.continuedFrom === t.id))
              ? true
              : undefined,
          model: t.model,
          effort: t.effort,
          transport: t.transport,
          switchReason: t.switchReason,
          switched: t.switched,
          asleep: t.asleep,
          ultraAsMax: t.ultraAsMax,
          waitUntil: t.waitUntil,
          answer: t.answer?.slice(0, 20_000),
          error: t.error
            ? turnErrorSummary(
                pauseText(t.error, t.switched?.from.model ?? t.model),
              )
            : undefined,
          busy: busy(t),
          source: t.source,
        }));
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-limit)
    .map((row) => ({
      ...row,
      hasSteps:
        row.error && row.latest === row.turn
          ? hasProgress(directory(root, ray, row.chat), row.turn)
          : undefined,
    }));
}

/** A shared #turn link predates the project query parameter. Search only this workspace,
 * including turns older than the feed and turns written directly on a project. */
export function linkedChat(root: string, ray: string, turn: string) {
  if (!CHAT_ID.test(turn)) return null;
  for (const id of entries(chatRoot(root, ray))) {
    if (!CHAT_ID.test(id)) continue;
    const dir = directory(root, ray, id);
    // A request that has not started yet is still in the chat's queue.
    const waiting = !existsSync(turnFile(dir, turn));
    if (
      waiting &&
      !entries(queuedDir(dir)).some(
        (file) =>
          file.endsWith(".json") &&
          read<Waiting>(path.join(queuedDir(dir), file))?.id === turn,
      )
    )
      continue;
    const chat = activeChat(root, ray, dir);
    if (chat?.projectId || chat?.workspace)
      return {
        chat: id,
        projectId: chat.projectId,
        ...(chat.topic?.card ? { card: chat.topic.card } : {}),
        ...(waiting ? { waiting: true as const } : {}),
      };
  }
  return null;
}

/** Status is about one request, never the recipient's busy flag. */
export async function linkedStatus(root: string, ray: string, turn: string) {
  const target = linkedChat(root, ray, turn);
  if (!target) return { state: "Unavailable" };
  if (target.waiting) return { state: "Queued" };
  const t = readTurn(directory(root, ray, target.chat), turn);
  if (!t) return { state: "Unavailable" };
  const result = (state: string) => ({
    state,
    ...(t.switched || t.switchReason?.startsWith("Subscription changed")
      ? {
          route: {
            model: t.model,
            effort: t.effort,
            transport: t.transport,
            switched: t.switched,
            switchReason: t.switchReason,
          },
        }
      : {}),
  });
  if (t.stopped || t.error?.includes("stopped before it replied"))
    return result("Stopped");
  if (t.error) return result("Failed");
  if (t.answer !== undefined) return result("Replied");
  if (t.ownerAccess && !t.by && t.pid) {
    const { sessionPath, ownerTerminal } = await import("./interactive.ts");
    const socket = sessionPath(root, ray, target.chat, turn);
    if (process.platform === "win32" || existsSync(socket)) {
      const r = await ownerTerminal(socket, { action: "waiting" });
      if (r.ok) {
        const terminal = await r.json();
        if (terminal.waiting) return result("Waiting for input");
      }
    }
  }
  return result("Working");
}

export async function linkedState(root: string, ray: string, turn: string) {
  return (await linkedStatus(root, ray, turn)).state;
}

export type RequestState = {
  state:
    | "waiting"
    | "working"
    | "replied"
    | "failed"
    | "stopped"
    | "gone"
    /** On a board that could not be read. */
    | "unknown";
  turn?: string;
  text?: string;
  /** Last visible activity, not time spent in the agent or its process heartbeat. */
  activityAt?: number;
  hold?: "quota" | "provider";
};
const joinedTurns = (dir: string) =>
  read<Record<string, string>>(path.join(dir, "joined.json")) ?? {};
/** Where one request stands, followed through messages joined into one reply and replies that went on after a break. */
export function requestState(
  root: string,
  ray: string,
  id: string,
  turnId: string,
): RequestState {
  if (!CHAT_ID.test(id) || !CHAT_ID.test(turnId)) return { state: "gone" };
  const dir = directory(root, ray, id);
  if (!activeChat(root, ray, dir)) return { state: "gone" };
  const queued = queueState(root, ray, id);
  const waiting = (row: QueueRow, turn?: string): RequestState => ({
    state: "waiting",
    ...(turn ? { turn } : {}),
    ...(row.mark ? { hold: row.mark.slow ? "provider" : "quota" } : {}),
  });
  const pending = queued.find(({ item }) => item.id === turnId);
  if (pending) return waiting(pending, pending.item.continuedFrom);
  const asked = readTurn(dir, turnId) ? turnId : joinedTurns(dir)[turnId],
    first = asked ? readTurn(dir, asked) : undefined;
  if (!first) return { state: "gone" };
  const last = first.error
    ? (getTurns(dir)
        .filter(
          (t) =>
            t.id === asked ||
            t.continuedFrom === asked ||
            t.originTurn === asked,
        )
        .at(-1) ?? first)
    : first;
  if (last.answer !== undefined)
    return { state: "replied", turn: last.id, text: last.answer };
  const resumed = queued.find(
    ({ item }) => item.continuedFrom === asked || item.originTurn === asked,
  );
  if (resumed) return waiting(resumed, last.id);
  if (!last.error) {
    // A streamed answer or command can stay on one step for minutes. Stat the
    // progress files instead of loading a long transcript on every poll.
    const activityAt = Math.max(
      Date.parse(last.at),
      ...[eventFile, liveFile].map(
        (file) =>
          statSync(file(dir, last.id), { throwIfNoEntry: false })?.mtimeMs ?? 0,
      ),
    );
    return {
      state: "working",
      turn: last.id,
      activityAt,
      ...(last.waitUntil && last.waitUntil > Date.now()
        ? {
            hold: /asked to wait/.test(last.switchReason ?? "")
              ? "provider"
              : "quota",
          }
        : {}),
    };
  }
  if (last.stopped)
    return { state: "stopped", turn: last.id, text: last.error };
  // A reply that broke off goes on by itself within a few minutes.
  if (Date.now() - Date.parse(last.endedAt ?? last.at) < 180_000)
    return {
      state: "working",
      turn: last.id,
      activityAt: Date.parse(last.endedAt ?? last.at),
    };
  return { state: "failed", turn: last.id, text: last.error };
}
/** Stops the reply to one request, only when it answers nothing else. A correction goes to the head of the queue first,
 * under the same lock, so that nothing else starts in between. */
async function stopRequest(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  {
    by,
    wait,
    correction,
  }: {
    by?: string;
    /** How long to wait for its end; without it, until it ended. */ wait?: number;
    correction?: (asked: Turn) => Waiting & { id: string };
  } = {},
): Promise<{
  how: "stopped" | "stopping" | "ended" | "running" | "gone";
  next?: string;
}> {
  const dir = directory(root, ray, id);
  const begun = withQueueLock(dir, () => {
    const now = requestState(root, ray, id, turnId);
    if (now.state === "gone") return { how: "gone" as const };
    if (now.state !== "working" && now.state !== "waiting")
      return { how: "ended" as const };
    const joined = joinedTurns(dir),
      asked = joined[turnId] ?? turnId,
      shared = asked !== turnId || Object.values(joined).includes(asked),
      running = getTurns(dir).at(-1);
    if (shared || !running || running.id !== now.turn || !busy(running))
      return { how: "running" as const };
    const item = correction?.(readTurn(dir, asked) ?? running);
    if (item) {
      mkdirSync(queuedDir(dir), { recursive: true });
      save(path.join(queuedDir(dir), "0-" + queueName(item.id)), item);
    }
    return {
      running: running.id,
      next: item?.id,
      end: stopProjectChatTurn(root, ray, id, { by, only: running.id }),
    };
  });
  if (!begun.end) return { how: begun.how };
  const { end, running } = begun,
    next = begun.next ? { next: begun.next } : {};
  end.catch((error) => console.error("Stopping a request:", error));
  const ended = await (wait === undefined
    ? end
    : Promise.race([end, Bun.sleep(wait).then(() => undefined)]));
  if (!ended) return { how: "stopping", ...next };
  return {
    how: readTurn(dir, running)?.stopped ? "stopped" : "ended",
    ...next,
  };
}
/** Takes one request back: out of the queue, or by stopping its reply when that answers nothing else. */
export async function withdrawRequest(
  root: string,
  ray: string,
  id: string,
  turnId: string,
): Promise<{
  withdrawn: "unstarted" | "stopped" | "ended" | "running" | "gone";
}> {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  const taken = withQueueLock(dir, () => {
    const row = queueState(root, ray, id).find((r) => r.item.id === turnId);
    if (row) dropQueued(root, ray, dir, row.file, turnId);
    return !!row;
  });
  if (taken) return { withdrawn: "unstarted" };
  const { how } = await stopRequest(root, ray, id, turnId);
  return { withdrawn: how === "stopping" ? "running" : how };
}

export type RequestChange = {
  /** started, ended, running and gone: nothing was changed. */
  change:
    | "edited"
    /** It waits before everything else now. */
    | "first"
    | "unstarted"
    | "started"
    | "stopped"
    | "stopping"
    | "ended"
    | "running"
    | "gone";
  /** The message that carries the corrected words after a stop. */ next?: string;
};
/** An agent changes the words of a request it sent, or takes it back without words. While the request waits this happens
 * under the lock its start takes too, so it either starts with the new words or the agent hears that it has started.
 * A started reply is touched only with stop. */
export async function changeRequest(
  root: string,
  ray: string,
  id: string,
  turnId: string,
  want: { text?: string; stop?: boolean; wait?: number; urgent?: boolean },
): Promise<RequestChange> {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    text = want.text?.trim();
  if (
    text !== undefined &&
    (!text ||
      text.length > MAX_JOINED_TEXT ||
      text.includes(String.fromCharCode(0)))
  )
    throw new ChatError("Enter 1 to 64,000 characters.");
  const labelOf = (m: { text: string }) => {
    const label = agentLabel(m.text);
    if (!label)
      throw new ChatError(
        "Only a request an agent sent is changed this way.",
        403,
      );
    return label;
  };
  const waited = withQueueLock(dir, (): RequestChange | undefined => {
    const row = queueState(root, ray, id).find((r) => r.item.id === turnId);
    if (!row) return undefined;
    const label = labelOf(row.item);
    if (want.urgent) {
      save(path.join(queuedDir(dir), row.file), {
        ...row.item,
        urgent: true,
      } satisfies Waiting);
      return { change: "first" };
    }
    if (text === undefined) {
      dropQueued(root, ray, dir, row.file, turnId);
      return { change: "unstarted" };
    }
    save(path.join(queuedDir(dir), row.file), {
      ...row.item,
      text: label + " " + text,
      edited: { at: new Date().toISOString() },
    } satisfies Waiting);
    return { change: "edited" };
  });
  if (waited) return waited;
  const now = requestState(root, ray, id, turnId);
  if (now.state === "gone") return { change: "gone" };
  if (now.state !== "working" && now.state !== "waiting")
    return { change: "ended" };
  if (!want.stop) return { change: "started" };
  const asked = readTurn(dir, turnId);
  if (asked) labelOf(asked);
  const { how, next } = await stopRequest(root, ray, id, turnId, {
    by: forwardedFrom(asked?.text),
    wait: want.wait,
    ...(text === undefined
      ? {}
      : {
          correction: (turn) => {
            const { model, effort } = turn.switched?.from ?? turn;
            return {
              id: randomUUID(),
              text: labelOf(turn) + " " + text,
              at: new Date().toISOString(),
              ...(turn.by
                ? { by: turn.by, author: turn.author }
                : turn.ownerAccess
                  ? { ownerAccess: true as const }
                  : {}),
              ...(turn.via ? { via: turn.via } : {}),
              ...(turn.images?.length ? { images: turn.images } : {}),
              ...(turn.quotes?.length ? { quotes: turn.quotes } : {}),
              ...(turn.follows ? { follows: turn.follows } : {}),
              keepModel: turn.keepModel,
              ...(model ? { model, effort, override: true } : {}),
            };
          },
        }),
  });
  return { change: how, ...(next ? { next } : {}) };
}

/** Owner 19 Dec: the workspace page's own agent has one fixed chat per workspace. */
export function workspaceAgentId(ray: string) {
  const h = createHash("sha256")
    .update("workspace-agent:" + ray)
    .digest("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20, 32)
  );
}
const workspaceAgents = new Map<string, Promise<ProjectChat>>();
export function ensureWorkspaceAgent(
  root: string,
  ray: string,
): Promise<ProjectChat> {
  // After a rename the workspace agent keeps its chat, made under the old name.
  const saved =
    read<ProjectChat>(
      path.join(directory(root, ray, workspaceAgentId(ray)), "chat.json"),
    ) ??
    entries(chatRoot(root, ray))
      .filter((id) => CHAT_ID.test(id))
      .map((id) => activeChat(root, ray, directory(root, ray, id)))
      .find((chat) => chat?.workspace);
  if (saved) return Promise.resolve(saved);
  const key = root + "\0" + ray;
  let pending = workspaceAgents.get(key);
  if (!pending) {
    pending = createProjectChat(root, ray, {
      title: "Workspace agent",
      workspace: true,
    });
    workspaceAgents.set(key, pending);
    void pending.finally(() => workspaceAgents.delete(key)).catch(() => {});
  }
  return pending;
}

/** Owner 22 Dec: a workspace folder without a Git repository of its own (the server's velenie) gets a private one on the
 * workspace agent's first use. Its only commit is empty and its private exclude file ignores everything, so chats, secrets, databases and
 * project checkouts are never committed; an existing repository or .gitignore is left as it is. */
export async function ensureWorkspaceRepository(dir: string) {
  const top = await git(dir, ["rev-parse", "--show-toplevel"]).catch(() => "");
  if ((top && samePath(top, dir)) || existsSync(path.join(dir, ".git"))) return;
  await git(dir, ["init", "--quiet", "--initial-branch=main"]);
  // The ignore-everything rule lives in the repository's private exclude file, so no existing .gitignore is touched.
  appendFileSync(path.join(dir, ".git", "info", "exclude"), "\n/*\n");
  await git(dir, [
    "-c",
    "user.name=Apetown",
    "-c",
    "user.email=apetown@localhost",
    "commit",
    "--quiet",
    "--allow-empty",
    "-m",
    "Initialize workspace repository",
  ]);
}

export type PruneOptions = {
  keep: string[];
  includeUnattributed?: boolean;
  before?: string;
  apply?: boolean;
};
/** Owner 22 Dec: removes old messages of one chat by author, each into the chat's deleted folder (restorable). Keeps every
 * turn written by a named person, turns with no recorded author unless included, and any running or queued turn. */
export function pruneChatTurns(
  root: string,
  ray: string,
  id: string,
  opts: PruneOptions,
) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id);
  const keep = new Set(
    opts.keep.map((name) => name.trim().toLowerCase()).filter(Boolean),
  );
  const counts = {
    total: 0,
    running: 0,
    keptByAuthor: {} as Record<string, number>,
    keptUnattributed: 0,
    keptNewer: 0,
    remove: 0,
  };
  const remove: string[] = [];
  for (const turn of getTurns(dir)) {
    counts.total++;
    if (busy(turn)) {
      counts.running++;
      continue;
    }
    const author = turn.by?.trim();
    if (author && keep.has(author.toLowerCase())) {
      counts.keptByAuthor[author] = (counts.keptByAuthor[author] ?? 0) + 1;
      continue;
    }
    if (!author && !opts.includeUnattributed) {
      counts.keptUnattributed++;
      continue;
    }
    if (opts.before && turn.at >= opts.before) {
      counts.keptNewer++;
      continue;
    }
    remove.push(turn.id);
  }
  counts.remove = remove.length;
  if (!opts.apply) return { ...counts, applied: false };
  for (const turnId of remove) deleteChatTurn(root, ray, id, turnId, false);
  if (remove.length && process.versions.bun)
    try {
      updateHistoryIndex(path.resolve(dir, "..", "..", "..", ".."));
    } catch (error) {
      console.error("Could not update the history index:", error);
    }
  return { ...counts, applied: true };
}

/** Puts every message of the chat's deleted folder back into the chat and its history (not into the agent's context file). */
export function restoreChatTurns(root: string, ray: string, id: string) {
  getProjectChat(root, ray, id);
  const dir = directory(root, ray, id),
    kept = path.join(dir, "deleted");
  const names = entries(kept);
  for (const name of names)
    renameSync(path.join(kept, name), path.join(dir, "turns", name));
  if (names.length && process.versions.bun)
    try {
      updateHistoryIndex(path.resolve(dir, "..", "..", "..", ".."));
    } catch (error) {
      console.error("Could not update the history index:", error);
    }
  return { restored: names.filter((name) => name.endsWith(".json")).length };
}

/** The title of the step a running reply is at, or nothing between two steps. */
export function currentStep(
  root: string,
  ray: string,
  id: string,
  turn: string,
) {
  const dir = directory(root, ray, id);
  newestLine(dir, turn);
  return (
    [...(heard.get(eventFile(dir, turn))?.steps.values() ?? [])].at(-1)?.line ??
    ""
  );
}

/** Replies of one chat that ended without an answer since the given moment, and whether the work went on. */
export function brokenReplies(
  root: string,
  ray: string,
  id: string,
  since: number,
) {
  const turns = getTurns(directory(root, ray, id));
  return turns.flatMap((turn, i) =>
    turn.error && !turn.answer && Date.parse(turn.at) >= since
      ? [
          {
            at: turn.at,
            why: firstLine(turnErrorSummary(turn.error)),
            wentOn: !!turn.resumedBy,
            later: i < turns.length - 1,
          },
        ]
      : [],
  );
}
