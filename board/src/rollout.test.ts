import { expect, test } from "bun:test";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  boardFolder,
  git,
  liveCheck,
  rollout,
  rolloutEnv,
} from "../../scripts/rollout/ready.ts";

/** A temporary GitHub and board folder; the holds and restarts are fake, the git pushes and check processes are real. */
function place() {
  const dir = mkdtempSync(path.join(tmpdir(), "rollout-")),
    bare = path.join(dir, "github.git"),
    repo = path.join(dir, "board");
  git(dir, "init", "-q", "--bare", bare);
  git(dir, "clone", "-q", bare, repo);
  git(repo, "config", "user.email", "t@t");
  git(repo, "config", "user.name", "t");
  const commit = (name: string) => {
    writeFileSync(path.join(repo, name), name);
    git(repo, "add", ".");
    git(repo, "commit", "-qm", name);
    git(repo, "push", "-q", "origin", "HEAD:refs/heads/master");
    return git(repo, "rev-parse", "HEAD").out;
  };
  const ready = () =>
    git(bare, "rev-parse", "-q", "--verify", "refs/heads/server-ready").out;
  const file = (name: string, code: string) => {
    const f = path.join(dir, name + ".ts");
    writeFileSync(f, code);
    return f;
  };
  const roll = async (
    sha: string,
    check: string,
    more: Partial<Parameters<typeof rollout>[0]> = {},
    limit = 20_000,
  ) => {
    let text = "",
      released = false;
    const result = await rollout({
      repo,
      commit: sha,
      what: "a test",
      retryMs: 1,
      async hold() {},
      async restart() {
        return "42";
      },
      check: () => liveCheck(check, [], dir, limit),
      async release() {
        released = true;
      },
      async report(t) {
        text = t;
      },
      ...more,
    });
    return { ...result, text, released };
  };
  const pass = file("pass", "console.log('LIVE CHECK PASSED');");
  return { dir, bare, repo, commit, ready, file, roll, pass };
}

