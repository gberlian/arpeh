import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  addBoardTask,
  boardTask,
  boardTasks,
  reviseInboxTask,
  saveBoardTask,
} from "./board-tasks.ts";
import { prepareBoardTask } from "./board-validator.ts";
import { addRequirement, saveTaskCheck } from "./card-actions.ts";
import { checkRefusal, isAboutTestsPassing } from "./check-rule.ts";
import {
  createDeliveryProject,
  deliveryProjectFolder,
} from "./delivery-projects.ts";
import { createNewProject } from "./new-project.ts";

const FEATURE = "A user can log in",
  SUITE = "All tests pass.";

test("a feature check may not run tests or a script file, however it is written", () => {
  for (const script of [
    "bun test",
    "bun test -t 'login'",
    'cd board && bun test src/login.test.ts -t "login"',
    "bun test ./tests/browser.ts -t 'x' && echo ok",
    "NO_POLL=1 bun test",
    "D=$(mktemp -d); DATA=$D bun test tests/a.test.ts",
    "timeout 35s bun test a.test.ts",
    "npm test",
    "npm run test:unit",
    "node --test",
    "npx vitest run",
    "bunx playwright test",
    "python3 -m pytest -q tests/test_a.py",
    ".venv/bin/python -m unittest -v test_bot.Tests.test_a",
    "cargo test",
    "sh scripts/run-checks.sh",
    "./scripts/check.sh",
    "bash -c 'bun test'",
    "ssh host 'cd /opt/app && bun test tests/a.test.ts'",
    "bun scripts/verify-login.ts",
    "bun run src/login.test.ts",
    "echo $(bun test 2>&1 | tail -1)",
    "bash <<'E'\nbun test\nE",
    "bun -e 'import \"./src/login.test.ts\"'",
    'bun -e \'Bun.spawnSync(["bun","test","-t","login"])\'',
  ])
    expect([script, checkRefusal(script, FEATURE)?.slice(0, 8)]).toEqual([
      script,
      "Refused:",
    ]);
});

test("an inline action with its expected result is allowed, also when it only mentions tests", () => {
  for (const script of [
    "curl -s https://example.com/health | grep -qx ok && echo healthy",
    "node bin/app.mjs login ann | grep -q 'Hello Ann'",
    'bun -e \'import { login } from "./src"; if (!login("ann")) process.exit(1)\'',
    "echo 'bun test is not run here'",
    "node bin/apetown.mjs check validate 'bun test -t \"login\"' | grep -qi refus",
    'test "$(npm view arpeh version)" = 1.0.0',
    "ssh host 'curl -s http://127.0.0.1:1/'",
    "bunx tsc --noEmit -p tsconfig.json",
    "gh run list --workflow tests.yml -L 1",
  ])
    expect([script, checkRefusal(script, FEATURE)]).toEqual([
      script,
      undefined,
    ]);
});

test("only a requirement about the tests passing runs the suite, and then the whole of it", () => {
  expect(checkRefusal("cd board && bun test", SUITE)).toBeUndefined();
  expect(checkRefusal("bun test -t login", SUITE)).toContain("whole suite");
  expect(checkRefusal("bun test src/login.test.ts", SUITE)).toContain(
    "whole suite",
  );
  for (const text of [
    SUITE,
    "All of the app's tests pass.",
    "Все тесты приложения проходят.",
    "The whole test suite is green",
  ])
    expect([text, isAboutTestsPassing(text)]).toEqual([text, true]);
  for (const text of [
    FEATURE,
    "A release is published once its tests pass",
    "The owner sees whether the tests pass",
    "A user can test a microphone",
  ])
    expect([text, isAboutTestsPassing(text)]).toEqual([text, false]);
});

test("every way of saving a check refuses it before it runs, and older cards stay editable", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-rule-"))),
    ray = "rule";
  try {
    await createNewProject(
      root,
      { name: ray, mission: "Check rule", provider: "codex" },
      { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
    );
    const project = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Rule",
    }).id;
    const bad = "touch ran; bun test -t login";
    await expect(
      addRequirement(root, ray, project, FEATURE, { script: bad }),
    ).rejects.toThrow("Refused");
    expect(boardTasks(root, ray, project)).toHaveLength(0);
    const card = addBoardTask(root, ray, project, {
      id: randomUUID(),
      text: FEATURE,
    });
    await expect(
      saveTaskCheck(root, ray, project, card.id, bad),
    ).rejects.toThrow("Refused");
    expect(() => saveBoardTask(root, ray, { ...card, script: bad })).toThrow(
      "Refused",
    );
    expect(boardTask(root, ray, project, card.id).script).toBeUndefined();
    // The check writer gets the reason and one more try.
    const told: (string | undefined)[] = [];
    const written = await prepareBoardTask(
      root,
      ray,
      project,
      card.id,
      async (_root, _ray, task) => {
        told.push(task.details);
        return { script: told.length === 1 ? "bun test" : "echo Hello Ann" };
      },
    );
    expect(told[1]).toContain("Refused");
    expect(written).toMatchObject({
      script: "echo Hello Ann",
      verdict: { exit: 0 },
    });
    expect(written.details).toBeUndefined();
    const stubborn = addBoardTask(root, ray, project, {
      id: randomUUID(),
      text: "A user can log out",
    });
    expect(
      (
        await prepareBoardTask(root, ray, project, stubborn.id, async () => ({
          script: "bun test",
        }))
      ).error,
    ).toContain("Refused");
    expect(boardTask(root, ray, project, stubborn.id).script).toBeUndefined();
    // A card from before the rule can be reworded; a suite card cannot become a feature card with the suite as its check.
    const file = path.join(
      deliveryProjectFolder(root, ray, project),
      "tasks",
      card.id + ".json",
    );
    writeFileSync(
      file,
      JSON.stringify({ ...card, script: "bun test a.test.ts" }),
    );
    expect(
      saveBoardTask(
        root,
        ray,
        reviseInboxTask(
          boardTask(root, ray, project, card.id),
          "A user can log in again",
        ),
      ).text,
    ).toBe("A user can log in again");
    writeFileSync(
      file,
      JSON.stringify({ ...card, text: SUITE, script: "bun test" }),
    );
    expect(() =>
      saveBoardTask(
        root,
        ray,
        reviseInboxTask(boardTask(root, ray, project, card.id), FEATURE),
      ),
    ).toThrow("Refused");
    expect(readdirSync(path.join(root, ray))).not.toContain("ran");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
