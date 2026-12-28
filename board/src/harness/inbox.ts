/** The harness inbox (docs: coordinator/docs/goals/harness/SPEC.md "Inbox"): everything that should reach a project's
 * next turn (owner messages, landed handoffs, answered decisions, wake ticks) waits in .board/harness/inbox.jsonl and is
 * combined into ONE message when the current turn ends. */
import {
  isAlive as alive,
  processBirth,
  type Alive,
} from "../process-identity.ts";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { ChatImage } from "./chat-images.ts";

export type InboxKind =
  "owner" | "handoff" | "decision" | "wake" | "note" | "task" | "start";
export type InboxItem = {
  at: string;
  kind: InboxKind;
  text?: string;
  ref?: string;
  notBefore?: string;
  images?: ChatImage[];
  messageId?: string;
};

export const harnessDir = (raysRoot: string, ray: string) =>
  path.join(raysRoot, ray, ".board", "harness");
const inboxFile = (raysRoot: string, ray: string) =>
  path.join(harnessDir(raysRoot, ray), "inbox.jsonl");

export function enqueue(raysRoot: string, ray: string, item: InboxItem): void {
  if (!/^[\w-]+$/.test(ray)) throw new Error("bad project name");
  mkdirSync(harnessDir(raysRoot, ray), { recursive: true });
  appendFileSync(inboxFile(raysRoot, ray), JSON.stringify(item) + "\n");
}

export function queued(raysRoot: string, ray: string): InboxItem[] {
  const f = inboxFile(raysRoot, ray);
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as InboxItem];
      } catch {
        return [];
      }
    });
}

export function pending(
  raysRoot: string,
  ray: string,
  now = Date.now(),
): InboxItem[] {
  return queued(raysRoot, ray).filter(
    (i) => !i.notBefore || Date.parse(i.notBefore) <= now,
  );
}

/** Takes every due item out of the inbox (later-scheduled ones stay), oldest first. */
export function drain(
  raysRoot: string,
  ray: string,
  now = Date.now(),
): InboxItem[] {
  const f = inboxFile(raysRoot, ray);
  if (!existsSync(f)) return [];
  const all = readFileSync(f, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as InboxItem];
      } catch {
        return [];
      }
    });
  const due = all.filter((i) => !i.notBefore || Date.parse(i.notBefore) <= now);
  const later = all.filter((i) => !due.includes(i));
  // 1 Dec: items taken for a turn stay on disk (inflight.json) until the turn record is written, so a turn lost to a
  // board restart does not lose an answered decision or the owner's words: recoverInflight puts them back.
  if (due.length) {
    const t = inflightFile(raysRoot, ray) + ".tmp";
    writeFileSync(
      t,
      JSON.stringify({
        pid: process.pid,
        birth: processBirth(),
        at: new Date(now).toISOString(),
        items: due,
      }),
    );
    renameSync(t, inflightFile(raysRoot, ray));
  }
  const tmp = f + ".tmp";
  writeFileSync(tmp, later.map((i) => JSON.stringify(i) + "\n").join(""));
  renameSync(tmp, f);
  return due.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const inflightFile = (raysRoot: string, ray: string) =>
  path.join(harnessDir(raysRoot, ray), "inflight.json");
export const inflightToolsFile = (root: string, ray: string, pid: number) =>
  path.join(harnessDir(root, ray), `tools-inflight-${pid}.json`);
export function readInflight(
  root: string,
  ray: string,
): { pid: number; at: string; items: InboxItem[] } | null {
  try {
    return JSON.parse(readFileSync(inflightFile(root, ray), "utf8"));
  } catch {
    return null;
  }
}
/** Items the running turn has taken and not yet recorded (so the chat can still show the owner's words). */
export function inflight(raysRoot: string, ray: string): InboxItem[] {
  return readInflight(raysRoot, ray)?.items ?? [];
}
/** The turn that took the items has written its record: forget them. */
export function settle(raysRoot: string, ray: string): void {
  rmSync(inflightFile(raysRoot, ray), { force: true });
  rmSync(inflightToolsFile(raysRoot, ray, process.pid), { force: true });
}
/** Items a lost turn had taken go back into the inbox (unless the process that took them still runs). */
export function recoverInflight(
  raysRoot: string,
  ray: string,
  isAlive: Alive = alive,
): number {
  const f = inflightFile(raysRoot, ray);
  if (!existsSync(f)) return 0;
  let rec: { pid: number; birth?: string; at?: string; items: InboxItem[] };
  try {
    rec = JSON.parse(readFileSync(f, "utf8"));
  } catch {
    rmSync(f, { force: true });
    return 0;
  }
  if (rec.pid && isAlive(rec.pid, rec)) return 0;
  for (const i of rec.items ?? []) enqueue(raysRoot, ray, i);
  rmSync(f, { force: true });
  if (Number.isSafeInteger(rec.pid) && rec.pid > 0)
    rmSync(inflightToolsFile(raysRoot, ray, rec.pid), { force: true });
  return rec.items?.length ?? 0;
}

/** One message from many items: the owner's words first, then everything else that happened, in time order. */
export function combine(items: InboxItem[]): string {
  const owner = items.filter((i) => i.kind === "owner");
  const rest = items.filter((i) => i.kind !== "owner");
  const line = (i: InboxItem) =>
    `- ${i.at.slice(0, 16).replace("T", " ")} ${i.kind}${i.ref ? ` (${i.ref})` : ""}: ${i.text ?? ""}`;
  const parts: string[] = [];
  if (owner.length)
    parts.push(
      "## From the owner\n" +
        owner
          .map((i) => (owner.length === 1 ? (i.text ?? "") : line(i)))
          .join("\n"),
    );
  if (rest.length)
    parts.push("## Since the last turn\n" + rest.map(line).join("\n"));
  return parts.join("\n\n");
}
