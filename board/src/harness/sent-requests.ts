/** Every agent remembers the requests it sent, sees where each one stands, and can change or take back those and no
 * others. The personal agent keeps its orders in the same form (orders.ts). */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { archivedChat } from "../board-tasks.ts";
import { remoteBoards, type RemoteBoard } from "../remote-boards.ts";
import {
  ChatError,
  changeRequest,
  projectChatFolder,
  requestState,
  type RequestChange,
  type RequestState,
} from "./project-chats.ts";
import {
  remoteJson,
  remoteWrite,
  withoutSenderLabels,
} from "./workspace-messages.ts";

const NL = String.fromCharCode(10);
/** Where a request landed. board names a connected board; without it the request is on this one. */
export type Placed = {
  turn: string;
  ray: string;
  chat: string;
  target: string;
  href: string;
  made?: boolean;
  board?: string;
};
export function archivedTarget(root: string, item: Placed) {
  return !item.board && archivedChat(path.join(root, item.ray), item.chat);
}
export type Kept = Placed & {
  at: string;
  text: string;
  /** When its words were changed while it waited. */ edited?: string;
  /** When it was taken back or replaced by a correction. */ back?: string;
};
export type Sent = Kept & {
  /** Sent with the owner's rights: only a turn with the same rights changes it. */ owner?: true;
};

