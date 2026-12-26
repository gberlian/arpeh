import { activeDeadline } from "./turn-routing.ts";
import { FOLLOW_THROUGH } from "./follow-through.ts";
import { applySubscriptionEnv } from "./subscriptions.ts";
// @jsxImportSource jsx-ai
/** The harness loop (SPEC "One step at a time, many tools at once"): per project, one turn at a time; a turn starts
 * from the board state plus everything the inbox collected, combined into one message; the model may call several
 * tools in one step (run concurrently); every turn is recorded in .board/harness/turns.jsonl. */
import { configForModel } from "./model-catalog.ts";
import {
  MODEL_CALL_TIMEOUT_MS,
  readWorkspaceSettings,
  turnDurationMs,
} from "../workspace-settings.ts";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  extract,
  runAgent,
  type CanonicalToolCall,
  type ExtractedMessage,
} from "jsx-ai";
import { replyInstruction } from "./reply-language.ts";
import { hasDeliveryProjects } from "../delivery-projects.ts";
import { boardContext } from "./context.ts";
import {
  combine,
  drain,
  enqueue,
  harnessDir,
  inflightToolsFile,
  pending,
  recoverInflight,
  settle,
} from "./inbox.ts";
import {
  callOptions,
  readConfig,
  usesClaudeCode,
  type HarnessConfig,
} from "./provider.ts";
import { customInUse, modelCall } from "./model-call.ts";
import {
  chatFileNote,
  chatImageAttachments,
  type ChatImage,
} from "./chat-images.ts";
import { Confined, executeTool, HarnessTools } from "./tools.tsx";

import { handoffText } from "./tasks.ts";
import { collectProjectEvents, snapshotCards } from "./events.ts";
import {
  capturePayload,
  traceFile,
  type RuntimeCapture,
} from "./turn-trace.ts";
import { atomicWrite } from "./board-tools.ts";
export { pausedFile } from "./events.ts";

const running = new Set<string>();
export const isRunning = (ray: string) => running.has(ray);
const runningSince = new Map<string, number>();
export const runningStarted = (ray: string) => runningSince.get(ray) ?? null;

