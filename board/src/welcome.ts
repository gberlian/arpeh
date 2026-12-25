import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNewProject } from "./new-project";
import { provisionRepository } from "./project-repository";
import { boardProjects, createDeliveryProject } from "./delivery-projects";
import { projectNames } from "./projects";
import { newWorkspaceModel } from "./harness/model-defaults";
import { listProjectChats } from "./harness/project-chats";

// Only the installer issues this ticket. Never infer a new install from an empty list.
export async function startWelcome(dir: string, root: string) {
  const ticket = path.join(dir, "welcome.pending");
  if (!existsSync(ticket)) return;
  renameSync(ticket, ticket + ".claimed");
  if (projectNames(root).length || existsSync(path.join(root, "personal")))
    return;
  const { ray } = await createNewProject(
    root,
    {
      name: "personal",
      mission: "Explore Arpeh and start your own projects.",
      provider: "claude",
    },
    {
      testConnection: async (cfg) => ({
        ok: true,
        model: newWorkspaceModel(cfg.provider).model,
        detail: "Offline starter",
      }),
    },
  );
  const id = crypto.randomUUID(),
    title = "Welcome to Arpeh";
  const repo = await provisionRepository(root, ray, id, title, { kind: "new" });
  createDeliveryProject(
    root,
    ray,
    {
      id,
      title,
      purpose: "Help me learn how to use projects, agents and workspaces.",
    },
    repo,
  );
  writeFileSync(path.join(dir, "welcome.id"), id);
}
export function welcomeState(dir: string, root: string) {
  try {
    const id = readFileSync(path.join(dir, "welcome.id"), "utf8");
    const projects = boardProjects(root, "personal");
    if (!projects.some((p) => p.id === id)) return null;
    return {
      id,
      created: projects.length > 1,
      tried: listProjectChats(root, "personal").some(
        (c) => c.projectId === id && (c.busy || !!c.ended),
      ),
    };
  } catch {
    return null;
  }
}
