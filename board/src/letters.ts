/** What one person writes to another through their personal agent: words, files, a document, or a task that the other
 * accepts and finishes. Only these two can read it, and only while they share a workspace. */
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { DecisionService } from "./decisions.ts";
import { lookUp } from "./forwards.ts";
import {
  type ChatImage,
  type ChatImageUpload,
  saveChatImages,
  serveChatImage,
} from "./harness/chat-images.ts";
import type { Notice, Thread } from "./notice-types.ts";
import { opens, peopleOf, type Place } from "./notices.ts";

type Board = Place & { decisions: Pick<DecisionService, "list"> };
type Letter = {
  id: string;
  from: string;
  to: string;
  ray: string;
  at: string;
  text: string;
  /** A document or decision, named as in forwards.ts. */ ref?: string;
  files?: ChatImage[];
  task?: { accepted?: string; done?: string };
};
export type Sent = {
  to: string;
  text: string;
  ray?: string;
  ref?: string;
  task?: boolean;
};
const MOST = 200,
  LONGEST = 10_000;

const home = (dir: string) => path.join(dir, "letters");
const keyOf = (a: string, b: string) =>
  createHash("sha256")
    .update([a, b].sort().join(" "))
    .digest("hex")
    .slice(0, 32);
const folderOf = (dir: string, a: string, b: string) =>
  path.join(home(dir), keyOf(a, b), "items");

