import path from "node:path";
import { boardProjects, deliveryProjectFolder, listArtifacts } from "./delivery-projects.ts";
import { boardTasks, taskColumn } from "./board-tasks.ts";
import { projectSkillRows } from "./harness/skills.ts";

/** One agent per project (owner 7 Dec): what its system text carries about its own project, read fresh for every
 * request: purpose, expectations, the skills switched on for it (Skills tab; skill_read opens one), its newest board
 * tasks and notes. Nothing here starts a turn: a turn starts only when the owner sends a message. */
export function projectAgentContext(root: string, ray: string, projectId: string) {
  const project = boardProjects(root, ray).find(item => item.id === projectId);
  if (!project) return "";
  return [
    "## Project " + project.title + " (" + project.id + ")",
    "Workspace files: " + path.join(root, ray),
    "Requirement records (<task ID>.json): " + path.join(deliveryProjectFolder(root, ray, project.id), "tasks"),
    ...(project.purpose ? ["Purpose: " + project.purpose] : []),
    ...project.expectations,
    ...projectSkillRows(root, ray, project.id).filter(skill => skill.on).map(skill => "- Skill: " + skill.name + " — " + skill.description.slice(0, 300)),
    // Owner 21 Dec: agents see every installed skill, so "check the server" goes through the server skill.
    ...(() => { const off = projectSkillRows(root, ray, project.id).filter(skill => !skill.on);
      return off.length ? ["Also installed (skill_read opens any; open the one a request matches before acting instead of improvising):\n" + off.map(skill => "- " + skill.name + " — " + skill.description.slice(0, 200)).join("\n")] : []; })(),
    ...boardTasks(root, ray, project.id).slice(-24).map(task => "- " + taskColumn(task) + " " + task.id + " " + task.text.slice(0, 700)),
    ...listArtifacts(root, ray, project.id).filter(note => note.kind === "note").slice(-6)
      .map(note => "Note: " + note.title + "\n" + note.text.slice(0, 1000)),
  ].join("\n");
}
