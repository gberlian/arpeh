import { existsSync } from "node:fs";
import { pendingDecisions } from "./harness/board-status.ts";
import path from "node:path";
import {
  boardProjects,
  deliveryProjectFolder,
  listArtifacts,
  projectCodeRepository,
  projectMainRef,
} from "./delivery-projects.ts";
import { publishedContext } from "./published-apps.ts";
import { boardTasks, taskColumn } from "./board-tasks.ts";
import { workspaceRules } from "./workspace-rules.ts";
import { projectSkillRows } from "./harness/skills.ts";

/** One agent per project (owner 7 Dec): what its system text carries about its own project, read fresh for every
 * request: purpose, expectations, the skills switched on for it (Skills tab; skill_read opens one), its newest board
 * tasks and notes. Nothing here starts a turn: a turn starts only when the owner sends a message. */
export function projectAgentContext(
  root: string,
  ray: string,
  projectId: string,
  branchChat?: string,
) {
  const project = boardProjects(root, ray).find(
    (item) => item.id === projectId,
  );
  if (!project) return "";
  return [
    "## Project " + project.title + " (" + project.id + ")",
    "Workspace files: " + path.join(root, ray),
    "Requirement records (<task ID>.json): " +
      path.join(deliveryProjectFolder(root, ray, project.id), "tasks"),
    ...(project.purpose ? ["Purpose: " + project.purpose] : []),
    ...project.expectations,
    workspaceRules(root, ray),
    ...projectSkillRows(root, ray, project.id)
      .filter((skill) => skill.on)
      .map(
        (skill) =>
          "- Skill: " + skill.name + " — " + skill.description.slice(0, 300),
      ),
    // Owner 21 Dec: agents see every installed skill, so "check the server" goes through the server skill.
    ...(() => {
      const off = projectSkillRows(root, ray, project.id).filter(
        (skill) => !skill.on,
      );
      return off.length
        ? [
            "Also installed (skill_read opens any; open the one a request matches before acting instead of improvising):\n" +
              off
                .map(
                  (skill) =>
                    "- " + skill.name + " — " + skill.description.slice(0, 200),
                )
                .join("\n"),
          ]
        : [];
    })(),
    publishedContext(
      ray,
      project.id,
      projectCodeRepository(root, ray, project.id),
      projectMainRef(root, ray, project.id),
    ),
    ...waitingDecisions(root, ray, project.id, branchChat),
    // A branch gets its own requirement in topicCard, not its siblings.
    ...(branchChat ? [] : boardTasks(root, ray, project.id))
      .slice(-24)
      .map(
        (task) =>
          "- " +
          taskColumn(task) +
          " " +
          task.id +
          " " +
          (task.name ? task.name + ": " : "") +
          task.text.slice(0, 700),
      ),
    ...listArtifacts(root, ray, project.id)
      .filter((note) => note.kind === "note")
      .slice(-6)
      .map((note) => "Note: " + note.title + "\n" + note.text.slice(0, 1000)),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Owner 22 Dec: seeds' agent polled decision_answer_read 7 times; an answer arrives as the chat's next message by itself. */
function waitingDecisions(
  root: string,
  ray: string,
  projectId: string,
  branchChat?: string,
): string[] {
  const open = pendingDecisions(root, ray).filter(
    (d) => d.project === projectId && (!branchChat || d.chat === branchChat),
  );
  return open.length
    ? [
        "Decisions you asked that still wait for the owner (the answer arrives by itself as your next message; never poll decision_answer_read for them):\n" +
          open.map((d) => "- " + d.id + " " + d.title).join("\n"),
      ]
    : [];
}