export function keepRecord<T extends { turn: string }>(dir: string, record: T) {
  const file = path.join(dir, record.turn + ".json");
  mkdirSync(dir, { recursive: true });
  writeFileSync(file + ".new", JSON.stringify(record), { mode: 0o600 });
  renameSync(file + ".new", file);
}
/** Newest first. Those older than 30 days are dropped. */
export function recordsIn<T extends { at: string }>(dir: string): T[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      try {
        const record = JSON.parse(
          readFileSync(path.join(dir, name), "utf8"),
        ) as T;
        if (Date.now() - Date.parse(record.at) < 30 * 86_400_000)
          return [record];
        rmSync(path.join(dir, name), { force: true });
      } catch {}
      return [];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

const sentFolder = (root: string, ray: string, chat: string) =>
  path.join(projectChatFolder(root, ray, chat), "sent");
export function rememberSent(
  root: string,
  ray: string,
  chat: string,
  placed: Placed,
  text: string,
  owner: boolean,
) {
  keepRecord(sentFolder(root, ray, chat), {
    ...placed,
    text,
    at: new Date().toISOString(),
    ...(owner ? { owner: true as const } : {}),
  } satisfies Sent);
}

const routeOf = (request: Placed) =>
  "/api/rays/" + encodeURIComponent(request.ray) + "/chats/" + request.chat;
/** Where a request stands now, read where it landed. What cannot be read is unknown, never guessed as waiting. */
export async function sentState(
  root: string,
  request: Placed,
  remotes: RemoteBoard[] = remoteBoards(),
): Promise<RequestState> {
  if (!request.board)
    return requestState(root, request.ray, request.chat, request.turn);
  const board = remotes.find((item) => item.name === request.board);
  if (!board) return { state: "unknown" };
  const at = routeOf(request);
  try {
    const { request: now } = await remoteJson(
      board.url,
      at + "/turns/" + request.turn + "?request=state",
    );
    if (now?.state) return now;
  } catch (error) {
    // A board on an older version has no such answer; its chat view still tells most of it.
    if (!(error as { status?: number }).status) throw error;
  }
  const view = await remoteJson(board.url, at + "?turn=" + request.turn),
    is = (item: { id: string }) => item.id === request.turn;
  if (view?.waiting?.some(is)) return { state: "waiting" };
  const turn = view?.turns?.find(is);
  if (!turn) return { state: "unknown" };
  if (turn.answer)
    return { state: "replied", turn: request.turn, text: turn.answer };
  if (!turn.error) return { state: "working", turn: request.turn };
  return {
    state: turn.stopped ? "stopped" : "failed",
    turn: request.turn,
    text: turn.error,
  };
}
const stateWords: Record<RequestState["state"], string> = {
  waiting: "WAITING, not started: it can still be edited or taken back",
  working: "STARTED, its reply is running",
  replied: "answered",
  failed: "ended with an error",
  stopped: "stopped",
  gone: "not found there: deleted or moved",
  unknown: "NOT KNOWN: it could not be read there now",
};
/** A request that has started and pauses, for quota or after a break, is never called unstarted. */
export const stateLine = (now: RequestState) =>
  now.hold
    ? (now.turn ? "STARTED, paused" : "WAITING") +
      (now.hold === "quota" ? " for quota" : " for the provider")
    : now.state === "working" && now.activityAt
      ? "STARTED, last visible activity " +
        new Date(now.activityAt).toISOString()
      : now.state === "waiting" && now.turn
        ? "STARTED, paused now; it goes on by itself"
        : stateWords[now.state];

const CHANGES: RequestChange["change"][] = [
  "edited",
  "first",
  "unstarted",
  "started",
  "stopped",
  "stopping",
  "ended",
  "running",
  "gone",
];
async function askChange(
  root: string,
  request: Placed,
  want: { text?: string; stop?: boolean; urgent?: boolean },
  remotes: RemoteBoard[],
): Promise<RequestChange> {
  if (!request.board)
    try {
      return await changeRequest(
        root,
        request.ray,
        request.chat,
        request.turn,
        want,
      );
    } catch (error) {
      if (error instanceof ChatError && error.status === 404)
        return { change: "gone" };
      throw new Error("NOT CHANGED: " + (error as Error).message);
    }
  const board = remotes.find((item) => item.name === request.board);
  if (!board)
    throw new Error(
      "NOT CHANGED: the " + request.board + " board is not connected now.",
    );
  const older =
    " A board on an older version cannot change a request yet; send a correction there instead and say that the first request may run.";
  let answer: { request?: RequestChange };
  try {
    answer = await remoteWrite(
      board,
      request.ray,
      routeOf(request) + "/turns/" + request.turn,
      {
        // A board that does not know "urgent" yet changes nothing.
        changeRequest: want.urgent
          ? "urgent"
          : want.text === undefined
            ? "take_back"
            : "edit",
        text: want.text,
        stop: want.stop === true,
      },
    );
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status && status < 500)
      throw new Error(
        "NOT CHANGED: the " +
          board.name +
          " board refused: " +
          (error as Error).message +
          "." +
          older,
      );
    throw new Error(
      "NOT KNOWN whether it was changed: the " +
        board.name +
        " board did not confirm it (" +
        (error as Error).message +
        "). Look at its state again before you say anything about it.",
    );
  }
  // An older board answers an action it does not know with something else.
  if (!answer?.request || !CHANGES.includes(answer.request.change))
    throw new Error(
      "NOT CHANGED: the " + board.name + " board did not confirm it." + older,
    );
  return answer.request;
}

