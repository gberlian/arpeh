import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runningTurns } from "./harness/project-chats.ts";
import { moveWorkspaceSubscriptions } from "./harness/subscriptions.ts";

/** Owner 19 Dec: Delete workspace (Settings, General) moves the workspace folder into <workspaces>/.deleted-workspaces, where moving it back restores it, and takes it off the workspace list. */
export function deleteWorkspace(root: string, ray: string) {
  const folder = path.join(root, ray);
  if (!existsSync(folder)) throw Error("This workspace no longer exists.");
  if (runningTurns(root, ray).length) throw Error("An agent in this workspace is still replying. Stop it, then delete the workspace.");
  const bin = path.join(root, ".deleted-workspaces");
  mkdirSync(bin, { recursive: true });
  const movedTo = path.join(bin, ray + "-" + new Date().toISOString().replace(/[:.]/g, "-"));
  renameSync(folder, movedTo);
  moveWorkspaceSubscriptions(ray, path.basename(movedTo));
  const list = path.join(root, "rays.txt");
  if (existsSync(list)) writeFileSync(list, readFileSync(list, "utf8").split(/(?<=\n)/).filter(line => line.trim() !== ray).join(""));
  return { deleted: ray, movedTo };
}
