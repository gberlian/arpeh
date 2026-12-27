/** Delete, archive or restore one board card (owner 7 Dec: "how do i delete it?" about an Inbox card). A new project's
 * card is a task under .board, deleted with its check and run history (a numbered project's GOALS.md plan lines were
 * moved to such cards once). The board's card menu and the agent's board_card tool share it. */
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  addBoardTask,
  applyBoardVerdict,
  assertCheckAllowed,
  provesLine,
  archiveBoardTask,
  boardTask,
  deleteBoardTask,
  findBoardTask,
  runBoardValidation,
  saveBoardTask,
  withTaskCheck,
} from "./board-tasks.ts";
import { writeBoardCheck } from "./board-validator.ts";
import {
  DeliveryError,
  getBoardProject,
  projectCodeRepository,
} from "./delivery-projects.ts";

export type CardAction = "delete" | "archive" | "restore" | "regenerate";
export const CARD_ACTIONS: readonly CardAction[] = [
  "delete",
  "archive",
  "restore",
  "regenerate",
];

/** Edit check (owner 6 Dec): a bash command written by hand replaces the card's check and runs at once on the project's
 * repository; the run joins the card's history. The card's Edit check button and the agent's check_save share it. */
export async function saveTaskCheck(
  root: string,
  ray: string,
  project: string,
  id: string,
  script: string,
  proves = "",
) {
  const text = script.trim();
  if (!text || text.length > 24_000)
    throw new DeliveryError(
      "Enter a check command of up to 24,000 characters.",
    );
  const cwd = projectCodeRepository(root, ray, project) || path.join(root, ray);
  return withTaskCheck(root, ray, project, id, async (task) => {
    assertCheckAllowed(root, ray, task, text); // before it runs, not only when it is saved
    return saveBoardTask(
      root,
      ray,
      applyBoardVerdict(
        {
          ...task,
          script: text,
          proves:
            provesLine(proves) ??
            (task.script === text ? task.proves : undefined),
          reason: undefined,
          question: undefined,
          verdict: undefined,
          error: undefined,
        },
        await runBoardValidation(text, cwd),
      ),
    );
  });
}

/** Regenerate (owner 6 Dec): the check writer drafts a new check from the card's words and runs it; returns at once. */
export async function regenerateTaskCheck(
  root: string,
  ray: string,
  project: string,
  id: string,
) {
  await withTaskCheck(root, ray, project, id, async (task) =>
    saveBoardTask(root, ray, {
      ...task,
      script: undefined,
      proves: undefined,
      reason: undefined,
      question: undefined,
      verdict: undefined,
      error: undefined,
    }),
  );
  writeBoardCheck(root, ray, project, id);
  return { ...boardTask(root, ray, project, id), checking: true };
}

/** New requirement (the board's "Describe a requirement…" box, owner 7 Dec for the agent): a card in the project's
 * Inbox. With a check it is saved and run at once; without one the board's check writer starts on it at once (owner 8 Dec). */
export async function addRequirement(
  root: string,
  ray: string,
  project: string,
  text: string,
  check?: { script: string; proves?: string },
  name?: unknown,
) {
  // A refused check leaves no half-made card behind.
  if (check?.script?.trim())
    assertCheckAllowed(root, ray, { project, text }, check.script);
  const task = addBoardTask(root, ray, project, {
    id: randomUUID(),
    text,
    name,
  });
  if (check?.script?.trim())
    return saveTaskCheck(
      root,
      ray,
      project,
      task.id,
      check.script,
      check.proves,
    );
  return { ...task, checking: writeBoardCheck(root, ray, project, task.id) };
}

export async function boardCardAction(
  root: string,
  ray: string,
  project: string,
  card: string,
  action: CardAction,
): Promise<string> {
  if (!CARD_ACTIONS.includes(action))
    throw new DeliveryError("Choose delete, archive, restore or regenerate.");
  getBoardProject(root, ray, project);
  // Every requirement is a card (a numbered project's plan lines are synced to cards, plan-cards.ts).
  const task = findBoardTask(root, ray, project, card);
  if (action === "regenerate") {
    const next = await regenerateTaskCheck(root, ray, project, task.id);
    return (
      "Writing a new check for card " +
      next.id +
      ": " +
      next.text.slice(0, 160) +
      ". It runs once written; read the result with board_status."
    );
  }
  if (action === "restore" && !task.archived)
    throw new DeliveryError("This card is not archived.", 409);
  if (action === "delete") await deleteBoardTask(root, ray, project, task.id);
  else
    await archiveBoardTask(root, ray, project, task.id, action === "archive");
  return (
    (action === "delete"
      ? "Deleted"
      : action === "archive"
        ? "Archived"
        : "Restored") +
    " card " +
    task.id +
    ": " +
    task.text.slice(0, 160)
  );
}
