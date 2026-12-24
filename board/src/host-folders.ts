/** Owner 23 Dec: teammates never see the host's folders. Their answers name a folder relative to the workspaces folder or the
 * board account's home, so a service still matches its project; a service's command stays with the owner. */
import path from "node:path";
import { home } from "./config.ts";

const FOLDER_FIELDS = new Set(["repository", "path", "checkout", "directory", "workspacePath"]);
const ANSWERS = /^\/api\/(?:board\/(?:project\/[^/]+|shared\/services)|rays\/[^/]+\/(?:projects(?:\/[^/]+\/(?:code|edit))?|chats\/[^/]+))$/;

export function shortFolder(value: string, root: string, base = home()): string {
  if (!path.isAbsolute(value) || /^\/(?:board|api)(?:\/|$)/.test(value)) return value;
  for (const top of [root, base]) {
    const rest = path.relative(top, value);
    if (rest && rest !== ".." && !rest.startsWith(".." + path.sep) && !path.isAbsolute(rest)) return rest;
  }
  return path.basename(value);
}

export async function withoutHostFolders(answer: Response, route: string, root: string): Promise<Response> {
  if (!ANSWERS.test(route) || !answer.body || !answer.headers.get("content-type")?.includes("json")) return answer;
  const services = route === "/api/board/shared/services";
  const data = JSON.parse(await answer.text(), (key, value) => typeof value !== "string" ? value
    : services && key === "command" ? undefined : FOLDER_FIELDS.has(key) ? shortFolder(value, root) : value);
  const headers = new Headers(answer.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify(data), { status: answer.status, headers });
}
