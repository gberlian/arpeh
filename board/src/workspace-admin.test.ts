import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { addBoardTask, boardTasks } from "./board-tasks.ts";
import { boardProjects, createDeliveryProject } from "./delivery-projects.ts";
import { createNewProject } from "./new-project.ts";
import { askDecision } from "./harness/board-tools.ts";
import { enableDeliveryAgent, ensureWorkspaceAgent, listProjectChats, checkoutPath } from "./harness/project-chats.ts";
import { projectChatTools } from "./harness/project-chat-agent.tsx";
import { finishPendingRename, renameWorkspace, workspaceAlias } from "./workspace-admin.ts";
import { listProjects, projectNames } from "./projects.ts";

const ok = async () => ({ ok: true, model: "test", detail: "" });
const clean = (dir: string) => spawnSync("git", ["status", "--porcelain"], { cwd: dir }).status === 0;

test("the workspace agent renames its workspace, moves a project and deletes one only with its confirmed name", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-ws-admin-"))), home = path.join(root, ".home");
  const before = process.env.APETOWN_HOME; process.env.APETOWN_HOME = home;
  try {
    for (const name of ["velenia", "other"]) await createNewProject(root, { name, mission: "Voice agents", provider: "codex" }, { testConnection: ok });
    const site = createDeliveryProject(root, "velenia", { id: randomUUID(), title: "Site", purpose: "Show it" });
    const old = createDeliveryProject(root, "velenia", { id: randomUUID(), title: "Old" });
    addBoardTask(root, "velenia", site.id, { id: randomUUID(), text: "The site loads" });
    const siteChat = await enableDeliveryAgent(root, "velenia", site);
    askDecision(path.join(root, "velenia"), { title: "Colour", question: "Which?", options: JSON.stringify([{ key: "a", label: "A" }]) }, site.id, siteChat.id);
    const agent = await ensureWorkspaceAgent(root, "velenia");
    const run = projectChatTools(root, "velenia", checkoutPath(root, "velenia", agent.id), undefined, agent, { repoFolder: null });

    // Delete: refused without the confirmed name, done with it.
    expect((await run({ name: "project_delete", id: "1", args: { project: "Old", confirm: "yes" } })).isError).toBe(true);
    expect((await run({ name: "project_delete", id: "2", args: { project: "Old", confirm: "Old" } })).isError).toBeFalsy();
    expect(boardProjects(root, "velenia").some(p => p.id === old.id)).toBe(false);

    // Rename: asked during the turn, done when it ends; logins, chats and the old address follow.
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, "team-accounts.json"), JSON.stringify([{ id: "x", name: "Igor", username: "igor", workspace: "velenia", passwordHash: "h", mustChange: false, sessions: [] }]));
    writeFileSync(path.join(root, "velenia", ".board", "settings.json"), JSON.stringify({ displayName: "velenie" }));
    const asked = await run({ name: "workspace_rename", id: "3", args: { name: "voice-agents" } });
    expect(asked.isError).toBeFalsy();
    expect(finishPendingRename(root, "velenia")).toBe("voice-agents");
    expect(projectNames(root)).toContain("voice-agents");
    expect(projectNames(root)).not.toContain("velenia");
    expect(workspaceAlias(root, "velenia")).toBe("voice-agents");
    const shown = listProjects(root, []).map(w => w.name);
    expect(shown).toContain("voice-agents");
    expect(shown).not.toContain("velenie");
    expect(JSON.parse(readFileSync(path.join(home, "team-accounts.json"), "utf8"))[0].workspace).toBe("voice-agents");
    expect((await ensureWorkspaceAgent(root, "voice-agents")).id).toBe(agent.id);
    expect(clean(checkoutPath(root, "voice-agents", agent.id))).toBe(true);
    expect(clean(checkoutPath(root, "voice-agents", siteChat.id))).toBe(true);

    // Move: code, cards, chat, decision and Result go to the other workspace.
    const renamed = await ensureWorkspaceAgent(root, "voice-agents");
    const run2 = projectChatTools(root, "voice-agents", checkoutPath(root, "voice-agents", renamed.id), undefined, renamed, { repoFolder: null });
    const moved = await run2({ name: "project_move", id: "4", args: { project: "Site", workspace: "other" } });
    expect(moved.isError).toBeFalsy();
    expect(String(moved.content)).toContain("1 decisions");
    expect(boardProjects(root, "other").some(p => p.id === site.id)).toBe(true);
    expect(boardProjects(root, "voice-agents").some(p => p.id === site.id)).toBe(false);
    expect(boardTasks(root, "other", site.id).map(t => t.text)).toEqual(["The site loads"]);
    expect(listProjectChats(root, "other").some(c => c.projectId === site.id)).toBe(true);
    expect(clean(checkoutPath(root, "other", siteChat.id))).toBe(true);
    expect(existsSync(path.join(root, "other", "decisions", "pending"))).toBe(true);
    expect((await run2({ name: "project_move", id: "5", args: { project: "Site", workspace: "server" } })).isError).toBe(true);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME; else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("a renamed workspace shows its new name in the board's workspace list, not its old display name", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-ws-rename-"))), home = path.join(root, ".home");
  const before = process.env.APETOWN_HOME; process.env.APETOWN_HOME = home;
  try {
    await createNewProject(root, { name: "velenia", mission: "Voice agents", provider: "codex" }, { testConnection: ok });
    writeFileSync(path.join(root, "velenia", ".board", "settings.json"), JSON.stringify({ displayName: "velenie" }));
    renameWorkspace(root, "velenia", "voice-agents");
    const shown = listProjects(root, []).map(w => w.ray + " shows as " + w.name);
    console.log(shown.join("; "));
    expect(shown).toEqual(["voice-agents shows as voice-agents"]);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME; else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