/** Everyone this person shares a workspace with, and the first workspace they share. */
export function others(o: Place, person: string, only = "") {
  const found = new Map<
    string,
    { id: string; name: string; handle: string; ray: string }
  >();
  for (const ray of opens(o, person))
    if (!only || only === ray)
      for (const one of peopleOf(o.accounts, ray))
        if (one.id !== person && !found.has(one.id))
          found.set(one.id, { ...one, ray });
  return [...found.values()];
}
/** The people this person may mean by a name. */
export function called(o: Place, person: string, name: unknown, ray = "") {
  const wanted = String(name ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
  return others(o, person, ray).filter(
    (one) =>
      one.handle.toLowerCase() === wanted || one.name.toLowerCase() === wanted,
  );
}

function lettersOf(o: Place, a: string, b: string): Letter[] {
  const folder = folderOf(o.dir, a, b);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .sort()
    .slice(-MOST)
    .flatMap((name) => {
      try {
        return [
          JSON.parse(readFileSync(path.join(folder, name), "utf8")) as Letter,
        ];
      } catch {
        return [];
      }
    });
}
function keep(o: Place, letter: Letter) {
  const folder = folderOf(o.dir, letter.from, letter.to),
    file = path.join(folder, letter.id + ".json"),
    temp = file + "." + randomUUID();
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(temp, JSON.stringify(letter), { mode: 0o600 });
  renameSync(temp, file);
}

export function sendLetter(
  o: Board,
  from: string,
  sent: Sent,
  uploads: readonly ChatImageUpload[] = [],
) {
  const text = String(sent?.text ?? "").trim(),
    ray = String(sent?.ray ?? "").trim(),
    ref = String(sent?.ref ?? "").trim();
  if (ray && !opens(o, from).includes(ray))
    throw Error(
      "NOT SENT: no workspace " + ray + " is open to this person here.",
    );
  const found = called(o, from, sent?.to, ray),
    to = found[0];
  if (!to || found.length > 1)
    throw Error(
      "NOT SENT: " +
        (to
          ? "several people have this name. Name the workspace or the login: " +
            found.map((one) => one.handle + " in " + one.ray).join(", ")
          : "nobody named " +
            JSON.stringify(sent?.to ?? "") +
            " shares a whole workspace with this person. Those who do: " +
            (others(o, from, ray)
              .map(({ handle }) => handle)
              .join(", ") || "nobody")) +
        ".",
    );
  if (!text && !ref && !uploads.length)
    throw Error("NOT SENT: the message is empty.");
  if (text.length > LONGEST)
    throw Error(
      "NOT SENT: a message can be up to 10,000 characters. Attach a longer text as a file.",
    );
  if (ref) {
    if (!ray || ref.startsWith("message:") || !lookUp(o, from, ray, ref))
      throw Error(
        "NOT SENT: no such document or decision is open to this person. Name its workspace and copy the reference.",
      );
    if (!lookUp(o, to.id, ray, ref))
      throw Error("NOT SENT: " + to.handle + " may not open that document.");
  }
  const files = saveChatImages(home(o.dir), keyOf(from, to.id), uploads),
    id = Date.now() + "-" + randomUUID();
  keep(o, {
    id,
    from,
    to: to.id,
    ray: ray || to.ray,
    at: new Date().toISOString(),
    text,
    ...(ref ? { ref } : {}),
    ...(files.length ? { files } : {}),
    ...(sent.task ? { task: {} } : {}),
  });
  return { id, to: to.handle };
}

/** The person who got a task accepts or finishes it. Nothing comes back when no message here has this ID. */
export function markTask(
  o: Place,
  person: string,
  id: unknown,
  state: unknown,
) {
  if (state !== "accepted" && state !== "done")
    throw Error("NOT CHANGED: a task is accepted or done.");
  for (const other of others(o, person)) {
    const letter = lettersOf(o, person, other.id).find((one) => one.id === id);
    if (!letter) continue;
    if (!letter.task || letter.to !== person)
      throw Error(
        "NOT CHANGED: only the person who got a task accepts or finishes it.",
      );
    const now = new Date().toISOString(),
      done = letter.task.done ?? (state === "done" ? now : undefined);
    letter.task = {
      accepted: letter.task.accepted ?? now,
      ...(done ? { done } : {}),
    };
    keep(o, letter);
    return { by: other.handle, text: letter.text };
  }
  return;
}

const about = (letter: Letter) =>
  letter.text ||
  (letter.files ?? []).map(({ name }) => name).join(", ") ||
  "A document";

/** New messages for this person, and what became of the tasks they gave. */
export function lettersFor(
  o: Place,
  person: string,
  seen: Set<string>,
): Notice[] {
  return others(o, person).flatMap((other) =>
    lettersOf(o, person, other.id)
      .slice(-30)
      .flatMap((letter): Notice[] => {
        const one = (id: string, kind: Notice["kind"], at: string): Notice => ({
          ids: [id],
          kind,
          who: other.name,
          ray: other.ray,
          project: "",
          text: about(letter).slice(0, 600),
          at,
          seen: seen.has(id),
          href: "/board/p/" + other.ray + "?letters=" + other.id,
          letters: other.id,
        });
        if (letter.to === person)
          return [one(letter.id, letter.task ? "task" : "letter", letter.at)];
        const { accepted, done } = letter.task ?? {};
        return [
          ...(accepted && accepted !== done
            ? [one(letter.id + "-accepted", "accepted", accepted)]
            : []),
          ...(done ? [one(letter.id + "-done", "done", done)] : []),
        ];
      }),
  );
}

/** The whole thread of two people, as one of them reads it. */
export function threadOf(
  o: Board,
  person: string,
  other: string,
): Thread | undefined {
  const them = others(o, person).find(({ id }) => id === other);
  if (!them) return;
  return {
    id: them.id,
    name: them.name,
    items: lettersOf(o, person, other).map((letter) => {
      const thing = letter.ref
        ? lookUp(o, person, letter.ray, letter.ref)
        : undefined;
      return {
        id: letter.id,
        mine: letter.from === person,
        at: letter.at,
        text: letter.text,
        files: (letter.files ?? []).map(({ file, name }) => ({ file, name })),
        ...(letter.task ? { task: letter.task } : {}),
        ...(letter.ref
          ? {
              document: thing
                ? {
                    title: thing.title,
                    ray: letter.ray,
                    ...(thing.decision
                      ? { decision: thing.decision }
                      : { doc: letter.ref }),
                  }
                : { title: "", ray: letter.ray },
            }
          : {}),
      };
    }),
  };
}

export function letterFile(
  o: Place,
  person: string,
  other: string,
  file: string,
  range?: string | null,
) {
  const theirs =
    others(o, person).some(({ id }) => id === other) &&
    lettersOf(o, person, other).some((letter) =>
      letter.files?.some((one) => one.file === file),
    );
  return theirs
    ? serveChatImage(home(o.dir), keyOf(person, other), file, range)
    : new Response("File not found", { status: 404 });
}

/** What the personal agent knows of it: who can be written to, the messages of two weeks and every open task. */
export function lettersText(o: Board, person: string) {
  const people = others(o, person);
  if (!people.length) return "";
  const since = new Date(Date.now() - 14 * 864e5).toISOString(),
    rows = people.flatMap((other) => {
      const all = lettersOf(o, person, other.id),
        last = all.findLast(({ from }) => from === person)?.at ?? "";
      return all
        .filter((one) => one.at > since || (one.task && !one.task.done))
        .slice(-12)
        .map((one) => ({
          at: one.at,
          line: [
            "- " + one.id,
            one.from === person ? "to " + other.handle : "from " + other.handle,
            one.at.slice(0, 16),
            one.task
              ? "TASK, " +
                (one.task.done
                  ? "done"
                  : one.task.accepted
                    ? "accepted, not done yet"
                    : "not accepted yet")
              : one.to === person && one.at > last
                ? "NOT ANSWERED"
                : "message",
            ...(one.files?.length
              ? ["files: " + one.files.map(({ name }) => name).join(", ")]
              : []),
            ...(one.ref
              ? [
                  "document: " +
                    (lookUp(o, person, one.ray, one.ref)?.title ??
                      "no longer open"),
                ]
              : []),
            one.text
              .split(/[ \n\r\t]+/)
              .join(" ")
              .slice(0, 700),
          ].join(" | "),
        }));
    });
  return [
    "## Private messages with teammates",
    "They can write to: " +
      people.map(({ handle, ray }) => handle + " (" + ray + ")").join(", ") +
      ".",
    ...rows
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(-30)
      .map(({ line }) => line),
  ].join(String.fromCharCode(10));
}
