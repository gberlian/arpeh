// Owner 7 Dec: a board restart cut off a running turn. On start the board continues such turns once, and only those.
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProjectChat, resumeInterruptedTurns, runningTurns } from "./project-chats.ts";

test("a turn cut off by a restart is continued once, with what had run; live and finished turns are left alone", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-resume-"));
  const workspace = path.join(root, "museum");
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(path.join(workspace, ".board", "harness.json"), JSON.stringify({ provider: "codex", auth: "oauth" }));
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum\n");
    for (const args of [["init", "-q"], ["config", "user.name", "T"], ["config", "user.email", "t@localhost"], ["add", "."], ["commit", "-qm", "Start"]])
      execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
    const cut = await createProjectChat(root, "museum", { title: "Cut" });
    const live = await createProjectChat(root, "museum", { title: "Live" });
    const turns = (id: string) => path.join(workspace, ".board", "harness", "chats", id, "turns");
    const now = Date.now(), at = new Date(now - 60_000).toISOString();
    const dead = randomUUID();
    mkdirSync(turns(cut.id), { recursive: true });
    writeFileSync(path.join(turns(cut.id), dead + ".json"), JSON.stringify({ id: dead, at, text: "Fix the sign " + "long ".repeat(4000) + "last words", pid: 999_999_99 }));
    writeFileSync(path.join(turns(cut.id), dead + ".jsonl"), JSON.stringify({ kind: "start", id: "a", name: "run", title: "Run the tests", input: {} }) + "\n");
    const running = randomUUID();
    mkdirSync(turns(live.id), { recursive: true });
    writeFileSync(path.join(turns(live.id), running + ".json"), JSON.stringify({ id: running, at, text: "Keep going", pid: process.pid }));
    expect(runningTurns(root, "museum").map(t => t.chat)).toEqual([live.id]);
    const queued: { id: string; text: string; source?: string }[] = [];
    const queue = (_r: string, _w: string, chat: string, input: { id?: unknown; text?: unknown; source?: string }) => {
      queued.push({ id: chat, text: String(input.text), source: input.source });
      return { id: String(input.id) };
    };
    expect(resumeInterruptedTurns(root, "museum", { now, queue })).toEqual([cut.id]);
    expect(queued[0]!.source).toBe("restart");
    expect(queued[0]!.text).toContain("The board restarted");
    expect(queued[0]!.text).toContain("- Run the tests");
    expect(queued[0]!.text).toContain("Fix the sign");
    expect(queued[0]!.text).toEndWith("last words");
    const marked = JSON.parse(readFileSync(path.join(turns(cut.id), dead + ".json"), "utf8"));
    expect(marked.error).toContain("board restart");
    // Once only.
    expect(resumeInterruptedTurns(root, "museum", { now, queue })).toEqual([]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
