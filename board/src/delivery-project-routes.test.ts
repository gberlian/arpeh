import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDeliveryProject, projectRepository } from "./delivery-projects.ts";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";
import { mergeAgentBranch } from "./harness/agent-merge.ts";

test("the owner can choose an existing custom main branch", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "custom-main-")), ray = "test", ws = path.join(root, ray);
  try {
    mkdirSync(ws); writeFileSync(path.join(ws, "GOALS.md"), "# Workspace\n");
    const project = createDeliveryProject(root, ray, { id:crypto.randomUUID(), title:"Repo test", expectations:"Work" });
    const repo = projectRepository(root, ray, project.id)!;
    const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding:"utf8" }).trim();
    git(repo, "branch", "release/next");
    const checkedOut = git(repo, "branch", "--show-current"), originalHead = git(repo, "rev-parse", "HEAD");
    const work = path.join(root, "agent");
    git(repo, "worktree", "add", "-qb", "agent", work, "release/next");
    writeFileSync(path.join(work, "agent.txt"), "custom branch work\n");
    git(work, "add", "agent.txt"); git(work, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "Work on release");
    const url = "http://localhost/api/rays/" + ray + "/projects/" + project.id + "/code";
    const pick = async (mainBranch: string, trusted: boolean) => (await handleDeliveryProjects(new Request(url, { method:"POST", body:JSON.stringify({ mainBranch }) }), root, [ray], trusted))!;
    expect((await pick("release/next", false)).status).toBe(403);
    expect((await pick("not-a-branch", true)).status).toBe(400);
    expect(await (await pick("release/next", true)).json()).toEqual({ mainBranch:"release/next" });
    const merge = await mergeAgentBranch({ repo, checkout:work, project:project.id, summary:"Test", mainBranch:"release/next" });
    expect(merge.status).toBe("merged");
    const result = await (await handleDeliveryProjects(new Request(url), root, [ray], true))!.json();
    expect(result.repo.mainBranch).toBe("release/next");
    expect(result.repo.commits[0].subject).toBe("Work on release");
    expect(git(repo, "branch", "--show-current")).toBe(checkedOut);
    expect(git(repo, "rev-parse", "HEAD")).toBe(originalHead);
    expect(git(repo, "show", "release/next:agent.txt")).toBe("custom branch work");
  } finally { rmSync(root, { recursive:true, force:true }); }
});
