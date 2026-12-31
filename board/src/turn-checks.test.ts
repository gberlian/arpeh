import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CheckService } from "./checks.ts";
import { boardTasks } from "./board-tasks.ts";
import { syncPlanCards } from "./plan-cards.ts";
import {
  projectRequirements,
  recordOutcomes,
  runRequirements,
  type CheckOutcome,
} from "./turn-checks.ts";

const fail = (name: string, output = "exit 1\nboom"): CheckOutcome => ({
  name,
  declaration: "check: run x",
  pass: false,
  output,
});
const pass = (name: string): CheckOutcome => ({
  name,
  declaration: "check: run x",
  pass: true,
  output: "exit 0",
});

test("a turn's checks are recorded with each one's last output line, and nothing else follows", () => {
  const state = recordOutcomes({}, "t1", [
    pass("A"),
    fail("B", "x\nTypeError at line 3"),
  ]);
  assert.equal(state.checked, "t1");
  assert.deepEqual(state.results, [
    { name: "A", pass: true, line: "exit 0" },
    { name: "B", pass: false, line: "TypeError at line 3" },
  ]);
  assert.ok(state.at);
  // The automatic next turn, the loop count and the owner question are gone (owner 6 Dec).
  assert.equal(Object.keys(state).sort().join(","), "at,checked,results");
});

test("the board never queues a turn on failure: the module exports no queue or decision path", async () => {
  const mod = (await import("./turn-checks.ts")) as Record<string, unknown>;
  for (const name of [
    "decideAfterTurn",
    "failureMessage",
    "yieldToOwner",
    "LOOP_LIMIT",
  ])
    assert.equal(mod[name], undefined, name);
});

test("a project's requirements are its result check and each card's check, recorded where the board shows checks", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "turn-checks-")),
    ray = "alpha",
    dir = path.join(root, ray);
  mkdirSync(path.join(dir, "docs"), { recursive: true });
  writeFileSync(path.join(dir, "docs", "fresh.md"), "x");
  writeFileSync(
    path.join(dir, "GOALS.md"),
    [
      "# alpha",
      "",
      "## 1. Ship it",
      "- **Result:** it ships",
      "- **Plan:**",
      "  - [~] * Write the page (session, 1h)",
      "    check: file docs/fresh.md younger 1h",
      "  - [ ] Draw the logo (session, 1h)",
      "    check: file docs/logo.png younger 1h",
      "  - [ ] Ask the owner (owner, 5m)",
      "    check: manual",
      "- **Check:** it ships",
      "  check: file docs/fresh.md younger 1h",
      "- **Now:** started.",
      "",
    ].join("\n"),
  );
  const checks = new CheckService(root, path.join(root, ".data"));
  // A plan line's check line moved into its card's script (once); the cards run as cards.
  assert.equal(syncPlanCards(root, ray), 3);
  const reqs = projectRequirements(root, ray, "1", checks);
  assert.deepEqual(
    reqs.map((r) => r.name),
    ["Result: Ship it", "Card: Write the page", "Card: Draw the logo"],
  );
  const out = await runRequirements(reqs);
  assert.deepEqual(
    out.map((o) => o.pass),
    [true, true, false],
  );
  assert.equal(checks.history(ray, "1").at(-1)?.status, "pass");
  assert.equal(
    boardTasks(root, ray, "1").find((task) => task.text === "Draw the logo")
      ?.verdict?.exit,
    1,
  );
  assert.deepEqual(projectRequirements(root, ray, "2", checks), []);
});

test("simultaneous turn batches share one worker, rotate fairly and survive a thrown check", async () => {
  let active = 0,
    peak = 0;
  const order: number[] = [];
  const turns = Array.from({ length: 15 }, (_, chat) =>
    runRequirements(
      [0, 1, 2].map((card) => ({
        name: String(card),
        declaration: "demo",
        async run() {
          peak = Math.max(peak, ++active);
          order.push(chat);
          await new Promise((done) => setTimeout(done, 2));
          active--;
          if (chat === 2 && card === 0) throw Error("interrupted");
          return { pass: card !== 1, output: String(chat) };
        },
      })),
    ),
  );
  const results = await Promise.all(turns);
  assert.equal(peak, 1);
  assert.equal(order.length, 45);
  assert.equal(new Set(order.slice(0, 15)).size, 15);
  for (const [i, row] of results.entries())
    assert.deepEqual(
      row.map((item) => item.pass),
      [i !== 2, false, true],
    );
});

import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { startTurnChecks, readTurnCheckState } from "./turn-checks.ts";

test("restart scans check equal clean revisions once but changed or dirty work separately", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "checks-restart-")),
    ray = "demo",
    project = randomUUID();
  try {
    const dir = path.join(root, ray),
      repo = path.join(dir, ".board", "projects", project, "repo");
    mkdirSync(repo, { recursive: true });
    writeFileSync(path.join(dir, "GOALS.md"), "# demo\n");
    writeFileSync(
      path.join(repo, "..", "project.json"),
      JSON.stringify({ id: project, title: "demo", expectations: [] }),
    );
    const git = (cwd: string, ...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=Demo", "-c", "user.email=demo@localhost", ...args],
        { cwd, stdio: "pipe" },
      );
    git(repo, "init", "-q", "-b", "main");
    writeFileSync(path.join(repo, "data"), "one\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "first");
    const task = randomUUID(),
      tasks = path.join(repo, "..", "tasks");
    mkdirSync(tasks, { recursive: true });
    writeFileSync(
      path.join(tasks, task + ".json"),
      JSON.stringify({
        id: task,
        at: new Date().toISOString(),
        project,
        text: "one",
        failures: [],
        script: "cat data; grep -q one data",
      }),
    );
    const chats = Array.from({ length: 4 }, (_, i) => {
      const id = randomUUID(),
        f = path.join(dir, ".board", "harness", "chats", id),
        co = path.join(f, "checkout");
      mkdirSync(path.join(f, "turns"), { recursive: true });
      git(repo, "worktree", "add", "-qb", "turn" + i, co);
      if (i > 1)
        writeFileSync(path.join(co, "data"), i === 2 ? "two\n" : "unsaved\n");
      if (i === 2) git(co, "commit", "-qam", "second");
      writeFileSync(
        path.join(f, "chat.json"),
        JSON.stringify({ id, projectId: project, branch: "turn" + i }),
      );
      writeFileSync(path.join(f, "turn-checks.json"), "{}");
      const turn = randomUUID();
      writeFileSync(
        path.join(f, "turns", turn + ".json"),
        JSON.stringify({
          id: turn,
          at: new Date().toISOString(),
          answer: "ready",
        }),
      );
      return { id, turn };
    });
    const watcher = startTurnChecks(
      root,
      new CheckService(root, path.join(root, ".data")),
      60000,
    )!;
    const states = () =>
      chats.map(({ id }) => readTurnCheckState(root, ray, id));
    watcher.tick();
    watcher.tick();
    const end = Date.now() + 12000;
    while (
      Date.now() < end &&
      states().some((s, i) => s?.checked !== chats[i]!.turn)
    )
      await new Promise((done) => setTimeout(done, 25));
    watcher.stop();
    assert.deepEqual(
      states().map((s) => s?.results?.[0]?.line),
      ["one", "one", "two", "unsaved"],
    );
    assert.deepEqual(
      states().map((s) => s?.results?.[0]?.pass),
      [true, true, false, false],
    );
    assert.equal(
      JSON.parse(readFileSync(path.join(tasks, task + ".json"), "utf8")).runs
        .length,
      3,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
