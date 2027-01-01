// A card is Passing only when its check ran and passed (owner 7 Dec: GOALS.md cards ticked [x] with no check showed in
// Passing on the CNC workspace). Every place that sorts cards uses card-lane.ts; these tests pin the rule and its users.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  CARD_LANE_JS,
  cardLane,
  cardLaneWord,
  checkLine,
  taskLane,
  taskResult,
  taskWord,
} from "./card-lane.ts";
import { syncPlanCards } from "./plan-cards.ts";
import {
  boardTasks,
  saveBoardTask,
  taskColumn,
  type BoardTask,
} from "./board-tasks.ts";
import { cardCheckId } from "./checks.ts";
import { boardStatus } from "./harness/board-status.ts";
import { listProjects } from "./projects.ts";

const task = (extra: Partial<BoardTask>): BoardTask => ({
  id: "t",
  project: "p",
  text: "A requirement",
  at: "2026-12-07T00:00:00Z",
  failures: [],
  ...extra,
});
const verdict = (exit: number) => ({
  at: "2026-12-07T00:00:00Z",
  exit,
  output: exit ? "FAIL: no" : "PASS: yes",
});

test("a task is Passing only when its check script ran and passed", () => {
  assert.equal(taskLane(task({})), "unknown");
  assert.equal(
    taskLane(task({ script: "x" })),
    "unknown",
    "a check that never ran",
  );
  assert.equal(taskLane(task({ script: "x", verdict: verdict(0) })), "passing");
  assert.equal(taskLane(task({ script: "x", verdict: verdict(1) })), "failing");
  // The owner added detail: the script is cleared and written again, so the old pass no longer counts.
  assert.equal(taskLane(task({ verdict: verdict(0) })), "unknown");
  assert.equal(
    taskLane(task({ verdict: verdict(1) })),
    "failing",
    "the last check failed",
  );
  assert.equal(taskColumn(task({ verdict: verdict(0) })), "Not known");
  assert.equal(taskColumn(task({ script: "x", verdict: verdict(0) })), "Works");
});

test("a stopped check is Not known, whatever an older run said, and gives the date of that run", () => {
  const error = "The check ran longer than 40 s and was stopped.";
  const old = (exit: number) => ({
    at: "2026-12-07T12:00:00Z",
    exit,
    output: "ok",
  });
  const page = new Function(
    CARD_LANE_JS + "; return { taskLane, taskWord, taskResult };",
  )();
  for (const use of [{ taskLane, taskWord, taskResult }, page]) {
    assert.equal(
      use.taskLane(task({ script: "x", error, verdict: old(0) })),
      "unknown",
    );
    assert.equal(
      use.taskLane(task({ script: "x", error, verdict: old(1) })),
      "unknown",
    );
    assert.equal(
      use.taskWord(task({ script: "x", error, verdict: old(0) })),
      error + " It last passed on 7 Dec.",
    );
    assert.equal(
      use.taskResult(task({ script: "x", error, verdict: old(1) })),
      error + " It last failed on 7 Dec.",
    );
    assert.equal(use.taskWord(task({ script: "x", error })), error);
  }
  assert.equal(
    taskColumn(task({ script: "x", error, verdict: old(0) })),
    "Not known",
  );
  assert.equal(
    taskLane(task({ error: "model down" })),
    "unknown",
    "a check that could not be written is no check",
  );
});

test("only the plain words of a test and no earlier pass read Not built yet", () => {
  const plan = "Open the page and see the price.";
  const page = new Function(
    CARD_LANE_JS + "; return { taskLane, taskWord };",
  )();
  for (const use of [{ taskLane, taskWord }, page]) {
    assert.equal(use.taskLane(task({ plan })), "unbuilt");
    assert.equal(use.taskWord(task({ plan })), plan);
    assert.equal(
      use.taskLane(task({ plan, worked: "2026-12-07T12:00:00Z" })),
      "unknown",
      "it worked once",
    );
    assert.equal(
      use.taskLane(task({ plan, script: "x", verdict: verdict(1) })),
      "failing",
      "a real test failed",
    );
    assert.equal(use.taskWord(task({})), "Nobody has said yet how to test it.");
  }
});

test("a GOALS.md card ticked done without a check stays in the Inbox as Done · no check", () => {
  assert.equal(cardLane({}), "inbox");
  assert.equal(cardLaneWord({ mark: "x" }), "Done · no check");
  assert.equal(
    cardLane({ check: "check: run bun t.ts", checkStatus: null }),
    "inbox",
    "a check that never ran",
  );
  assert.equal(
    cardLaneWord({
      mark: "x",
      check: "check: run bun t.ts",
      checkStatus: null,
    }),
    "Done · check not run",
  );
  assert.equal(
    cardLane({ check: "check: run bun t.ts", checkStatus: "pass" }),
    "passing",
  );
  assert.equal(
    cardLane({ check: "check: run bun t.ts", checkStatus: "fail" }),
    "failing",
  );
  assert.equal(
    cardLane({ checkStatus: "pass" }),
    "inbox",
    "a status without a check line is not a check",
  );
  assert.equal(cardLaneWord({ mark: " " }), "");
  assert.equal(
    cardLaneWord({
      mark: "x",
      check: "check: run bun t.ts",
      checkStatus: "pass",
    }),
    "",
  );
});

