/** history_search: the agent searches its own raw, immutable chat logs instead of trusting folded summaries
 * (owner 7 Dec, after hatchery.build's "bitter lesson for agent memory").
 *
 * The source of truth is <workspace>/.board/harness/chats/<id>/turns/: <turn>.json (the owner's message, the reply,
 * an error), <turn>.jsonl (tool start and end events) and turn-checks.json. Text mode reads those files directly.
 * SQL mode queries a SQLite index derived from them (<workspace>/.board/harness/history.sqlite): a cache, rebuilt
 * incrementally per turn and safe to delete. */
import { withQuotes } from "../chat-quote-text.ts";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { messageSender } from "./message-sender.ts";
import { callTitle, firstErrorLine } from "./turn-lessons.ts";

const require = createRequire(import.meta.url);
const VERSION = 2;
/** Output stored per event in the index; text mode reads the raw files and sees everything the logs hold. */
const INDEX_OUTPUT = 4000;
export const MAX_RESULT_CHARS = 20_000;
const MAX_ROWS = 200;

export type HistoryKind =
  | "owner"
  | "board"
  | "reply"
  | "tool_start"
  | "tool_end"
  | "check"
  | "merge"
  | "stop";
export type HistoryEvent = {
  chat: string;
  project: string | null;
  turn: number;
  turn_id: string;
  step: number | null;
  at: string;
  kind: HistoryKind;
  tool: string | null;
  input: string | null;
  output: string | null;
  exit: number | null;
  ms: number | null;
};

const chatsDir = (workspace: string) =>
  path.join(workspace, ".board", "harness", "chats");
export const historyIndexPath = (workspace: string) =>
  path.join(workspace, ".board", "harness", "history.sqlite");
const readJson = (file: string): any => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};
const mtime = (file: string) => {
  try {
    const s = statSync(file);
    return s.size + ":" + s.mtimeMs;
  } catch {
    return "-";
  }
};
const text = (v: unknown) =>
  v == null ? null : typeof v === "string" ? v : JSON.stringify(v);

type ChatInfo = {
  id: string;
  title: string;
  project: string | null;
  dir: string;
};
function listChats(workspace: string): ChatInfo[] {
  const root = chatsDir(workspace);
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const chat = readJson(path.join(root, d.name, "chat.json"));
      if (!chat) return [];
      return [
        {
          id: d.name,
          title: String(chat.title ?? d.name),
          project: chat.projectId == null ? null : String(chat.projectId),
          dir: path.join(root, d.name),
        },
      ];
    });
}

/** A chat's turns in time order, numbered from 1. Only where each one is kept: owner 29 Dec, a search that held every
 * turn of a long chat at once took half of the server's memory, so callers read one turn, use it and let it go. */
function chatTurns(dir: string): { id: string; n: number; file: string }[] {
  const turns = path.join(dir, "turns");
  if (!existsSync(turns)) return [];
  const rows = readdirSync(turns)
    .filter((f) => /^[^.]+\.json$/.test(f))
    .flatMap((f) => {
      const file = path.join(turns, f),
        turn = readJson(file);
      return turn?.id
        ? [{ id: String(turn.id), at: String(turn.at ?? ""), file }]
        : [];
    });
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return rows.map(({ id, file }, i) => ({ id, n: i + 1, file }));
}

