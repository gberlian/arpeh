/** Explicit messages and contact lookups across boards. Notification feeds stay on their own board. */
import {
  filesFor,
  remoteJson,
  remoteWorkspaces,
  remoteWrite,
} from "./harness/workspace-messages.ts";
import type { Forward } from "./forwards.ts";
import type { ChatImageUpload } from "./harness/chat-images.ts";
import type { Sent } from "./letters.ts";
import type { Forwardable } from "./notice-types.ts";
import type { RemoteBoard } from "./remote-boards.ts";

// Older boards also understand local=1 and will not ask their peers in turn.
const ROUTE = "/api/personal/notices?local=1";

/** Only requested for @ in the owner's personal conversation, never when refreshing the bell. */
export async function contactsAway(boards: RemoteBoard[]) {
  const names = await Promise.all(
    boards.map(async ({ url }): Promise<{ id: string; handle: string }[]> => {
      try {
        const { here } = await remoteJson(url, ROUTE + "&ray=*&contacts=1", {
          signal: AbortSignal.timeout(1500),
        });
        return Array.isArray(here)
          ? here.filter(
              (one) =>
                typeof one?.handle === "string" && typeof one.id === "string",
            )
          : [];
      } catch {
        return [];
      }
    }),
  );
  return names.flat();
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
