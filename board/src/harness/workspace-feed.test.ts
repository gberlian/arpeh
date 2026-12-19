import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProjectChat, workspaceFeed } from "./project-chats.ts";

test("the workspace chat holds only the messages sent from the workspace view, not the projects' own chats", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-workspace-feed-"));
  const workspace = path.join(root, "museum");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(path.join(workspace, ".board", "harness.json"), JSON.stringify({ provider: "codex", auth: "oauth" }));
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum\n");
    git("init", "-q"); git("config", "user.name", "T"); git("config", "user.email", "t@localhost"); git("add", "."); git("commit", "-qm", "start");
    const chat = await createProjectChat(root, "museum", { title: "Hours" });
    const dir = path.join(workspace, ".board", "harness", "chats", chat.id);
    const file = path.join(dir, "chat.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), projectId: "p1" }));
    const own = "11111111-1111-4111-8111-111111111111", shared = "22222222-2222-4222-8222-222222222222";
    mkdirSync(path.join(dir, "turns"), { recursive: true });
    writeFileSync(path.join(dir, "turns", own + ".json"), JSON.stringify({ id: own, at: "2026-12-10T12:00:00.000Z", endedAt: "2026-12-10T12:01:00.000Z", text: "Sent on the project page", answer: "Done." }));
    writeFileSync(path.join(dir, "turns", shared + ".json"), JSON.stringify({ id: shared, at: "2026-12-10T13:00:00.000Z", endedAt: "2026-12-10T13:01:00.000Z", text: "Sent on the workspace view", answer: "Done too.", via: "workspace" }));
    expect(workspaceFeed(root, "museum").map(t => [t.projectId, t.text, t.answer])).toEqual([["p1", "Sent on the workspace view", "Done too."]]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
