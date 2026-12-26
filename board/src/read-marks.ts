/** Owner 26 Dec: the tree counts the replies a person has not seen. What they have seen is kept on the board, so it
 * is the same on every device they use. */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

/** Replies that ended before `since`, the first time the person opened the tree, never count as new. */
export type ReadMarks = { since: string; chats: Record<string, string> };
const ID = /^[a-z0-9][a-z0-9-]{0,80}$/i;

function fileOf(dir: string, person: string) {
  if (!ID.test(person)) throw Error("Unknown person.");
  return path.join(dir, "read-marks", person + ".json");
}
function save(file: string, marks: ReadMarks) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(marks), { mode: 0o600 });
  renameSync(temp, file);
}
export function readMarks(dir: string, person: string): ReadMarks {
  const file = fileOf(dir, person);
  if (existsSync(file))
    try {
      const { since, chats } = JSON.parse(readFileSync(file, "utf8"));
      if (typeof since === "string" && chats) return { since, chats };
    } catch {}
  const marks = { since: new Date().toISOString(), chats: {} };
  save(file, marks);
  return marks;
}
/** How many replies of a chat ended after the last one the person saw. */
export function unseen(marks: ReadMarks, chat: string, ended: string[]) {
  const seen = marks.chats[chat] ?? marks.since;
  return ended.filter((at) => at > seen).length;
}
/** The page tells when the newest reply it shows of a chat ended. */
export function markRead(
  dir: string,
  root: string,
  ray: string,
  person: string,
  body: unknown,
) {
  const { chat, at } = (body ?? {}) as { chat?: unknown; at?: unknown },
    time = Date.parse(String(at));
  if (
    typeof chat !== "string" ||
    !ID.test(chat) ||
    !Number.isFinite(time) ||
    !existsSync(
      path.join(root, ray, ".board", "harness", "chats", chat, "chat.json"),
    )
  )
    return Response.json({ error: "No such chat." }, { status: 404 });
  const marks = readMarks(dir, person),
    seen = new Date(Math.min(time, Date.now())).toISOString();
  if (seen > (marks.chats[chat] ?? marks.since)) {
    marks.chats[chat] = seen;
    save(fileOf(dir, person), marks);
  }
  return Response.json({ ok: true });
}