test("the page scripts embed the same functions and they agree", () => {
  const page = new Function(
    CARD_LANE_JS + "\nreturn { taskLane, cardLane, cardLaneWord };",
  )();
  const tasks = [
    task({}),
    task({ verdict: verdict(0) }),
    task({ script: "x", verdict: verdict(0) }),
    task({ script: "x", verdict: verdict(1) }),
  ];
  for (const t of tasks) assert.equal(page.taskLane(t), taskLane(t));
  const cards = [
    { mark: "x" },
    { mark: "x", check: "c", checkStatus: "pass" },
    { mark: " ", check: "c", checkStatus: "fail" },
    { mark: "x", check: "c" },
  ];
  for (const c of cards) {
    assert.equal(page.cardLane(c), cardLane(c));
    assert.equal(page.cardLaneWord(c), cardLaneWord(c));
  }
});

test("plan lines become cards once; board_status and the projects list never count a tick as a pass", () => {
  const root = mkdtempSync(path.join(tmpdir(), "card-lane-"));
  const home = process.env.APETOWN_HOME;
  try {
    const ray = "cnc",
      dataDir = path.join(root, ".data");
    mkdirSync(path.join(root, ray), { recursive: true });
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      path.join(root, ray, "GOALS.md"),
      [
        "# cnc",
        "",
        "**Ultimate Vision:** a machine",
        "",
        "## 1. Report for the buyer",
        "- **Result:** the buyer has a report.",
        "- **Plan:**",
        "  - [x] Formulas render in the book",
        "  - [x] Parts checked against the model",
        "    check: run bun parts.ts",
        "  - [x] Presentation starts with one command",
        "    check: run bun present.ts",
        "  - [ ] Send the series",
        "- **Check:**",
        "  check: manual",
        "- **Now:** writing.",
        "",
      ].join("\n"),
    );
    const record = (status: "pass" | "fail") => ({
      at: new Date().toISOString(),
      status,
      source: "run",
      output: "",
      lastLine: "",
      durationMs: 1,
    });
    writeFileSync(
      path.join(dataDir, "checks-history.json"),
      JSON.stringify({
        version: 1,
        attempts: {},
        goals: {
          [ray + "/" + cardCheckId("1", "Parts checked against the model")]: [
            record("pass"),
          ],
          [ray +
          "/" +
          cardCheckId("1", "Presentation starts with one command")]: [
            record("fail"),
          ],
        },
      }),
    );
    process.env.APETOWN_HOME = dataDir;
    // The plan lines are moved to cards once; board_status then lists them as cards, by their check, never their tick.
    assert.equal(syncPlanCards(root, ray), 4);
    assert.equal(syncPlanCards(root, ray), 0, "never twice");
    const status = boardStatus(root, ray, "1");
    const section = (name: string) =>
      status.split("## ").find((part) => part.startsWith(name)) ?? "";
    assert.match(
      section("Not known"),
      /Formulas render in the book — Nobody has said yet how to test it/,
    );
    assert.match(
      section("Not known"),
      /Send the series — Nobody has said yet how to test it/,
    );
    assert.match(
      section("Not known"),
      /Parts checked against the model — The test has not run yet/,
    );
    assert.doesNotMatch(section("Works"), /Formulas/);
    assert.doesNotMatch(status, /plan card/);

    // The projects list counts the cards, by their own check: a tick alone never counts as passing.
    const parts = boardTasks(root, ray, "1").find((t) =>
      t.text.startsWith("Parts"),
    )!;
    saveBoardTask(root, ray, {
      ...parts,
      verdict: { at: new Date().toISOString(), exit: 0, output: "ok" },
    });
    const rows = listProjects(root, [], Date.now(), true);
    const result = rows.find((row) => row.ray === ray)?.results[0];
    assert.equal(result?.passing, 1);
    assert.equal(result?.total, 4);
  } finally {
    if (home === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = home;
    rmSync(root, { recursive: true, force: true });
  }
});

