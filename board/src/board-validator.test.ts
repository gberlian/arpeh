import { explainRequirements } from "./board-validator.ts";
import { saveTaskArea } from "./board-tasks.ts";
import { sortRequirements } from "./board-validator.ts";
import { boardTasks, saveBoardTask } from "./board-tasks.ts";
import { correctGuessedChecks } from "./board-validator.ts";
import { addRequirement, saveTaskCheck } from "./card-actions.ts";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  addBoardTask,
  boardTask,
  runBoardValidation,
  taskColumn,
  type BoardTask,
} from "./board-tasks.ts";
import {
  NeedsDetail,
  WRITERS,
  checkFromAnswer,
  checkWriterModel,
  isCheckBeingWritten,
  oneLineQuestion,
  prepareBoardTask,
  writeBoardCheck,
  writeMissingBoardChecks,
} from "./board-validator.ts";
import { createDeliveryProject } from "./delivery-projects.ts";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";
import { createNewProject } from "./new-project.ts";

const passing = { script: "echo ok" };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function workspace(root: string, ray: string) {
  await createNewProject(
    root,
    { name: ray, mission: "Build a verified file", provider: "codex" },
    {
      testConnection: async () => ({ ok: true, model: "test", detail: "" }),
    },
  );
  return createDeliveryProject(root, ray, { id: randomUUID(), title: "Brief" });
}

