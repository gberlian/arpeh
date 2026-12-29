import { afterAll, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  historyAcross,
  historySearch,
  historyIndexPath,
  historyTool,
  updateHistoryIndex,
} from "./history-search.ts";

const workspace = mkdtempSync(path.join(tmpdir(), "history-search-"));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));
const chats = path.join(workspace, ".board", "harness", "chats");

function chat(id: string, title: string, projectId?: string) {
  mkdirSync(path.join(chats, id, "turns"), { recursive: true });
  writeFileSync(
    path.join(chats, id, "chat.json"),
    JSON.stringify({ id, title, projectId }),
  );
}
function turn(
  chatId: string,
  id: string,
  at: string,
  text: string,
  answer: string,
  events: object[] = [],
  extra: object = {},
) {
  const dir = path.join(chats, chatId, "turns");
  writeFileSync(
    path.join(dir, id + ".json"),
    JSON.stringify({
      id,
      at,
      text,
      answer,
      endedAt: at.replace(":00.", ":30."),
      ...extra,
    }),
  );
  if (events.length)
    writeFileSync(
      path.join(dir, id + ".jsonl"),
      events.map((e) => JSON.stringify(e)).join("\n") + "\n",
    );
}

chat("c1", "jsx-ai", "2");
turn(
  "c1",
  "t1",
  "2026-12-07T01:00:00.000Z",
  "Checks live on the board, never in GOALS.md cards",
  "Understood.",
  [
    {
      kind: "start",
      id: "a",
      step: 0,
      at: "2026-12-07T01:00:05.000Z",
      name: "run",
      input: { command: "bun test" },
    },
    {
      kind: "end",
      id: "a",
      at: "2026-12-07T01:00:07.000Z",
      durationMs: 2000,
      output: "Ran 217 tests across 38 files.",
      failed: false,
    },
    {
      kind: "start",
      id: "m",
      at: "2026-12-07T01:00:20.000Z",
      name: "merge",
      input: { project: "2" },
    },
    {
      kind: "end",
      id: "m",
      at: "2026-12-07T01:00:21.000Z",
      durationMs: 900,
      output: "Merged into master",
      failed: false,
    },
  ],
);
turn(
  "c1",
  "t2",
  "2026-12-07T02:00:00.000Z",
  "now fix the readme",
  "",
  [
    {
      kind: "start",
      id: "b",
      step: 1,
      at: "2026-12-07T02:00:05.000Z",
      name: "run",
      input: { command: "cat README.md" },
    },
    {
      kind: "end",
      id: "b",
      at: "2026-12-07T02:00:06.000Z",
      durationMs: 1000,
      output: "# jsx-ai",
      failed: true,
    },
  ],
  { error: "Stopped: the owner pressed Stop" },
);
writeFileSync(
  path.join(chats, "c1", "turn-checks.json"),
  JSON.stringify({
    checked: "t2",
    at: "2026-12-07T02:01:00.000Z",
    results: [
      {
        name: "Card: nice readme",
        pass: false,
        line: "README has 1 problem(s)",
      },
    ],
  }),
);
chat("c2", "other project", "3");
turn(
  "c2",
  "u1",
  "2026-12-07T03:00:00.000Z",
  "where do checks live for project three?",
  "In its repository.",
);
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
  expect(historySearch(scope, { pattern: "217 tests" })).toContain(
    "tool result run output",
  );
  expect(historySearch(scope, { pattern: "cat README" })).toContain("turn 2");
  expect(historySearch(scope, { pattern: "readme", kinds: "owner" })).toContain(
    "now fix the readme",
  );
  expect(
    historySearch(scope, { pattern: "readme", kinds: "owner" }),
  ).not.toContain("check");
  expect(historySearch(scope, { pattern: "zebra" })).toStartWith("No match");
  expect(() => historySearch(scope, { pattern: "(" })).toThrow(/Bad pattern/);
});

