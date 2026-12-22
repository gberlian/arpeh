import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { historyAcross, historySearch, historyIndexPath, updateHistoryIndex } from "./history-search.ts";

const workspace = mkdtempSync(path.join(tmpdir(), "history-search-"));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));
const chats = path.join(workspace, ".board", "harness", "chats");

function chat(id: string, title: string, projectId?: string) {
  mkdirSync(path.join(chats, id, "turns"), { recursive: true });
  writeFileSync(path.join(chats, id, "chat.json"), JSON.stringify({ id, title, projectId }));
}
function turn(chatId: string, id: string, at: string, text: string, answer: string, events: object[] = [], extra: object = {}) {
  const dir = path.join(chats, chatId, "turns");
  writeFileSync(path.join(dir, id + ".json"), JSON.stringify({ id, at, text, answer, endedAt: at.replace(":00.", ":30."), ...extra }));
  if (events.length) writeFileSync(path.join(dir, id + ".jsonl"), events.map(e => JSON.stringify(e)).join("\n") + "\n");
}

chat("c1", "jsx-ai", "2");
turn("c1", "t1", "2026-12-07T01:00:00.000Z", "Checks live on the board, never in GOALS.md cards", "Understood.", [
  { kind: "start", id: "a", step: 0, at: "2026-12-07T01:00:05.000Z", name: "run", input: { command: "bun test" } },
  { kind: "end", id: "a", at: "2026-12-07T01:00:07.000Z", durationMs: 2000, output: "Ran 217 tests across 38 files.", failed: false },
  { kind: "start", id: "m", at: "2026-12-07T01:00:20.000Z", name: "merge", input: { project: "2" } },
  { kind: "end", id: "m", at: "2026-12-07T01:00:21.000Z", durationMs: 900, output: "Merged into master", failed: false },
]);
turn("c1", "t2", "2026-12-07T02:00:00.000Z", "now fix the readme", "", [
  { kind: "start", id: "b", step: 1, at: "2026-12-07T02:00:05.000Z", name: "run", input: { command: "cat README.md" } },
  { kind: "end", id: "b", at: "2026-12-07T02:00:06.000Z", durationMs: 1000, output: "# jsx-ai", failed: true },
], { error: "Stopped: the owner pressed Stop" });
writeFileSync(path.join(chats, "c1", "turn-checks.json"), JSON.stringify({ checked: "t2", at: "2026-12-07T02:01:00.000Z", results: [{ name: "Card: nice readme", pass: false, line: "README has 1 problem(s)" }] }));
chat("c2", "other project", "3");
turn("c2", "u1", "2026-12-07T03:00:00.000Z", "where do checks live for project three?", "In its repository.");
const scope = { workspace, chatId: "c1", projectId: "2" };

test("text mode finds the owner's exact words with turn, time and speaker", () => {
  const out = historySearch(scope, { pattern: "checks live" });
  expect(out).toContain("1 match(es)");
  expect(out).toContain("[jsx-ai · turn 1 · 2026-12-07 01:00 UTC · owner]");
  expect(out).toContain("Checks live on the board, never in GOALS.md cards");
  expect(out).not.toContain("project three"); // other project's chat is out of scope by default
  const all = historySearch(scope, { pattern: "checks live", all_chats: true });
  expect(all).toContain("2 match(es)");
  expect(all).toContain("other project · turn 1");
});

test("text mode searches tool inputs and outputs, filters by kind, and reports no match", () => {
  expect(historySearch(scope, { pattern: "217 tests" })).toContain("tool result run output");
  expect(historySearch(scope, { pattern: "cat README" })).toContain("turn 2");
  expect(historySearch(scope, { pattern: "readme", kinds: "owner" })).toContain("now fix the readme");
  expect(historySearch(scope, { pattern: "readme", kinds: "owner" })).not.toContain("check");
  expect(historySearch(scope, { pattern: "zebra" })).toStartWith("No match");
  expect(() => historySearch(scope, { pattern: "(" })).toThrow(/Bad pattern/);
});

test("a text match links to the recorded turn with its full input and output", () => {
  expect(historySearch(scope, { pattern:"217 tests" })).toContain("Turn ID: t1");
  const turn = historySearch(scope, { turn_id:"t1" });
  expect(turn).toContain("Checks live on the board, never in GOALS.md cards");
  expect(turn).toContain('{"command":"bun test"}');
  expect(turn).toContain("Ran 217 tests across 38 files.");
  expect(turn).toContain("Understood.");
  expect(historySearch(scope, { turn_id:"u1" })).toContain("In its repository.");
  expect(historySearch(scope, { turn_id:"u1", all_chats:true })).toContain("In its repository.");
});

