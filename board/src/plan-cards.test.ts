import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  boardTasks,
  deleteBoardTask,
  runBoardValidation,
  saveBoardTask,
} from "./board-tasks.ts";
import {
  normalisePlanText,
  PLAN_STATE,
  syncPlanCards,
  syncPlanCardsIfChanged,
} from "./plan-cards.ts";

const goalsOf = (
  plan: string[],
  plan2 = [
    "  - [~] Hello file is fresh",
    "    check: file hello.txt younger 1h",
  ],
) =>
  [
    "# ws",
    "",
    "## 1. Report",
    "- **Result:** a report.",
    "- **Plan:**",
    ...plan,
    "- **Check:**",
    "  check: manual",
    "- **Now:** writing.",
    "",
    "## 2. Second",
    "- **Result:** more.",
    "- **Plan:**",
    ...plan2,
    "- **Check:**",
    "  check: manual",
    "- **Now:** x.",
    "",
  ].join("\n");

test("plan lines are synced to cards whenever GOALS.md changes, never twice, and a check line follows the plan", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "plan-cards-")));
  try {
    const ray = "ws",
      file = path.join(root, ray, "GOALS.md");
    mkdirSync(path.join(root, ray), { recursive: true });
    writeFileSync(path.join(root, ray, "hello.txt"), "hi");
    const first = goalsOf([
      "  - [x] Formulas render",
      "  - [ ] * Prints ok",
      "    check: run bun -e \"console.log('ok')\"",
      "  - [-] Old idea",
    ]);
    writeFileSync(file, first);
    expect(syncPlanCards(root, ray, "t")).toBe(4);
    // GOALS.md is never written; it is backed up before the first sync.
    expect(readFileSync(file, "utf8")).toBe(first);
    expect(
      readFileSync(
        path.join(
          root,
          ray,
          ".board",
          "projects",
          "backup",
          "plan-cards-t",
          "GOALS.md",
        ),
        "utf8",
      ),
    ).toBe(first);
    expect(
      existsSync(path.join(root, ray, ".board", "projects", PLAN_STATE)),
    ).toBe(true);
    let one = boardTasks(root, ray, "1", true);
    expect(one.map((task) => task.text)).toEqual([
      "Formulas render",
      "Prints ok",
      "Old idea",
    ]);
    expect(one[0]!.script).toBeUndefined();
    expect(one[2]!.archived).toBeTruthy();
    // `check: run <exe> <args>` is the same command in bash, run in the workspace folder.
    expect(one[1]!.script!.replace("/ws' && ", "/ws && ")).toEndWith(
      "/ws && bun -e 'console.log('\\''ok'\\'')'",
    );
    expect((await runBoardValidation(one[1]!.script!, root)).exit).toBe(0);
    expect(
      (await runBoardValidation(boardTasks(root, ray, "2")[0]!.script!, root))
        .exit,
    ).toBe(0);
    // A fresh process also syncs once. No change must leave the tree stamp intact.
    const mapping = path.join(root, ray, ".board/projects", PLAN_STATE);
    utimesSync(mapping, 100, 100);
    const before = statSync(mapping).mtimeMs;
    expect(syncPlanCards(root, ray)).toBe(0);
    expect(statSync(mapping).mtimeMs).toBe(before);

    // A new line, a reworded line (spacing, case, full stop), a changed check line and a removed line.
    writeFileSync(
      file,
      goalsOf([
        "  - [ ] * prints  OK.",
        '    check: run bun -e "process.exit(3)"',
        "  - [ ] Send the series",
      ]),
    );
    expect(syncPlanCards(root, ray)).toBe(2);
    one = boardTasks(root, ray, "1", true);
    expect(one.map((task) => task.text)).toEqual([
      "Formulas render",
      "Prints ok",
      "Old idea",
      "Send the series",
    ]);
    expect(one[1]!.script).toContain("process.exit(3)");
    expect((await runBoardValidation(one[1]!.script!, root)).exit).toBe(1);

    // A script saved from the board wins over the plan's check line; a deleted card is not made again.
    saveBoardTask(root, ray, { ...one[1]!, script: "echo mine" });
    await deleteBoardTask(root, ray, "1", one[3]!.id);
    writeFileSync(
      file,
      goalsOf([
        "  - [ ] Prints ok",
        '    check: run bun -e "process.exit(4)"',
        "  - [ ] Send the series",
      ]),
    );
    syncPlanCards(root, ray);
    one = boardTasks(root, ray, "1", true);
    expect(one.find((task) => task.text === "Prints ok")!.script).toBe(
      "echo mine",
    );
    expect(one.map((task) => task.text)).not.toContain("Send the series");
    expect(normalisePlanText("* Prints  OK. ")).toBe("prints ok");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("the sync runs only when GOALS.md changed, and moves a first-import script to the bash form", () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "plan-cards-")));
  try {
    const ray = "ws",
      file = path.join(root, ray, "GOALS.md");
    mkdirSync(path.join(root, ray), { recursive: true });
    writeFileSync(
      file,
      goalsOf(["  - [ ] Prints ok", "    check: run bun t.ts"]),
    );
    expect(syncPlanCardsIfChanged(root, ray)).toBe(2);
    const card = boardTasks(root, ray, "1")[0]!;
    saveBoardTask(root, ray, {
      ...card,
      script:
        "// Moved from the plan's own check line (check: run bun t.ts).\nconsole.log(1)",
      planCheck: undefined,
    });
    expect(syncPlanCardsIfChanged(root, ray)).toBe(0);
    writeFileSync(
      file,
      goalsOf(["  - [ ] Prints ok", "    check: run bun t.ts --fast"]),
    );
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(syncPlanCardsIfChanged(root, ray)).toBe(1);
    expect(
      boardTasks(root, ray, "1")[0]!.script!.replace("/ws' && ", "/ws && "),
    ).toEndWith("/ws && bun t.ts --fast");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