/** Every event of one turn, read from its raw files (full text, as the logs hold it). */
export function turnEvents(
  chat: ChatInfo,
  n: number,
  turn: any,
  /** False when the caller wants messages only: the tool log, by far the largest part, is not read. */
  tools = true,
): HistoryEvent[] {
  const base = {
    chat: chat.id,
    project: chat.project,
    turn: n,
    turn_id: String(turn.id),
  };
  const row = (
    e: Partial<HistoryEvent> & Pick<HistoryEvent, "kind" | "at">,
  ): HistoryEvent => ({
    ...base,
    step: null,
    tool: null,
    input: null,
    output: null,
    exit: null,
    ms: null,
    ...e,
  });
  const out: HistoryEvent[] = [];
  if (String(turn.text ?? "").trim())
    out.push(
      row({
        kind: turn.source ? "board" : "owner",
        at: String(turn.at ?? ""),
        input: withQuotes(turn.quotes, String(turn.text)),
      }),
    );
  const events: any[] = [];
  const jsonl = path.join(chat.dir, "turns", turn.id + ".jsonl");
  if (tools && existsSync(jsonl))
    for (const line of readFileSync(jsonl, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch {}
    }
  const starts = new Map<string, any>();
  for (const e of events) if (e.kind === "start") starts.set(String(e.id), e);
  for (const e of events) {
    const start = starts.get(String(e.id));
    const name = String(start?.name ?? e.name ?? "");
    const step = typeof start?.step === "number" ? start.step : null;
    if (name === "merge") {
      if (e.kind === "end")
        out.push(
          row({
            kind: "merge",
            at: String(e.at ?? start?.at ?? ""),
            step,
            tool: "merge",
            input: text(start?.input),
            output: text(e.output),
            exit: e.failed ? 1 : 0,
            ms: num(e.durationMs),
          }),
        );
      continue;
    }
    if (e.kind === "start")
      out.push(
        row({
          kind: "tool_start",
          at: String(e.at ?? ""),
          step,
          tool: name,
          input: text(e.input),
        }),
      );
    else if (e.kind === "end")
      out.push(
        row({
          kind: "tool_end",
          at: String(e.at ?? ""),
          step,
          tool: name,
          input: text(start?.input),
          output: text(e.output),
          exit: e.failed ? 1 : 0,
          ms: num(e.durationMs),
        }),
      );
  }
  const checks = readJson(path.join(chat.dir, "turn-checks.json"));
  if (checks?.checked === turn.id)
    for (const r of checks.results ?? [])
      out.push(
        row({
          kind: "check",
          at: String(checks.at ?? ""),
          tool: String(r.name ?? ""),
          output: String(r.line ?? ""),
          exit: r.pass ? 0 : 1,
        }),
      );
  const ended = String(turn.endedAt ?? turn.at ?? "");
  if (String(turn.answer ?? "").trim())
    out.push(row({ kind: "reply", at: ended, output: String(turn.answer) }));
  if (turn.error || turn.stopped)
    out.push(
      row({
        kind: "stop",
        at: String(turn.stopped?.at ?? ended),
        input: turn.stopped ? "stopped by " + turn.stopped.by : null,
        output: String(turn.error ?? ""),
      }),
    );
  return out;
}
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;

// ---------- SQLite index (a cache) ----------

function open(file: string, readonly = false): any {
  const { Database } = require("bun:sqlite");
  const db = readonly
    ? new Database(file, { readonly: true })
    : new Database(file, { create: true });
  db.exec("PRAGMA busy_timeout=5000;");
  return db;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS indexed (chat TEXT NOT NULL, turn_id TEXT NOT NULL, turn INTEGER NOT NULL, sig TEXT NOT NULL, PRIMARY KEY (chat, turn_id));
  CREATE TABLE IF NOT EXISTS sources (file TEXT PRIMARY KEY, sig TEXT NOT NULL, offset INTEGER NOT NULL, turns INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS events (
    chat TEXT NOT NULL, project TEXT, turn INTEGER NOT NULL, turn_id TEXT NOT NULL, step INTEGER, at TEXT NOT NULL,
    kind TEXT NOT NULL, tool TEXT, input TEXT, output TEXT, exit INTEGER, ms INTEGER, source TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_turn ON events(chat, turn_id);
  CREATE INDEX IF NOT EXISTS events_at ON events(at);
  CREATE INDEX IF NOT EXISTS events_source ON events(source);
`;
/** Messages and replies keep their whole text; tool output is cut (the raw logs keep it). */
const clip = (kind: string, v: string | null, tool = INDEX_OUTPUT) => {
  if (v == null) return null;
  const max =
    kind === "owner" || kind === "board" || kind === "reply" ? 20_000 : tool;
  return v.length > max ? v.slice(0, max) + "…(truncated)" : v;
};

/** Brings the index up to date with the raw logs: only turns (and older logs) whose files changed are read again. */
export function updateHistoryIndex(workspace: string): {
  turns: number;
  reindexed: number;
  older: number;
} {
  const file = historyIndexPath(workspace);
  if (!existsSync(path.dirname(file)))
    return { turns: 0, reindexed: 0, older: 0 };
  const db = open(file);
  try {
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    );
    const version = db
      .query("SELECT value FROM meta WHERE key='version'")
      .get()?.value;
    if (version !== String(VERSION)) {
      db.exec(
        "DROP TABLE IF EXISTS events; DROP TABLE IF EXISTS indexed; DROP TABLE IF EXISTS sources;",
      );
      db.query("INSERT OR REPLACE INTO meta VALUES ('version', ?)").run(
        String(VERSION),
      );
    }
    db.exec(SCHEMA);
    const known = new Map<string, { turn: number; sig: string }>();
    for (const r of db
      .query("SELECT chat, turn_id, turn, sig FROM indexed")
      .all() as any[])
      known.set(r.chat + "/" + r.turn_id, r);
    const del = db.query("DELETE FROM events WHERE chat=? AND turn_id=?");
    const ins = db.query(
      "INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    const put = (e: HistoryEvent, source: string, toolMax?: number) =>
      ins.run(
        e.chat,
        e.project,
        e.turn,
        e.turn_id,
        e.step,
        e.at,
        e.kind,
        e.tool,
        clip(e.kind, e.input, toolMax),
        clip(e.kind, e.output, toolMax),
        e.exit,
        e.ms,
        source,
      );
    const mark = db.query("INSERT OR REPLACE INTO indexed VALUES (?,?,?,?)");
    const seen = new Set<string>();
    let turns = 0,
      reindexed = 0;
    for (const chat of listChats(workspace)) {
      const checks = mtime(path.join(chat.dir, "turn-checks.json"));
      for (const { id, n, file: saved } of chatTurns(chat.dir)) {
        turns++;
        const key = chat.id + "/" + id;
        seen.add(key);
        const t = path.join(chat.dir, "turns", id);
        const sig = [
          mtime(t + ".json"),
          mtime(t + ".jsonl"),
          checks,
          chat.project ?? "",
        ].join("|");
        const old = known.get(key);
        if (old && old.sig === sig && old.turn === n) continue;
        const turn = readJson(saved);
        if (!turn?.id) continue;
        reindexed++;
        db.transaction(() => {
          del.run(chat.id, id);
          for (const e of turnEvents(chat, n, turn)) put(e, "chat");
          mark.run(chat.id, id, n, sig);
        })();
      }
    }
    for (const key of known.keys())
      if (!seen.has(key)) {
        const [chat, id] = key.split("/");
        db.query("DELETE FROM events WHERE chat=? AND turn_id=?").run(chat, id);
        db.query("DELETE FROM indexed WHERE chat=? AND turn_id=?").run(
          chat,
          id,
        );
      }
    const older = indexOlderHistory(db, workspace, put);
    return { turns, reindexed, older };
  } finally {
    db.close();
  }
}

// ---------- the history from before per-project chats ----------
// Two raw sources the context files only summarised under "Earlier": the workspace's one-agent conversation
// (.board/harness/turns.jsonl, 1-6 Dec) and the Claude Code session transcripts the board listed for the workspace
// (each indexed by offset in .board/chat-history/<sha256 of the transcript path>.sqlite, no text kept there).
// The backups under .board/harness/backup* and context-backup hold context files (summaries) and checkout
// settings, not raw messages, so they are not indexed.

export const WORKSPACE_CHAT = "workspace";
const SESSION_PREFIX = "session:";
/** Claude Code's folder name for a working directory: every character that is not a letter or digit becomes '-'. */
export const claudeProjectSlug = (dir: string) =>
  path.resolve(dir).replace(/[^A-Za-z0-9]/g, "-");
const claudeProjects = () =>
  process.env.CLAUDE_PROJECTS_DIR ??
  path.join(
    process.env.USERPROFILE || process.env.HOME || "",
    ".claude",
    "projects",
  );

/** The transcripts behind .board/chat-history: those in the workspace's Claude project folder whose path hashes to an index there. */
export function workspaceTranscripts(workspace: string): string[] {
  const hist = path.join(workspace, ".board", "chat-history");
  if (!existsSync(hist)) return [];
  const indexed = new Set(
    readdirSync(hist)
      .filter((f) => f.endsWith(".sqlite"))
      .map((f) => f.slice(0, -7)),
  );
  const dir = path.join(claudeProjects(), claudeProjectSlug(workspace));
  if (!indexed.size || !existsSync(dir)) return [];
  const { createHash } = require("node:crypto");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => path.join(dir, f))
    .filter((f) =>
      indexed.has(createHash("sha256").update(path.resolve(f)).digest("hex")),
    );
}

/** The owner's words in an old workspace turn ("## From the owner" sections) and the board's (everything else). */
export function splitOldMessage(message: string): {
  owner: string;
  board: string;
} {
  const owner: string[] = [],
    board: string[] = [];
  const parts = message.split(/^(?=## )/m);
  for (const part of parts) {
    const m = /^## From the owner[^\n]*\n?([\s\S]*)$/.exec(part);
    if (m) {
      if (m[1]!.trim()) owner.push(m[1]!.trim());
    } else if (part.trim()) board.push(part.trim());
  }
  return { owner: owner.join("\n\n"), board: board.join("\n\n") };
}

type Put = (e: HistoryEvent, source: string, toolMax?: number) => void;
function indexOlderHistory(db: any, workspace: string, put: Put): number {
  const get = db.query("SELECT sig, offset, turns FROM sources WHERE file=?");
  const set = db.query("INSERT OR REPLACE INTO sources VALUES (?,?,?,?)");
  const drop = db.query("DELETE FROM events WHERE chat=?");
  let changed = 0;
  // 1. The one-agent workspace conversation: small, rewritten rarely; read whole when it changes.
  const old = path.join(workspace, ".board", "harness", "turns.jsonl");
  if (existsSync(old)) {
    const sig = mtime(old);
    if (get.get(old)?.sig !== sig) {
      changed++;
      db.transaction(() => {
        drop.run(WORKSPACE_CHAT);
        let n = 0;
        for (const line of readFileSync(old, "utf8").split(/\r?\n/)) {
          let t: any;
          try {
            t = JSON.parse(line);
          } catch {
            continue;
          }
          if (!t?.at) continue;
          n++;
          const base = {
            chat: WORKSPACE_CHAT,
            project: null,
            turn: n,
            turn_id: "workspace-" + n,
            step: null,
            tool: null,
            input: null,
            output: null,
            exit: null,
            ms: null,
          };
          const { owner, board } = splitOldMessage(String(t.message ?? ""));
          if (owner)
            put(
              { ...base, kind: "owner", at: t.at, input: owner },
              "workspace",
            );
          if (board)
            put(
              { ...base, kind: "board", at: t.at, input: board },
              "workspace",
            );
          for (const step of t.steps ?? [])
            for (const tool of step.tools ?? [])
              put(
                {
                  ...base,
                  kind: "tool_end",
                  at: t.at,
                  step: num(step.index),
                  tool: String(tool.name ?? ""),
                  input: text(tool.args ?? tool.input),
                  output: text(tool.output ?? tool.result),
                  exit: tool.error ? 1 : null,
                  ms: num(tool.ms),
                },
                "workspace",
              );
          const end = t.ms
            ? new Date(Date.parse(t.at) + t.ms).toISOString()
            : t.at;
          if (String(t.answer ?? "").trim())
            put(
              { ...base, kind: "reply", at: end, output: String(t.answer) },
              "workspace",
            );
          if (t.error || t.stoppedBy)
            put(
              {
                ...base,
                kind: "stop",
                at: end,
                input: t.stoppedBy ? "stopped by " + t.stoppedBy : null,
                output: String(t.error ?? ""),
              },
              "workspace",
            );
        }
        set.run(old, sig, 0, n);
      })();
    }
  }
  // 2. Claude Code transcripts: append-only and large, so read from the last indexed offset.
  for (const file of workspaceTranscripts(workspace)) {
    const sig = mtime(file),
      size = statSync(file).size,
      prev = get.get(file);
    if (prev?.sig === sig) continue;
    const chat = SESSION_PREFIX + path.basename(file, ".jsonl");
    const resume = prev && prev.offset <= size ? prev : null;
    changed++;
    db.transaction(() => {
      if (!resume) drop.run(chat);
      const { offset, turns } = indexTranscript(
        file,
        resume?.offset ?? 0,
        resume?.turns ?? 0,
        chat,
        put,
      );
      set.run(file, sig, offset, turns);
    })();
  }
  return changed;
}

/** Reads a transcript from `from` to its last complete line, with the board's own transcript reader (session-chat.ts). */
function indexTranscript(
  file: string,
  from: number,
  turnsBefore: number,
  chat: string,
  put: Put,
) {
  const { applyEvent, newState } = require("../session-chat.ts");
  const { openSync, readSync, closeSync } = require("node:fs");
  const st = newState(file);
  let turn = turnsBefore,
    offset = from;
  const flush = (keep: number) => {
    // Recent turns stay until their tool results arrive; older ones are written out.
    while (st.turns.length > keep) {
      const t = st.turns.shift();
      if (t.role === "system" || (!t.text && !t.tools.length)) continue;
      if (t.role === "owner") turn++;
      const at = String(t.at ?? "");
      const base = {
        chat,
        project: null,
        turn: Math.max(turn, 1),
        turn_id: chat,
        step: null,
        tool: null,
        input: null,
        output: null,
        exit: null,
        ms: null,
      };
      if (t.text)
        put(
          {
            ...base,
            at,
            kind:
              t.role === "owner"
                ? "owner"
                : t.role === "session"
                  ? "reply"
                  : "board",
            ...(t.role === "session" ? { output: t.text } : { input: t.text }),
          },
          "session",
        );
      for (const tool of t.tools)
        put(
          {
            ...base,
            kind: "tool_end",
            at: String(tool.startedAt ?? at),
            tool: tool.name,
            input: text(tool.input),
            output: tool.result ?? null,
            exit:
              tool.ok == null
                ? null
                : typeof tool.exitCode === "number"
                  ? tool.exitCode
                  : tool.ok
                    ? 0
                    : 1,
            ms: num(tool.durationMs),
          },
          "session",
          1000,
        );
    }
  };
  const fd = openSync(file, "r");
  try {
    const CH = 1 << 20;
    let carry = Buffer.alloc(0);
    for (;;) {
      const buf = Buffer.alloc(CH);
      const got = readSync(fd, buf, 0, CH, offset + carry.length);
      if (got <= 0) break;
      const data = carry.length
        ? Buffer.concat([carry, buf.subarray(0, got)])
        : buf.subarray(0, got);
      const nl = data.lastIndexOf(0x0a);
      if (nl < 0) {
        carry = data;
        continue;
      }
      for (const line of data.subarray(0, nl).toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          applyEvent(st, JSON.parse(line));
        } catch {}
      }
      offset += nl + 1;
      carry = Buffer.from(data.subarray(nl + 1));
      flush(40);
    }
  } finally {
    closeSync(fd);
  }
  flush(0);
  return { offset, turns: turn };
}

// ---------- the tool ----------

export type HistorySearchArgs = {
  pattern?: unknown;
  sql?: unknown;
  all_chats?: unknown;
  kinds?: unknown;
  case_sensitive?: unknown;
  max_results?: unknown;
  context?: unknown;
  turn_id?: unknown;
  offset?: unknown;
  workspace?: unknown;
  review?: unknown;
  /** message_search: also show what the context holds. */ include_context?: unknown;
  /** What the caller's context holds. */ seen?: InContext;
};
export type HistoryScope = {
  workspace: string;
  chatId?: string;
  projectId?: string;
};

const truthy = (v: unknown) => v === true || v === "true";
const cap = (s: string) =>
  s.length > MAX_RESULT_CHARS
    ? s.slice(0, MAX_RESULT_CHARS) +
      `\n…(output capped at ${MAX_RESULT_CHARS.toLocaleString("en")} characters; narrow the search)`
    : s;
const when = (at: string) =>
  at ? at.slice(0, 16).replace("T", " ") + " UTC" : "?";
const WHO: Record<string, string> = {
  owner: "owner",
  board: "board event",
  reply: "agent reply",
  tool_start: "tool call",
  tool_end: "tool result",
  check: "check",
  merge: "merge",
  stop: "stopped",
};

/** The chats in scope: this project's agent chats (or this chat alone when it has no project), or all of them. */
function scopeChats(scope: HistoryScope, all: boolean): ChatInfo[] {
  const chats = listChats(scope.workspace);
  if (all) return chats;
  if (scope.projectId)
    return chats.filter((c) => c.project === scope.projectId);
  return chats.filter((c) => c.id === scope.chatId);
}

/** A copy that stands alone: a piece cut from a long text otherwise keeps the whole text in memory. */
const apart = (s: string) => Buffer.from(s, "utf16le").toString("utf16le");
const newest = <T extends { at: string }>(list: T[], max: number) =>
  list.sort((x, y) => x.at.localeCompare(y.at)).slice(-max);

/** Text mode: a regex over the raw logs, with the turn, time and speaker of every match and a little context. */
export function historyText(scope: HistoryScope, a: HistorySearchArgs): string {
  const source = String(a.pattern ?? "");
  if (!source.trim())
    throw new Error("Give a pattern (a regular expression) or an sql query.");
  // Smart case, like ripgrep: case-insensitive unless the pattern has a capital letter or case_sensitive is set.
  const sensitive =
    a.case_sensitive == null
      ? /[A-Z]/.test(source.replace(/\\[A-Za-z]/g, ""))
      : truthy(a.case_sensitive);
  let re: RegExp;
  try {
    re = new RegExp(source, sensitive ? "g" : "gi");
  } catch (e) {
    throw new Error("Bad pattern: " + (e as Error).message);
  }
  const kinds = new Set(
    (Array.isArray(a.kinds)
      ? a.kinds
      : typeof a.kinds === "string" && a.kinds
        ? a.kinds.split(/[,\s]+/)
        : []
    ).map(String),
  );
  const max = Math.min(Math.max(Number(a.max_results ?? 20) || 20, 1), 100);
  const around = Math.min(Math.max(Number(a.context ?? 160) || 160, 20), 1000);
  const chats = scopeChats(scope, truthy(a.all_chats));
  let hits: { at: string; text: string }[] = [];
  let total = 0;
  const seen = truthy(a.include_context) ? null : inContextTest(a.seen);
  let hidden = 0;
  // Each event is looked at once and dropped; only the newest matches, as short pieces of their own, are kept.
  const look = (title: string, e: HistoryEvent) => {
    const n = e.turn;
    if (kinds.size && !kinds.has(e.kind)) return;
    const known = seen ? seen(e) : false;
    if (e.kind === "tool_start" && (!kinds.size || !kinds.has("tool_start")))
      return; // its input is repeated on tool_end
    const fields = [
      ["input", e.input],
      ["output", e.output],
    ] as const;
    for (const [field, value] of fields) {
      if (!value) continue;
      re.lastIndex = 0;
      const m = re.exec(value);
      if (!m) continue;
      if (known) {
        hidden++;
        continue;
      }
      let count = 1;
      while (re.exec(value)) {
        count++;
        if (re.lastIndex === m.index) re.lastIndex++;
        if (count > 999) break;
      }
      total++;
      const from = Math.max(0, m.index - around),
        to = Math.min(value.length, m.index + m[0].length + around);
      const snippet =
        (from ? "…" : "") +
        value.slice(from, to) +
        (to < value.length ? "…" : "");
      const head = `[${title} · turn ${n} · ${when(e.at)} · ${WHO[e.kind]}${e.tool ? " " + e.tool : ""}${e.kind === "tool_end" || e.kind === "merge" ? " " + field : ""}${count > 1 ? ` · ${count} matches` : ""}]\nTurn ID: ${e.turn_id}`;
      hits.push({ at: e.at, text: apart(head + "\n" + snippet.trim()) });
      if (hits.length >= max * 2) hits = newest(hits, max);
    }
  };
  const tools =
    !kinds.size ||
    ["tool_start", "tool_end", "merge"].some((kind) => kinds.has(kind));
  for (const chat of chats)
    for (const { n, file } of chatTurns(chat.dir)) {
      const turn = readJson(file);
      if (!turn?.id) continue;
      for (const e of turnEvents(chat, n, turn, tools)) look(chat.title, e);
    }
  eachOlder(scope.workspace, (e) => look(olderTitle(e.chat), e));
  const scopeLine =
    (truthy(a.all_chats)
      ? `all ${chats.length} chats of the workspace`
      : scope.projectId
        ? `this project's ${chats.length} chat(s)`
        : "this chat") + " and the workspace's older history";
  const left = hidden
    ? ` ${hidden} match(es) already in your context were left out (include_context true shows them).`
    : "";
  if (!hits.length)
    return `No match for /${source}/${sensitive ? "" : "i"} in ${scopeLine}.${left}`;
  const shown = newest(hits, max).map((h) => h.text);
  return cap(
    `${total} match(es) for /${source}/${sensitive ? "" : "i"} in ${scopeLine}${total > shown.length ? `; the newest ${shown.length} shown` : ""}, oldest first:\n\n` +
      shown.join("\n\n") +
      (left ? "\n\n" + left.trim() : ""),
  );
}

const READ_ONLY = /^\s*(select|with)\b/i;
/** SQL mode: one read-only SELECT over the events index, scoped through a temporary view named events. */
/** Rows of the index in time order, one in memory at a time; one read transaction keeps them consistent. */
function* rowsInOrder(
  db: any,
  where: string,
  values: string[] = [],
  columns = "*",
): Generator<any> {
  db.exec("BEGIN");
  try {
    const ids = db
      .query(`SELECT rowid FROM events WHERE ${where} ORDER BY at, rowid`)
      .values(...values) as [number][];
    const row = db.query(`SELECT ${columns} FROM events WHERE rowid=?`);
    for (const [id] of ids) yield row.get(id);
  } finally {
    db.exec("COMMIT");
  }
}
/** Goes through the indexed events from before per-project chats (they belong to every chat of the workspace). */
function eachOlder(
  workspace: string,
  use: (e: HistoryEvent) => void,
  where = "",
  values: string[] = [],
) {
  updateHistoryIndex(workspace);
  const file = historyIndexPath(workspace);
  if (!existsSync(file)) return;
  const db = open(file, true);
  try {
    for (const e of rowsInOrder(
      db,
      "source IN ('workspace','session')" + where,
      values,
    ))
      use(e);
  } finally {
    db.close();
  }
}
/** The owner's messages from before per-project chats, for the personal agent's search. */
export function olderOwnerWords(workspace: string) {
  const words: { at: string; where: string; text: string }[] = [];
  eachOlder(
    workspace,
    (e) => {
      if (e.input && !messageSender({ text: e.input }))
        words.push({
          at: e.at,
          where: path.basename(workspace) + ", before chats",
          text: e.input,
        });
    },
    " AND kind='owner'",
  );
  return words;
}
const olderTitle = (chat: string) =>
  chat === WORKSPACE_CHAT
    ? "workspace conversation before chats"
    : chat.startsWith(SESSION_PREFIX)
      ? "Claude session " +
        chat.slice(SESSION_PREFIX.length, SESSION_PREFIX.length + 8)
      : chat;

export function historySql(scope: HistoryScope, a: HistorySearchArgs): string {
  const sql = String(a.sql ?? "")
    .trim()
    .replace(/;\s*$/, "");
  if (!READ_ONLY.test(sql))
    throw new Error("Only one SELECT (or WITH … SELECT) query is allowed.");
  if (sql.includes(";")) throw new Error("Only one statement is allowed.");
  updateHistoryIndex(scope.workspace);
  const file = historyIndexPath(scope.workspace);
  if (!existsSync(file)) return "No chat history yet.";
  const all = truthy(a.all_chats);
  const chats = scopeChats(scope, all).map((c) => c.id);
  const db = open(file, true);
  try {
    // Owner 22 Dec: no row is dropped; in_context marks what the caller's context already holds.
    const test = inContextTest(a.seen),
      held: number[] = [];
    if (test)
      for (const r of db
        .query(
          "SELECT rowid AS rid, chat, turn_id, kind, CASE WHEN kind IN ('owner','board') THEN input END AS input, CASE WHEN kind='reply' THEN output END AS output FROM main.events WHERE turn_id=? OR (chat=? AND kind IN ('owner','board','reply'))",
        )
        .iterate(a.seen?.turnId ?? "", a.seen?.chatId ?? "") as Iterable<
        HistoryEvent & { rid: number }
      >)
        if (test(r)) held.push(r.rid);
    const flag =
      "CASE WHEN rowid IN (" +
      held.join(",") +
      ") THEN 1 ELSE 0 END AS in_context";
    // The view in the temp schema shadows main.events for unqualified names; scope is a default, not a boundary.
    db.exec(
      `CREATE TEMP VIEW events AS SELECT *, ${flag} FROM main.events${all ? "" : ` WHERE source<>'chat' OR chat IN (${chats.map((c) => "'" + c.replace(/'/g, "''") + "'").join(",") || "''"})`}`,
    );
    db.exec("PRAGMA query_only=ON;");
    let stmt: any;
    try {
      stmt = db.query(sql);
    } catch (e) {
      throw new Error("SQL error: " + (e as Error).message);
    }
    const rows: any[] = [];
    try {
      for (const r of stmt.iterate()) {
        rows.push(r);
        if (rows.length > MAX_ROWS) break;
      }
    } catch (e) {
      throw new Error("SQL error: " + (e as Error).message);
    }
    if (!rows.length) return "No rows.";
    const more = rows.length > MAX_ROWS;
    const shown = rows.slice(0, MAX_ROWS).map((r) => JSON.stringify(r));
    return cap(
      `${more ? `More than ${MAX_ROWS}` : shown.length} row(s)${more ? `; the first ${MAX_ROWS} shown, add LIMIT or a WHERE` : ""}:\n` +
        shown.join("\n"),
    );
  } finally {
    db.close();
  }
}

export function historySearch(
  scope: HistoryScope,
  a: HistorySearchArgs,
): string {
  if (truthy(a.review)) return historyReview(scope, a);
  if (typeof a.turn_id === "string" && a.turn_id.trim()) {
    const id = a.turn_id.trim();
    let events: HistoryEvent[] = [];
    // Owner 21 Dec: a turn ID or pasted link opens from any chat of its workspace, this project first.
    for (const chat of [
      ...scopeChats(scope, truthy(a.all_chats)),
      ...listChats(scope.workspace),
    ]) {
      const match = chatTurns(chat.dir).find((turn) => turn.id === id);
      const turn = match && readJson(match.file);
      if (match && turn?.id) {
        events = turnEvents(chat, match.n, turn);
        break;
      }
    }
    if (!events.length)
      eachOlder(scope.workspace, (e) => events.push(e), " AND turn_id=?", [id]);
    if (!events.length) return "No recorded turn with that ID in scope.";
    const log = events
      .filter(
        (event) =>
          event.kind !== "tool_start" ||
          !events.some(
            (result) =>
              result.kind === "tool_end" &&
              result.step === event.step &&
              result.tool === event.tool &&
              result.input === event.input,
          ),
      )
      .map((event) =>
        [
          WHO[event.kind] + (event.tool ? " · " + event.tool : ""),
          event.input == null ? "" : "Input:\n" + event.input,
          event.output == null ? "" : "Output:\n" + event.output,
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n");
    const offset = Math.min(
      log.length,
      Math.max(0, Math.floor(Number(a.offset) || 0)),
    );
    const end = Math.min(log.length, offset + MAX_RESULT_CHARS - 256);
    return (
      "Turn " +
      id +
      " · characters " +
      offset +
      "–" +
      end +
      " of " +
      log.length +
      "\n\n" +
      log.slice(offset, end) +
      (end < log.length
        ? "\n\nContinue with turn_id " + id + " and offset " + end + "."
        : "")
    );
  }
  return a.sql != null && String(a.sql).trim()
    ? historySql(scope, a)
    : historyText(scope, a);
}

/** Owner 22 Dec: reviewing the seeds turns through per-step SQL hit the 20,000-character cap and lost their ends. One
 * compact review per turn, project or workspace: totals, repeated failures, slowest and repeated identical calls first,
 * then each turn with its failed calls and their first error line; it pages with offset. */
const dur = (ms: number) =>
  ms >= 60_000
    ? Math.floor(ms / 60_000) + " m " + Math.round((ms % 60_000) / 1000) + " s"
    : (ms / 1000).toFixed(1) + " s";
const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};
const parsed = (s: string | null): unknown => {
  try {
    return JSON.parse(s ?? "");
  } catch {
    return s ?? "";
  }
};
const sameCall = (s: string | null) => {
  const j = parsed(s);
  if (j && typeof j === "object") {
    const { description: _, ...rest } = j as Record<string, unknown>;
    return JSON.stringify(rest);
  }
  return String(j);
};
type Reviewed = Omit<HistoryEvent, "input" | "output" | "project" | "step"> & {
  asked: string;
  title: string;
  same: string;
  error: string;
};
export function historyReview(
  scope: HistoryScope,
  a: HistorySearchArgs,
): string {
  updateHistoryIndex(scope.workspace);
  const file = historyIndexPath(scope.workspace);
  if (!existsSync(file)) return "No chat history yet.";
  const turnId = typeof a.turn_id === "string" ? a.turn_id.trim() : "";
  const titles = new Map(
    listChats(scope.workspace).map((c) => [c.id, c.title]),
  );
  const inScope =
    turnId || truthy(a.all_chats)
      ? null
      : new Set(scopeChats(scope, false).map((c) => c.id));
  const db = open(file, true);
  // What the review shows of each event; the texts themselves are read one at a time and dropped.
  const rows: Reviewed[] = [];
  try {
    const chats = inScope ? [...inScope] : [];
    for (const r of rowsInOrder(
      db,
      "source='chat'" +
        (turnId
          ? " AND turn_id=?"
          : inScope
            ? ` AND chat IN (${chats.map(() => "?").join(",")})`
            : ""),
      turnId ? [turnId] : chats,
      "chat, turn, turn_id, at, kind, tool, exit, ms, CASE WHEN kind IN ('owner','board','tool_end') THEN input END AS input, CASE WHEN kind='tool_end' AND exit=1 THEN output END AS output",
    ) as Generator<HistoryEvent>) {
      const { input, output, ...facts } = r,
        call = r.kind === "tool_end";
      rows.push({
        ...facts,
        asked: call ? "" : apart(oneLine(input ?? "", 140)),
        title: call ? apart(callTitle(parsed(input))) : "",
        same: call ? Bun.hash(sameCall(input)).toString(36) : "",
        error: call && r.exit === 1 ? apart(firstErrorLine(output ?? "")) : "",
      });
    }
  } finally {
    db.close();
  }
  if (!rows.length)
    return turnId
      ? "No recorded turn with that ID."
      : "No recorded turns in scope.";
  const turns = new Map<string, Reviewed[]>();
  for (const r of rows) {
    const k = r.chat + "/" + r.turn_id;
    if (!turns.has(k)) turns.set(k, []);
    turns.get(k)!.push(r);
  }
  const ends = rows.filter((r) => r.kind === "tool_end"),
    failed = ends.filter((r) => r.exit === 1);
  const span = (list: Reviewed[]) => {
    const t = list.map((r) => Date.parse(r.at)).filter(Number.isFinite);
    return t.length ? Math.max(...t) - Math.min(...t) : 0;
  };
  const toolMs = (list: Reviewed[]) =>
    list.reduce((sum, r) => sum + (r.kind === "tool_end" ? (r.ms ?? 0) : 0), 0);
  let wall = 0;
  const perTurn = [...turns.values()].map((list) => {
    const first = list[0]!,
      calls = list.filter((r) => r.kind === "tool_end"),
      bad = calls.filter((r) => r.exit === 1),
      ms = span(list);
    wall += ms;
    const asked =
      list.find((r) => r.kind === "owner" || r.kind === "board")?.asked ?? "";
    return [
      `${titles.get(first.chat) ?? first.chat} · turn ${first.turn} (${first.turn_id}) · ${when(first.at)} · ${dur(ms)}, tools ${dur(toolMs(list))} in ${calls.length} calls, ${bad.length} failed${list.some((r) => r.kind === "stop") ? " · stopped" : ""}`,
      "  asked: " + asked,
      ...bad.map(
        (r) => `  ✗ ${r.tool} "${r.title}" (${dur(r.ms ?? 0)}): ${r.error}`,
      ),
    ].join("\n");
  });
  const byTool = new Map<string, number>();
  for (const r of failed)
    byTool.set(r.tool ?? "?", (byTool.get(r.tool ?? "?") ?? 0) + 1);
  const groups = new Map<
    string,
    { n: number; turns: Set<number>; line: string }
  >();
  for (const r of failed) {
    const error = r.error,
      k = r.tool + " " + error.replace(/\d+(?:\.\d+)?/g, "#").toLowerCase();
    const g = groups.get(k) ?? {
      n: 0,
      turns: new Set<number>(),
      line: r.tool + ": " + error,
    };
    g.n++;
    g.turns.add(r.turn);
    groups.set(k, g);
  }
  const repeated = [...groups.values()]
    .filter((g) => g.n > 1)
    .sort((x, y) => y.n - x.n)
    .map((g) => `- ${g.n}× (turns ${[...g.turns].join(", ")}) ${g.line}`);
  const slowest = [...ends]
    .sort((x, y) => (y.ms ?? 0) - (x.ms ?? 0))
    .slice(0, 5)
    .map(
      (r) =>
        `- ${dur(r.ms ?? 0)} · turn ${r.turn} · ${r.tool} "${r.title}"${r.exit === 1 ? " (failed)" : ""}`,
    );
  const same = new Map<string, { n: number; r: Reviewed }>();
  for (const r of ends) {
    const k = r.tool + " " + r.same;
    const g = same.get(k) ?? { n: 0, r };
    g.n++;
    same.set(k, g);
  }
  const identical = [...same.values()]
    .filter((g) => g.n > 1)
    .sort((x, y) => y.n - x.n)
    .slice(0, 8)
    .map((g) => `- ${g.n}× ${g.r.tool} "${g.r.title}"`);
  const n = turns.size,
    where = turnId
      ? "turn " + turnId
      : inScope
        ? "this project's chats"
        : "the workspace";
  const text = [
    `Review of ${where}: ${n} turn${n === 1 ? "" : "s"}, ${dur(wall)} of turns, tools ${dur(toolMs(rows))}, ${ends.length} calls, ${failed.length} failed` +
      (byTool.size
        ? " (" + [...byTool].map(([t, c]) => t + " " + c).join(", ") + ")"
        : ""),
    repeated.length
      ? "Repeated failures:\n" + repeated.join("\n")
      : "Repeated failures: none",
    "Slowest calls:\n" + slowest.join("\n"),
    identical.length
      ? "Repeated identical calls:\n" + identical.join("\n")
      : "Repeated identical calls: none",
    "Turns:\n" + perTurn.join("\n"),
  ].join("\n\n");
  const offset = Math.min(
    text.length,
    Math.max(0, Math.floor(Number(a.offset) || 0)),
  );
  let end = Math.min(text.length, offset + MAX_RESULT_CHARS - 256);
  if (end < text.length) {
    const cut = text.lastIndexOf("\n", end);
    if (cut > offset) end = cut;
  }
  return (
    text.slice(offset, end) +
    (end < text.length
      ? `\n\n…characters ${offset}–${end} of ${text.length}; continue with review and offset ${end}.`
      : "")
  );
}

/** A pasted board link names its workspace and turn: /board/p/<workspace>?project=…#turn-<id>. */
export function turnLink(
  value: unknown,
): { workspace: string; turn: string } | null {
  const m = /\/board\/[pw]\/([a-z0-9-]+)[^#\s]*#turn-([A-Za-z0-9-]+)/.exec(
    typeof value === "string" ? value : "",
  );
  return m ? { workspace: m[1]!, turn: m[2]! } : null;
}

/** Owner 20 Dec: history_search reaches another local workspace by its name or by a pasted turn link, in owner-directed turns. */
export function historyAcross(
  root: string,
  ray: string,
  scope: Omit<HistoryScope, "workspace">,
  a: HistorySearchArgs,
  owner: boolean,
): string {
  const bare =
    typeof a.pattern === "string" && /^\S+$/.test(a.pattern.trim())
      ? a.pattern.trim()
      : "";
  const link =
    turnLink(a.turn_id) ??
    (a.turn_id == null && a.sql == null ? turnLink(bare) : null);
  const named =
    typeof a.workspace === "string" && a.workspace.trim()
      ? a.workspace.trim()
      : (link?.workspace ?? ray);
  const other = named !== ray;
  if (other && !owner)
    throw new Error(
      "Another workspace's history opens only in a turn the owner started.",
    );
  if (
    other &&
    (!/^[a-z0-9-]+$/.test(named) ||
      !existsSync(path.join(root, named, ".board")))
  )
    throw new Error("No workspace named " + named + " on this board.");
  const args = link
    ? { ...a, turn_id: link.turn, all_chats: true }
    : other
      ? { ...a, all_chats: true }
      : a;
  if (link) {
    const out = historySearch(
      other
        ? { workspace: path.join(root, named) }
        : { ...scope, workspace: path.join(root, ray) },
      args,
    );
    if (!out.startsWith("No recorded turn")) return out;
    // Owner 22 Dec: the turn's project moved to another workspace; its old link still opens it there.
    const moves = readJson(path.join(root, ".moved-projects.json")) as
      Record<string, { from: string; to: string }> | undefined;
    for (const to of new Set(
      Object.values(moves ?? {})
        .filter((m) => m.from === named)
        .map((m) => m.to),
    )) {
      if (!owner && to !== ray) continue;
      const there = historySearch({ workspace: path.join(root, to) }, args);
      if (!there.startsWith("No recorded turn")) return there;
    }
    return out;
  }
  return historySearch(
    other
      ? { workspace: path.join(root, named) }
      : { ...scope, workspace: path.join(root, ray) },
    args,
  );
}

/** Owner 22 Dec: history_sql's columns and ready examples live only in its own description. */
export const HISTORY_SQL_DESCRIPTION =
  "One read-only SELECT over events(chat, project, turn, turn_id, step, at, kind, tool, input, output, exit, ms, source, in_context), up to 200 rows. " +
  "kind: owner, board, reply, tool_start, tool_end, check, merge, stop. Owner and board text is in input; a reply and a tool's result in output (cut to 4,000 characters). " +
  "source: chat, workspace (the conversation from before per-project chats) or session (Claude Code sessions). in_context is 1 for what your context already holds. Examples: " +
  "how it was done: SELECT chat, turn, at, substr(input,1,400) i, substr(output,1,200) o FROM events WHERE kind='tool_end' AND exit=0 AND input LIKE '%cloudflared%' ORDER BY at DESC LIMIT 10 (with all_chats); " +
  "what was answered: SELECT turn, at, substr(output,1,600) FROM events WHERE kind='reply' AND in_context=0 AND output LIKE '%published%' ORDER BY at DESC LIMIT 5; " +
  "what failed: SELECT turn, tool, substr(input,1,200), substr(output,1,200) FROM events WHERE kind='tool_end' AND exit=1 ORDER BY at DESC LIMIT 20.";

/** One line in the Earlier section of every context file, so the agent knows its summaries are not the whole record. */
export const HISTORY_NOTE =
  "Earlier turns are summarized here. Their recorded messages, replies and tool results open with message_search, turn_read and history_sql.";
/** The note older context files carry; it is replaced by HISTORY_NOTE. */
export const OLD_HISTORY_NOTE =
  "Earlier turns are summarized here. The recorded messages, replies and tool results are available by turn ID through history_search.";

/** What a turn's context holds: the whole current turn, and the messages and replies quoted in full under Previous turns. */
export type InContext = { turnId?: string; chatId?: string; context?: string };
const flat = (s: string) =>
  s.replace(/^> ?/gm, "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
/** Owner 22 Dec: searching shows what the context lacks. Worked out from the context actually sent: a message or reply
 * counts as held only when its whole text is quoted there, so a shortened one stays searchable; tool outputs of earlier
 * turns (the context records only their sizes) and turns summarized under Earlier stay searchable too. */
export function inContextTest(
  seen?: InContext,
): ((e: HistoryEvent) => boolean) | null {
  if (!seen || (!seen.turnId && !seen.context)) return null;
  const at = seen.context ? seen.context.indexOf("# Previous turns") : -1;
  const quoted = at >= 0 ? flat(seen.context!.slice(at)) : "";
  const memo = new Map<string, boolean>();
  return (e) => {
    if (seen.turnId && e.turn_id === seen.turnId) return true;
    if (
      !quoted ||
      e.chat !== seen.chatId ||
      !(e.kind === "owner" || e.kind === "board" || e.kind === "reply")
    )
      return false;
    const text = e.kind === "reply" ? e.output : e.input;
    if (!text) return false;
    const key = e.turn_id + " " + e.kind;
    let hit = memo.get(key);
    if (hit === undefined) {
      const t = flat(text);
      hit = t.length > 0 && quoted.includes(t);
      memo.set(key, hit);
    }
    return hit;
  };
}

/** Owner 22 Dec: one history tool per job, replacing history_search's four modes behind one description. */
export const HISTORY_TOOLS = [
  "message_search",
  "turn_read",
  "history_sql",
  "turn_review",
] as const;
export function historyTool(
  root: string,
  ray: string,
  scope: Omit<HistoryScope, "workspace">,
  name: string,
  args: Record<string, unknown>,
  owner: boolean,
  seen?: InContext,
): string {
  const base = {
    all_chats: args.all_chats,
    workspace: args.workspace,
    offset: args.offset,
  };
  if (name === "message_search") {
    if (typeof args.pattern !== "string" || !args.pattern.trim())
      throw new Error("Give a pattern to search for.");
    return historyAcross(
      root,
      ray,
      scope,
      {
        ...base,
        pattern: args.pattern,
        kinds: args.kinds,
        max_results: args.max_results,
        context: args.context,
        include_context: args.include_context,
        seen,
      },
      owner,
    );
  }
  if (name === "turn_read") {
    const turn = String(args.turn ?? "").trim();
    if (!turn) throw new Error("Give a turn ID or a pasted board link.");
    return historyAcross(root, ray, scope, { ...base, turn_id: turn }, owner);
  }
  if (name === "history_sql") {
    if (typeof args.sql !== "string" || !args.sql.trim())
      throw new Error("Give one SELECT.");
    return historyAcross(
      root,
      ray,
      scope,
      { ...base, sql: args.sql, seen },
      owner,
    );
  }
  if (name === "turn_review")
    return historyAcross(
      root,
      ray,
      scope,
      { ...base, review: true, ...(args.turn ? { turn_id: args.turn } : {}) },
      owner,
    );
  throw new Error("Unknown history tool " + name + ".");
}