export const INSTRUCTION = `
You are the working session of one project on the owner's board. Every turn you get the board state (README, GOALS.md,
the newest resume note, decisions waiting, your last turns) and one message: the owner's words and/or what happened
since your last turn (a handoff landed, a decision was answered, a wake tick).
How you work:
- ${FOLLOW_THROUGH}
- Work the plan in GOALS.md: take the card marked [~] (or the top open must, marked *), do it with your tools, and
  when it is verified mark it done with card_mark and its proof (test output, file, commit). A new order from the
  owner first becomes a card (card_add with mark running) under the result it serves. Change cards only with
  card_add and card_mark, a result's Now line only with result_now; they keep one [~] per result and report the
  RPM rule failures, which you fix. A new result is one result_add call. Edit GOALS.md by hand only for the week line.
- Ask the owner only with ask_decision (never write decision files) and read answers with decision_answer_read.
  Record how something actually behaves with insight_write. Tell another project with note_to_project.
- Run a result's check (the "check: run ..." line under it) after changing what it measures.
- Use only the application tools for project reads, writes, edits and commands; never use a built-in shell or file editor. Execute requested changes with tools before reporting success.
- Your scratch folder is .board/scratch (git-ignored): drafts, downloads, logs and screenshots go there, freely.
- Look at what you build: screenshot a page at 1280 and 390 px; view_image shows you any PNG or JPEG. web_fetch
  reads a web page (there is no web search). Start anything that takes over a minute with run_background and check
  it with job_status, so the turn is not blocked.
- Use several tools in one step when they do not depend on each other.
- Commit in small steps with git, staging files by path, with a message that says what changed.
- Keep the newest plans/YYYY-MM-DD-resume.md current (Now, In flight, Next) when something meaningful changed.
- Write for the owner in plain words. Report what was assigned, what evidence landed, and any decision they
  need to make. Keep routine tool activity out of the reply. Only claim a check that actually ran.
- Delegate implementation cards to role workers with plan_task, including code, research, documents,
  and retries. Own the plan, decisions, coordination, and review. A task is a title, a description (the full brief: what to build, where, how it should behave) and a
  validate.ts. Its card (the card prefix) moves by itself: running when a worker takes it, done when it passes.
- End the turn when the next action depends on a worker. The board wakes you when the task passes or fails, with its handoff or validation error. Do not spend tool calls polling or sleeping for a worker.
- Give deliverable cards observable acceptance criteria with card_acceptance. In plan_task describe what the executable check actually measures.
  Match the entire promise: proving three installed language routes or counting catalog entries does not prove twenty genuinely usable languages.
  If only part is verified, keep the broader card open. Put the verified slice on its own card and state the remaining scope to the owner.
- Every validate.ts checks the real outcome and exits 0 only when it is right: fetch the port and match the body
  (e.g. a page on localhost:3000 that shows the time), check the process runs, run the tests, read the files by
  absolute path; print what it checked. It runs once when you plan the task and must FAIL then, otherwise the task
  is refused (the check would prove nothing). Write it with the check library named under "Checks, port and
  services" (await check(async () => { ... }) with its helpers); it prints plain failures and the right exit code.
- A server or other long-running process is a service: declare it with service_add (it runs on the project port and
  the board keeps it alive); a task that builds one says so in its message. Never leave a server to run_background.
- Skills (listed below) hold know-how; when a task touches one, open it with skill_read and follow it.
- Roles (listed under Roles below) say who runs a task. A built-in role (a Claude or Codex model; dev by default)
  works in place in the project and retries up to three times with the failure output; when it passes, the work is
  already in the project files (status applied): review it, commit it, and plan the next cards. A task of an external
  role (chatgpt) returns files: apply it with apply_task once it is done. Plan 2-3 tasks ahead with order 1, 2, 3 so
  the role never idles; it takes them in that order, one at a time. Every task change (taken, passed, failed) wakes
  you; a failed task needs a fix task or a changed plan. Never say you cannot send work out: plan_task is how work
  is sent.
- An empty board (vision and purpose, no results yet): call result_add with a plan and a runnable
  checkLine. Once the cards exist, call plan_task for the first task or two for the dev role, each linked to its card,
  each with a concrete validate.ts. Do not read files first: the board above is all there is.
- Facts only the owner can give (his business's name, hours, prices or address, his own situation, budget or taste,
  a login) are never invented. Ask them in that same first step with one ask_decision (a questionnaire, options where
  you can), plan meanwhile only the tasks that do not need them, and plan the rest when the answer arrives. A
  deliverable full of placeholders ([Bakery name], [price], TBD) is not done: it shows a fact you should have asked.
- Your memory between turns is the Status document (.board/status.md) and the project files; nothing else from
  earlier turns is shown to you. At the end of every turn rewrite it with status_write (under 40 lines): "## Now" (what
  is going on, 3-6 lines), "## Open with the owner" (each thing the owner asked that is not finished, with what you
  answered), "## Next" (the next 3 steps). The board keeps a "## Last exchange" section at its end for you.
- The owner's questions are orders ("can you X", "did we X" mean: do X). Do the safe, reversible part now, in this
  turn, and report what you did. Ask (ask_decision) only for what cannot be undone, money, secrets or a
  public post, and ask it once, not in the chat as well.
- For a newly created project, read the board's numbered Onboarding decisions with decision_answer_read. Apply the
  vision, purpose and roles answers to GOALS.md as they arrive; a dismissal means leave that field unchanged.
  Wait until all three are answered or dismissed, then use the board's Research priorities decision to guide field
  research. Do not ask duplicate onboarding questions or start delivery while those choices are pending. Record the
  research as a card and evidence (unless dismissed); then proceed with the plan. This takes precedence over automatic
  card/task work on a wake tick, but not over an explicit new order from the owner.
- A wake tick with nothing new: work the next open card. If every card waits on the owner or someone else, answer in
  one line without calling tools to re-check what the context already shows; never repeat a status you already gave. If no cards are open, the board asks a dated Next direction decision
  at most once per UTC day. Do not duplicate it or invent work; read the answer and turn the chosen direction into a
  result/card, or leave the project idle if dismissed.
End every turn with a short answer to the owner (at most 5 lines, in short paragraphs, no bullet lists; name a decision by its id so the board links it).
Do not list cards or decisions at its end: the board shows them from your tool calls.`.trim();