test("a passing live check moves server-ready to that commit; a failed, skipped or unfinished one never does", async () => {
  const t = place(),
    one = t.commit("one");
  const first = await t.roll(one, t.pass);
  expect(first.marked).toBe(true);
  expect(t.ready()).toBe(one);
  expect(first.text).toContain("server-ready points at " + one);
  const two = t.commit("two");
  const cases: [string, string, number?][] = [
    [
      "FAILED",
      t.file("fail", "console.log('LIVE CHECK PASSED'); process.exit(1);"),
    ],
    ["SKIPPED", path.join(t.dir, "missing.ts")],
    ["SKIPPED", t.file("empty", "")],
    [
      "NOT FINISHED",
      t.file(
        "hang",
        "console.log('LIVE CHECK PASSED'); await Bun.sleep(60_000);",
      ),
      1500,
    ],
  ];
  for (const [result, check, limit] of cases) {
    const r = await t.roll(two, check, {}, limit);
    expect(r.marked).toBe(false);
    expect(r.text).toContain(
      "Live Chrome check: " + result + ". NOT marked ready",
    );
    expect(t.ready()).toBe(one);
  }
  const stopped = await t.roll(two, t.pass, {
    async restart() {
      throw Error("the board did not come up.");
    },
  });
  expect(stopped.released).toBe(true);
  expect(stopped.text).toContain("NOT marked ready");
  expect(t.ready()).toBe(one);
  expect((await t.roll(two, t.pass)).marked).toBe(true);
  expect(t.ready()).toBe(two);
  const rows = readFileSync(path.join(t.repo, ".git/rollouts.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  expect(rows.filter((r) => r.marked).map((r) => r.commit)).toEqual([one, two]);
  expect(rows).toHaveLength(7);
}, 40_000);

test("server-ready gets only the commit the board ran, never goes back, is never forced, and a failed push is reported", async () => {
  const t = place(),
    one = t.commit("one"),
    two = t.commit("two");
  expect((await t.roll(one, t.pass)).text).toContain(
    "NOT marked ready for the server: the board folder held " + two,
  );
  expect(t.ready()).toBe("");
  const during = await t.roll(two, t.pass, {
    async check() {
      t.commit("three");
      return "PASSED";
    },
  });
  expect(during.marked).toBe(false);
  expect(t.ready()).toBe("");
  const three = git(t.repo, "rev-parse", "HEAD").out;
  writeFileSync(path.join(t.repo, "one"), "half-built");
  expect((await t.roll(three, t.pass)).text).toContain(
    "with uncommitted changes",
  );
  git(t.repo, "checkout", "-q", "--", ".");
  expect((await t.roll(three, t.pass)).marked).toBe(true);
  git(t.repo, "reset", "-q", "--hard", one);
  const back = await t.roll(one, t.pass);
  expect(back.text).toContain("the push of server-ready failed");
  expect(t.ready()).toBe(three);
  git(t.repo, "reset", "-q", "--hard", three);
  git(t.repo, "remote", "set-url", "origin", path.join(t.dir, "gone.git"));
  const gone = await t.roll(three, t.pass);
  expect(gone.marked).toBe(false);
  expect(gone.text).toContain("the push of server-ready failed");
}, 40_000);

test("the rollout uses the folder the board runs from, not another folder of the same repository", async () => {
  const t = place();
  t.commit("one");
  const linked = path.join(t.dir, "linked");
  expect(git(t.repo, "worktree", "add", "-q", "-b", "live", linked).ok).toBe(
    true,
  );
  const server = Bun.spawn(
    [
      process.execPath,
      t.file(
        "serve",
        "const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('ok') }); console.log(s.port);",
      ),
    ],
    { cwd: linked, stdout: "pipe" },
  );
  try {
    const { value } = await server.stdout.getReader().read();
    expect(boardFolder(Number(new TextDecoder().decode(value)))).toBe(
      realpathSync(linked),
    );
  } finally {
    server.kill();
    await server.exited;
  }
}, 20_000);

test("a Mac-only rollout restarts, checks and reports without marking the version for the server", async () => {
  const t = place(),
    one = t.commit("one");
  const r = await t.roll(one, t.pass, { macOnly: true });
  expect(r.text).toContain(
    "Live Chrome check: PASSED. NOT marked ready for the server: this version is live on the Mac only",
  );
  expect(r.marked).toBe(false);
  expect(t.ready()).toBe("");
  expect((await t.roll(one, t.pass)).marked).toBe(true);
  expect(t.ready()).toBe(one);
}, 20_000);

test("a release installs the packages its lock file names, and a failed install says so", async () => {
  const { installPackages } = await import("../../scripts/rollout/ready.ts");
  const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } =
    await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(tmpdir() + "/release-packages-");
  const write = (file: string, value: object) =>
    writeFileSync(dir + "/" + file, JSON.stringify(value));
  try {
    mkdirSync(dir + "/ear");
    write("ear/package.json", { name: "ear", version: "1.0.0" });
    write("package.json", { name: "b", dependencies: { ear: "file:./ear" } });
    Bun.spawnSync([process.execPath, "install"], { cwd: dir });
    rmSync(dir + "/node_modules", { recursive: true });
    installPackages(dir);
    expect(
      JSON.parse(readFileSync(dir + "/node_modules/ear/package.json", "utf8"))
        .version,
    ).toBe("1.0.0");
    write("package.json", { name: "b", dependencies: {} });
    expect(() => installPackages(dir)).toThrow("could not be installed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);

// 1 Jan: a chat started after a release had no board address, so its requirement checks could not open their page.
test("a reply started by a rollout's report gets the board's address and workspace folder, not the asking turn's own settings", () => {
  const env = rolloutEnv(
    {
      HOME: "/home/t",
      APETOWN_BOARD_URL: "http://127.0.0.1:1",
      APETOWN_CLAUDE_SUBSCRIPTION: "other",
      CLAUDE_CONFIG_DIR: "/other",
      BGR_RUN_ID: "x",
      ARPEH_COMMAND: "x",
    },
    { root: "/workspaces", base: "http://127.0.0.1:5197" },
  );
  expect(env).toEqual({
    HOME: "/home/t",
    APETOWN_WORKSPACE_ROOT: "/workspaces",
    APETOWN_BOARD_URL: "http://127.0.0.1:5197",
  });
});