test("a text match links to the recorded turn with its full input and output", () => {
  expect(historySearch(scope, { pattern: "217 tests" })).toContain(
    "Turn ID: t1",
  );
  const turn = historySearch(scope, { turn_id: "t1" });
  expect(turn).toContain("Checks live on the board, never in GOALS.md cards");
  expect(turn).toContain('{"command":"bun test"}');
  expect(turn).toContain("Ran 217 tests across 38 files.");
  expect(turn).toContain("Understood.");
  expect(historySearch(scope, { turn_id: "u1" })).toContain(
    "In its repository.",
  );
  expect(historySearch(scope, { turn_id: "u1", all_chats: true })).toContain(
    "In its repository.",
  );
});

test("sql mode queries the derived index, scoped to the project by default", () => {
  const owner = historySearch(scope, {
    sql: "SELECT turn, kind, input FROM events WHERE kind='owner' ORDER BY at",
  });
  expect(owner).toContain("2 row(s)");
  expect(owner).toContain(
    '"input":"Checks live on the board, never in GOALS.md cards"',
  );
  const kinds = historySearch(scope, {
    sql: "SELECT kind, count(*) n FROM events GROUP BY kind ORDER BY kind",
  });
  for (const k of [
    "check",
    "merge",
    "owner",
    "reply",
    "stop",
    "tool_end",
    "tool_start",
  ])
    expect(kinds).toContain(`"kind":"${k}"`);
  const merge = historySearch(scope, {
    sql: "SELECT exit, ms, output FROM events WHERE kind='merge'",
  });
  expect(merge).toContain('{"exit":0,"ms":900,"output":"Merged into master"}');
  expect(
    historySearch(scope, {
      sql: "SELECT count(*) n FROM events WHERE chat='c2'",
    }),
  ).toContain('"n":0');
  expect(
    historySearch(scope, {
      sql: "SELECT count(*) n FROM events WHERE chat='c2'",
      all_chats: true,
    }),
  ).toContain('"n":2');
});

test("the index is rebuilt incrementally: only a changed turn is read again", () => {
  updateHistoryIndex(workspace);
  expect(updateHistoryIndex(workspace).reindexed).toBe(0);
  appendFileSync(
    path.join(chats, "c1", "turns", "t2.jsonl"),
    JSON.stringify({
      kind: "start",
      id: "z",
      step: 2,
      at: "2026-12-07T02:00:09.000Z",
      name: "run",
      input: { command: "echo zebra" },
    }) + "\n",
  );
  expect(updateHistoryIndex(workspace).reindexed).toBe(1);
  expect(
    historySearch(scope, {
      sql: "SELECT count(*) n FROM events WHERE input LIKE '%zebra%'",
    }),
  ).toContain('"n":1');
});

test("sql mode is read-only", () => {
  for (const sql of [
    "DELETE FROM events",
    "DROP TABLE events",
    "INSERT INTO events(chat) VALUES ('x')",
    "UPDATE events SET kind='x'",
    "PRAGMA writable_schema=1",
    "ATTACH 'x.db' AS x",
  ])
    expect(() => historySearch(scope, { sql })).toThrow(/Only one SELECT/);
  expect(() =>
    historySearch(scope, { sql: "SELECT 1; DELETE FROM events" }),
  ).toThrow(/one statement/);
  // A WITH that tries to write is refused by SQLite itself (the connection is read-only and query_only).
  expect(() =>
    historySearch(scope, {
      sql: "WITH x AS (SELECT 1) DELETE FROM main.events",
    }),
  ).toThrow(/SQL error/);
  expect(
    historySearch(scope, { sql: "SELECT count(*) n FROM main.events" }),
  ).not.toContain('"n":0');
  expect(historyIndexPath(workspace)).toEndWith("history.sqlite");
});

