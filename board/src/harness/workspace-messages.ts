/** Owner 21 Dec: a workspace agent (or a project agent in a turn the owner started) sends requests to another workspace,
 * on this Mac or on the server board reached through the SSH bridge, and reads that workspace's board and replies. */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "../config.ts";
import { boardProjects } from "../delivery-projects.ts";
import { projectNames } from "../projects.ts";
import { boardStatus } from "./board-status.ts";
import { historySearch } from "./history-search.ts";
import { movedProject } from "../workspace-admin.ts";
import { enableDeliveryAgent, ensureWorkspaceAgent, queueProjectChat, sendToChat } from "./project-chats.ts";

/** Another board this one reaches (remote-boards.json in the board's data folder), e.g. the server board through the bridge. */
export type RemoteBoard = { name: string; url: string };
type Deps = { remotes?: RemoteBoard[]; start?: typeof queueProjectChat };

export function remoteBoards(dataDir = installDir()): RemoteBoard[] {
  try {
    const list = JSON.parse(readFileSync(path.join(dataDir, "remote-boards.json"), "utf8"));
    return Array.isArray(list) ? list.filter((b): b is RemoteBoard => typeof b?.name === "string" && typeof b?.url === "string" && /^https?:\/\//.test(b.url)) : [];
  } catch { return []; }
}

const TIMEOUT = 15_000;
async function remoteJson(url: string, route: string, init: RequestInit = {}) {
  const r = await fetch(url + route, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  const data = await r.json().catch(() => ({})) as any;
  if (!r.ok) throw new Error(String(data?.error || "HTTP " + r.status) + " (" + url + route + ")");
  return data;
}
async function remoteWorkspaces(board: RemoteBoard): Promise<string[]> {
  try { return ((await remoteJson(board.url, "/api/board/projects")).projects ?? []).map((p: any) => String(p.ray ?? "")).filter(Boolean); } catch { return []; }
}
async function remoteWrite(board: RemoteBoard, workspace: string, route: string, body: object) {
  const html = await fetch(board.url + "/board/p/" + encodeURIComponent(workspace), { signal: AbortSignal.timeout(TIMEOUT) }).then(r => r.text());
  const data = /id="board-page-data">([^<]*)</.exec(html)?.[1];
  const token = data ? String(JSON.parse(data).token ?? "") : "";
  if (!token) throw new Error("The " + board.name + " board did not open " + workspace + " for writing.");
  return remoteJson(board.url, route, { method: "POST", headers: { "content-type": "application/json", origin: new URL(board.url).origin, "x-decision-token": token }, body: JSON.stringify(body) });
}

/** Owner 21 Dec ("[Workspace agent] [Workspace agent]"): a sender label the model already wrote is not repeated. */
export const withoutSenderLabels = (text: string) => text.replace(/^(?:\s*\[[^\]\n]{0,80}agent\]\s*)+/i, "").trim();

type Where = { kind: "local" } | { kind: "remote"; board: RemoteBoard };
/** A workspace on this Mac, else on a reachable remote board; an unknown name lists the valid ones. */
async function locate(root: string, workspace: string, remotes: RemoteBoard[]): Promise<Where> {
  if (projectNames(root).includes(workspace)) return { kind: "local" };
  const lists = await Promise.all(remotes.map(async board => ({ board, names: await remoteWorkspaces(board) })));
  const hit = lists.find(l => l.names.includes(workspace));
  if (hit) return { kind: "remote", board: hit.board };
  throw new Error("No workspace " + JSON.stringify(workspace) + ". On this Mac: " + projectNames(root).join(", ") + "." +
    lists.map(l => " On the " + l.board.name + " board: " + (l.names.join(", ") || "not reachable now") + ".").join(""));
}
const pick = <T extends { id: string; title: string }>(list: T[], named: string) => list.find(p => p.id === named) ?? list.find(p => p.title.toLowerCase() === named.toLowerCase());
const noProject = (named: string, workspace: string, list: { title: string }[]) => new Error("No project " + JSON.stringify(named) + " in " + workspace + ". Projects: " + list.map(p => p.title).join(", "));

/** Sends a request to another workspace's agent, or to one of its projects; the receiving chat shows where it came from. */
export async function sendToWorkspace(root: string, ray: string, args: Record<string, unknown>, sender: string, deps: Deps = {}) {
  const workspace = String(args.workspace ?? "").trim(), named = String(args.project ?? "").trim(), text = String(args.text ?? "").trim();
  if (!workspace) throw new Error("Name the workspace to send to.");
  if (!text) throw new Error("Write the request.");
  if (workspace === ray) throw new Error("That is this workspace: use project_message for its projects.");
  const message = "[from " + ray + " " + sender + "] " + withoutSenderLabels(text), turnId = randomUUID();
  const where = await locate(root, workspace, deps.remotes ?? remoteBoards());
  if (where.kind === "local") {
    let chatId: string, target: string, href: string;
    if (named) {
      const projects = boardProjects(root, workspace), project = pick(projects, named);
      if (!project) {
        // Owner 22 Dec: a project moved to another workspace is still reached by its old address.
        const moved = movedProject(root, workspace, named);
        if (moved && moved.to !== ray) return sendToWorkspace(root, ray, { ...args, workspace: moved.to, project: moved.id }, sender, deps);
        throw noProject(named, workspace, projects);
      }
      chatId = (await enableDeliveryAgent(root, workspace, project)).id; target = project.title;
      href = "/board/p/" + workspace + "?project=" + project.id + "#turn-" + turnId;
    } else {
      chatId = (await ensureWorkspaceAgent(root, workspace)).id; target = "workspace agent";
      href = "/board/p/" + workspace + "#turn-" + turnId;
    }
    const state = sendToChat(root, workspace, chatId, message, deps.start, turnId);
    return "Sent to " + workspace + " · " + target + " (turn " + turnId + "); " + (state === "started" ? "its agent started a turn" : "it starts when the current turn ends") + ". Opens at " + href;
  }
  const { board } = where, ws = encodeURIComponent(workspace);
  let target: string, href: string;
  if (named) {
    const projects = ((await remoteJson(board.url, "/api/rays/" + ws + "/projects")).projects ?? []) as { id: string; title: string }[];
    const project = pick(projects, named);
    if (!project) throw noProject(named, workspace, projects);
    await remoteWrite(board, workspace, "/api/rays/" + ws + "/projects/" + project.id + "/chat", { id: turnId, text: message });
    target = project.title; href = board.url + "/board/p/" + ws + "?project=" + project.id + "#turn-" + turnId;
  } else {
    const agent = await remoteJson(board.url, "/api/rays/" + ws + "/agent");
    await remoteWrite(board, workspace, "/api/rays/" + ws + "/chats/" + agent.id, { id: turnId, text: message });
    target = "workspace agent"; href = board.url + "/board/p/" + ws + "#turn-" + turnId;
  }
  return "Sent to " + workspace + " · " + target + " (turn " + turnId + ") on the " + board.name + " board; it starts there at once or after the current turn. Opens at " + href;
}

/** Reads another workspace: its projects, one project's board, or one turn's request and reply. */
export async function readWorkspace(root: string, ray: string, args: Record<string, unknown>, deps: Deps = {}) {
  const workspace = String(args.workspace ?? "").trim(), named = String(args.project ?? "").trim(), turn = String(args.turn ?? "").trim();
  if (!workspace) throw new Error("Name the workspace to read.");
  const cap = (s: string) => s.length > 12_000 ? s.slice(0, 12_000) + "\n…" : s;
  const where = await locate(root, workspace, deps.remotes ?? remoteBoards());
  if (where.kind === "local") {
    if (turn) return cap(historySearch({ workspace: path.join(root, workspace) }, { turn_id: turn, all_chats: true }));
    const projects = boardProjects(root, workspace);
    if (named) { const project = pick(projects, named); if (!project) throw noProject(named, workspace, projects); return cap(boardStatus(root, workspace, project.id)); }
    return "Projects of " + workspace + ":\n" + projects.map(p => "- " + p.title + " (ID " + p.id + ")").join("\n");
  }
  const { board } = where, ws = encodeURIComponent(workspace);
  if (turn) {
    const chats = ((await remoteJson(board.url, "/api/rays/" + ws + "/chats")).chats ?? []) as { id: string; title?: string }[];
    for (const chat of chats) {
      const view = await remoteJson(board.url, "/api/rays/" + ws + "/chats/" + chat.id).catch(() => null);
      const t = view?.turns?.find((x: any) => x.id === turn);
      if (t) return cap(["Turn " + turn + " in " + (view.title ?? chat.title) + " on the " + board.name + " board", "Asked: " + t.text,
        t.endedAt ? "Answered " + t.endedAt + ":\n" + (t.answer || t.error || "(no text)") : "Still running."].join("\n"));
    }
    throw new Error("No turn " + turn + " in " + workspace + " on the " + board.name + " board.");
  }
  const projects = ((await remoteJson(board.url, "/api/rays/" + ws + "/projects")).projects ?? []) as { id: string; title: string }[];
  if (named) {
    const project = pick(projects, named);
    if (!project) throw noProject(named, workspace, projects);
    return cap(JSON.stringify(await remoteJson(board.url, "/api/rays/" + ws + "/projects/" + project.id + "/status"), null, 1));
  }
  return "Projects of " + workspace + " on the " + board.name + " board:\n" + projects.map(p => "- " + p.title + " (ID " + p.id + ")").join("\n");
}
