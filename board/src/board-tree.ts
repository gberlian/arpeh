/** Owner 26 Dec: the board's left side is one tree of every workspace the person can open, its projects and their
 * requirement cards. The page polls this small list instead of every workspace's whole board. */
import { boardTasks } from "./board-tasks.ts";
import type { TreeChat, TreeWorkspace } from "./board-tree-types.ts";
import { taskLane } from "./card-lane.ts";
import { answerBySignature } from "./conditional.ts";
import { boardProjects } from "./delivery-projects.ts";
import {
  LIST_MAX_AGE_MS,
  projectListSignature,
} from "./delivery-project-routes.ts";
import { listProjectChats } from "./harness/project-chats.ts";
import { listProjects } from "./projects.ts";

type Branch = Pick<TreeWorkspace, "working" | "projects">;
const built = new Map<
  string,
  { signature: string; at: number; branch: Branch }
>();
const light = (on: boolean) => (on ? { working: true as const } : {});

/** Chats that neither the project's row nor a card's row opens, so each one still has a row of its own. */
function otherChats(
  chats: ReturnType<typeof listProjectChats>,
  cards: Set<string>,
): TreeChat[] {
  const opened = new Set<string>();
  return chats
    .filter((chat) => chat.topic)
    .sort((a, b) =>
      String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")),
    )
    .filter((chat) => {
      const card = chat.topic?.card;
      if (!card || !cards.has(card) || opened.has(card)) return true;
      opened.add(card);
      return false;
    })
    .map((chat) => ({
      id: chat.id,
      title: chat.title,
      ...light(!!chat.running),
    }));
}

function buildBranch(root: string, ray: string): Branch {
  const chats = listProjectChats(root, ray),
    running = chats.filter((chat) => chat.running);
  const newest = (id: string) =>
    chats
      .filter((chat) => chat.projectId === id)
      .map((chat) => String(chat.updatedAt ?? ""))
      .sort()
      .at(-1) ?? "";
  return {
    ...light(running.length > 0),
    projects: boardProjects(root, ray)
      .map((project) => {
        const cards = boardTasks(root, ray, project.id, true)
          .filter((task) => !("archived" in task && task.archived))
          .map((task) => ({
            id: task.id,
            text: String(task.text).split("\n", 1)[0]!.slice(0, 160),
            lane: taskLane(task),
            ...light(running.some((chat) => chat.topic?.card === task.id)),
          }));
        const other = otherChats(
          chats.filter((chat) => chat.projectId === project.id),
          new Set(cards.map((card) => card.id)),
        );
        return {
          id: project.id,
          title: project.title,
          ...light(running.some((chat) => chat.projectId === project.id)),
          cards,
          ...(other.length ? { chats: other } : {}),
        };
      })
      .sort((a, b) => newest(b.id).localeCompare(newest(a.id))),
  };
}

/** A workspace is read again when one of its files changed; one that cannot be read keeps its row without projects. */
function branchOf(root: string, ray: string, signature: string): Branch {
  const key = root + "\n" + ray,
    last = built.get(key);
  if (
    last?.signature === signature &&
    Date.now() - last.at < LIST_MAX_AGE_MS - 500
  )
    return last.branch;
  let branch: Branch = { projects: [] };
  try {
    branch = buildBranch(root, ray);
  } catch (error) {
    console.error("Board tree, " + ray + ":", error);
  }
  built.set(key, { signature, at: Date.now(), branch });
  return branch;
}

/** `mine` limits a teammate to the workspaces of their login; the owner gets every workspace, newest activity first. */
export function boardTree(
  req: Parameters<typeof answerBySignature>[0],
  root: string,
  mine: string[] | null,
) {
  const rows = listProjects(root, [])
    .filter((row) => !mine || mine.includes(row.ray))
    .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))
    .map((row) => ({
      ray: row.ray,
      name: row.name || row.ray,
      signature: projectListSignature(root, row.ray),
    }));
  return answerBySignature(
    req,
    "tree:" + root + ":" + (mine ? [...mine].sort().join(",") : "*"),
    rows.map((row) => row.ray + row.name + row.signature).join("\n"),
    LIST_MAX_AGE_MS,
    (): { workspaces: TreeWorkspace[] } => ({
      workspaces: rows.map(({ ray, name, signature }) => ({
        ray,
        name,
        ...branchOf(root, ray, signature),
      })),
    }),
  );
}
