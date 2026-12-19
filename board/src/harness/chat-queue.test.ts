// Owner 20 Dec: a message sent while the agent works waits; when the reply ends, every waiting message is one next turn.
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProjectChat, projectChatView, queueProjectChat, runProjectChatTurn } from "./project-chats.ts";

function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-queue-"));
  const dir = path.join(root, "museum");
  mkdirSync(path.join(dir, ".board", "harness"), { recursive: true });
  writeFileSync(path.join(dir, ".board", "harness.json"), JSON.stringify({ provider: "claude", auth: "relay", model: "claude-sonnet-5-5" }));
  writeFileSync(path.join(dir, "GOALS.md"), "# Museum\n");
  for (const args of [["init", "-q"], ["config", "user.name", "T"], ["config", "user.email", "t@localhost"], ["add", "."], ["commit", "-qm", "start"]])
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  return { root, dir };
}

test("a message sent while the agent works waits and several merge into one next turn", async () => {
  const { root, dir } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" });
    const chatDir = path.join(dir, ".board", "harness", "chats", chat.id), turns = path.join(chatDir, "turns");
    const running = crypto.randomUUID(), first = crypto.randomUUID(), second = crypto.randomUUID();
    writeFileSync(path.join(turns, running + ".json"), JSON.stringify({ id: running, at: new Date().toISOString(), text: "Check the build", pid: process.pid }));
    expect(queueProjectChat(root, "museum", chat.id, { id: first, text: "Also fix the footer", queue: true, ownerAccess: true })).toEqual({ id: first, queued: true });
    await Bun.sleep(5);
    expect(queueProjectChat(root, "museum", chat.id, { id: second, text: "And the header", queue: true, ownerAccess: true })).toEqual({ id: second, queued: true });
    // A resend of the same message is not queued twice; a caller that does not queue is still refused.
    expect(queueProjectChat(root, "museum", chat.id, { id: first, text: "Also fix the footer", queue: true, ownerAccess: true })).toEqual({ id: first, queued: true });
    expect(() => queueProjectChat(root, "museum", chat.id, { id: crypto.randomUUID(), text: "x" })).toThrow("still working");
    const view = await projectChatView(root, "museum", chat.id);
    expect(view.busy).toBe(true);
    expect(view.waiting.map(item => [item.id, item.text])).toEqual([[first, "Also fix the footer"], [second, "And the header"]]);
    // The running turn is never interrupted: it replies, then the two waiting messages start as one turn.
    await runProjectChatTurn(root, "museum", chat.id, running, async () => "Build is green.");
    expect(JSON.parse(readFileSync(path.join(turns, running + ".json"), "utf8")).answer).toContain("Build is green.");
    const next = readdirSync(turns).filter(f => /^[0-9a-f-]{36}\.json$/.test(f) && f !== running + ".json");
    expect(next).toEqual([first + ".json"]);
    const turn = JSON.parse(readFileSync(path.join(turns, first + ".json"), "utf8"));
    expect(turn.text).toBe("Also fix the footer\n\nAnd the header");
    expect(turn.ownerAccess).toBe(true);
    expect(readdirSync(path.join(chatDir, "queued"))).toEqual([]);
    if (turn.pid) { try { process.kill(turn.pid); } catch {} }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
