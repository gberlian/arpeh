import type { Notice } from "./notice-types";
import { resultNames } from "./result-paths.ts";
import { projectParts } from "./project-parts.ts";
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
  HOME_REPLIES,
  workspaceAgentId,
} from "./harness/project-chats.ts";
import { workspaceRows } from "./projects.ts";
import { type ReadMarks, unseen } from "./read-marks.ts";

type Branch = Pick<TreeWorkspace, "working" | "projects" | "documents"> & {
  /** By row, with an empty name for the workspace: the chat it opens and when that chat's replies ended. */
  recent: Notice[];
  replies: Map<string, { chat: string; ended: string[] }>;
};
type Snapshot = {
  signature: string;
  at: number;
  branch: Branch;
  refreshing?: boolean;
};
const built = new Map<string, Snapshot>();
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
      replies.set(row, {
        chat: chat.id,
        ended: chat.replies,
      });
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
    recent: chats
      .flatMap((chat) => (chat.recent ?? []).map((reply) => ({ chat, reply })))
      .sort((a, b) => b.reply.at.localeCompare(a.reply.at))
      .slice(0, HOME_REPLIES)
      .map(({ chat, reply }) => {
        const query = new URLSearchParams();
        if (chat.projectId) query.set("project", chat.projectId);
        if (chat.topic?.card) query.set("card", chat.topic.card);
        else if (chat.topic?.item) query.set("item", itemId(chat.topic.item));
        else if (chat.topic) query.set("topic", chat.id);
        return {
          kind: "reply",
          ids: [reply.turn],
          who: chat.title,
          ray,
          project: chat.projectId ?? "",
          text: reply.line(),
          at: reply.at,
          seen: false,
          chat: chat.id,
          href:
            "/board/p/" +
            encodeURIComponent(ray) +
            (query.size ? "?" + query : "") +
            "#turn-" +
            reply.turn,
        };
      }),
    documents: documentsOf(root, ray),
    projects: boardProjects(root, ray)
      .map((project) => {
        const own = chats.filter((chat) => chat.projectId === project.id);
        opens(
          project.id,
          own.find((chat) => !chat.topic),
        );
        const names = resultNames(root, ray, project.id);
        const parts = projectParts(root, ray, project.id);
        const cards = boardTasks(root, ray, project.id).map((task) => ({
          id: task.id,
          ...names?.cards[task.id],
          ...(task.name ? { name: String(task.name) } : {}),
          text: String(task.text).split("\n", 1)[0]!.slice(0, 160),
          lane: taskLane(task),
          ...(parts.has(task.id) ? { part: parts.get(task.id) } : {}),
          ...(task.target ? { target: task.target } : {}),
          ...light(
            running.some(
              (chat) =>
                chat.projectId === project.id && chat.topic?.card === task.id,
            ),
          ),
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
            project.id + "/" + id,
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
          slug: names?.slug,
          aliases: names?.aliases,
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
  if (last?.signature === signature) {
    // The timestamp fallback used to expire every workspace at the same time.
    // Keep answering while an unchanged workspace is checked for unstamped edits.
    if (Date.now() - last.at >= LIST_MAX_AGE_MS - 500 && !last.refreshing) {
      last.refreshing = true;
      const refresh = () => {
        if (built.get(key) !== last) return;
        readBranch(key, root, ray, signature);
      };
      refreshes.push(refresh);
      if (refreshes.length === 1) setTimeout(refreshNext, 0).unref();
    }
    return last.branch;
  }
  return readBranch(key, root, ray, signature);
}

const refreshes: (() => void)[] = [];
function refreshNext() {
  refreshes.shift()?.();
  if (refreshes.length) setTimeout(refreshNext, 25).unref();
}

function readBranch(
  key: string,
  root: string,
  ray: string,
  signature: string,
): Branch {
  let branch: Branch = { projects: [], replies: new Map(), recent: [] };
  try {
    branch = buildBranch(root, ray);
  } catch (error) {
    console.error("Board tree, " + ray + ":", error);
  }
  built.set(key, { signature, at: Date.now(), branch });
  return branch;
}

/** The chat snapshots used by the sidebar, without giving anyone else's read marks to the browser. */
export function homeReplies(root: string, mine: string[], marks: ReadMarks) {
  return mine
    .flatMap((ray) => {
      const { recent, projects } = branchOf(
        root,
        ray,
        projectListSignature(root, ray),
      );
      return recent.flatMap((n) => {
        const project = projects.find((p) => p.id === n.project);
        if (n.project && !project) return [];
        return [
          {
            ...n,
            project: project?.title ?? "",
            seen: !unseen(marks, n.chat!, [n.at]),
          },
        ];
      });
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, HOME_REPLIES);
}

/** The same branch for everyone, with the number of replies this person has not seen on each row. */
function forPerson({ replies, recent, ...branch }: Branch, marks: ReadMarks) {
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
      cards: project.cards.map((card) => ({
        ...card,
        ...news(project.id + "/" + card.id),
      })),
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
  // Share even the directory scans between nearby requests. Board writes clear
  // this cache. Read marks and the caller's current permissions never wait.
  return answerBySignature(
    req,
    "tree:" + JSON.stringify([root, person, mine && [...mine].sort()]),
    JSON.stringify(marks),
    1200,
    () => ({
      workspaces: workspaceRows(root, false, mine).map(({ ray, name }) => ({
        ray,
        name: name || ray,
        ...forPerson(
          branchOf(root, ray, projectListSignature(root, ray)),
          marks,
        ),
      })),
    }),
  );
}
