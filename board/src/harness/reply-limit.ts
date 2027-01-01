/** 1 Jan 2027: a request sent to every project at once ran 58 replies together on a Mac with 8 GB, and the board stopped
 * answering. Each running reply leaves a small file in the workspaces folder, so every process can count them cheaply. */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { atomicWrite } from "./tasks.ts";
import { totalmem } from "node:os";
import path from "node:path";
import { markedProcess, processMark } from "../process-identity.ts";
import { forwardedFrom } from "./message-sender.ts";

/** Reuse the existing per-project capacity for background handoffs across workspaces. */
export const REPLIES_AT_ONCE = Math.min(
  12,
  Math.max(3, Math.floor((totalmem() / 2 ** 30) * 0.75)),
);
const folder = (root: string) => path.join(root, ".replies-running");

export function noteReply(root: string, turn: string, pid: number) {
  try {
    mkdirSync(folder(root), { recursive: true });
    atomicWrite(path.join(folder(root), turn), processMark(pid));
    return true;
  } catch (error) {
    console.error("Could not count the reply:", error);
    return false;
  }
}
export function forgetReply(root: string, turn: string) {
  try {
    rmSync(path.join(folder(root), turn), { force: true });
  } catch (error) {
    console.error("Could not clear the reply marker:", error);
  }
}

/** Replies whose program is alive; what a dead one left behind is removed. */
export function repliesRunning(root: string): number {
  let names: string[];
  try {
    names = readdirSync(folder(root));
  } catch {
    return 0;
  }
  return names.filter((name) => {
    if (name.endsWith(".tmp")) return false;
    const file = path.join(folder(root), name);
    try {
      if (markedProcess(file)) return true;
      rmSync(file, { force: true });
    } catch {
      // A reservation present at readdir may since have become a worker under a different name.
      // Count it for this scan rather than admitting two senders into the same last place.
      return true;
    }
    return false;
  }).length;
}

type Message = { text?: unknown; source?: unknown; urgent?: unknown };
/** Only handoffs between agents wait for shared capacity. Never hold a direct or urgent message for this. */
export const backgroundRequest = (m: Message) =>
  !m.urgent && !m.source && !!forwardedFrom(m.text);
export const boardFull = (root: string, first?: Message): boolean =>
  !!first &&
  backgroundRequest(first) &&
  repliesRunning(root) >= REPLIES_AT_ONCE;

/** Publish a unique reservation BEFORE counting. Even simultaneous senders see any earlier admission until its
 * child has a live marker. Contention can defer both; held chats are retried in order by the board. */
export function admitReply(
  root: string,
  first: Message,
  start: () => void,
): boolean {
  if (!backgroundRequest(first)) {
    start();
    return true;
  }
  const claim = "claim-" + randomUUID();
  if (!noteReply(root, claim, process.pid)) return false;
  try {
    if (repliesRunning(root) > REPLIES_AT_ONCE) return false;
    start();
    return true;
  } finally {
    forgetReply(root, claim);
  }
}
