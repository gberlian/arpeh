import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { projectRepos, pullRepo, remoteWebUrl, repoRemote, repoSync } from "./repos-tab.ts";

const g = (dir: string, ...a: string[]) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
test("Repos tab lists the project folder and its README repos with commits and uncommitted files", () => {
  const root = mkdtempSync(path.join(tmpdir(), "repos-tab-")), rays = path.join(root, "rays"), code = path.join(root, "code");
  const ray = path.join(rays, "alpha"), repo = path.join(code, "lib");
  for (const d of [ray, repo]) { mkdirSync(d, { recursive: true }); g(d, "init", "-q"); g(d, "config", "user.email", "t@t"); g(d, "config", "user.name", "t"); }
  writeFileSync(path.join(ray, "README.md"), `# alpha\n\n## Repos\n\n| Repo | What |\n|---|---|\n| \`${repo}\` | library |\n`);
  g(ray, "add", "README.md"); g(ray, "commit", "-qm", "first");
  writeFileSync(path.join(repo, "a.txt"), "1"); g(repo, "add", "a.txt"); g(repo, "commit", "-qm", "lib commit");
  writeFileSync(path.join(repo, "b.txt"), "dirty");
  const rows = projectRepos(rays, "alpha", code);
  expect(rows.map(r => r.name)).toEqual(["alpha", "lib"]);
  expect(rows[0].commits[0].subject).toBe("first");
  expect(rows[1].commits[0].subject).toBe("lib commit");
  expect(rows[1].dirty).toBe(1);
  expect(projectRepos(rays, "../x", code)).toEqual([]);
});

test("the Repo tab links the remote, counts the commits behind it and Pull brings them in", async () => {
  expect(remoteWebUrl("git@github.com:acme/app.git")).toBe("https://github.com/acme/app");
  expect(remoteWebUrl("https://github.com/acme/app.git")).toBe("https://github.com/acme/app");
  expect(remoteWebUrl("ssh://git@gitlab.com/acme/app")).toBe("https://gitlab.com/acme/app");
  expect(remoteWebUrl("ssh://root@10.0.0.1/srv/git/app.git")).toBe("");
  expect(remoteWebUrl("/srv/git/app.git")).toBe("");
  const root = mkdtempSync(path.join(tmpdir(), "repo-pull-")), bare = path.join(root, "remote.git"), a = path.join(root, "a"), b = path.join(root, "b");
  spawnSync("git", ["init", "-q", "--bare", bare]);
  const commit = (name: string) => { writeFileSync(path.join(a, name + ".txt"), name); g(a, "add", "."); g(a, "commit", "-qm", name); g(a, "push", "-q", "origin", "HEAD:main"); };
  for (const d of [a, b]) { spawnSync("git", ["clone", "-q", bare, d]); g(d, "config", "user.email", "t@t"); g(d, "config", "user.name", "t"); g(d, "checkout", "-q", "-B", "main"); }
  commit("one");
  expect(await repoRemote(b)).toEqual({ name: "origin", url: bare, web: "" });
  expect((await pullRepo(b)).note).toBe("Pulled 1 commit from origin/main.");
  commit("two"); commit("three");
  g(b, "fetch", "-q", "origin");
  expect(await repoSync(b, "origin", "main")).toEqual({ ahead: 0, behind: 2 });
  expect(await pullRepo(b, "main")).toEqual({ updated: true, commits: 2, note: "Pulled 2 commits from origin/main." });
  expect(g(b, "log", "-1", "--format=%s").stdout.trim()).toBe("three");
  expect((await pullRepo(b)).note).toBe("Already up to date with origin/main.");
  writeFileSync(path.join(b, "own.txt"), "own"); g(b, "add", "."); g(b, "commit", "-qm", "own"); commit("four");
  await expect(pullRepo(b)).rejects.toThrow("Not pulled: main has commits or uncommitted changes that origin/main does not.");
  expect(g(b, "log", "-1", "--format=%s").stdout.trim()).toBe("own");
});