test("a draft that never answers fails with a plain error, and Retry (force) writes the check", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "hang-test",
      project = await workspace(root, ray);
    const task = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Print ok",
    });
    const hung = await prepareBoardTask(
      root,
      ray,
      project.id,
      task.id,
      () => new Promise(() => {}),
      { timeoutMs: 50 },
    );
    expect(hung.error).toContain("took longer");
    expect(boardTask(root, ray, project.id, task.id).error).toContain(
      "took longer",
    );
    // Without force a failed task stays put; with force (the Retry button) it is drafted again.
    expect(
      (
        await prepareBoardTask(
          root,
          ray,
          project.id,
          task.id,
          async () => passing,
        )
      ).verdict,
    ).toBeUndefined();
    const done = await prepareBoardTask(
      root,
      ray,
      project.id,
      task.id,
      async () => passing,
      { force: true },
    );
    expect(taskColumn(done)).toBe("Works");
    expect(done.error).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Write check starts a task's check at once; a new card has no check until one is written", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "write-test",
      project = await workspace(root, ray);
    const task = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Print ok",
    });
    writeBoardCheck(root, ray, project.id, task.id, async () => passing);
    for (
      let i = 0;
      i < 100 && !boardTask(root, ray, project.id, task.id).verdict;
      i++
    )
      await sleep(50);
    expect(taskColumn(boardTask(root, ray, project.id, task.id))).toBe("Works");
    // The route, with no AI account (the real draft fails at once, no model call): a new card waits with no check and
    // nothing drafts one by itself; its Write check saves the failure as its error; a checked task refuses another.
    rmSync(path.join(root, ray, ".board", "harness.json"));
    const base =
      "http://localhost/api/rays/" + ray + "/projects/" + project.id + "/tasks";
    const post = (url: string, body: object) =>
      handleDeliveryProjects(
        new Request(url, { method: "POST", body: JSON.stringify(body) }),
        root,
        [ray],
        true,
      );
    const card = await post(base, { id: randomUUID(), text: "A new card" });
    expect(card.status).toBe(201);
    const first = await card.json();
    await sleep(300);
    expect(boardTask(root, ray, project.id, first.id).script).toBeUndefined();
    expect(boardTask(root, ray, project.id, first.id).error).toBeUndefined();
    expect((await post(base + "/" + first.id, { prepare: true })).status).toBe(
      202,
    );
    for (
      let i = 0;
      i < 100 && !boardTask(root, ray, project.id, first.id).error;
      i++
    )
      await sleep(50);
    expect(boardTask(root, ray, project.id, first.id).error).toContain(
      "Connect an AI account",
    );
    expect((await post(base + "/" + task.id, { prepare: true })).status).toBe(
      409,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

test("a requirement for something not built yet says how it will be tested; it never guesses or asks", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "missing-test",
      project = await workspace(root, ray);
    const add = (text: string) =>
      addBoardTask(root, ray, project.id, { id: randomUUID(), text });
    const plan =
      "Open the schedule and see every step from the deposit to the first cut.";
    const missing = `test -f docs/schedule.md || { echo "missing: docs/schedule.md"; exit 1; }`;
    // The writer gives only the plain words, or looks at a place where nothing is.
    for (const [i, draft] of [{ plan }, { plan, script: missing }].entries()) {
      const done = await prepareBoardTask(
        root,
        ray,
        project.id,
        add("A schedule " + i).id,
        async () => draft,
      );
      expect([taskColumn(done), done.plan, done.script, done.question]).toEqual(
        ["Not built yet", plan, undefined, undefined],
      );
    }
    // A real test that fails is a failure, also on its first run.
    const low = await prepareBoardTask(
      root,
      ray,
      project.id,
      add("Enough credit").id,
      async () => ({
        plan,
        script: "echo 'credit is below the limit'; exit 1",
      }),
    );
    expect(taskColumn(low)).toBe("Does not work");
    // What worked once is never called not built.
    const card = add("Print the day");
    await saveTaskCheck(
      root,
      ray,
      project.id,
      card.id,
      "echo ok",
      "Prints ok.",
    );
    const broke = await saveTaskCheck(root, ray, project.id, card.id, missing);
    expect([taskColumn(broke), !!broke.worked, broke.plan]).toEqual([
      "Does not work",
      true,
      "Prints ok.",
    ]);
    expect(checkFromAnswer(JSON.stringify({ plan }))).toBe("");
    // An answer that asks instead of checking is an error to retry, never a question in the card.
    expect(() =>
      checkFromAnswer(
        JSON.stringify({ question: "Which file holds the schedule?" }),
      ),
    ).toThrow("returned no check");
    const refused = await prepareBoardTask(
      root,
      ray,
      project.id,
      add("Another").id,
      async () => {
        throw new NeedsDetail("Which file?");
      },
    );
    expect(refused.question).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an agent's easier check is refused before it is saved; a person's own check is not compared", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "easier-test",
      project = await workspace(root, ray);
    const card = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "The shop takes a payment",
    });
    const easier = async () => "It only prints a word.";
    await expect(
      saveTaskCheck(root, ray, project.id, card.id, "echo ok", "", easier),
    ).rejects.toThrow("It only prints a word.");
    expect(boardTask(root, ray, project.id, card.id).script).toBeUndefined();
    await expect(
      addRequirement(
        root,
        ray,
        project.id,
        "Another",
        { script: "echo ok" },
        undefined,
        easier,
      ),
    ).rejects.toThrow("Not saved");
    expect(boardTasks(root, ray, project.id)).toHaveLength(1);
    expect(
      taskColumn(
        await saveTaskCheck(root, ray, project.id, card.id, "echo ok"),
      ),
    ).toBe("Works");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("older guessed checks become Not built yet and keep their runs; real failures stay", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "guessed-test",
      project = await workspace(root, ray);
    const save = (
      text: string,
      output: string,
      more: Partial<BoardTask> = {},
    ) => {
      const task = addBoardTask(root, ray, project.id, {
          id: randomUUID(),
          text,
        }),
        run = { at: task.at, exit: 1, output };
      return saveBoardTask(root, ray, {
        ...task,
        script: "echo no; exit 1",
        proves: "Opens the page.",
        verdict: run,
        runs: [run],
        failures: [{ id: randomUUID(), at: task.at, output }],
        ...more,
      });
    };
    const cards = [
      save("Guessed", "missing: src/page.ts"),
      save("Real", "credit $-0.23 | limit $5"),
      save("Worked once", "missing: src/page.ts", {
        worked: "2026-12-01T00:00:00Z",
      }),
    ];
    expect(await correctGuessedChecks(root)).toHaveLength(1);
    const now = cards.map((card) => boardTask(root, ray, project.id, card.id));
    expect(now.map(taskColumn)).toEqual([
      "Not built yet",
      "Does not work",
      "Does not work",
    ]);
    expect([now[0]!.plan, now[0]!.runs?.length, now[0]!.text]).toEqual([
      "Opens the page.",
      1,
      "Guessed",
    ]);
    expect(await correctGuessedChecks(root)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a check is a bash command: exit 0 passes, any other exit fails, and its output is kept as is", async () => {
  const dir = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-bash-check-")),
  );
  try {
    const pass = await runBoardValidation(
      'echo "$((2 + 3)) tests" && test -d .',
      dir,
    );
    expect([pass.exit, pass.output]).toEqual([0, "5 tests"]);
    const fail = await runBoardValidation(
      "echo checking; echo missing >&2; exit 3",
      dir,
    );
    expect([fail.exit, fail.output]).toEqual([1, "checking\nmissing"]);
    expect((await runBoardValidation("no-such-command-here", dir)).exit).toBe(
      1,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every check run is kept with its exit code and duration", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "runs-test",
      project = await workspace(root, ray);
    const task = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Print ok",
    });
    const done = await prepareBoardTask(
      root,
      ray,
      project.id,
      task.id,
      async () => passing,
    );
    expect(done.runs).toHaveLength(1);
    expect(done.runs![0]!.exit).toBe(0);
    expect(typeof done.runs![0]!.ms).toBe("number");
    expect([done.script, done.runs![0]!.output]).toEqual(["echo ok", "ok"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Write missing checks runs the board's check writer for every card without a check, a few at a time", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "missing-test",
      project = await workspace(root, ray);
    const ids = Array.from(
      { length: 5 },
      (_, i) =>
        addBoardTask(root, ray, project.id, {
          id: randomUUID(),
          text: "Card " + i,
        }).id,
    );
    let now = 0,
      most = 0;
    const draft = async (_root: string, _ray: string, task: BoardTask) => {
      now++;
      most = Math.max(most, now);
      await sleep(80);
      now--;
      return {
        script: task.text.endsWith("0") ? "echo ok" : "echo no; exit 1",
      };
    };
    expect(writeMissingBoardChecks(root, ray, project.id, draft)).toBe(5);
    // Every card counts as being written at once (the board shows "Writing check…"), and a second press starts nothing.
    expect(ids.every((id) => isCheckBeingWritten(ray, id))).toBe(true);
    expect(writeMissingBoardChecks(root, ray, project.id, draft)).toBe(0);
    for (
      let i = 0;
      i < 200 && ids.some((id) => isCheckBeingWritten(ray, id));
      i++
    )
      await sleep(25);
    expect(most).toBeLessThanOrEqual(WRITERS);
    expect(
      ids.map((id) => taskColumn(boardTask(root, ray, project.id, id))),
    ).toEqual([
      "Works",
      "Does not work",
      "Does not work",
      "Does not work",
      "Does not work",
    ]);
    expect(writeMissingBoardChecks(root, ray, project.id, draft)).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the check writer uses a cheap fast model on a Claude account", () => {
  expect(
    checkWriterModel(
      { provider: "claude", model: "claude-opus-5-5" },
      "claude-opus-5-5",
    ),
  ).toBe("claude-haiku-5-5");
  expect(checkWriterModel({ provider: "codex" }, "gpt-5.6-sol")).toBe(
    "gpt-5.6-sol",
  );
});

test("a longer project's requirements get a part once; a chosen part stays and keeps one spelling", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "parts-test",
      project = await workspace(root, ray);
    const add = (text: string) =>
      addBoardTask(root, ray, project.id, { id: randomUUID(), text });
    const mine = add("Pay by card");
    await saveTaskArea(root, ray, project.id, mine.id, " Payments. ");
    for (let i = 0; i < 11; i++) add("Requirement " + i);
    const asked: [number, string[]][] = [];
    const ask = async (
      _root: string,
      _ray: string,
      list: { number: number }[],
      parts: string[],
    ) => {
      asked.push([list.length, parts]);
      return JSON.stringify(
        Object.fromEntries(
          list.map(({ number }) => [number, number % 2 ? "payments" : "Chat"]),
        ),
      );
    };
    await sortRequirements(root, ray, project.id, ask);
    expect(asked).toEqual([]); // Twelve requirements need no parts.
    add("Requirement 11");
    expect(await sortRequirements(root, ray, project.id, ask)).toBe(0);
    expect(await sortRequirements(root, ray, project.id, ask)).toBe(0);
    expect(asked).toEqual([[12, ["Payments"]]]);
    const areas = () =>
      boardTasks(root, ray, project.id).map((task) => task.area);
    expect([...new Set(areas())].sort()).toEqual(["Chat", "Payments"]);
    await saveTaskArea(root, ray, project.id, mine.id, "chat");
    expect(boardTask(root, ray, project.id, mine.id).area).toBe("Chat");
    await expect(
      saveTaskArea(root, ray, project.id, mine.id, " "),
    ).rejects.toThrow("Enter a part");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("older tests are explained several at a time; a written explanation stays and a guessed command gets none", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-validator-")),
  );
  try {
    const ray = "explain-test",
      project = await workspace(root, ray);
    const add = (text: string, more: Partial<BoardTask> = {}) => {
      const task = addBoardTask(root, ray, project.id, {
          id: randomUUID(),
          text,
        }),
        run = { at: task.at, exit: 0, output: "ok" };
      return saveBoardTask(root, ray, {
        ...task,
        script: "echo ok",
        verdict: run,
        runs: [run],
        ...more,
      }).id;
    };
    const old = Array.from({ length: 12 }, (_, i) => add("Old " + i)),
      mine = add("Mine", { proves: "My own words." }),
      guess = {
        at: "2026-12-01T00:00:00Z",
        exit: 1,
        output: "missing: src/a.ts",
      },
      guessed = add("Guessed", { verdict: guess, runs: [guess] });
    const asked: number[] = [];
    const ask = async (
      _root: string,
      _ray: string,
      list: { number: number }[],
    ) => {
      asked.push(list.length);
      return JSON.stringify(
        Object.fromEntries(list.map(({ number }) => [number, "It prints ok."])),
      );
    };
    expect(await explainRequirements(root, ray, project.id, ask)).toBe(12);
    expect(await explainRequirements(root, ray, project.id, ask)).toBe(0);
    expect(asked).toEqual([10, 2]);
    const proves = (id: string) => boardTask(root, ray, project.id, id).proves;
    expect(old.map(proves)).toEqual(old.map(() => "It prints ok."));
    expect([proves(mine), proves(guessed)]).toEqual([
      "My own words.",
      undefined,
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
