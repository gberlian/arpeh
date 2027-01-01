import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask, boardTasks } from "./board-tasks.ts";
import {
  addRequirement,
  boardCardAction,
  saveTaskCheck,
} from "./card-actions.ts";
import { createDeliveryProject } from "./delivery-projects.ts";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";
import { createNewProject } from "./new-project.ts";
import { applyEdit } from "./projects-api.ts";
import { parseRpm } from "./rpm.ts";
import { boardStatus } from "./harness/board-status.ts";
import { syncPlanCards } from "./plan-cards.ts";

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
const post = (root: string, ray: string, url: string, body: unknown) =>
  handleDeliveryProjects(
    new Request("http://127.0.0.1" + url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    root,
    [ray],
    true,
  );

test("a task card is archived, restored and deleted with its check and runs, from the menu route and the agent tool", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-card-")));
  try {
    const ray = "card-test",
      project = await workspace(root, ray);
    const keep = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Keep this one",
    });
    const gone = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Remove this one",
    });
    const base = "/api/rays/" + ray + "/projects/" + project.id + "/tasks/";
    expect(
      (await post(root, ray, base + gone.id, { archive: true })).status,
    ).toBe(200);
    expect(boardTasks(root, ray, project.id).map((task) => task.id)).toEqual([
      keep.id,
    ]);
    expect(
      boardTasks(root, ray, project.id, true).find(
        (task) => task.id === gone.id,
      )?.archived,
    ).toBeTruthy();
    expect(boardStatus(root, ray, project.id)).not.toContain(gone.text);
    // The list the board loads carries archived cards, so the Archived filter can show them.
    const list = await (
      await handleDeliveryProjects(
        new Request("http://127.0.0.1/api/rays/" + ray + "/projects"),
        root,
        [ray],
        true,
      )
    ).json();
    expect(
      list.projects.find((item: { id: string }) => item.id === project.id).tasks
        .length,
    ).toBe(2);
    expect(
      await boardCardAction(root, ray, project.id, "Remove", "restore"),
    ).toContain("Restored");
    expect(boardTasks(root, ray, project.id).length).toBe(2);
    await expect(
      boardCardAction(root, ray, project.id, "Remove", "restore"),
    ).rejects.toThrow("not archived");
    await expect(
      boardCardAction(root, ray, project.id, "Nothing like it", "delete"),
    ).rejects.toThrow("No card");
    expect(
      (await post(root, ray, base + gone.id, { delete: true })).status,
    ).toBe(200);
    expect(
      boardTasks(root, ray, project.id, true).map((task) => task.id),
    ).toEqual([keep.id]);
    expect(
      (await post(root, ray, base + gone.id, { delete: true })).status,
    ).toBe(404);
    expect(
      await boardCardAction(root, ray, project.id, keep.id, "delete"),
    ).toContain("Deleted");
    expect(boardTasks(root, ray, project.id, true)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const GOALS = [
  "# Test",
  "",
  "## 1. Ship it",
  "- **Result:** It ships",
  "- **Purpose:** so that it ships",
  "- **Plan:**",
  "  - [~] * First card (session, 1h)",
  "    proof: none yet",
  "  - [ ] Second card (session, 1h)",
  "  - [ ] Second look (session, 1h)",
  "  - [ ] Third card (owner, 20m)",
  "- **Check:** it runs",
  "  check: manual",
  "- **Now:** started",
  "",
].join("\n");

test("a GOALS.md card is archived as [-], restored, and deleted with its own lines; a stale index is refused", () => {
  const archived = applyEdit(GOALS, {
    op: "card-archive",
    id: "1",
    index: 1,
    text: "Second card",
    archive: true,
  });
  expect(archived).toContain("  - [-] Second card (session, 1h)");
  expect(
    parseRpm(archived, "t").results[0]!.steps.map((step) => step.mark),
  ).toEqual(["~", "-", " ", " "]);
  const restored = applyEdit(archived, {
    op: "card-archive",
    id: "1",
    index: 1,
    text: "Second card",
    archive: false,
  });
  expect(restored).toBe(GOALS);
  expect(() =>
    applyEdit(GOALS, {
      op: "card-archive",
      id: "1",
      index: 1,
      text: "Second card",
      archive: false,
    }),
  ).toThrow("not archived");
  const deleted = applyEdit(GOALS, {
    op: "card-delete",
    id: "1",
    index: 0,
    text: "First card",
  });
  expect(deleted).not.toContain("First card");
  expect(deleted).not.toContain("proof: none yet");
  expect(deleted).toContain("  - [ ] Second card");
  expect(() =>
    applyEdit(GOALS, {
      op: "card-delete",
      id: "1",
      index: 0,
      text: "Second card",
    }),
  ).toThrow("changed");
});

test("the agent's board_card tool edits a numbered project's cards (its plan lines, moved to cards)", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-card-")));
  try {
    const ray = "goals-card";
    await workspace(root, ray);
    const file = path.join(root, ray, "GOALS.md");
    writeFileSync(file, GOALS);
    expect(syncPlanCards(root, ray)).toBe(4);
    expect(await boardCardAction(root, ray, "1", "Third", "archive")).toContain(
      "Archived",
    );
    expect(boardTasks(root, ray, "1").map((task) => task.text)).not.toContain(
      "Third card",
    );
    expect(await boardCardAction(root, ray, "1", "Third", "restore")).toContain(
      "Restored",
    );
    expect(await boardCardAction(root, ray, "1", "Third", "delete")).toContain(
      "Deleted",
    );
    expect(boardTasks(root, ray, "1", true).map((task) => task.text)).toEqual([
      "First card",
      "Second card",
      "Second look",
    ]);
    // GOALS.md itself is left as it was.
    expect(readFileSync(file, "utf8")).toBe(GOALS);
    await expect(
      boardCardAction(root, ray, "1", "S", "delete"),
    ).rejects.toThrow("Several");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the agent adds a requirement with a check and replaces a check like the card's Edit check: it runs at once and the runs stay", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-check-")));
  try {
    const ray = "check-test",
      project = await workspace(root, ray);
    const pass = "echo ran",
      fail = "echo broke; false";
    const added = await addRequirement(
      root,
      ray,
      project.id,
      "The file builds",
      { script: fail },
    );
    expect(added.verdict?.exit).toBe(1);
    expect(added.script).toBe(fail);
    const saved = await saveTaskCheck(
      root,
      ray,
      project.id,
      added.id,
      "  " + pass + "\n",
    );
    expect([saved.script, saved.verdict?.exit, saved.verdict?.output]).toEqual([
      pass,
      0,
      "ran",
    ]);
    expect(saved.runs?.map((run) => run.exit)).toEqual([1, 0]);
    // The owner's Edit check goes through the same function and keeps the history.
    const edited = await (
      await post(
        root,
        ray,
        "/api/rays/" + ray + "/projects/" + project.id + "/tasks/" + added.id,
        { script: fail },
      )
    ).json();
    expect(edited.runs.map((run: { exit: number }) => run.exit)).toEqual([
      1, 0, 1,
    ]);
    expect(edited.script).toBe(fail);
    // Without a check the card waits for the board's check writer.
    const plain = await addRequirement(
      root,
      ray,
      project.id,
      "Another requirement",
    );
    expect(plain.verdict).toBeUndefined();
    expect(boardTasks(root, ray, project.id).length).toBe(2);
    await expect(
      saveTaskCheck(root, ray, project.id, added.id, "  "),
    ).rejects.toThrow("check command");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
