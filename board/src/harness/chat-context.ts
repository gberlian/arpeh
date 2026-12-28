/** Owner 6 Dec: each chat keeps one Markdown context file. The model sees the system text, the tools, and one user
 * message: this file followed by the new message. Finished turns are folded into it as short records (message, reply,
 * each tool's input, outcome, duration and output size, and the turn's tokens and time). The owner edits it from the
 * Context button; the agent rewrites its working memory and compacts old turns with checkpoint. The format and the
 * fold live in jsx-ai (contextPrompt, appendTurnRecord, compactTurnRecords); this file only knows where chats live. */
import { withQuotes, type ChatQuote } from "../chat-quote-text.ts";
import {
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  appendTurnRecord,
  compactTurnRecords,
  parseContextFile,
  renderContextFile,
  summarizeToolInput,
  toolRecord,
  type ContextToolRecord,
  type ContextTurnRecord,
} from "jsx-ai";
import { modelUsage } from "./turn-trace.ts";
import { turnErrorSummary } from "./model-fetch.ts";
import { splitMessage, stripFooter } from "./chat-text.ts";
import type { ChatEvent, ChatTrace, ProjectChat } from "./project-chats.ts";
import {
  DEFAULT_FOLD_TOKENS,
  DEFAULT_KEEP_TURNS,
  estimateTokens,
} from "../workspace-settings.ts";

/** The owner can save up to this much text from the editor. */
export const CONTEXT_MAX_CHARS = 400_000;
/** Turns kept in full by the migration, and by automatic compaction unless the workspace sets its own
 * (Settings > Board, workspace-settings.ts: fold limit in tokens, default 20k, and turns kept in full, default 8). */
export const KEEP_TURNS = DEFAULT_KEEP_TURNS;

export type StoredTurn = {
  id: string;
  at: string;
  text: string;
  answer?: string;
  error?: string;
  endedAt?: string;
  model?: string;
  source?: "restart" | "event";
};

export const contextPath = (chatDir: string) =>
  path.join(chatDir, "context.md");
const legacyMemoryPath = (chatDir: string) =>
  path.join(chatDir, "working-memory.json");

/** The owner's brief for a chat: the card it works on, if any. A project's agent gets its project's words (title,
 * result, purpose) live in the system text, and the summary-page rule once there (owner 7 Dec: the two copies drifted).
 * The chat's name, workspace, project, repository, branch and checkout are in the system text too (chatSetup), so a
 * chat without a card has no Brief and its file opens with the working memory. */
const quoted = (text: string) => text.replace(/^/gm, "> ");
export function chatBrief(chat: ProjectChat) {
  if (chat.topic) {
    const from = chat.topic.from;
    return (
      `Topic: ${chat.title}` +
      (from
        ? `\n\nStarted from this message by ${from.sender} (turn ${from.turn}), the only part of the other chat given here:\n\n${quoted(from.text || "(attached files only)")}` +
          (from.reply
            ? `\n\nThe agent's reply to it:\n\n${quoted(from.reply)}`
            : "")
        : "")
    );
  }
  return chat.card
    ? `Project: ${chat.card.project}\nCard: ${chat.card.title}\nAcceptance criteria: ${chat.card.acceptance || "None specified"}`
    : "";
}

/** Files written before 8 Dec open with a setup header ("Workspace: … · Project: …", then repository, branch and
 * checkout) and a Brief that starts with "Chat: <title>". Both now live in the system text; this drops them, keeping
 * anything the owner wrote in the Brief below that line. */
export function dropSetupHeader(text: string) {
  const file = parseContextFile(text);
  const preamble = /^Workspace: /.test(file.preamble) ? "" : file.preamble;
  const brief = file.brief.replace(/^Chat: [^\n]*(?:\n+|$)/, "").trim();
  if (preamble === file.preamble && brief === file.brief) return text;
  return renderContextFile({ ...file, preamble, brief });
}