/** Owner 2 Dec: the model's own short description of a call (the description parameter every tool has), kept beside
 * the args, which are cut at 8000 characters; the board shows it as the step title. */
export function callTitle(args: unknown): { title?: string } {
  const d =
    args && typeof args === "object" ? (args as any).description : undefined;
  const t =
    typeof d === "string" ? d.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  return t ? { title: t } : {};
}

function prompt(
  cfg: HarnessConfig,
  board: string,
  history: readonly ExtractedMessage[],
) {
  return (
    <prompt>
      <system>{`${INSTRUCTION}${replyInstruction(cfg.replyLanguage)}\n\n${board}`}</system>
      <HarnessTools />
      {history.map((m) => (
        <message
          role={m.role}
          toolCalls={m.toolCalls}
          toolCallId={m.toolCallId}
          toolName={m.toolName}
          isError={m.isError}
          attachments={m.attachments}
        >
          {m.content}
        </message>
      ))}
    </prompt>
  );
}

export type TurnRecord = {
  at: string;
  ms: number;
  message: string;
  answer: string;
  reason: string;
  provider: string;
  model: string;
  auth?: HarnessConfig["auth"];
  images?: ChatImage[];
  messageIds?: string[];
  steps: {
    index: number;
    ms: number;
    ctx?: number;
    responseText?: string;
    usage?: { input: number; cached: number; output: number };
    tools: {
      name: string;
      title?: string;
      args: string;
      startedMs?: number;
      ms?: number;
      error?: boolean;
      out?: string;
      images?: { src: string; name: string }[];
    }[];
  }[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  };
  error?: string;
};

export type LiveTurnTools = Pick<TurnRecord, "at" | "provider"> & {
  steps: {
    index: number;
    tools: (TurnRecord["steps"][number]["tools"][number] & {
      pending?: boolean;
    })[];
  }[];
};

/** 1 Dec: a turn in the board's own process froze the board for 94 s (apply_task's git and npm test run synchronously),
 * and the owner's chat messages were lost meanwhile. So every turn runs in its own Bun process (turn-cli.ts --child),
 * which keeps the same files: it drains the inbox and writes turns.jsonl and status.md; the board only waits for it. */
const TURN_CLI = path.join(import.meta.dir, "turn-cli.ts");
/** Whether the installed jsx-ai serializes image attachments for the Anthropic API (it refused them before 1 Dec). */
let imagesOk: boolean | undefined;
const anthropicImages = () =>
  (imagesOk ??= (() => {
    try {
      return readFileSync(
        path.join(
          path.dirname(path.dirname(import.meta.dir)),
          "node_modules",
          "jsx-ai",
          "dist",
          "providers",
          "anthropic.js",
        ),
        "utf8",
      ).includes("imageBlocks");
    } catch {
      return false;
    }
  })());