test("sql mode queries the derived index, scoped to the project by default", () => {
  const owner = historySearch(scope, { sql: "SELECT turn, kind, input FROM events WHERE kind='owner' ORDER BY at" });
  expect(owner).toContain("2 row(s)");
  expect(owner).toContain('"input":"Checks live on the board, never in GOALS.md cards"');
  const kinds = historySearch(scope, { sql: "SELECT kind, count(*) n FROM events GROUP BY kind ORDER BY kind" });
  for (const k of ["check", "merge", "owner", "reply", "stop", "tool_end", "tool_start"]) expect(kinds).toContain(`"kind":"${k}"`);
  const merge = historySearch(scope, { sql: "SELECT exit, ms, output FROM events WHERE kind='merge'" });
  expect(merge).toContain('{"exit":0,"ms":900,"output":"Merged into master"}');
  expect(historySearch(scope, { sql: "SELECT count(*) n FROM events WHERE chat='c2'" })).toContain('"n":0');
  expect(historySearch(scope, { sql: "SELECT count(*) n FROM events WHERE chat='c2'", all_chats: true })).toContain('"n":2');
});

test("the index is rebuilt incrementally: only a changed turn is read again", () => {
  updateHistoryIndex(workspace);
  expect(updateHistoryIndex(workspace).reindexed).toBe(0);
  appendFileSync(path.join(chats, "c1", "turns", "t2.jsonl"), JSON.stringify({ kind: "start", id: "z", step: 2, at: "2026-12-07T02:00:09.000Z", name: "run", input: { command: "echo zebra" } }) + "\n");
  expect(updateHistoryIndex(workspace).reindexed).toBe(1);
  expect(historySearch(scope, { sql: "SELECT count(*) n FROM events WHERE input LIKE '%zebra%'" })).toContain('"n":1');
});

test("sql mode is read-only", () => {
  for (const sql of ["DELETE FROM events", "DROP TABLE events", "INSERT INTO events(chat) VALUES ('x')", "UPDATE events SET kind='x'", "PRAGMA writable_schema=1", "ATTACH 'x.db' AS x"])
    expect(() => historySearch(scope, { sql })).toThrow(/Only one SELECT/);
  expect(() => historySearch(scope, { sql: "SELECT 1; DELETE FROM events" })).toThrow(/one statement/);
  // A WITH that tries to write is refused by SQLite itself (the connection is read-only and query_only).
  expect(() => historySearch(scope, { sql: "WITH x AS (SELECT 1) DELETE FROM main.events" })).toThrow(/SQL error/);
  expect(historySearch(scope, { sql: "SELECT count(*) n FROM main.events" })).not.toContain('"n":0');
  expect(historyIndexPath(workspace)).toEndWith("history.sqlite");
});

test("output is capped", () => {
  const big = historySearch(scope, { sql: "WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM r WHERE i<1000) SELECT i, printf('%0500d', i) pad FROM r" });
  expect(big.length).toBeLessThanOrEqual(20_200);
  expect(big).toContain("More than 200");
});