export function writeContext(chatDir: string, text: string) {
  const file = contextPath(chatDir),
    temp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Shrinks a file that grew past the fold limit (in estimated tokens): the newest `keepTurns` stay, the rest become
 * one line each. The limits come from the workspace's settings. */
export function autoCompact(
  text: string,
  {
    foldTokens = DEFAULT_FOLD_TOKENS,
    keepTurns = DEFAULT_KEEP_TURNS,
  }: { foldTokens?: number; keepTurns?: number } = {},
) {
  return estimateTokens(text) > foldTokens &&
    parseContextFile(text).turns.length > keepTurns
    ? compactTurnRecords(text, { keep: keepTurns })
    : text;
}

const sourceLabel = (source?: StoredTurn["source"]) =>
  source === "restart"
    ? "Board restart"
    : source === "event"
      ? "Board event"
      : "Owner";

/** The heading of the new message in the request. */
export const messageHeading = (source?: StoredTurn["source"]) =>
  source ? "New board event" : "New message from the owner";

function tokens(trace?: Pick<ChatTrace, "provider" | "model" | "usage">) {
  if (!trace?.usage) return undefined;
  const usage = modelUsage({
    provider: trace.provider,
    model: trace.model,
    usage: trace.usage,
  });
  return usage.input
    ? {
        input: usage.input.total,
        cached: usage.input.cached,
        output: usage.output ?? 0,
      }
    : undefined;
}

/** A finished chat turn as a context record, from its saved turn, tool events and trace. */
export function storedTurnRecord(
  turn: StoredTurn,
  events: readonly ChatEvent[],
  trace?: ChatTrace,
): ContextTurnRecord {
  const ends = new Map(
    events.flatMap((event) =>
      event.kind === "end" ? [[event.id, event] as const] : [],
    ),
  );
  const tools: ContextToolRecord[] = events.flatMap((event) => {
    if (event.kind !== "start") return [];
    const end = ends.get(event.id);
    const record = toolRecord({
      name: event.name,
      args: event.input,
      output: end?.output ?? "",
      failed: end ? end.failed : true,
      ms:
        end?.durationMs ??
        (event.at && end?.at
          ? Date.parse(end.at) - Date.parse(event.at)
          : undefined),
    });
    if (end?.size != null) record.outputChars = end.size;
    // run's first line already carries the elapsed time, which the record shows on its own.
    if (record.outcome)
      record.outcome = record.outcome.replace(/ · \d+(?:\.\d+)? s$/, "");
    if (!end) record.outcome = "did not finish";
    return [record];
  });
  const ms =
    trace?.ms ??
    (turn.endedAt ? Date.parse(turn.endedAt) - Date.parse(turn.at) : undefined);
  return {
    at: turn.at,
    message: withQuotes((turn as { quotes?: ChatQuote[] }).quotes, turn.text),
    from: (turn as { by?: string }).by || sourceLabel(turn.source),
    reply: turn.answer,
    error: turn.error ? turnErrorSummary(turn.error) : undefined,
    tools,
    tokens: tokens(trace),
    ms: Number.isFinite(ms) ? ms : undefined,
    model: trace?.model ?? turn.model,
  };
}

type OldTurn = {
  at?: string;
  ms?: number;
  message?: string;
  answer?: string;
  error?: unknown;
  reason?: string;
  provider?: string;
  model?: string;
  usage?: ChatTrace["usage"];
  steps?: {
    tools?: {
      name?: string;
      title?: string;
      args?: unknown;
      ms?: number;
      out?: string;
      error?: unknown;
    }[];
  }[];
};

/** One turn of the old one-agent-per-workspace conversation (.board/harness/turns.jsonl) as a context record. */
export function oldTurnRecord(t: OldTurn): ContextTurnRecord {
  const { text, events } = splitMessage(String(t.message ?? ""));
  const tools = (t.steps ?? [])
    .flatMap((step) => step.tools ?? [])
    .map((tool) => {
      const out = String(tool.out ?? "");
      const record = toolRecord({
        name: String(tool.name ?? "tool"),
        args: tool.args ?? tool.title,
        output: out,
        failed: !!tool.error,
        ms: tool.ms,
      });
      if (!record.input && tool.title)
        record.input = summarizeToolInput(tool.title);
      return record;
    });
  const error = t.error
    ? typeof t.error === "string"
      ? t.error
      : t.reason || "error"
    : undefined;
  return {
    at: String(t.at ?? ""),
    message:
      text ||
      events.map((event) => event.label).join(", ") ||
      "(board wake-up)",
    from: text ? "Owner" : "Board",
    reply: stripFooter(String(t.answer ?? "")),
    error,
    tools,
    ms: t.ms,
    tokens: tokens({
      provider: (t.provider ?? "claude") as ChatTrace["provider"],
      model: t.model ?? "",
      usage: t.usage,
    }),
    model: t.model,
  };
}

const day = (at: string) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime())
    ? at
    : d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
};
const line = (text: string, max: number) => {
  const s = text.replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
};