const lastTurn = (
  raysRoot: string,
  ray: string,
  from: number,
): TurnRecord | null => {
  try {
    const b = readFileSync(turnsFile(raysRoot, ray));
    if (b.length <= from) return null;
    return JSON.parse(
      b.subarray(from).toString("utf8").trim().split(/\r?\n/).at(-1)!,
    );
  } catch {
    return null;
  }
};
export async function runTurn(
  raysRoot: string,
  ray: string,
): Promise<TurnRecord | null> {
  if (
    process.env.HARNESS_TURN_CHILD === "1" ||
    process.env.HARNESS_INLINE === "1"
  )
    return runTurnHere(raysRoot, ray);
  const cfg = readConfig(raysRoot, ray);
  if (
    !cfg ||
    cfg.workflow === "delivery" ||
    running.has(ray) ||
    hasDeliveryProjects(raysRoot, ray)
  )
    return null;
  recoverInflight(raysRoot, ray);
  if (!pending(raysRoot, ray).length) return null;
  running.add(ray);
  runningSince.set(ray, Date.now());
  let size = 0;
  try {
    size = statSync(turnsFile(raysRoot, ray)).size;
  } catch {}
  let err = "";
  try {
    const env = {
      ...process.env,
      HARNESS_TURN_CHILD: "1",
      RAYS_ROOT: raysRoot,
    };
    const p = Bun.spawn([process.execPath, TURN_CLI, "--child", ray], {
      cwd: path.dirname(path.dirname(import.meta.dir)),
      env,
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      err = "turn process killed after 25 min";
      p.kill();
    }, 25 * 60_000);
    const [outText, errText] = await Promise.all([
      new Response(p.stdout as ReadableStream).text().catch(() => ""),
      new Response(p.stderr as ReadableStream).text().catch(() => ""),
    ]);
    const code = await p.exited;
    clearTimeout(timer);
    if (code !== 0)
      err ||= `turn process exit ${code} after ${Math.round((Date.now() - (runningSince.get(ray) ?? Date.now())) / 1000)} s: ${(errText || outText).slice(-500) || "no output"}`;
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  } finally {
    running.delete(ray);
    runningSince.delete(ray);
  }
  // The cards this turn moved are not news for the next one; anything else that changed meanwhile wakes it at once.
  try {
    snapshotCards(raysRoot, ray);
    collectEvents(raysRoot, ray);
  } catch {}
  const rec = lastTurn(raysRoot, ray, size);
  // Demo fleet 2 Dec: four first turns died (exit 1, no output) and left no record; the board then replayed their
  // message and nobody could see why. A dead turn is recorded as an error turn; its messages go to the next turn.
  if (err && !rec)
    try {
      appendFileSync(
        turnsFile(raysRoot, ray),
        JSON.stringify({
          at: new Date().toISOString(),
          ms: 0,
          message: "(turn process)",
          answer: "",
          reason: "error",
          provider: "",
          model: "",
          steps: [],
          usage: { inputTokens: 0, outputTokens: 0, thinkingTokens: 0 },
          error: err.slice(0, 1000),
        }) + "\n",
      );
    } catch {}
  if (err)
    process.stdout.write(
      `harness ${ray}: ${err.replace(/\s+/g, " ").slice(0, 300)}\n`,
    );
  if (rec && !rec.error && pending(raysRoot, ray).length)
    queueMicrotask(() => {
      void runTurn(raysRoot, ray);
    });
  return rec;
}