test("older history: the workspace's one-agent conversation and its Claude sessions, with original time and author", () => {
  const ws = mkdtempSync(path.join(tmpdir(), "history-older-"));
  const projects = mkdtempSync(path.join(tmpdir(), "claude-projects-"));
  const prev = process.env.CLAUDE_PROJECTS_DIR;
  process.env.CLAUDE_PROJECTS_DIR = projects;
  try {
    mkdirSync(path.join(ws, ".board", "harness", "chats"), { recursive: true });
    writeFileSync(path.join(ws, ".board", "harness", "turns.jsonl"), [
      { at: "2026-12-02T03:34:00.000Z", ms: 5000, message: "## Since the last turn\n- a handoff landed\n\n## From the owner\nchecks belong on the board, not in GOALS.md", answer: "Moved them.", steps: [{ index: 0, tools: [{ name: "run", args: "{\"command\":\"ls\"}", ms: 40 }] }] },
    ].map(r => JSON.stringify(r)).join("\n") + "\n");
    const { claudeProjectSlug } = require("./history-search.ts");
    const dir = path.join(projects, claudeProjectSlug(ws));
    mkdirSync(dir, { recursive: true });
    const transcript = path.join(dir, "abcdef12-0000.jsonl");
    writeFileSync(transcript, [
      { type: "user", timestamp: "2026-12-01T10:00:00.000Z", message: { role: "user", content: "why wont it have the entire script in check instead" } },
      { type: "assistant", timestamp: "2026-12-01T10:00:05.000Z", message: { content: [{ type: "text", text: "It will now." }, { type: "tool_use", id: "x1", name: "Bash", input: { command: "bun test" } }] } },
      { type: "user", timestamp: "2026-12-01T10:00:09.000Z", message: { content: [{ type: "tool_result", tool_use_id: "x1", content: "12 pass" }] } },
    ].map(r => JSON.stringify(r)).join("\n") + "\n");
    const hist = path.join(ws, ".board", "chat-history");
    mkdirSync(hist, { recursive: true });
    writeFileSync(path.join(hist, require("node:crypto").createHash("sha256").update(path.resolve(transcript)).digest("hex") + ".sqlite"), "");
    const s = { workspace: ws, chatId: "none", projectId: "9" };
    const owner = historySearch(s, { pattern: "checks belong" });
    expect(owner).toContain("[workspace conversation before chats · turn 1 · 2026-12-02 03:34 UTC · owner]");
    expect(owner).not.toContain("handoff landed"); // the board's part of the turn is kind board
    expect(historySearch(s, { pattern: "entire script" })).toContain("[Claude session abcdef12 · turn 1 · 2026-12-01 10:00 UTC · owner]");
    const rows = historySearch(s, { sql: "SELECT source, kind, tool, output FROM events ORDER BY at" });
    for (const r of ['"source":"session","kind":"owner"', '"source":"session","kind":"reply","tool":null,"output":"It will now."', '"kind":"tool_end","tool":"Bash","output":"12 pass"', '"source":"workspace","kind":"board"', '"source":"workspace","kind":"reply"'])
      expect(rows).toContain(r);
    // Appending to a transcript reads only the new lines.
    appendFileSync(transcript, JSON.stringify({ type: "user", timestamp: "2026-12-01T11:00:00.000Z", message: { role: "user", content: "second message" } }) + "\n");
    expect(historySearch(s, { sql: "SELECT turn, input FROM events WHERE kind='owner' AND source='session' ORDER BY at" })).toContain('{"turn":2,"input":"second message"}');
    expect(historySearch(s, { sql: "SELECT count(*) n FROM events WHERE source='session' AND kind='owner'" })).toContain('"n":2');
  } finally {
    if (prev == null) delete process.env.CLAUDE_PROJECTS_DIR; else process.env.CLAUDE_PROJECTS_DIR = prev;
    rmSync(ws, { recursive: true, force: true }); rmSync(projects, { recursive: true, force: true });
  }
});

// Owner 20 Dec: a velenia turn link pasted into the arpeh workspace agent found nothing.
test("a pasted board link opens its turn in its own workspace, and workspace names another one, for owner turns only", () => {
  const root = mkdtempSync(path.join(tmpdir(), "history-across-"));
  try {
    mkdirSync(path.join(root, "home", ".board", "harness", "chats"), { recursive: true });
    const dir = path.join(root, "velenia", ".board", "harness", "chats", "v1");
    mkdirSync(path.join(dir, "turns"), { recursive: true });
    writeFileSync(path.join(dir, "chat.json"), JSON.stringify({ id: "v1", title: "voice", projectId: "p9" }));
    writeFileSync(path.join(dir, "turns", "turn-9.json"), JSON.stringify({ id: "turn-9", at: "2026-12-19T10:00:00.000Z", text: "why cant it create projects", answer: "VELENIA ANSWER" }));
    const link = "http://localhost:5197/board/p/velenia?project=p9#turn-turn-9";
    expect(historyAcross(root, "home", { chatId: "x" }, { turn_id: link }, true)).toContain("VELENIA ANSWER");
    expect(historyAcross(root, "home", { chatId: "x" }, { pattern: link }, true)).toContain("VELENIA ANSWER");
    expect(historyAcross(root, "home", { chatId: "x" }, { pattern: "create projects", workspace: "velenia" }, true)).toContain("voice · turn 1");
    expect(() => historyAcross(root, "home", { chatId: "x" }, { turn_id: link }, false)).toThrow(/owner/);
    expect(() => historyAcross(root, "home", { chatId: "x" }, { pattern: "x", workspace: "../etc" }, true)).toThrow(/No workspace/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a turn ID opens from any chat of its workspace, not only this project's", () => {
  // u1 is a turn of another project's chat (c2); asked from project 2's chat without all_chats.
  const out = historySearch(scope, { turn_id: "u1" });
  expect(out).toContain("where do checks live for project three?");
  expect(out).not.toContain("No recorded turn");
  console.log("another project's turn opened from this project's chat");
});

test("review gives each turn's time and its failed calls with their first error line, within the cap", () => {
  const out = historySearch(scope, { review: true });
  expect(out).toStartWith("Review of this project's chats: 2 turns,");
  expect(out).toContain('✗ run "cat README.md"');
  expect(out).toContain("Slowest calls:\n- 2.0 s · turn 1 · run");
  expect(out.length).toBeLessThan(20_000);
  expect(historySearch(scope, { review: true, turn_id: "t1" })).toStartWith("Review of turn t1: 1 turn,");
  expect(historySearch(scope, { review: true, all_chats: true })).toContain("other project · turn 1");
});
