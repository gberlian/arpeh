/** Owner 6 Dec: asked for "current inbox", the project agent read a checkout file and scanned folders, because it had no
 * board tool and did not know where it was. board_status gives it the board as the owner sees it for one project:
 * the requirement inbox, failing and passing checks, and the decisions waiting for the owner. */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { boardTasks, taskColumn } from "../board-tasks.ts";
import { taskResult, taskWord } from "../card-lane.ts";
import { syncPlanCardsIfChanged } from "../plan-cards.ts";
import { boardProjects, getBoardProject } from "../delivery-projects.ts";
import { readDecision } from "../decisions.ts";

const firstLine = (text: string, max = 160) => {
  const line = (
    text
      .split("\n")
      .map((s) => s.trim())
      .find(Boolean) ?? ""
  ).replace(/\s+/g, " ");
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
};

export function pendingDecisions(root: string, ray: string) {
  const dir = path.join(root, ray, "decisions", "pending");
  if (!existsSync(dir)) return [];
  const names = new Set(readdirSync(dir));
  // An answer closes a decision, also when it only dismisses the question.
  return [...names]
    .filter(
      (file) =>
        file.endsWith(".json") &&
        !file.endsWith(".answer.json") &&
        !names.has(file.slice(0, -5) + ".answer.json"),
    )
    .flatMap((file) => {
      try {
        return [readDecision(path.join(root, ray), file.slice(0, -5))];
      } catch {
        return [];
      }
    });
}

type Row = { lane: string; line: string };

export function boardStatus(root: string, ray: string, projectId: string) {
  const project = getBoardProject(root, ray, projectId);
  syncPlanCardsIfChanged(root, ray);
  const tasks = boardTasks(root, ray, projectId),
    archived = boardTasks(root, ray, projectId, true).filter(
      (task) => task.archived,
    );
  const taskLine = (task: (typeof tasks)[number], detail = "") =>
    `- ${task.id}: ${task.name ? task.name + ": " : ""}${firstLine(task.text)}${detail}`;
  const rows: Row[] = [
    ...tasks.map((task) => {
      const lane = taskColumn(task);
      // Failing and Passing cards carry the telling line of their check's last run, as the cards on the board do.
      const result =
        lane === "Inbox"
          ? ""
          : firstLine(taskResult(task), lane === "Not known" ? 200 : 120);
      const detail =
        lane === "Inbox"
          ? " (" + (taskWord(task) || "no check yet") + ")"
          : result
            ? " — " + result
            : "";
      return { lane, line: taskLine(task, detail) };
    }),
  ];
  const lines = (lane: string) =>
    rows
      .filter((row) => row.lane === lane)
      .map((row) => row.line)
      .join("\n") || "None.";
  const decisions = pendingDecisions(root, ray);
  const mine = decisions.filter((d) => d.project === projectId),
    unassigned = decisions.filter((d) => !d.project);
  const others = boardProjects(root, ray).filter((p) => p.id !== projectId);
  return [
    `Workspace: ${ray} · Project: ${project.title} (ID ${project.id})`,
    "## Inbox: requirements the board has not checked yet\n" + lines("Inbox"),
    "## Failing\n" + lines("Failing"),
    "## Not known (the check was stopped, could not run or never ran; an older result does not count)\n" +
      lines("Not known"),
    "## Passing (their check ran and passed)\n" + lines("Passing"),
    archived.length
      ? "## Archived (hidden from the lanes; board_card restore brings one back)\n" +
        archived.map((task) => taskLine(task)).join("\n")
      : "",
    "## Decisions waiting for the owner\n" +
      ([...mine, ...unassigned]
        .map(
          (d) =>
            `- ${d.id}: ${d.title}${d.question ? " — " + firstLine(d.question, 120) : ""}${d.project ? "" : " (workspace)"}`,
        )
        .join("\n") || "None."),
    others.length
      ? "## Other projects in this workspace\n" +
        others.map((p) => `- ${p.title} (ID ${p.id})`).join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
