/** Owner 29 Dec: work is talked about on requirement cards. An agent finds the card an order belongs to, or makes one when
 * none fits, and the order starts in that card's own chat, on this board or on a connected one. */
import { randomUUID } from "node:crypto";
import { addRequirement } from "../card-actions.ts";
import { boardTasks, type BoardTask } from "../board-tasks.ts";
import { laneTitle, taskLane } from "../card-lane.ts";
import { boardProjects, type DeliveryProject } from "../delivery-projects.ts";
import type { RemoteBoard } from "../remote-boards.ts";
import { itemId, itemNamed, projectItems } from "../project-items.ts";
import { openCardTopic, openItemTopic } from "./project-chats.ts";
import {
  remoteJson,
  remoteWorkspaces,
  remoteWrite,
} from "./workspace-messages.ts";

export const cardName = (card: Pick<BoardTask, "name" | "text">) =>
  (card.name || card.text.replace(/\s+/g, " ").trim().slice(0, 60)).replace(
    / \(turn /g,
    " ",
  );
export const wantsCard = (args: Record<string, unknown>) =>
  !!(String(args.card ?? "").trim() || String(args.new_card ?? "").trim());

const wordsOf = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
/** Cards that already say most of what a new one would say. */
export function similarCards(cards: BoardTask[], text: string, name = "") {
  const wanted = wordsOf(text);
  return cards
    .map((card) => {
      const has = wordsOf((card.name ?? "") + " " + card.text),
        shared = [...wanted].filter((word) => has.has(word)).length;
      return {
        card,
        same:
          name && card.name?.toLowerCase() === name.toLowerCase()
            ? 1
            : wanted.size
              ? shared / wanted.size
              : 0,
      };
    })
    .filter(({ same }) => same >= 0.6)
    .sort((a, b) => b.same - a.same)
    .slice(0, 5)
    .map(({ card }) => card);
}

/** The card an order names, or the new one it asks for. A new one that repeats an existing card is refused once. */
export async function cardFor(
  cards: BoardTask[],
  args: Record<string, unknown>,
  make: (text: string, name: string) => Promise<BoardTask>,
): Promise<{ card: BoardTask; made: boolean }> {
  const named = String(args.card ?? "").trim(),
    text = String(args.new_card ?? "").trim(),
    name = String(args.card_name ?? "").trim();
  if (named && text)
    throw new Error("Name an existing requirement or a new one, not both.");
  if (named) {
    const same = cards.filter(
        (card) => card.name?.toLowerCase() === named.toLowerCase(),
      ),
      card =
        cards.find((item) => item.id === named) ??
        (same.length === 1 ? same[0] : undefined);
    if (!card)
      throw new Error(
        "No requirement " +
          JSON.stringify(named) +
          " in this project. Nothing was sent. Look for it with other words.",
      );
    return { card, made: false };
  }
  const close = /^(yes|true|1)$/i.test(String(args.none_fits ?? "").trim())
    ? []
    : similarCards(cards, text, name);
  if (close.length)
    throw new Error(
      "Nothing was sent and no requirement was made, because these already say something close:\n" +
        close
          .map(
            (card) =>
              "- " +
              card.id +
              ": " +
              cardName(card) +
              ": " +
              card.text.slice(0, 300),
          )
          .join("\n") +
        "\nSend it to the one that fits, or repeat with none_fits yes when none does.",
    );
  return { card: await make(text, name), made: true };
}

export type MakeCard = typeof addRequirement;
/** Where the page of a command, artifact or document opens, after the project's address. */
export const placeQuery = (id: string) =>
  itemNamed(id) ? "&item=" + encodeURIComponent(id) : "&card=" + id;
type Found = {
  card: Pick<BoardTask, "id" | "name" | "text">;
  made: boolean;
  chat: string;
};
/** The card, or the artifact or document it names, and its own chat on this board. */
export async function localCardChat(
  root: string,
  ray: string,
  project: DeliveryProject,
  args: Record<string, unknown>,
  who: { by?: string; author?: string } = {},
  make: MakeCard = addRequirement,
): Promise<Found> {
  const item = itemNamed(args.card);
  if (item) {
    const chat = await openItemTopic(root, ray, project, item, who);
    return {
      card: { id: itemId(item), name: chat.title, text: item.path },
      made: false,
      chat: chat.id,
    };
  }
  const { card, made } = await cardFor(
    boardTasks(root, ray, project.id),
    args,
    (text, name) => make(root, ray, project.id, text, undefined, name),
  );
  const chat = await openCardTopic(root, ray, project, card.id, who);
  return { card, made, chat: chat.id };
}
/** The same on a connected board, through the addresses its own page uses. */
export async function remoteCardChat(
  board: RemoteBoard,
  ray: string,
  project: { id: string; tasks?: BoardTask[] },
  args: Record<string, unknown>,
): Promise<Found> {
  const at = "/api/rays/" + encodeURIComponent(ray) + "/projects/" + project.id;
  const item = itemNamed(args.card);
  if (item) {
    const chat = await remoteWrite(board, ray, at + "/topics", { item });
    return {
      card: { id: itemId(item), name: String(chat.title), text: item.path },
      made: false,
      chat: String(chat.id),
    };
  }
  const { card, made } = await cardFor(
    (project.tasks ?? []).filter((task) => !task.archived),
    args,
    (text, name) =>
      remoteWrite(board, ray, at + "/tasks", {
        id: randomUUID(),
        text,
        ...(name ? { name } : {}),
      }),
  );
  const chat = await remoteWrite(board, ray, at + "/topics", { card: card.id });
  return { card, made, chat: String(chat.id) };
}

/** Requirements that hold the words, over whole workspaces, so that an order finds its card and no second one is made. */
export async function findCards(
  root: string,
  workspaces: string[],
  args: Record<string, unknown>,
  remotes: RemoteBoard[] = [],
) {
  const pattern = String(args.pattern ?? "").trim(),
    only = String(args.workspace ?? "").trim(),
    named = String(args.project ?? "")
      .trim()
      .toLowerCase();
  if (!pattern && !named)
    throw new Error("Give a pattern, or a project to list.");
  const wanted = new RegExp(pattern || ".", "iu"),
    all = new RegExp(pattern || ".", "giu");
  const rows: { place: string; card: BoardTask; score: number }[] = [],
    items: string[] = [],
    away: string[] = [];
  const take = (
    place: string,
    projects: { id: string; title: string; tasks?: BoardTask[] }[],
  ) => {
    for (const project of projects) {
      if (
        named &&
        project.id !== named &&
        project.title.toLowerCase() !== named
      )
        continue;
      for (const card of project.tasks ?? []) {
        if (card.archived) continue;
        const inName = wanted.test(card.name ?? ""),
          hits = new Set(
            (card.text.match(all) ?? []).map((hit) => hit.toLowerCase()),
          ).size;
        if (inName || hits)
          rows.push({
            place: place + " / " + project.title,
            card,
            score: hits + (inName ? 3 : 0),
          });
      }
    }
  };
  for (const ray of workspaces)
    if (!only || only === ray)
      for (const project of boardProjects(root, ray)) {
        if (
          named &&
          project.id !== named &&
          project.title.toLowerCase() !== named
        )
          continue;
        for (const item of projectItems(root, ray, project.id))
          if (wanted.test(item.name) || wanted.test(item.path))
            items.push(
              "- " + itemId(item) + " | " + ray + " / " + project.title,
            );
      }
  for (const ray of workspaces)
    if (!only || only === ray)
      take(
        ray,
        boardProjects(root, ray).map((project) => ({
          id: project.id,
          title: project.title,
          tasks: boardTasks(root, ray, project.id),
        })),
      );
  if (!only || !workspaces.includes(only))
    await Promise.all(
      remotes.map(async (board) => {
        const names = await remoteWorkspaces(board);
        if (!names.length) away.push(board.name);
        await Promise.all(
          names
            .filter((ray) => !only || only === ray)
            .map(async (ray) => {
              try {
                const { projects = [] } = await remoteJson(
                  board.url,
                  "/api/rays/" + encodeURIComponent(ray) + "/projects",
                );
                take(ray, projects);
              } catch {
                away.push(ray + " on the " + board.name + " board");
              }
            }),
        );
      }),
    );
  rows.sort((a, b) => b.score - a.score || b.card.at.localeCompare(a.card.at));
  const most = 25;
  return [
    rows.length
      ? rows.length +
        " requirements" +
        (rows.length > most
          ? ", the closest " + most + " shown; narrower words show others"
          : "") +
        ":"
      : "No requirement holds these words. Try other words for the same thing before making a new one.",
    ...rows
      .slice(0, most)
      .map(
        ({ place, card }) =>
          "- " +
          card.id +
          " | " +
          place +
          " | " +
          laneTitle(taskLane(card)) +
          " | " +
          (card.name ? card.name + ": " : "") +
          card.text.replace(/\s+/g, " ").slice(0, 260),
      ),
    items.length
      ? "Artifacts and documents with these words, each with an agent of its own:"
      : "",
    ...items.slice(0, 20),
    items.length > 20
      ? items.length - 20 + " more; narrower words show them."
      : "",
    away.length ? "Could not be read now: " + away.join(", ") + "." : "",
  ]
    .filter(Boolean)
    .join("\n");
}
