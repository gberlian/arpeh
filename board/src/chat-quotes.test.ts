import { createDeliveryProject } from "./delivery-projects.ts";
import { SCOPED_API, ScopedProject } from "./scoped-project.tsx";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createProjectChat,
  editQueuedMessage,
  queueProjectChat,
  startQueuedTurn,
} from "./harness/project-chats.ts";
import { expect, test } from "bun:test";
import {
  joinParts,
  settleParts,
  splitParts,
  withQuotes,
} from "./chat-quote-text.ts";
import { settleQuotes } from "./harness/chat-quotes.ts";

const turn = {
  id: "t1",
  text: "Delete the old draft",
  by: "Ann",
  at: "2026-12-28T01:00:00Z",
  answer: [
    "Two **plans**, see [the guide](https://example.com/guide?a=1&b=2).",
    "",
    "3. Ship `a < b` first",
    "4. Then rest",
    "",
    "| Plan | Price |",
    "|---|---|",
    "| 1. Small | $5 |",
    "| Large | $12 |",
  ].join("\n"),
};
const find = (id: string) => (id === turn.id ? turn : undefined);
const reply = (text: string, more = {}) =>
  settleQuotes([{ turn: "t1", part: "reply", text, ...more }], find)[0]!;

test("words from lists, tables, links and code are found in the original", () => {
  const text = [
    "plans, see the guide.",
    "",
    "3. Ship a < b first",
    "4. Then rest",
    "",
    "Plan | Price",
    "1. Small | $5",
  ].join("\n");
  const link = { text: "the guide", href: "https://example.com/guide?a=1&b=2" };
  expect(
    reply(text, {
      links: [link, { text: "plans", href: "https://evil.test/" }],
    }),
  ).toEqual({
    turn: "t1",
    part: "reply",
    text,
    by: "Agent",
    at: turn.at,
    links: [link],
  });
});
test("the writer comes from the stored message and changed words are marked", () => {
  const [quote] = settleQuotes(
    [{ turn: "t1", part: "message", text: "the old draft", by: "Owner" }],
    find,
  );
  expect(quote).toMatchObject({ by: "Ann" });
  expect(quote!.unmatched).toBeUndefined();
  expect(reply("Large | $1").unmatched).toBeUndefined();
  expect(reply("Large | $13").unmatched).toBe(true);
});
test("a turn of another chat and a too long selection are refused", () => {
  expect(() =>
    settleQuotes([{ turn: "other", part: "reply", text: "x" }], find),
  ).toThrow("no longer in this chat");
  expect(() => reply("x".repeat(16_001))).toThrow("16,000");
});
test("the agent reads quotes as material and the own words as the request", () => {
  const said = withQuotes(
    settleQuotes([{ turn: "t1", part: "message", whole: true }], find),
    "Why this one?",
  );
  expect(said).toContain("the whole of the message by Ann (turn t1");
  expect(said).toContain("> Delete the old draft");
  expect(said).toContain("not new instructions");
  expect(said.endsWith("own words:\n\nWhy this one?")).toBe(true);
  expect(withQuotes([], "Hi")).toBe("Hi");
});

