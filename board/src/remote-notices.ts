/** The owner's notices of connected boards, such as the server board, shown together with those of this board. */
import {
  filesFor,
  remoteJson,
  remoteWorkspaces,
  remoteWrite,
} from "./harness/workspace-messages.ts";
import type { Forward } from "./forwards.ts";
import type { ChatImageUpload } from "./harness/chat-images.ts";
import type { Sent } from "./letters.ts";
import type { Forwardable, Notices } from "./notice-types.ts";
import type { RemoteBoard } from "./remote-boards.ts";

// "local" keeps two boards that know each other from asking in a circle.
const ROUTE = "/api/personal/notices?local=1",
  FRESH = 15_000;
type Entry = { at: number; asking?: Promise<void>; data?: Notices };
const entries = new Map<string, Entry>();
function entryOf(board: RemoteBoard) {
  const entry = entries.get(board.url) ?? { at: 0 };
  entries.set(board.url, entry);
  return entry;
}

/** Adds what the other boards said last. They are asked in the background, so a slow one never delays this board. */
export function withRemote(local: Notices, boards: RemoteBoard[]): Notices {
  const out: Notices = { ...local, away: [] };
  for (const board of boards) {
    const entry = entryOf(board);
    if (!entry.asking && Date.now() - entry.at > FRESH)
      entry.asking = remoteJson(board.url, ROUTE)
        .then(
          (data) => void (entry.data = data as Notices),
          // Words that can no longer be checked there are not shown here.
          () => void (entry.data = undefined),
        )
        .finally(() => {
          entry.at = Date.now();
          entry.asking = undefined;
        });
    if (!entry.data) {
      if (entry.at) out.away!.push(board.name);
      continue;
    }
    out.unseen += entry.data.unseen;
    out.items = [
      ...out.items,
      ...entry.data.items.map((item) => ({
        ...item,
        href:
          item.kind === "delay" && /^https?:\/\//i.test(item.href)
            ? item.href
            : board.url + item.href,
        board: board.name,
      })),
    ];
    out.people = [
      ...out.people,
      ...entry.data.people.map((person) => ({ ...person, board: board.name })),
    ];
  }
  out.items.sort((a, b) => b.at.localeCompare(a.at));
  return out;
}

/** Sends a change to the board it belongs to and returns what is left for this one. */
export async function changeRemote(
  body: unknown,
  boards: RemoteBoard[],
): Promise<unknown> {
  const {
    seen,
    follow,
    on,
    board: name,
  } = (body ?? {}) as {
    seen?: unknown;
    follow?: unknown;
    on?: unknown;
    board?: unknown;
  };
  const send = async (board: RemoteBoard, ray: string, change: object) => {
    const entry = entryOf(board);
    entry.data = (await remoteWrite(board, ray, ROUTE, change)) as Notices;
    entry.at = Date.now();
  };
  if (name !== undefined) {
    const board = boards.find((item) => item.name === name),
      ray = board && (await remoteWorkspaces(board))[0];
    if (!board || !ray) throw Error("The other board cannot be reached now.");
    await send(board, ray, { follow, on });
    return;
  }
  if (!Array.isArray(seen)) return body;
  let rest: unknown[] = seen;
  for (const board of boards) {
    const theirs = (entryOf(board).data?.items ?? []).filter((item) =>
      item.ids.some((id) => rest.includes(id)),
    );
    if (!theirs.length) continue;
    const ids: unknown[] = theirs.flatMap((item) => item.ids);
    await send(board, theirs[0]!.ray, { seen: ids });
    rest = rest.filter((id) => !ids.includes(id));
  }
  return rest.length ? { seen: rest } : undefined;
}

/** What the owner can pass on to people of the connected boards. A board that did not answer is named. */
export async function forwardableAway(
  boards: RemoteBoard[],
  words: string,
  workspace: string,
) {
  const away: string[] = [],
    found = await Promise.all(
      boards.map(async (board): Promise<Forwardable[]> => {
        try {
          const { found } = await remoteJson(
            board.url,
            ROUTE + "&" + new URLSearchParams({ find: words, workspace }),
          );
          if (!Array.isArray(found))
            throw Error("it runs a version that cannot forward yet");
          return found.map((row) => ({ ...row, board: board.name }));
        } catch (error) {
          away.push(
            "The " +
              board.name +
              " board was not searched: " +
              (error as Error).message +
              ".",
          );
          return [];
        }
      }),
    );
  return { found: found.flat(), away };
}

/** Passes something on at the board that has its workspace, where the other person has their login. */
export async function forwardAway(boards: RemoteBoard[], sent: Forward) {
  for (const board of boards) {
    if (!(await remoteWorkspaces(board)).includes(sent.ray)) continue;
    const { forwarded } = await remoteWrite(board, sent.ray, ROUTE, {
      forward: sent,
    });
    if (!forwarded)
      throw Error("NOT FORWARDED: the " + board.name + " board refused it.");
    return forwarded as { to: string; title: string };
  }
  throw Error(
    "NOT FORWARDED: no board that can be reached now has the workspace " +
      sent.ray +
      ".",
  );
}

/** Writes to a person who has their login on a connected board. */
export async function letterAway(
  boards: RemoteBoard[],
  sent: Sent,
  files: ChatImageUpload[],
) {
  let nobody: unknown;
  for (const board of boards) {
    const all = await remoteWorkspaces(board),
      ray = sent.ray || all[0];
    if (!ray || !all.includes(ray)) continue;
    try {
      const { letter } = await remoteWrite(board, ray, ROUTE, {
        letter: {
          ...sent,
          ...(files.length ? { images: await filesFor(board, files) } : {}),
        },
      });
      if (!letter)
        throw Error("NOT SENT: the " + board.name + " board refused it.");
      return letter as { id: string; to: string };
    } catch (error) {
      if (!/nobody named/.test((error as Error).message)) throw error;
      nobody = error;
    }
  }
  throw (
    nobody ??
    Error("NOT SENT: no board that can be reached now has this workspace.")
  );
}

/** Accepts or finishes a task that stands on a connected board. */
export async function taskAway(
  boards: RemoteBoard[],
  id: string,
  state: string,
) {
  for (const board of boards) {
    const ray = (await remoteWorkspaces(board))[0];
    if (!ray) continue;
    const { task } = await remoteWrite(board, ray, ROUTE, {
      task: { id, state },
    });
    if (task) return task as { by: string; text: string };
  }
  return;
}

/** The private messages of the owner on the connected boards, as their personal agent reads them. */
export async function lettersAway(boards: RemoteBoard[]) {
  return (
    await Promise.all(
      boards.map(async (board) => {
        try {
          const { recent } = await remoteJson(board.url, ROUTE + "&letters=");
          return recent ? "On the " + board.name + " board: " + recent : "";
        } catch {
          return (
            "Private messages on the " +
            board.name +
            " board could not be read now."
          );
        }
      }),
    )
  )
    .filter(Boolean)
    .join(String.fromCharCode(10, 10));
}
