/** Owner 26 Dec: the board's left side is one tree of every workspace the person can open, its projects and their
 * requirement cards. The page polls this small list instead of every workspace's whole board. */
import { itemId, projectItems } from "./project-items.ts";
import { boardTasks } from "./board-tasks.ts";
import type { TreeChat, TreeWorkspace } from "./board-tree-types.ts";
import { taskLane } from "./card-lane.ts";
import { answerBySignature } from "./conditional.ts";
import { docsList } from "./docs-list.ts";
import { boardProjects } from "./delivery-projects.ts";
import {
  LIST_MAX_AGE_MS,
  projectListSignature,
} from "./delivery-project-routes.ts";
import {
  listProjectChats,
  TREE_MESSAGES,
  workspaceAgentId,
} from "./harness/project-chats.ts";
import { listProjects } from "./projects.ts";
import { type ReadMarks, unseen } from "./read-marks.ts";

type Branch = Pick<TreeWorkspace, "working" | "projects" | "documents"> & {
  /** By row, with an empty name for the workspace: the chat it opens and when that chat's replies ended. */
  replies: Map<string, { chat: string; ended: string[] }>;
};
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
      const card = chat.topic?.item
        ? itemId(chat.topic.item)
        : chat.topic?.card;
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

/** A project whose files cannot be read keeps its row and its commands. */
function itemsOf(root: string, ray: string, project: string) {
  try {
    return projectItems(root, ray, project);
  } catch (error) {
    console.error("Documents of " + project + ":", error);
    return [];
  }
}

/** The workspace's own documents. A book is a folder, which only the document page opens. */
const documentsOf = (root: string, ray: string) =>
  docsList(root, ray).map((doc) => ({
    id: (/[.]md$/i.test(doc.path) ? "rays:" : "doc:") + doc.path,
    name: doc.title,
  }));

function buildBranch(root: string, ray: string): Branch {
  const chats = listProjectChats(root, ray, true),
    running = chats.filter((chat) => chat.running);
  const replies: Branch["replies"] = new Map();
  const opens = (row: string, chat?: (typeof chats)[number]) => {
    if (chat?.replies?.length)
      replies.set(row, { chat: chat.id, ended: chat.replies });
  };
  opens(
    "",
    chats.find((chat) => chat.id === workspaceAgentId(ray)),
  );
  const newest = (id: string) =>
    chats
      .filter((chat) => chat.projectId === id)
      .map((chat) => String(chat.updatedAt ?? ""))
      .sort()
      .at(-1) ?? "";
  return {
    ...light(running.length > 0),
    replies,
    documents: documentsOf(root, ray),
    projects: boardProjects(root, ray)
      .map((project) => {
        const own = chats.filter((chat) => chat.projectId === project.id);
        opens(
          project.id,
          own.find((chat) => !chat.topic),
        );
        const cards = boardTasks(root, ray, project.id, true)
          .filter((task) => !("archived" in task && task.archived))
          .map((task) => ({
            id: task.id,
            ...(task.name ? { name: String(task.name) } : {}),
            text: String(task.text).split("\n", 1)[0]!.slice(0, 160),
            lane: taskLane(task),
            ...light(running.some((chat) => chat.topic?.card === task.id)),
          }));
        const about = (chat: (typeof chats)[number], id: string) =>
          !!chat.topic?.item && itemId(chat.topic.item) === id;
        const items = itemsOf(root, ray, project.id).map((item) => ({
          id: itemId(item),
          kind: item.kind,
          name: item.name,
          ...light(
            running.some(
              (chat) =>
                chat.projectId === project.id && about(chat, itemId(item)),
            ),
          ),
        }));
        for (const { id } of items)
          opens(
            project.id + "/" + id,
            own.find((chat) => about(chat, id)),
          );
        const other = otherChats(
          own,
          new Set([...cards, ...items].map((item) => item.id)),
        );
        for (const { id } of cards)
          opens(
            id,
            own.find((chat) => chat.topic?.card === id),
          );
        for (const { id } of other)
          opens(
            id,
            own.find((chat) => chat.id === id),
          );
        const messages = own
          .flatMap(({ id: chat, topic, messages = [] }) =>
            messages.map((message) => ({ ...message, chat, topic })),
          )
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, TREE_MESSAGES)
          .map(({ id, name, working, chat, topic }) => ({
            id,
            name,
            ...(topic?.item?.kind === "document"
              ? { item: itemId(topic.item) }
              : topic?.card
                ? { card: topic.card }
                : topic
                  ? { topic: chat }
                  : {}),
            ...light(working),
          }));
        return {
          id: project.id,
          title: project.title,
          ...light(running.some((chat) => chat.projectId === project.id)),
          cards,
          items,
          ...(messages.length ? { messages } : {}),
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
  let branch: Branch = { projects: [], replies: new Map() };
  try {
    branch = buildBranch(root, ray);
  } catch (error) {
    console.error("Board tree, " + ray + ":", error);
  }
  built.set(key, { signature, at: Date.now(), branch });
  return branch;
}

/** The same branch for everyone, with the number of replies this person has not seen on each row. */
function forPerson({ replies, ...branch }: Branch, marks: ReadMarks) {
  const news = (row: string) => {
    const opened = replies.get(row),
      count = opened ? unseen(marks, opened.chat, opened.ended) : 0;
    return count ? { unread: count } : {};
  };
  return {
    ...branch,
    ...news(""),
    projects: branch.projects.map((project) => ({
      ...project,
      ...news(project.id),
      cards: project.cards.map((card) => ({ ...card, ...news(card.id) })),
      items: project.items?.map((item) => ({
        ...item,
        ...news(project.id + "/" + item.id),
      })),
      ...(project.chats
        ? {
            chats: project.chats.map((chat) => ({ ...chat, ...news(chat.id) })),
          }
        : {}),
    })),
  };
}

/** `mine` limits a teammate to the workspaces of their login; the owner gets every workspace, newest activity first. */
export function boardTree(
  req: Parameters<typeof answerBySignature>[0],
  root: string,
  mine: string[] | null,
  person: string,
  marks: ReadMarks,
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
    "tree:" +
      person +
      ":" +
      root +
      ":" +
      (mine ? [...mine].sort().join(",") : "*"),
    [
      JSON.stringify(marks),
      ...rows.map((row) => row.ray + row.name + row.signature),
    ].join("\n"),
    LIST_MAX_AGE_MS,
    async () => {
      // On a cold start or a periodic full scan, let the selected page's own
      // requests through between expensive reads of unrelated workspaces.
      const workspaces: TreeWorkspace[] = [];
      let start = performance.now();
      for (const { ray, name, signature } of rows) {
        workspaces.push({
          ray,
          name,
          ...forPerson(branchOf(root, ray, signature), marks),
        });
        if (performance.now() - start >= 12) {
          await new Promise<void>((resume) => setImmediate(resume));
          start = performance.now();
        }
      }
      return { workspaces };
    },
  );
}