test("output is capped", () => {
  const big = historySearch(scope, {
    sql: "WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM r WHERE i<1000) SELECT i, printf('%0500d', i) pad FROM r",
  });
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
    writeFileSync(
      path.join(ws, ".board", "harness", "turns.jsonl"),
      [
        {
          at: "2026-12-02T03:34:00.000Z",
          ms: 5000,
          message:
            "## Since the last turn\n- a handoff landed\n\n## From the owner\nchecks belong on the board, not in GOALS.md",
          answer: "Moved them.",
          steps: [
            {
              index: 0,
              tools: [{ name: "run", args: '{"command":"ls"}', ms: 40 }],
            },
          ],
        },
      ]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
    );
    const { claudeProjectSlug } = require("./history-search.ts");
    const dir = path.join(projects, claudeProjectSlug(ws));
    mkdirSync(dir, { recursive: true });
    const transcript = path.join(dir, "abcdef12-0000.jsonl");
    writeFileSync(
      transcript,
      [
        {
          type: "user",
          timestamp: "2026-12-01T10:00:00.000Z",
          message: {
            role: "user",
            content: "why wont it have the entire script in check instead",
          },
        },
        {
          type: "assistant",
          timestamp: "2026-12-01T10:00:05.000Z",
          message: {
            content: [
              { type: "text", text: "It will now." },
              {
                type: "tool_use",
                id: "x1",
                name: "Bash",
                input: { command: "bun test" },
              },
            ],
          },
        },
        {
          type: "user",
          timestamp: "2026-12-01T10:00:09.000Z",
          message: {
            content: [
              { type: "tool_result", tool_use_id: "x1", content: "12 pass" },
            ],
          },
        },
      ]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
    );
    const hist = path.join(ws, ".board", "chat-history");
    mkdirSync(hist, { recursive: true });
    writeFileSync(
      path.join(
        hist,
        require("node:crypto")
          .createHash("sha256")
          .update(path.resolve(transcript))
          .digest("hex") + ".sqlite",
      ),
      "",
    );
    const s = { workspace: ws, chatId: "none", projectId: "9" };
    const owner = historySearch(s, { pattern: "checks belong" });
    expect(owner).toContain(
      "[workspace conversation before chats · turn 1 · 2026-12-02 03:34 UTC · owner]",
    );
    expect(owner).not.toContain("handoff landed"); // the board's part of the turn is kind board
    expect(historySearch(s, { pattern: "entire script" })).toContain(
      "[Claude session abcdef12 · turn 1 · 2026-12-01 10:00 UTC · owner]",
    );
    const rows = historySearch(s, {
      sql: "SELECT source, kind, tool, output FROM events ORDER BY at",
    });
    for (const r of [
      '"source":"session","kind":"owner"',
      '"source":"session","kind":"reply","tool":null,"output":"It will now."',
      '"kind":"tool_end","tool":"Bash","output":"12 pass"',
      '"source":"workspace","kind":"board"',
      '"source":"workspace","kind":"reply"',
    ])
      expect(rows).toContain(r);
    // Appending to a transcript reads only the new lines.
    appendFileSync(
      transcript,
      JSON.stringify({
        type: "user",
        timestamp: "2026-12-01T11:00:00.000Z",
        message: { role: "user", content: "second message" },
      }) + "\n",
    );
    expect(
      historySearch(s, {
        sql: "SELECT turn, input FROM events WHERE kind='owner' AND source='session' ORDER BY at",
      }),
    ).toContain('{"turn":2,"input":"second message"}');
    expect(
      historySearch(s, {
        sql: "SELECT count(*) n FROM events WHERE source='session' AND kind='owner'",
      }),
    ).toContain('"n":2');
  } finally {
    if (prev == null) delete process.env.CLAUDE_PROJECTS_DIR;
    else process.env.CLAUDE_PROJECTS_DIR = prev;
    rmSync(ws, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  }
});

