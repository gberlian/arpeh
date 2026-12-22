import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { boardProjects, projectRepository } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import { ensureWorkspaceAgent, prepareProjectCheckout } from "./project-chats.ts";
import { projectChatTools } from "./project-chat-agent.tsx";

test("project_create uses an existing repository only for the workspace agent in an owner turn", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-create-repo-")));
  const repo = path.join(root, "outside", "lib");
  try {
    await createNewProject(root, { name: "team", mission: "Libraries", provider: "codex" }, { testConnection: async () => ({ ok: true, model: "test", detail: "" }) });
    mkdirSync(repo, { recursive: true });
    const g = (...a: string[]) => spawnSync("git", a, { cwd: repo, encoding: "utf8" });
    g("init", "-q", "-b", "master"); writeFileSync(path.join(repo, "a.txt"), "x");
    g("add", "."); g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "first");
    const head = g("rev-parse", "HEAD").stdout;
    const agent = await ensureWorkspaceAgent(root, "team");
    const checkout = await prepareProjectCheckout(root, "team", agent);
    const owner = projectChatTools(root, "team", checkout, undefined, agent, { repoFolder: null, ownerAccess: true });
    const made = await owner({ name: "project_create", id: "1", args: { title: "Lib", repository: repo } });
    expect(made.isError).toBeFalsy();
    const lib = boardProjects(root, "team").find(p => p.title === "Lib")!;
    expect(projectRepository(root, "team", lib.id)).toBe(repo);
    expect(g("rev-parse", "HEAD").stdout).toBe(head);
    const other = projectChatTools(root, "team", checkout, undefined, agent, { repoFolder: null });
    const refused = await other({ name: "project_create", id: "2", args: { title: "Lib2", repository: repo } });
    expect(refused.isError).toBe(true);
    expect(boardProjects(root, "team").some(p => p.title === "Lib2")).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