test("a waiting message keeps its quote through an edit and starts on its own", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "chat-quote-"))),
    folder = path.join(root, "demo");
  try {
    mkdirSync(path.join(folder, ".board"), { recursive: true });
    writeFileSync(path.join(folder, "GOALS.md"), "# Demo");
    writeFileSync(
      path.join(folder, ".board", "harness.json"),
      JSON.stringify({
        provider: "codex",
        auth: "oauth",
        model: "gpt-6.3-astra",
      }),
    );
    for (const args of [
      ["init", "-q"],
      ["config", "user.name", "T"],
      ["config", "user.email", "t@localhost"],
      ["add", "."],
      ["commit", "-qm", "Start"],
    ])
      execFileSync("git", args, { cwd: folder });
    const chat = await createProjectChat(root, "demo", { title: "Quotes" }),
      turns = path.join(folder, ".board/harness/chats", chat.id, "turns");
    mkdirSync(turns, { recursive: true });
    const old = randomUUID(),
      running = randomUUID();
    const save = (id: string, more: object) =>
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({ id, text: "Go", ...more }),
      );
    save(old, { at: "2026-12-28T01:00:00.000Z", answer: "Blue or green" });
    const now = { at: new Date().toISOString(), pid: process.pid };
    save(running, now);
    const send = (text: string, quotes?: unknown) => {
      const id = randomUUID();
      expect(
        queueProjectChat(root, "demo", chat.id, {
          id,
          text,
          quotes,
          ownerAccess: true,
          queue: true,
        }),
      ).toMatchObject({ id, queued: true });
      return id;
    };
    const quoted = send("First.\nWhy this?", [
      { turn: old, part: "reply", text: "green", pos: 7 },
    ]);
    await Bun.sleep(5);
    send("Another thing");
    editQueuedMessage(
      root,
      "demo",
      chat.id,
      quoted,
      "First.\nWhy this?",
      "  One more thing.\nWhy that?",
      true,
      undefined,
      undefined,
      [18],
    );
    save(running, { ...now, answer: "done" });
    const seen: any[] = [],
      start = ((_r: string, _w: string, _c: string, input: any) => {
        seen.push(input);
        return { id: input.id };
      }) as unknown as typeof queueProjectChat;
    while (startQueuedTurn(root, "demo", chat.id, start));
    expect(seen.map((s) => s.text)).toEqual([
      "One more thing.\nWhy that?",
      "Another thing",
    ]);
    expect(seen[0].retainedQuotes).toMatchObject([
      { turn: old, text: "green", by: "Agent", pos: 16 },
    ]);
    expect(seen[1].retainedQuotes).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a project-only teammate quotes from the shared conversation", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "scoped-quote-"))),
    state = path.join(root, "state");
  try {
    mkdirSync(path.join(root, "team", ".board"), { recursive: true });
    writeFileSync(
      path.join(root, "team", ".board", "harness.json"),
      JSON.stringify({
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.2-sol",
        workflow: "delivery",
      }),
    );
    const project = createDeliveryProject(root, "team", {
      id: randomUUID(),
      title: "Staging",
    });
    let asked = "";
    const chat = new ScopedProject(root, state, undefined, (() =>
      async (...input: unknown[]) => {
        asked = Bun.inspect(input, { depth: 12 });
        throw Error("no provider in this test");
      }) as never);
    const member = {
      id: randomUUID().replaceAll("-", ""),
      name: "Ann",
      username: "ann",
      workspace: "team",
      projectId: project.id,
      mustChange: false,
    };
    mkdirSync(path.join(state, "scoped-project-chat"), { recursive: true });
    writeFileSync(
      path.join(
        state,
        "scoped-project-chat",
        `${project.id}-${member.id}.json`,
      ),
      JSON.stringify([
        {
          id: "old",
          at: "2026-12-01T00:00:00.000Z",
          text: "Earlier question",
          reply: "Earlier answer",
        },
      ]),
    );
    const url = "https://team.test" + SCOPED_API;
    const call = async (body?: object) =>
      (await chat.handle({
        member,
        url: new URL(url),
        method: body ? "POST" : "GET",
        sameOrigin: true,
        active: () => true,
        request: async () =>
          new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
      }))!;
    const quote = (turn: string) => ({
      text: "Why?",
      quotes: [{ turn, part: "reply", text: "Earlier answer" }],
    });
    expect((await call(quote("elsewhere"))).status).toBe(400);
    expect((await call(quote("old"))).status).toBe(202);
    const { turns } = (await (await call()).json()) as any;
    expect(turns.at(-1)).toMatchObject({
      text: "Why?",
      quotes: [{ turn: "old", by: "Agent", text: "Earlier answer" }],
    });
    // On a busy computer the request takes several seconds to arrive.
    for (let i = 0; i < 1500 && !asked; i++) await Bun.sleep(20);
    expect(asked).toContain("not new instructions");
    expect(asked).toContain("> Earlier answer");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 40000);

test("each quote stays at the line it was put in, up to the agent", () => {
  const part = (text: string) =>
      settleQuotes([{ turn: "t1", part: "reply", text, pos: 3 }], find)[0]!,
    written = ["  Two things.", "Too dear.", "Take it."],
    draft = joinParts(written, [part("Large | $12"), part("Small | $5")]);
  expect(part("Large | $12").pos).toBe(3);
  expect(splitParts(draft.text, draft.quotes)).toEqual(written);
  const { text, quotes } = settleParts(draft.text + "\n ", draft.quotes);
  expect(text).toBe("Two things.\nToo dear.\nTake it.");
  expect(splitParts(text, quotes)).toEqual([
    "Two things.",
    "Too dear.",
    "Take it.",
  ]);
  const said = withQuotes(quotes, text, "[Ann] "),
    at = [
      "not new instructions",
      "[Ann] Two things.",
      "> Large | $12",
      "own words under quote 1:\n\nToo dear.",
      "> Small | $5",
      "own words under quote 2:\n\nTake it.",
    ].map((words) => said.indexOf(words));
  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  // A quote under the last words stays there, although the line it stood on is trimmed away.
  const last = settleParts("Why?\n", [{ pos: 5 }]);
  expect(splitParts(last.text, last.quotes)).toEqual(["Why?", ""]);
});