// Owner 20 Dec: a velenia turn link pasted into the arpeh workspace agent found nothing.
test("a pasted board link opens its turn in its own workspace, and workspace names another one, for owner turns only", () => {
  const root = mkdtempSync(path.join(tmpdir(), "history-across-"));
  try {
    mkdirSync(path.join(root, "home", ".board", "harness", "chats"), {
      recursive: true,
    });
    const dir = path.join(root, "velenia", ".board", "harness", "chats", "v1");
    mkdirSync(path.join(dir, "turns"), { recursive: true });
    writeFileSync(
      path.join(dir, "chat.json"),
      JSON.stringify({ id: "v1", title: "voice", projectId: "p9" }),
    );
    writeFileSync(
      path.join(dir, "turns", "turn-9.json"),
      JSON.stringify({
        id: "turn-9",
        at: "2026-12-19T10:00:00.000Z",
        text: "why cant it create projects",
        answer: "VELENIA ANSWER",
      }),
    );
    const link = "http://localhost:5197/board/p/velenia?project=p9#turn-turn-9";
    expect(
      historyAcross(root, "home", { chatId: "x" }, { turn_id: link }, true),
    ).toContain("VELENIA ANSWER");
    expect(
      historyAcross(root, "home", { chatId: "x" }, { pattern: link }, true),
    ).toContain("VELENIA ANSWER");
    expect(
      historyAcross(
        root,
        "home",
        { chatId: "x" },
        { pattern: "create projects", workspace: "velenia" },
        true,
      ),
    ).toContain("voice · turn 1");
    expect(() =>
      historyAcross(root, "home", { chatId: "x" }, { turn_id: link }, false),
    ).toThrow(/owner/);
    expect(() =>
      historyAcross(
        root,
        "home",
        { chatId: "x" },
        { pattern: "x", workspace: "../etc" },
        true,
      ),
    ).toThrow(/No workspace/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
  expect(historySearch(scope, { review: true, turn_id: "t1" })).toStartWith(
    "Review of turn t1: 1 turn,",
  );
  expect(historySearch(scope, { review: true, all_chats: true })).toContain(
    "other project · turn 1",
  );
});

// Owner 22 Dec: history_search became four tools with one job each, and searching leaves out what the context holds.
test("message_search leaves out a message already in the agent's context but returns an older one", () => {
  const root = path.dirname(workspace),
    ray = path.basename(workspace),
    where = { chatId: "c1", projectId: "2" };
  const quoted =
    "# Working memory\n\n# Earlier\n\n# Previous turns\n\n## Turn 1\n\n**Owner:**\n> Checks live on the board, never in GOALS.md cards\n\n**Reply:**\n> Understood.\n";
  const summarized =
    "# Working memory\n\n# Earlier\n\n- Turn 1: the owner said where checks live.\n\n# Previous turns\n";
  const held = historyTool(
    root,
    ray,
    where,
    "message_search",
    { pattern: "checks live", kinds: "owner" },
    true,
    { turnId: "t2", chatId: "c1", context: quoted },
  );
  expect(held).toStartWith("No match");
  expect(held).toContain("1 match(es) already in your context were left out");
  const older = historyTool(
    root,
    ray,
    where,
    "message_search",
    { pattern: "checks live", kinds: "owner" },
    true,
    { turnId: "t2", chatId: "c1", context: summarized },
  );
  expect(older).toContain("Checks live on the board");
  // The current turn is left out; a quoted turn's tool output (the context keeps only its size) stays searchable.
  expect(
    historyTool(
      root,
      ray,
      where,
      "message_search",
      { pattern: "readme", kinds: "owner" },
      true,
      { turnId: "t2", chatId: "c1", context: quoted },
    ),
  ).toContain("left out");
  expect(
    historyTool(
      root,
      ray,
      where,
      "message_search",
      { pattern: "217 tests" },
      true,
      { turnId: "t2", chatId: "c1", context: quoted },
    ),
  ).toContain("Ran 217 tests");
  expect(
    historyTool(
      root,
      ray,
      where,
      "message_search",
      { pattern: "checks live", kinds: "owner", include_context: true },
      true,
      { turnId: "t2", chatId: "c1", context: quoted },
    ),
  ).toContain("Checks live on the board");
  console.log(
    "a quoted message is left out (" +
      held.split("\n").at(-1) +
      "); a summarized one is found",
  );
});

test("each history tool does its one job: message_search finds words, turn_read opens a turn, history_sql runs a SELECT with in_context, turn_review reviews", () => {
  const root = path.dirname(workspace),
    ray = path.basename(workspace),
    where = { chatId: "c1", projectId: "2" };
  const seen = {
    turnId: "t2",
    chatId: "c1",
    context:
      "# Previous turns\n\n**Owner:**\n> Checks live on the board, never in GOALS.md cards\n",
  };
  expect(
    historyTool(
      root,
      ray,
      where,
      "message_search",
      { pattern: "cat README", include_context: true },
      true,
      seen,
    ),
  ).toContain("turn 2");
  const turn = historyTool(root, ray, where, "turn_read", { turn: "t1" }, true);
  expect(turn).toContain("Ran 217 tests");
  expect(turn).toStartWith("Turn t1");
  const rows = historyTool(
    root,
    ray,
    where,
    "history_sql",
    {
      sql: "SELECT turn, in_context FROM events WHERE kind='owner' AND chat='c1' ORDER BY at",
    },
    true,
    seen,
  );
  expect(rows).toContain('{"turn":1,"in_context":1}');
  expect(rows).toContain('{"turn":2,"in_context":1}');
  expect(
    historyTool(
      root,
      ray,
      where,
      "history_sql",
      {
        sql: "SELECT count(*) n FROM events WHERE kind='owner' AND chat='c1' AND in_context=0",
      },
      true,
      { turnId: "zz", chatId: "c1", context: "" },
    ),
  ).toContain('"n":2');
  expect(historyTool(root, ray, where, "turn_review", {}, true)).toStartWith(
    "Review of this project's chats",
  );
  expect(
    historyTool(root, ray, where, "turn_review", { turn: "t1" }, true),
  ).toStartWith("Review of turn t1");
  expect(() => historyTool(root, ray, where, "turn_read", {}, true)).toThrow(
    /turn ID/,
  );
  expect(() =>
    historyTool(
      root,
      ray,
      where,
      "history_sql",
      { sql: "DELETE FROM events" },
      true,
    ),
  ).toThrow(/SELECT/);
  console.log(
    "message_search, turn_read, history_sql (with in_context) and turn_review each answer their own job",
  );
});

test("searching and reviewing a long history takes little memory", async () => {
  const ws = mkdtempSync(path.join(tmpdir(), "history-long-"));
  try {
    const dir = path.join(ws, ".board", "harness", "chats", "long");
    mkdirSync(path.join(dir, "turns"), { recursive: true });
    writeFileSync(
      path.join(dir, "chat.json"),
      JSON.stringify({ id: "long", title: "Long", projectId: "p" }),
    );
    const TURNS = 200;
    for (let t = 0; t < TURNS; t++) {
      const id = "turn-" + t,
        at = new Date(Date.UTC(2026, 11, 1, 0, t)).toISOString();
      writeFileSync(
        path.join(dir, "turns", id + ".json"),
        JSON.stringify({
          id,
          at,
          text: "Question " + t,
          answer: "Answer " + t,
          endedAt: at,
        }),
      );
      writeFileSync(
        path.join(dir, "turns", id + ".jsonl"),
        Array.from(
          { length: 50 },
          (_, c) =>
            JSON.stringify({
              kind: "start",
              id: "c" + c,
              step: c,
              at,
              name: "run",
              input: { command: "echo " + t + "-" + c },
            }) +
            "\n" +
            JSON.stringify({
              kind: "end",
              id: "c" + c,
              at,
              durationMs: 5,
              output:
                ("line " + t + "-" + c + " of the log; ").repeat(450) +
                (c === 7 ? "needle" : ""),
            }),
        ).join("\n") + "\n",
      );
    }
    updateHistoryIndex(ws);
    for (const args of [{ pattern: "needle" }, { review: true }]) {
      const child = Bun.spawn(
        [
          process.execPath,
          "-e",
          `const { historySearch } = await import(${JSON.stringify(path.join(import.meta.dir, "history-search.ts"))});
const rss = () => process.memoryUsage().rss / 1048576, start = rss();
const text = historySearch({ workspace: ${JSON.stringify(ws)}, chatId: "long", projectId: "p" }, ${JSON.stringify(args)});
console.log(JSON.stringify({ grew: Math.round(rss() - start), text: text.slice(0, 200) }));
process.exit(0);`,
        ],
        { stdout: "pipe", stderr: "inherit" },
      );
      const { grew, text } = JSON.parse(
        await new Response(child.stdout).text(),
      );
      console.log(
        JSON.stringify(args) + " on a 90 MB history took " + grew + " MB",
      );
      expect(text).toContain(args.pattern ? "200 match(es)" : "200 turns");
      expect(grew).toBeLessThan(110);
    }
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
}, 120_000);
