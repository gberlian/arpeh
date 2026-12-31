/** The board chat for a harness project: turns.jsonl as chat turns, plus the inbox items still waiting. */
import { existsSync, readFileSync } from "node:fs";
import { listTasks } from "./tasks.ts";
import { costLine, turnUsd } from "./prices.ts";
import { inflightToolsFile, queued, readInflight } from "./inbox.ts";
import {
  isRunning,
  runningStarted,
  pausedFile,
  turnsFile,
  type LiveTurnTools,
} from "./runner.tsx";
import { readConfig } from "./provider.ts";
import { chatImageView } from "./chat-images.ts";
import path from "node:path";

type ChatTurn = {
  role: "owner" | "session" | "peer";
  at: string;
  text: string;
  from?: string;
  source?: string;
  costLine?: string;
  turnId?: string;
  provider?: string;
  events?: ReturnType<typeof splitMessage>["events"];
  tools?: ChatTool[];
  steps?: ChatStep[];
  facts?: ChatFact[];
  live?: boolean;
  images?: ReturnType<typeof chatImageView>;
};
type ChatTool = {
  name: string;
  tool?: string;
  description: string;
  ok: boolean | null;
  input?: unknown;
  result?: string;
  status?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number | null;
};
/** Owner 1 Dec "step 1, 4 at once ... should be designed as a tree": a turn's tools come grouped by model step
 * (turn.steps); turn.tools stays the flat list for older readers. */
export type ChatStep = {
  index: number;
  ms: number | null;
  tools: ChatTool[];
  usage?: { input: number; cached: number; output: number };
};
/** What a turn changed on the board, shown under the answer instead of "Cards:" / "Decisions for you:" lines. */
export type ChatFact = {
  kind:
    | "card-added"
    | "card-started"
    | "card-done"
    | "card-open"
    | "cards-edited"
    | "decision"
    | "task"
    | "insight";
  label: string;
  ref?: string;
};

// Text helpers live in chat-text.ts so the context file can use them without loading the turn runner (Node install).
import { splitMessage, stripFooter } from "./chat-text.ts";
export { splitMessage, stripFooter };

export function turnFacts(
  tools: readonly {
    tool?: string;
    ok: boolean | null;
    input?: unknown;
    result?: string;
  }[],
): ChatFact[] {
  const out: ChatFact[] = [];
  let goals = false;
  const short = (v: unknown, n = 70) => {
    const s = String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\*\s*/, "");
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  };
  for (const x of tools) {
    if (!x.ok) continue;
    const a: any = x.input && typeof x.input === "object" ? x.input : {};
    switch (x.tool) {
      case "card_add":
        out.push({
          kind: a.mark === "running" ? "card-started" : "card-added",
          label: short(a.text),
        });
        break;
      case "card_mark":
        out.push({
          kind:
            a.mark === "done"
              ? "card-done"
              : a.mark === "running"
                ? "card-started"
                : "card-open",
          label: short(a.card),
        });
        break;
      case "edit_file":
      case "write_file":
        if (/(^|[\\/])GOALS\.md$/i.test(String(a.path ?? ""))) goals = true;
        break;
      case "ask_decision": {
        const id = /\basked (\S+)/.exec(String(x.result ?? ""))?.[1];
        out.push({
          kind: "decision",
          label: short(a.title),
          ...(id ? { ref: id } : {}),
        });
        break;
      }
      case "plan_task":
        out.push({
          kind: "task",
          label: short((a.role ? a.role + ": " : "") + (a.title ?? "")),
        });
        break;
      case "insight_write":
        out.push({ kind: "insight", label: short(a.title) });
        break;
    }
  }
  if (goals) out.push({ kind: "cards-edited", label: "cards edited" });
  return out;
}

/** Owner 1 Dec "why dont we have title for tools", 2 Dec "each one should have title generated to explain what it does":
 * the model's own description of the call (title) when it gave one, else a specific title derived from the input. */
