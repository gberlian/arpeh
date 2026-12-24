import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDeliveryProject } from "./delivery-projects.ts";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";
import { publishedServices } from "./published-services.ts";
import { projectAgentContext } from "./project-agent-context.ts";

const git = (cwd: string, ...args: string[]) => Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe" }).stdout.toString().trim();

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-published-"));
  const ws = path.join(root, "gamedev"), repo = path.join(root, "code", "scrapjaw"), records = path.join(root, "published");
  mkdirSync(ws, { recursive: true }); mkdirSync(repo, { recursive: true }); mkdirSync(records);
  writeFileSync(path.join(ws, "GOALS.md"), "# gamedev\n\n**Ultimate Vision:** games\n**Ultimate Purpose:** play\n");
  git(repo, "init", "-q", "-b", "main");
  for (const name of ["first", "second"]) { writeFileSync(path.join(repo, name), name); git(repo, "add", "."); git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", name); }
  const live = git(repo, "rev-parse", "HEAD~1");
  const id = crypto.randomUUID();
  createDeliveryProject(root, "gamedev", { id, title: "scrapjaw", expectations: "build scrapjaw" }, repo);
  writeFileSync(path.join(records, "scrapjaw.arpeh.xyz.json"), JSON.stringify({ host: "scrapjaw.arpeh.xyz", workspace: "gamedev", project: id, repository: repo, commit: live, publishedAt: "2026-12-20T10:00:00Z", runs: "server" }));
  process.env.ARPEH_PUBLISHED_DIRS = records;
  return { root, id, live, done: () => { delete process.env.ARPEH_PUBLISHED_DIRS; rmSync(root, { recursive: true, force: true }); } };
}

test("a published project's agent context names its public address, the live version and that main is ahead", () => {
  const f = fixture();
  try {
    const context = projectAgentContext(f.root, "gamedev", f.id);
    const line = context.split("\n").find(l => l.includes("https://scrapjaw.arpeh.xyz/")) ?? "";
    console.log(line);
    expect(line).toContain("live version " + f.live.slice(0, 7));
    expect(line).toContain("behind");
    expect(context).toContain("Publishes automatically: once a finished change's tests pass");
  } finally { f.done(); }
});

// Owner 23 Dec: finished changes publish by themselves, and never twice where a release process already does it.
test("a project publishes automatically, except where its own release process does, whose last failure is shown", async () => {
  const f = fixture(), logs = path.join(f.root, "logs"), last = path.join(logs, "scrapjaw-release", "last.json");
  mkdirSync(path.dirname(last), { recursive: true });
  process.env.ARPEH_RELEASE_LOGS = logs;
  const site = async () => (await (await handleDeliveryProjects(new Request("http://127.0.0.1/api/rays/gamedev/projects"), f.root, ["gamedev"], true))!.json()).projects.find((p: { id: string }) => p.id === f.id).published[0];
  try {
    expect((await site()).release).toBeUndefined();
    writeFileSync(last, JSON.stringify({ result: "refused", reason: "Not released: tests fail", commit: "abc" }));
    const context = projectAgentContext(f.root, "gamedev", f.id);
    expect(context).toContain("Never publish it yourself. Its last release failed: Not released: tests fail");
    expect(context).not.toContain("Publishes automatically: once");
    writeFileSync(last, JSON.stringify({ result: "released", reason: "already live" }));
    expect(projectAgentContext(f.root, "gamedev", f.id)).toContain("Its last release succeeded.");
  } finally { delete process.env.ARPEH_RELEASE_LOGS; f.done(); }
});

test("the board's project list shows a project whose live version is older than main as behind", async () => {
  const f = fixture();
  try {
    const res = await handleDeliveryProjects(new Request("http://127.0.0.1/api/rays/gamedev/projects"), f.root, ["gamedev"], true);
    const project = (await res!.json()).projects.find((p: { id: string }) => p.id === f.id);
    const site = project.published[0];
    console.log(site.host, "live", site.commit.slice(0, 7), site.state, site.behindBy, "commit newer on main");
    expect(site.state).toBe("behind");
    expect(site.behindBy).toBe(1);
  } finally { f.done(); }
});

test('a published app becomes a live service of its project from the record alone', async () => {
  const f = fixture();
  try {
    const asked: string[] = [];
    const up = await publishedServices(f.root, 'gamedev', async url => { asked.push(url); return { status:'running', http:200, issue:null }; });
    expect(asked).toEqual(['https://scrapjaw.arpeh.xyz/']);
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ project:f.id, site:'scrapjaw.arpeh.xyz', status:'running', http:200, commit:f.live, version:'behind', behindBy:1 });
    expect(JSON.stringify(up)).not.toContain(f.root);
    const down = await publishedServices(f.root, 'gamedev', async () => ({ status:'unavailable', http:null, issue:'The address did not answer.' }));
    expect(down[0]!.status).toBe('unavailable');
    expect(await publishedServices(f.root, 'other', async () => { throw Error('not asked'); })).toEqual([]);
  } finally { f.done(); }
});