test("a card without a result says where its check stands in plain words, never Queued", () => {
  assert.equal(taskWord(task({})), "Nobody has said yet how to test it.");
  assert.equal(taskWord(task({ script: "x" })), "The test has not run yet.");
  assert.equal(taskWord(task({ script: "x", verdict: verdict(0) })), "");
  assert.equal(
    taskWord(task({ error: "model down" })),
    "The test could not be written.",
  );
  assert.equal(
    taskWord(task({ script: "x", error: "no verdict" })),
    "no verdict.",
  );
  assert.equal(
    taskWord(task({ question: "Which page?", error: "Which page?" })),
    "The test could not be written.",
  );
  const page = new Function(CARD_LANE_JS + "\nreturn { taskWord };")();
  assert.equal(page.taskWord(task({})), "Nobody has said yet how to test it.");
});

test("a card's line under its title: a test count when it passed, the telling line when it failed, never a banner", () => {
  const bunPass =
    "bun test v1.4.3 (c6da4a4d3)\n\ntest\a.test.ts:\n(pass) one [2.23ms]\n\n 217 pass\n 0 fail\n 15 expect() calls\nRan 217 tests across 38 files. [746.00ms]";
  assert.equal(checkLine(bunPass, true), "217 tests pass");
  assert.equal(
    checkLine(
      "TAP version 13\nok 1 - x\n1..27\n# tests 27\n# pass 27\n# fail 0",
      true,
    ),
    "27 tests pass",
  );
  assert.equal(
    checkLine("bun test v1.4.3 (c6da4a4d3)\n\n 1 pass\n 0 fail", true),
    "1 test passes",
  );
  assert.equal(checkLine("", true), "");
  assert.equal(
    checkLine("built in 120 ms", true),
    "built in 120 ms",
    "no count: what the check printed",
  );
  assert.equal(
    checkLine("arpeh-board running, pid 1219\nboard answers on 5197", true),
    "board answers on 5197",
    "the last line is the result",
  );
  assert.equal(
    checkLine("bun test v1.4.3 (c6da4a4d3)\n(pass) one [2ms]", true),
    "",
    "banners and passing test lines never show",
  );
  assert.equal(
    checkLine(
      "Ann signs in: true\nProjects: 390 |   throw x\n      ^\nerror: model declined\n      at <anonymous> (/repo/a.ts:391:17)\n]\n}",
      true,
    ),
    "Ann signs in: true",
    "a trace or a lone bracket after the result is not the result",
  );
  assert.equal(
    checkLine("at the address of one: Ann signs in", true),
    "at the address of one: Ann signs in",
  );
  assert.equal(
    taskResult({
      script: "x",
      verdict: { exit: 0, output: "PASS: landing page served" },
    }),
    "landing page served",
  );
  assert.equal(
    taskResult({ script: "x", verdict: { exit: 1, output: "FAIL: no" } }),
    "no",
  );
  assert.equal(taskResult({ script: "x" }), "The test has not run yet.");
  assert.equal(
    new Function(CARD_LANE_JS + "\nreturn { taskResult };")().taskResult({
      script: "x",
      verdict: { exit: 0, output: "3 shared staging users" },
    }),
    "3 shared staging users",
  );
  const bunFail =
    "bun test v1.4.3 (c6da4a4d3)\n\ntest\a.test.ts:\n(pass) fine\n12 |   expect(x).toBe(2);\nerror: expect(received).toBe(expected)\n\nExpected: 2\nReceived: 1\n(fail) adds [1ms]\n\n 1 pass\n 1 fail";
  assert.equal(
    checkLine(bunFail, false),
    "error: expect(received).toBe(expected)",
  );
  assert.equal(
    checkLine(
      "bun test v1.4.3 (c6da4a4d3)\nThe following filters did not match any test files:\n test/x.test.ts",
      false,
    ),
    "The following filters did not match any test files:",
  );
  assert.equal(
    checkLine("bun test v1.4.3 (c6da4a4d3)\n(fail) adds [1ms]\n 1 fail", false),
    "(fail) adds [1ms]",
  );
  assert.equal(
    checkLine("package.json 0.23.0, npm 0.22.0", false),
    "package.json 0.23.0, npm 0.22.0",
  );
  assert.equal(checkLine("FAIL: no", false), "FAIL: no");
  // Owner 8 Dec: the apetown suite's card showed a quoted source line ("14 | function run(…)") that mentions r.error.
  const quoted =
    "bun test v1.4.3 (c6da4a4d3)\n(pass) ok [35ms]\n14 | function run(entry){return spawnSync(process.execPath,[entry],{encoding:'utf8'});}\n15 | function passed(r){assert.equal(r.status,0,`${r.error||''}`);}\n                               ^\nAssertionError: exit 1\n\nEEXIST: file already exists, mkdir 'C:\\x'\n(fail) copies files [135ms]";
  assert.equal(checkLine(quoted, false), "AssertionError: exit 1");
  const page = new Function(CARD_LANE_JS + "\nreturn { checkLine };")();
  assert.equal(page.checkLine(bunPass, true), "217 tests pass");
  assert.equal(
    page.checkLine(bunFail, false),
    "error: expect(received).toBe(expected)",
  );
});