export function toolTitle(
  name: string,
  rawArgs: string,
  title?: string,
): string {
  let a: any = {};
  try {
    a = JSON.parse(rawArgs) ?? {};
  } catch {
    // Args longer than 8000 characters were cut, so they no longer parse: take the short fields from the text.
    for (const k of [
      "description",
      "path",
      "command",
      "title",
      "card",
      "to",
      "url",
      "name",
      "id",
    ]) {
      const m = new RegExp('"' + k + '":"((?:[^"\\\\]|\\\\.)*)"').exec(
        String(rawArgs ?? ""),
      );
      if (m)
        try {
          a[k] = JSON.parse('"' + m[1] + '"');
        } catch {}
    }
  }
  if (typeof a !== "object") a = {};
  const own = String(title ?? a.description ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (own) return cut(own.charAt(0).toUpperCase() + own.slice(1), 120);
  return derivedTitle(name, a);
}
const cut = (v: unknown, n = 60) => {
  const s = String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
const base = (p: unknown) =>
  String(p ?? "")
    .replace(/["']/g, "")
    .split(/[\\/]/)
    .filter(Boolean)
    .pop() ?? "";
const host = (u: unknown) => {
  try {
    const x = new URL(String(u));
    return x.host + (x.pathname.length > 1 ? x.pathname : "");
  } catch {
    return base(u);
  }
};
/** What a shell command does, in a few words: the first command after any cd, by its verb and object. */
export function commandTitle(command: unknown): string {
  const full = String(command ?? "").trim();
  const repo = base(
    /git -C\s+("[^"]+"|\S+)/.exec(full)?.[1] ??
      /^cd\s+("[^"]+"|[^&;]+?)\s*(&&|;)/.exec(full)?.[1] ??
      "",
  );
  const cmd = full
    .replace(/^(cd\s+("[^"]+"|[^&;]+?)\s*(&&|;)\s*)+/, "")
    .split(/\r?\n/)[0]!
    .trim();
  const files = (s: string) =>
    s
      .split(/\s+/)
      .filter(
        (w) =>
          w && !w.startsWith("-") && /[./\\]/.test(w) && !/^\d+,\d+p$/.test(w),
      )
      .map(base)
      .filter(Boolean);
  let m: RegExpExecArray | null;
  if (
    (m =
      /git (?:-C\s+\S+\s+)?commit\b.*?-m\s+("([^"]*)"|'([^']*)'|([^\s;&|]+))/.exec(
        cmd,
      ))
  )
    return "Commit: " + cut(m[2] ?? m[3] ?? m[4], 60);
  if (/git (?:-C\s+\S+\s+)?commit\b/.test(cmd))
    return "Commit" + (repo ? " in " + repo : "");
  if (/git (?:-C\s+\S+\s+)?push\b/.test(cmd))
    return "Push" + (repo ? " " + repo : "");
  if (/git (?:-C\s+\S+\s+)?add\b/.test(cmd)) {
    const f = files(
      cmd.replace(/^.*?git (?:-C\s+\S+\s+)?add/, "").split(/[;&|]/)[0]!,
    );
    return "Stage " + (f.length ? cut(f.join(", "), 50) : "changes");
  }
  if ((m = /git (?:-C\s+\S+\s+)?(log|status|diff|show|branch)\b/.exec(cmd)))
    return (
      "Check the " +
      (repo ? repo + " " : "") +
      (
        {
          log: "history",
          diff: "changes",
          show: "last commit",
          status: "repository",
          branch: "branches",
        } as any
      )[m[1]!]
    );
  if (
    (m = /\b(?:bun|npm|pnpm|yarn|npx) (?:run )?test\b\s*([^\s|;&]*)/.exec(cmd))
  )
    return (
      "Run the " +
      (m[1] && !m[1].startsWith("-")
        ? base(m[1]).replace(/\.test\.\w+$/, "") + " "
        : "") +
      "tests"
    );
  if (/\bpytest\b/.test(cmd)) return "Run the Python tests";
  if (/\b(?:bun|node|tsx)\s+\S*validate\.ts\b/.test(cmd))
    return "Run the task validation";
  if (
    (m =
      /^(?:grep|rg|findstr)\b(?:\s+-\S+)*\s+("([^"]+)"|'([^']+)'|(\S+))/.exec(
        cmd,
      ))
  )
    return 'Search for "' + cut(m[2] ?? m[3] ?? m[4], 40) + '"';
  if (/^(ls|dir|tree)\b/.test(cmd))
    return (
      "Look at " +
      (base(/^\S+(?:\s+-\S+)*\s+([^\s|;&]+)/.exec(cmd)?.[1]) ||
        repo ||
        "the folder")
    );
  if (/^find\b/.test(cmd))
    return (
      "Find files in " +
      (base(/^find\s+(\S+)/.exec(cmd)?.[1]) || repo || "the folder")
    );
  if (/^(cat|head|tail|sed -n|type|wc|less)\b/.test(cmd)) {
    const f = files(cmd.split(/[|;&]/)[0]!);
    return (
      (/^wc\b/.test(cmd) ? "Count lines of " : "Read ") +
      (f.length ? cut(f.join(", "), 50) : "a file")
    );
  }
  if (
    (m = /\b(?:curl|Invoke-WebRequest|wget)\b.*?(https?:\/\/[^\s"']+)/.exec(
      cmd,
    ))
  )
    return "Call " + cut(host(m[1]), 50);
  if (/\b(bun|npm|pnpm) (install|add|i)\b/.test(cmd)) return "Install packages";
  if (
    (m =
      /\b(?:bun|node|python3?|tsx|deno run)\s+(?:-\S+\s+)*("[^"]+"|\S+\.(?:ts|tsx|js|mjs|py))/.exec(
        cmd,
      ))
  )
    return "Run " + base(m[1]);
  if ((m = /\bbun run\s+(\S+)/.exec(cmd))) return "Run " + m[1];
  if ((m = /^(mkdir|cp|mv|rm)\b/.exec(cmd))) {
    const f = files(cmd);
    return (
      ({ mkdir: "Make folder", cp: "Copy", mv: "Move", rm: "Delete" } as any)[
        m[1]!
      ] + (f.length ? " " + cut(f.join(", "), 50) : "")
    );
  }
  if (!cmd) return "Run a command";
  return "Run " + cut(cmd.split(/\s+/).slice(0, 4).join(" "), 50);
}
function derivedTitle(name: string, a: any): string {
  const from = Number(a.offset) || 1,
    lines = a.limit
      ? ` lines ${from}-${from + Number(a.limit) - 1}`
      : a.offset
        ? ` from line ${from}`
        : "";
  const mark = String(a.mark ?? "");
  switch (name) {
    case "read_file":
      return "Read " + (base(a.path) || "a file") + lines;
    case "list_dir":
      return "Look at " + (base(a.path) || "the project folder");
    case "write_file":
      return "Write " + (base(a.path) || "a file");
    case "edit_file":
      return "Edit " + (base(a.path) || "a file");
    case "run":
      return commandTitle(a.command);
    case "run_background":
      return (
        "Start in the background: " +
        commandTitle(a.command).replace(/^Run /, "")
      );
    case "job_status":
      return a.id
        ? "Check background job " + cut(a.id, 30)
        : "Check the background jobs";
    case "plan_task":
      return (
        "Plan task" +
        (a.role ? " for " + a.role : "") +
        (a.title ? ": " + cut(a.title) : "")
      );
    case "apply_task":
      return "Apply task " + cut(a.id ?? "", 40);
    case "card_add":
      return (
        (a.mark === "running" ? "Start card" : "Add card") +
        (a.result ? " in result " + a.result : "") +
        (a.text ? ": " + cut(a.text) : "")
      );
    case "card_mark":
      return (
        (mark === "done" || mark === "x"
          ? "Mark done"
          : mark === "running" || mark === "~"
            ? "Start"
            : "Reopen") + (a.card ? ": " + cut(a.card) : " a card")
      );
    case "card_list":
      return a.result
        ? "Read the cards of result " + a.result
        : "Read all cards";
    case "project_message":
      return (
        "Message another project's agent" + (a.text ? ": " + cut(a.text) : "")
      );
    case "workspace_message":
      return (
        "Message the " +
        String(a.workspace ?? "") +
        " workspace" +
        (a.project ? " · " + String(a.project) : "") +
        (a.text ? ": " + cut(a.text) : "")
      );
    case "forward_find":
      return "Look for a document or decision: " + cut(a.words);
    case "forward":
      return "Forward to " + cut(a.to);
    case "requests_sent":
      return "Look at the requests it sent";
    case "request_edit":
    case "order_edit":
      return "Edit a request it sent" + (a.text ? ": " + cut(a.text) : "");
    case "order_first":
      return "Put a request it sent first";
    case "letter_send":
      return (
        (a.task ? "Give a task to " : "Write to ") +
        cut(a.to) +
        (a.words ? ": " + cut(a.words) : "")
      );
    case "letter_task":
      return "Mark a task as " + cut(a.state);
    case "decision_answer":
      return "Answer a decision" + (a.words ? ": " + cut(a.words) : "");
    case "request_take_back":
    case "order_take_back":
      return "Take back a request it sent";
    case "workspace_read":
      return (
        "Read the " +
        String(a.workspace ?? "") +
        " workspace" +
        (a.project ? " · " + String(a.project) : "") +
        (a.turn ? " turn " + String(a.turn).slice(0, 8) : "")
      );
    case "message_search":
      return "Search earlier messages: " + cut(a.pattern);
    case "turn_read":
      return (
        "Read turn " + cut(String(a.turn ?? "").replace(/^.*#turn-/, ""), 12)
      );
    case "history_sql":
      return "Query the history: " + cut(a.sql);
    case "turn_review":
      return (
        "Review " +
        (a.turn
          ? "turn " + cut(String(a.turn).replace(/^.*#turn-/, ""), 12)
          : a.all_chats
            ? "the workspace's turns"
            : "this project's turns")
      );
    case "history_search":
      return a.review
        ? "Review earlier turns"
        : a.sql
          ? "Query the history: " + cut(a.sql)
          : a.turn_id
            ? "Read turn " + cut(a.turn_id, 12)
            : "Search earlier messages: " + cut(a.pattern);
    case "service_control":
      return (
        (a.action
          ? String(a.action)[0]!.toUpperCase() + String(a.action).slice(1)
          : "Control") +
        " service " +
        (a.name ?? "")
      );
    case "chat_prune":
      return "Remove old messages (" + (a.action ?? "dry run") + ")";
    case "workspace_create":
      return "Create workspace" + (a.name ? ": " + cut(a.name) : "");
    case "project_create":
      return "Create project" + (a.title ? ": " + cut(a.title) : "");
    case "project_edit":
      return (
        "Edit project" +
        (a.project ? " " + cut(a.project) : "") +
        (a.title ? ": " + cut(a.title) : "")
      );
    case "branch_confirm":
      return a.step === "merge" ? "Merge the branch" : "Goal confirmed";
    case "requirement_edit":
      return (
        (a.test ? "Write the goal and its test" : "Reword requirement") +
        (a.text ? ": " + cut(a.text) : "")
      );
    case "board_card":
      return (
        (a.action === "delete"
          ? "Delete card"
          : a.action === "archive"
            ? "Archive card"
            : a.action === "regenerate"
              ? "Rewrite the check of"
              : "Restore card") + (a.card ? ": " + cut(a.card) : "")
      );
    case "board_requirement_add":
      return "Add requirement" + (a.text ? ": " + cut(a.text) : "");
    case "check_save":
      return "Save and run the check" + (a.card ? " of " + cut(a.card) : "");
    case "result_add":
      return "Add result" + (a.title ? ": " + cut(a.title) : "");
    case "validate_task":
      return "Rerun task validation";
    case "result_now":
      return "Update where result " + (a.result ?? "") + " stands";
    case "ask_person":
      return "Ask " + cut(a.to ?? "a teammate");
    case "ask_decision":
      return "Ask you" + (a.title ? ": " + cut(a.title) : " a decision");
    case "decision_answer_read":
      return "Read your answer" + (a.id ? " to " + cut(a.id, 40) : "");
    case "insight_write":
      return "Write insight" + (a.title ? ": " + cut(a.title) : "");
    case "status_write":
      return "Rewrite the status doc";
    case "note_to_project":
      return (
        "Message " +
        (a.to ?? "another project") +
        (a.slug ? ": " + String(a.slug).replace(/-/g, " ") : "")
      );
    case "web_fetch":
      return "Open " + (cut(host(a.url), 50) || "a web page");
    case "screenshot":
      return (
        "Screenshot " +
        (cut(host(a.url), 40) || "a page") +
        (a.width ? " at " + a.width + " px" : "")
      );
    case "view_image":
      return "Look at " + (base(a.path) || "an image");
    case "service_add":
      return "Add service " + (a.name ?? "");
    case "service_restart":
      return "Restart service " + (a.name ?? "");
    case "service_status":
      return a.name ? "Check service " + a.name : "Check the services";
    case "skill_read":
      return (
        "Read skill " +
        (a.name ?? "") +
        (a.file && a.file !== "SKILL.md" ? " " + base(a.file) : "")
      );
    default:
      return name.replace(/_/g, " ");
  }
}

function chatTool(
  x: LiveTurnTools["steps"][number]["tools"][number],
  at: string,
): ChatTool {
  const start = x.startedMs == null ? null : Date.parse(at) + x.startedMs;
  let input: unknown;
  try {
    input = JSON.parse(x.args);
  } catch {
    input = x.args ?? null;
  }
  return {
    name: toolTitle(x.name, String(x.args ?? ""), x.title),
    tool: x.name,
    ok: x.pending ? null : !x.error,
    input,
    durationMs: x.ms ?? null,
    ...(start != null && Number.isFinite(start)
      ? {
          startedAt: new Date(start).toISOString(),
          ...(x.ms != null
            ? { endedAt: new Date(start + x.ms).toISOString() }
            : {}),
        }
      : {}),
    result:
      typeof x.out === "string"
        ? x.out
        : x.pending
          ? undefined
          : "(output not recorded)",
    status: x.pending ? "running" : x.error ? "error" : "success",
    description: x.ms != null ? `${x.ms} ms` : "",
  };
}
export function readLiveTools(
  root: string,
  ray: string,
  pid: number,
): LiveTurnTools | null {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    return JSON.parse(readFileSync(inflightToolsFile(root, ray, pid), "utf8"));
  } catch {
    return null;
  }
}

export function harnessChat(raysRoot: string, ray: string, limit = 200) {
  const turns: ChatTurn[] = [];
  const f = turnsFile(raysRoot, ray);
  const rows = existsSync(f)
    ? readFileSync(f, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .flatMap((l) => {
          try {
            return [JSON.parse(l)];
          } catch {
            return [];
          }
        })
    : [];
  for (const t of rows) {
    if (t.error || t.reason === "error") continue;
    const input = splitMessage(t.message);
    if (input.text || input.events.length || t.images?.length)
      turns.push({
        role: "owner",
        at: t.at,
        turnId: t.at,
        provider: t.provider,
        text: input.text,
        events: input.events,
        ...(t.images?.length ? { images: chatImageView(t.images) } : {}),
      });
    const steps: ChatStep[] = (t.steps ?? []).map((s: any, si: number) => {
      return {
        index: s.index ?? si,
        ms: s.ms ?? null,
        tools: (s.tools ?? []).map(
          (tool: LiveTurnTools["steps"][number]["tools"][number]) =>
            chatTool(tool, t.at),
        ),
        ...(s.usage && typeof s.usage === "object"
          ? {
              usage: {
                input: Number(s.usage.input) || 0,
                cached: Number(s.usage.cached) || 0,
                output: Number(s.usage.output) || 0,
              },
            }
          : {}),
      };
    });
    const tools = steps.flatMap((s) => s.tools);
    turns.push({
      role: "session",
      at: new Date(Date.parse(t.at) + (t.ms ?? 0)).toISOString(),
      tools,
      steps,
      turnId: t.at,
      provider: t.provider,
      facts: turnFacts(tools),
      text: t.error
        ? `The turn failed: ${t.error}`
        : stripFooter(t.answer) || `(no answer; stopped: ${t.reason})`,
      costLine: costLine(t),
    });
  }
  // The owner's words stay in view while the turn that took them runs (a stranger lost sight of their message, 1 Dec).
  const active = readInflight(raysRoot, ray);
  for (const i of active?.items ?? [])
    if (i.kind === "owner")
      turns.push({
        role: "owner",
        from: i.kind,
        at: i.at,
        text: i.text ?? "",
        source: "the agent is working on it",
        ...(i.images?.length ? { images: chatImageView(i.images) } : {}),
      });
  const live = active && readLiveTools(raysRoot, ray, active.pid);
  if (live && isRunning(ray) && !rows.some((t) => t.at === live.at)) {
    const steps = live.steps.filter(Boolean).map((step) => ({
      index: step.index,
      ms: null,
      tools: step.tools.map((tool) => chatTool(tool, live.at)),
    }));
    const tools = steps.flatMap((step) => step.tools);
    if (tools.length)
      turns.push({
        role: "session",
        at: live.at,
        text: "",
        live: true,
        provider: live.provider,
        steps,
        tools,
      });
  }
  for (const i of queued(raysRoot, ray))
    if (i.kind !== "start")
      turns.push({
        role: i.kind === "owner" ? "owner" : "peer",
        from: i.kind,
        at: i.at,
        text: i.text ?? "",
        source:
          i.notBefore && Date.parse(i.notBefore) > Date.now()
            ? "retry scheduled"
            : "queued for the next turn",
        ...(i.images?.length ? { images: chatImageView(i.images) } : {}),
      });
  const shown = turns.slice(-limit);
  const running = isRunning(ray);
  // Owner 1 Dec: the context figures and the wake-up countdown with Pause sit above the input for harness projects too.
  const last = rows.at(-1);
  const today = new Date().toISOString().slice(0, 10);
  const todayRows = rows.filter((t) => String(t.at).startsWith(today));
  const inputTokens = (t: any) =>
    (t.usage?.inputTokens ?? 0) +
    (t.provider === "codex"
      ? 0
      : (t.usage?.cacheReadTokens ?? 0) + (t.usage?.cacheWriteTokens ?? 0));
  const todayTokens = todayRows.reduce(
    (a, t) => a + inputTokens(t) + (t.usage?.outputTokens ?? 0),
    0,
  );
  const lastCtx =
    last?.provider === "codex"
      ? null
      : ([...(last?.steps ?? [])].reverse().find((st: any) => st.ctx)?.ctx ??
        (last
          ? Math.round(
              inputTokens(last) / Math.max(1, (last.steps ?? []).length),
            )
          : null));
  const priced = todayRows.map((t) =>
    turnUsd({
      ...t,
      provider: t.provider ?? readConfig(raysRoot, ray)?.provider,
    }),
  );
  const todayUsd =
    priced.length && priced.every((x) => x !== null)
      ? priced.reduce((a: number, x) => a + (x ?? 0), 0)
      : priced.length
        ? null
        : 0;
  const usage = last
    ? {
        todayUsd,
        subscription: readConfig(raysRoot, ray)?.auth !== "apikey",
        contextTokens: lastCtx,
        todayTokens,
      }
    : null;
  const cfg = readConfig(raysRoot, ray),
    paused = existsSync(pausedFile(raysRoot, ray));
  let lastWake = 0;
  try {
    lastWake =
      JSON.parse(readFileSync(path.join(path.dirname(f), "seen.json"), "utf8"))
        .lastWake ?? 0;
  } catch {}
  const wakeMs = (cfg?.wakeMinutes ?? 60) * 60_000,
    since = last
      ? new Date(Date.parse(last.at) + (last.ms ?? 0)).toISOString()
      : undefined;
  const started = runningStarted(ray);
  const activeTask = !running
    ? listTasks(raysRoot, ray).find((t) =>
        ["running", "validating", "fixing"].includes(t.status),
      )
    : undefined;
  const activity = running
    ? {
        state: "running",
        text: "working on a turn",
        since: started ? new Date(started).toISOString() : undefined,
      }
    : activeTask
      ? {
          state: "worker",
          paused,
          title: activeTask.title,
          status: activeTask.status,
          taskId: activeTask.id,
          attempt: activeTask.attempts.length,
          maxAttempts: activeTask.maxAttempts,
        }
      : {
          state: "idle",
          paused,
          since,
          wakeAt: wakeMs > 0 && lastWake ? lastWake + wakeMs : undefined,
        };
  return {
    ray,
    turns: shown,
    start: turns.length - shown.length,
    end: turns.length,
    total: turns.length,
    before: null,
    session: "harness",
    activity,
    usage,
    harness: true,
  };
}