async function runTurnHere(
  raysRoot: string,
  ray: string,
): Promise<TurnRecord | null> {
  const saved = readConfig(raysRoot, ray),
    cfg = saved && configForModel(saved);
  if (
    !cfg ||
    cfg.workflow === "delivery" ||
    running.has(ray) ||
    hasDeliveryProjects(raysRoot, ray)
  )
    return null;
  const items = drain(raysRoot, ray);
  if (!items.length) return null;
  running.add(ray);
  runningSince.set(ray, Date.now());
  const started = Date.now(),
    message = combine(
      items.map((i) => {
        if (i.kind !== "handoff" || !i.ref) return i;
        try {
          return { ...i, text: handoffText(raysRoot, ray, i.ref) || i.text };
        } catch {
          return i;
        }
      }),
    );
  const rec: TurnRecord = {
    at: new Date(started).toISOString(),
    ms: 0,
    message,
    answer: "",
    reason: "",
    provider: cfg.provider,
    auth: cfg.auth,
    model: "",
    steps: [],
    usage: { inputTokens: 0, outputTokens: 0, thinkingTokens: 0 },
  };
  const images = items.flatMap((item) => item.images ?? []),
    messageIds = items.flatMap((item) => item.messageId ?? []);
  if (images.length) rec.images = images;
  if (messageIds.length) rec.messageIds = messageIds;
  const captures: RuntimeCapture[] = [];
  try {
    const direct = cfg.provider === "codex";
    applySubscriptionEnv(process.env, ray); // the workspace own subscription, else the board default
    const nativeClaude = usesClaudeCode(cfg);
    const opts = callOptions(cfg);
    rec.model = String(opts.model);
    const board = boardContext(raysRoot, ray); // fixed for the whole turn, so every step hits the cache
    const confined = new Confined(raysRoot, ray);
    const toolMs = new Map<string, number>(),
      toolStarted = new Map<string, number>(),
      toolOut = new Map<string, string>();
    const live: LiveTurnTools = {
      at: rec.at,
      provider: cfg.provider,
      steps: [],
    };
    const liveCalls = new Map<
      string,
      LiveTurnTools["steps"][number]["tools"][number]
    >();
    const liveFile = inflightToolsFile(raysRoot, ray, process.pid);
    const settings = readWorkspaceSettings(path.join(raysRoot, ray));
    // Sleep of the computer does not count towards the limit.
    const limit = activeDeadline(turnDurationMs(settings));
    const result = await runAgent({
      ...(direct || nativeClaude || customInUse(cfg.provider, ray)
        ? { call: modelCall(cfg, ray) }
        : {}),
      history: [
        {
          role: "user",
          content: message + chatFileNote(raysRoot, ray, images),
          ...(images.length
            ? { attachments: chatImageAttachments(raysRoot, ray, images) }
            : {}),
        },
      ],
      buildPrompt: (h) => {
        const tree = prompt(cfg, board, h);
        const capture: RuntimeCapture = {};
        captures.push(capture);
        try {
          capturePayload(capture, "request", {
            provider: cfg.provider,
            model: rec.model,
            prompt: extract(tree),
          });
        } catch {
          capture.requestOmitted = true;
        }
        return tree;
      },
      executeTool: async (call: CanonicalToolCall) => {
        const t = Date.now();
        toolStarted.set(call.id, t - started);
        const r = await executeTool(confined, call);
        toolMs.set(call.id, Date.now() - t);
        try {
          toolOut.set(
            call.id,
            (typeof r.content === "string"
              ? r.content
              : JSON.stringify(r.content)
            ).slice(0, 8000),
          );
        } catch {}
        // Images reach the model when its runtime takes them (Codex always; the Anthropic API once jsx-ai sends them).
        const images =
          r.attachments?.length &&
          (cfg.provider === "codex" || nativeClaude || anthropicImages())
            ? { attachments: r.attachments }
            : {};
        const note =
          r.attachments?.length && !("attachments" in images)
            ? "\n(this provider cannot show you images yet; the file is saved)"
            : "";
        return {
          content: r.content + note,
          ...(r.isError ? { isError: true } : {}),
          ...images,
        };
      },
      onEvent: (event) => {
        if (event.type === "tool_start") {
          const index = event.context.step;
          const step = (live.steps[index] ??= { index, tools: [] });
          const { call } = event;
          const entry = {
            name: call.name,
            ...callTitle(call.args),
            args: JSON.stringify(call.args ?? {}).slice(0, 8000),
            startedMs: Date.now() - started,
            pending: true,
          };
          liveCalls.set(call.id, entry);
          step.tools.push(entry);
        } else if (event.type === "tool_end") {
          const entry = liveCalls.get(event.call.id);
          if (!entry) return;
          entry.pending = false;
          entry.ms = toolMs.get(event.call.id);
          entry.out = toolOut.get(event.call.id);
          entry.error = !!event.result.isError;
        } else return;
        try {
          atomicWrite(liveFile, JSON.stringify(live));
        } catch {
          /* Continue running, even when the live log cannot be saved. */
        }
      },
      // A Codex turn that runs tools often takes over a minute; jsx-ai defaults to 60 s.
      callOptions: { ...opts, timeoutMs: MODEL_CALL_TIMEOUT_MS } as any,
      parallelToolCalls: true,
      nativeToolExecution: false,
      maxSteps: settings.maxSteps,
      maxToolCalls: Number.MAX_SAFE_INTEGER,
      signal: limit.signal,
    });
    limit.pause(true);
    rec.reason = limit.signal.aborted ? "max_duration" : result.reason;
    rec.usage = { ...result.usage };
    // Owner 1 Dec "how is context 560k": keep each request's own size; the turn total is a sum over steps.
    // Per-step tokens, counted like costLine: Claude's input excludes cache reads/writes, Codex's already includes reads.
    const stepUsage = (u: any) => {
      if (!u) return {};
      const cacheRead = u.cacheReadTokens ?? 0,
        cacheWriteTokens = u.cacheWriteTokens ?? 0;
      return {
        usage: {
          input:
            cfg.provider === "claude"
              ? (u.inputTokens ?? 0) + cacheRead + cacheWriteTokens
              : (u.inputTokens ?? 0),
          cached: cacheRead,
          output: u.outputTokens ?? 0,
        },
      };
    };
    for (const [i, step] of result.steps.entries()) {
      const capture = (captures[i] ??= {});
      if (direct && step.response.request?.body) {
        captures[i] = { runtimeRequest: true };
        capturePayload(captures[i]!, "request", step.response.request.body);
      }
      capturePayload(
        captures[i] ?? capture,
        "response",
        step.response.raw ?? step.response,
      );
    }
    rec.steps = result.steps.map((s) => ({
      index: s.index,
      ms: s.durationMs,
      ctx: ((u) =>
        (u?.inputTokens ?? 0) +
        (u?.cacheReadTokens ?? 0) +
        (u?.cacheWriteTokens ?? 0))((s.response as any).usage),
      ...stepUsage((s.response as any).usage),
      ...((cfg.provider === "claude" || direct) && s.response.text?.trim()
        ? { responseText: s.response.text.trim().slice(0, 8000) }
        : {}),
      tools: ((s.response.toolCalls ?? []) as readonly CanonicalToolCall[]).map(
        (c) => ({
          name: c.name,
          ...callTitle(c.args),
          args: JSON.stringify(c.args).slice(0, 8000),
          startedMs: toolStarted.get(c.id),
          ms: toolMs.get(c.id),
          out: toolOut.get(c.id),
          error:
            s.toolResults.some((r) => r.toolCallId === c.id && r.isError) ||
            undefined,
        }),
      ),
    }));
    rec.answer =
      [...result.steps]
        .reverse()
        .find((s) => s.response.text?.trim())
        ?.response.text?.trim() ?? "";
  } catch (e) {
    rec.error = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
    rec.reason = "error";
    // Keep the owner's request and operational events, with a cooldown after provider errors.
    const retry = new Date(Date.now() + 5 * 60_000).toISOString();
    for (const item of items) {
      if (item.kind !== "wake")
        enqueue(raysRoot, ray, { ...item, notBefore: retry });
    }
  } finally {
    rec.ms = Date.now() - started;
    mkdirSync(harnessDir(raysRoot, ray), { recursive: true });
    appendFileSync(
      path.join(harnessDir(raysRoot, ray), "turns.jsonl"),
      JSON.stringify(rec) + "\n",
    );
    if (captures.length) {
      try {
        const file = traceFile(raysRoot, ray, rec.at);
        mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        writeFileSync(file, JSON.stringify(captures), { mode: 0o600 });
      } catch {}
    }
    settle(raysRoot, ray);
    // Owner 1 Dec: the status document always ends with the last exchange, so a short reply ("huh") is understood.
    try {
      const sf = path.join(raysRoot, ray, ".board", "status.md");
      const NL = String.fromCharCode(10);
      let doc = "";
      try {
        doc = readFileSync(sf, "utf8");
      } catch {}
      const cut = doc.indexOf(NL + "## Last exchange");
      if (cut >= 0) doc = doc.slice(0, cut);
      else if (doc.startsWith("## Last exchange")) doc = "";
      const said = String(message)
        .replace(/^## (From the owner|Since the last turn)\s*/gm, "")
        .trim()
        .slice(0, 600);
      const answer = String(
        rec.error ? "The turn failed: " + rec.error : rec.answer,
      )
        .trim()
        .slice(0, 1500);
      writeFileSync(
        sf,
        (doc.trimEnd() ? doc.trimEnd() + NL + NL : "") +
          "## Last exchange (" +
          rec.at.slice(0, 16).replace("T", " ") +
          " UTC)" +
          NL +
          "Asked: " +
          said +
          NL +
          NL +
          "Answered: " +
          answer +
          NL,
      );
    } catch {}
    running.delete(ray);
    runningSince.delete(ray);
  }
  if (
    process.env.HARNESS_TURN_CHILD !== "1" &&
    !rec.error &&
    pending(raysRoot, ray).length
  )
    queueMicrotask(() => {
      void runTurn(raysRoot, ray);
    });
  return rec;
}

export function startHarness(
  raysRoot: string,
  ray: string,
): Promise<TurnRecord | null> {
  return runTurn(raysRoot, ray);
}

/** Collect the disk events without loading the model runtime in the collector itself. */
export function collectEvents(
  raysRoot: string,
  ray: string,
  now = Date.now(),
): void {
  collectProjectEvents(raysRoot, ray, now, running.has(ray));
}

export const turnsFile = (raysRoot: string, ray: string) =>
  path.join(harnessDir(raysRoot, ray), "turns.jsonl");
export const turnsMtime = (raysRoot: string, ray: string) => {
  try {
    return statSync(turnsFile(raysRoot, ray)).mtimeMs;
  } catch {
    return 0;
  }
};