/** The old workspace conversation, compacted by this code (no model): the newest `keep` turns in full and a short
 * Earlier section that counts the rest and lists the owner's messages among them. */
export function oldConversation(
  file: string,
  keep = KEEP_TURNS,
): { earlier: string; turns: ContextTurnRecord[] } | undefined {
  if (!existsSync(file)) return undefined;
  const rows: OldTurn[] = [];
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    try {
      rows.push(JSON.parse(raw));
    } catch {}
  }
  const useful = rows.filter(
    (t) =>
      t.at &&
      (String(t.answer ?? "").trim() ||
        /^## From the owner/m.test(String(t.message ?? ""))),
  );
  if (!useful.length) return undefined;
  const recent = useful.slice(-keep).map(oldTurnRecord);
  const older = useful.slice(0, -keep);
  if (!older.length) return { earlier: "", turns: recent };
  const owner = older
    .map(oldTurnRecord)
    .filter((record) => record.from === "Owner");
  const wakes = older.length - owner.length;
  const listed = owner.slice(-40);
  const earlier = [
    `The workspace's earlier conversation (one agent for the whole workspace): ${older.length} turns from ${day(older[0]!.at!)} to ${day(older.at(-1)!.at!)}, ` +
      `${owner.length} from the owner and ${wakes} board wake-ups. Tool output is not kept.`,
    listed.length
      ? (owner.length > listed.length
          ? `The owner's last ${listed.length} messages among them:\n`
          : "The owner's messages among them:\n") +
        listed
          .map(
            (record) =>
              `- ${day(record.at)}: ${line(record.message, 160)}${record.reply ? " → " + line(record.reply, 160) : ""}`,
          )
          .join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { earlier, turns: recent };
}

function legacyMemory(chatDir: string) {
  try {
    return String(
      JSON.parse(readFileSync(legacyMemoryPath(chatDir), "utf8")).text ?? "",
    );
  } catch {
    return "";
  }
}

/** Builds a chat's first context file: its brief, the old working memory, the workspace's old conversation (when
 * given) and the chat's own finished turns, compacted to KEEP_TURNS full records. */
export function buildChatContext(input: {
  brief: string;
  memory?: string;
  old?: ReturnType<typeof oldConversation>;
  own: readonly ContextTurnRecord[];
}) {
  let text = renderContextFile({
    brief: input.brief,
    memory: input.memory ?? "",
    earlier: input.old?.earlier ?? "",
  });
  for (const record of [...(input.old?.turns ?? []), ...input.own])
    text = appendTurnRecord(text, record);
  return parseContextFile(text).turns.length > KEEP_TURNS
    ? compactTurnRecords(text, { keep: KEEP_TURNS })
    : text;
}

/** Reads a chat's context file, writing it first from the chat's stored turns when it does not exist yet. */
export function ensureChatContext(chatDir: string, seed: () => string) {
  const file = contextPath(chatDir);
  if (existsSync(file)) {
    const stored = readFileSync(file, "utf8");
    // Briefs written before 7 Dec carry their own copy of the summary-page rule; the system text holds it now.
    const lean = stored.replace(
      /\n\nOutcome page: keep \.apetown\/index\.html[^\n]*/,
      "",
    );
    if (lean !== stored) writeContext(chatDir, lean);
    return lean;
  }
  const text = seed();
  writeContext(chatDir, text);
  rmSync(legacyMemoryPath(chatDir), { force: true });
  return text;
}

export function seedFromChat(
  chatDir: string,
  chat: ProjectChat,
  own: readonly ContextTurnRecord[],
  old?: ReturnType<typeof oldConversation>,
) {
  return buildChatContext({
    brief: chatBrief(chat),
    memory: legacyMemory(chatDir),
    old,
    own,
  });
}