/** Changes the words of one sent request, or takes it back without words, and says exactly what happened to it. */
export async function changeSent<T extends Kept>(
  root: string,
  request: T,
  want: { text?: string; stop?: boolean; urgent?: boolean },
  keep: (record: T) => void,
  saved: Partial<T> = {},
  remotes: RemoteBoard[] = remoteBoards(),
): Promise<{ content: string; isError: boolean }> {
  const edit = want.text !== undefined,
    text = edit ? withoutSenderLabels(want.text!) : undefined;
  if (edit && !text)
    throw new Error("NOT CHANGED: write the whole request with its new words.");
  const { change, next } = await askChange(
    root,
    request,
    { text, stop: want.stop, urgent: want.urgent },
    remotes,
  );
  const at = new Date().toISOString();
  if (change === "edited") keep({ ...request, ...saved, edited: at });
  else if (next || ["unstarted", "stopped", "stopping"].includes(change))
    keep({ ...request, back: at });
  if (next)
    keep({
      ...request,
      ...saved,
      turn: next,
      href: request.href.split("#turn-")[0] + "#turn-" + next,
      at,
      told: undefined,
    });
  const place = request.ray + " · " + request.target,
    then = next
      ? " Your corrected words start next there (turn " + next + ")."
      : "";
  if (want.urgent && ["started", "ended", "running"].includes(change))
    return {
      content: place + " has already started on it, so it no longer waits.",
      isError: false,
    };
  const says: Record<RequestChange["change"], string> = {
    first:
      "It is first now in " +
      place +
      ": it starts before everything else that waits there. A running reply is not cut off.",
    edited:
      "Changed. " +
      place +
      " had not started it. It keeps its place there and holds only the new words.",
    unstarted:
      "Taken back from " + place + " before it started. It never runs there.",
    started:
      "NOT CHANGED: " +
      place +
      " has already started on this request and goes on with the old words. Say so. With stop yes its reply is stopped, if it answers nothing else" +
      (edit ? ", and your corrected words start next" : "") +
      "; what it has already changed stays.",
    stopped:
      "The reply in " +
      place +
      " was stopped. What it had already changed stays; say so." +
      then,
    stopping:
      "The reply in " +
      place +
      " was told to stop and is still ending. What it has already changed stays; say so." +
      then,
    ended: next
      ? place +
        " ended its work on it before it could be stopped. What was done there stays; say so." +
        then
      : "NOT CHANGED: " +
        place +
        " has already ended its work on this request. What was done there stays; say so. Send a new request if something must change.",
    running:
      "NOT CHANGED: " +
      place +
      " has started on it, and its reply cannot be stopped from here because it also answers other messages or is paused. Say so, and send the correction as a new request.",
    gone:
      "NOT CHANGED: this request is no longer in " +
      place +
      ". It was deleted or moved.",
  };
  return {
    content: says[change],
    isError:
      !next &&
      !["edited", "first", "unstarted", "stopped", "stopping"].includes(change),
  };
}

export const isYes = (value: unknown) =>
  /^(yes|true|1)$/i.test(String(value ?? "").trim());
/** The three tools of a workspace's or a project's agent. */
export async function sentTool(
  root: string,
  ray: string,
  chat: string,
  call: { name: string; args: Record<string, unknown> },
  owner: boolean,
  remotes: RemoteBoard[] = remoteBoards(),
): Promise<{ content: string; isError?: boolean }> {
  const dir = sentFolder(root, ray, chat),
    mine = recordsIn<Sent>(dir).filter(
      (item) => (owner || !item.owner) && !archivedTarget(root, item),
    );
  if (call.name === "requests_sent") {
    const lines = await Promise.all(
      mine.slice(0, 15).map(async (item) => {
        const now: RequestState = item.back
          ? { state: "gone" }
          : await sentState(root, item, remotes).catch(() => ({
              state: "unknown" as const,
            }));
        return (
          "- " +
          item.turn +
          " | " +
          item.at.slice(0, 16).replace("T", " ") +
          " UTC | " +
          item.ray +
          " · " +
          item.target +
          (item.board ? " on the " + item.board + " board" : "") +
          " | " +
          (item.back ? "taken back or replaced" : stateLine(now)) +
          (item.edited ? ", edited" : "") +
          " | " +
          item.text.split(NL).join(" ").slice(0, 200)
        );
      }),
    );
    return {
      content: lines.length
        ? lines.join(NL)
        : "No request sent from this chat is on record. Requests sent before 29 December 2026 are not listed.",
    };
  }
  const turn = String(call.args.turn ?? "").trim(),
    request = mine.find((item) => item.turn === turn);
  if (!request)
    throw new Error(
      "NOT CHANGED: you sent no request with this ID, or it was sent with the owner's rights, which this turn does not have. requests_sent names yours.",
    );
  if (request.back)
    throw new Error(
      "NOT CHANGED: this request was already taken back or replaced. requests_sent names the others.",
    );
  const text =
    call.name === "request_edit" ? String(call.args.text ?? "") : undefined;
  return changeSent(
    root,
    request,
    { text, stop: isYes(call.args.stop) },
    (record) => keepRecord(dir, record),
    text === undefined ? {} : { text: withoutSenderLabels(text) },
    remotes,
  );
}
