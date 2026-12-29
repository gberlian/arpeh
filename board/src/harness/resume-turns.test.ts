// Owner 7 Dec: a board restart cut off a running turn. On start the board continues such turns once, and only those.
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createProjectChat,
  resumeInterruptedTurns,
  runningTurns,
} from "./project-chats.ts";

test("a turn cut off by a restart is continued once, with what had run; live and finished turns are left alone", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-resume-"));
  const workspace = path.join(root, "museum");
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum\n");
    for (const args of [
      ["init", "-q"],
      ["config", "user.name", "T"],
      ["config", "user.email", "t@localhost"],
      ["add", "."],
      ["commit", "-qm", "Start"],
    ])
      execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
    const cut = await createProjectChat(root, "museum", { title: "Cut" });
    const live = await createProjectChat(root, "museum", { title: "Live" });
    const turns = (id: string) =>
      path.join(workspace, ".board", "harness", "chats", id, "turns");
    const now = Date.now(),
      at = new Date(now - 60_000).toISOString();
    const dead = randomUUID();
    mkdirSync(turns(cut.id), { recursive: true });
    writeFileSync(
      path.join(turns(cut.id), dead + ".json"),
      JSON.stringify({
        id: dead,
        at,
        text: "Fix the sign " + "long ".repeat(4000) + "last words",
        pid: 999_999_99,
      }),
    );
    writeFileSync(
      path.join(turns(cut.id), dead + ".jsonl"),
      JSON.stringify({
        kind: "start",
        id: "a",
        name: "run",
        title: "Run the tests",
        input: {},
      }) + "\n",
    );
    const running = randomUUID();
    mkdirSync(turns(live.id), { recursive: true });
    writeFileSync(
      path.join(turns(live.id), running + ".json"),
      JSON.stringify({ id: running, at, text: "Keep going", pid: process.pid }),
    );
    expect(runningTurns(root, "museum").map((t) => t.chat)).toEqual([live.id]);
    const queued: { id: string; text: string; source?: string }[] = [];
    const queue = (
      _r: string,
      _w: string,
      chat: string,
      input: { id?: unknown; text?: unknown; source?: string },
    ) => {
      queued.push({ id: chat, text: String(input.text), source: input.source });
      return { id: String(input.id) };
    };
    expect(resumeInterruptedTurns(root, "museum", { now, queue })).toEqual([
      cut.id,
    ]);
    expect(queued[0]!.source).toBe("restart");
    expect(queued[0]!.text).toContain("The board restarted");
    expect(queued[0]!.text).toContain("- Run the tests");
    expect(queued[0]!.text).toContain("Fix the sign");
    expect(queued[0]!.text).toEndWith("last words");
    const marked = JSON.parse(
      readFileSync(path.join(turns(cut.id), dead + ".json"), "utf8"),
    );
    expect(marked.error).toContain("board restart");
    // Once only.
    expect(resumeInterruptedTurns(root, "museum", { now, queue })).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Owner 27 Dec: a full disk ended a reply while the board kept running, and its chat stood still.
test("a reply whose program died goes on by itself, and after a third death what waits starts", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-died-"));
  const workspace = path.join(root, "museum");
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum");
    for (const args of [
      ["init", "-q"],
      ["config", "user.name", "T"],
      ["config", "user.email", "t@localhost"],
      ["add", "."],
      ["commit", "-qm", "Start"],
    ])
      execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
    const chat = await createProjectChat(root, "museum", { title: "Cut" });
    const dir = path.join(workspace, ".board", "harness", "chats", chat.id),
      turns = path.join(dir, "turns");
    mkdirSync(turns, { recursive: true });
    const gone = Bun.spawnSync(["true"]).pid;
    let clock = Date.now() - 60_000,
      newest = "";
    const put = (id: string, text: string) => {
      newest = id;
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({
          id,
          text,
          pid: gone,
          at: new Date((clock += 1000)).toISOString(),
        }),
      );
    };
    const stored = (id: string) =>
      JSON.parse(readFileSync(path.join(turns, id + ".json"), "utf8"));
    const started: string[] = [];
    const queue = (
      _r: string,
      _w: string,
      _c: string,
      input: { id?: unknown; text?: unknown },
    ) => {
      started.push(String(input.text));
      put(String(input.id), String(input.text));
      return { id: String(input.id) };
    };
    const look = (full = false) =>
      resumeInterruptedTurns(root, "museum", { queue, died: true, full });
    const first = randomUUID();
    put(first, "Fix the sign");
    // No room yet, or stopped by the owner: left alone.
    expect(look(true)).toEqual([]);
    writeFileSync(
      path.join(turns, first + ".stop.json"),
      JSON.stringify({ at: new Date().toISOString(), by: "owner" }),
    );
    expect(look()).toEqual([]);
    rmSync(path.join(turns, first + ".stop.json"));
    expect(look()).toEqual([chat.id]);
    expect(started[0]).toStartWith(
      "Your previous turn broke off before it replied because its program ended unexpectedly.",
    );
    expect(started[0]).toEndWith("Fix the sign");
    expect(stored(first).error).toContain("it continues in the next turn");
    expect(look()).toEqual([chat.id]);
    mkdirSync(path.join(dir, "queued"), { recursive: true });
    writeFileSync(
      path.join(dir, "queued", "2026-12-27T10-00-00-000Z-next.json"),
      JSON.stringify({ id: randomUUID(), text: "Next message" }),
    );
    const third = newest;
    expect(look()).toEqual([]);
    expect(stored(third).error).toContain("broke off three times");
    expect(started.at(-1)).toBe("Next message");
    expect(started).toHaveLength(3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a reply ended because memory ran out says so and goes on", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "memory-out-"));
  try {
    const workspace = path.join(root, "museum");
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum");
    for (const args of [
      ["init", "-q"],
      ["config", "user.name", "T"],
      ["config", "user.email", "t@localhost"],
      ["add", "."],
      ["commit", "-qm", "Start"],
    ])
      execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
    const gone = Bun.spawnSync(["true"]).pid,
      now = Date.now();
    const cut = async (extra: object) => {
      const chat = await createProjectChat(root, "museum", { title: "Cut" });
      const turns = path.join(
          root,
          "museum",
          ".board",
          "harness",
          "chats",
          chat.id,
          "turns",
        ),
        id = randomUUID();
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({
          id,
          text: "Fix the sign",
          pid: gone,
          at: new Date(now - 60_000).toISOString(),
          ...extra,
        }),
      );
      return () =>
        String(
          JSON.parse(readFileSync(path.join(turns, id + ".json"), "utf8"))
            .error,
        );
    };
    const started: string[] = [];
    const look = (kills: number, at: number) =>
      resumeInterruptedTurns(root, "museum", {
        died: true,
        full: false,
        kills,
        now: at,
        queue: (
          _r: string,
          _w: string,
          _c: string,
          input: { id?: unknown; text?: unknown },
        ) => {
          started.push(String(input.text));
          return { id: String(input.id) };
        },
      });
    const why = "because memory ran out on the board's computer";
    const marked = await cut({ memoryOut: true });
    look(5, now);
    expect(marked()).toContain(why);
    expect(started.at(-1)).toContain(why);
    // No kill since the last look: the cause stays unknown.
    const unknown = await cut({});
    look(5, now + 100_000);
    expect(unknown()).toContain("its program ended unexpectedly");
    // The reply's own program was ended, so nothing could mark it: the count grew since the last look.
    const ended = await cut({});
    look(6, now + 120_000);
    expect(ended()).toContain(why);
    const later = await cut({});
    look(6, now + 300_000);
    expect(later()).toContain("its program ended unexpectedly");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
