/** A document or decision that one person passes on to another through their personal agent. Only the reference is kept.
 * Its title, and whether both may still open it, are looked up again each time. Forwarding never opens anything to anyone. */
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { settings } from "./config.ts";
import type { DecisionService } from "./decisions.ts";
import {
  boardProjects,
  listArtifacts,
  projectCodeRepository,
  repositoryPreviews,
} from "./delivery-projects.ts";
import { readSource } from "./doc-embeds.ts";
import { docsList } from "./docs-list.ts";
import type { Forwardable, Notice } from "./notice-types.ts";
import { messageAt, opens, peopleOf, titleOf, type Place } from "./notices.ts";
import { firstSourceHeading } from "./vendor/md-embed.js";

type Board = Place & { decisions: Pick<DecisionService, "list"> };
/** `ref` is decision:<id>, message:<chat>/<message> for a question asked there, or a document as the board's own document links name it. */
type Kept = {
  id: string;
  ray: string;
  ref: string;
  from: string;
  at: string;
  note?: string;
};
export type Forward = { ray: string; to: string; ref: string; note?: string };
const MOST = 60,
  DOCUMENT = /\.(md|markdown|txt|csv)$/i;

/** One file for each forward: the chat's process writes them while the board's own process keeps the other notices. */
function folderOf(dir: string, person: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/i.test(person))
    throw Error("Unknown person.");
  return path.join(dir, "notices", person + "-forwarded");
}

type Found = {
  title: string;
  project?: string;
  decision?: string;
  /** Where the question was asked. */ message?: {
    id: string;
    chat: string;
    topic: boolean;
  };
};
/** What the reference names now, for this person. Nothing when it is gone or closed to them. */
export function lookUp(
  o: Board,
  person: string,
  ray: string,
  ref: string,
): Found | undefined {
  if (!opens(o, person).includes(ray)) return;
  const asked = /^message:([a-z0-9-]{1,80})\/([a-z0-9-]{1,80})$/i.exec(ref);
  if (asked) {
    const chat = asked[1]!,
      found = messageAt(o.root, { ray, chat, id: asked[2]! });
    return (
      found && {
        title: String(found.text ?? "").slice(0, 240),
        project: found.project,
        message: { id: found.id, chat, topic: found.topic },
      }
    );
  }
  const decision = /^decision:(.+)$/.exec(ref)?.[1];
  if (decision) {
    const found = o.decisions
      .list([ray], [decision])
      .find((row) => row.id === decision)?.decision;
    return found && { decision, title: found.title, project: found.project };
  }
  const project = /^(?:repo|artifact):([^/]+)\//.exec(ref)?.[1];
  if (!project && !ref.startsWith("rays:")) return;
  if (!ref.startsWith("artifact:") && !DOCUMENT.test(ref)) return;
  if (ref.split(/[\\/]/).includes("..")) return;
  try {
    const { title } = readSource(
      {
        rays: o.root,
        code: settings().codeRoot,
        team: person !== "owner",
      },
      ray,
      ref,
    );
    return { decision: undefined, title, project };
  } catch {
    return;
  }
}

/** Puts the reference into the other person's notifications. */
export function forward(o: Board, from: string, sent: Forward) {
  if (String(sent?.ref ?? "").startsWith("message:"))
    throw Error("NOT FORWARDED: only a document or a decision is forwarded.");
  return passOn(o, from, sent, 400);
}

/** One person's question or request to another, asked in a chat. It opens in that discussion, and what the other person
 * writes there stands under it. `from` is empty when no person started the turn. */
export function askPerson(
  o: Board,
  from: string,
  asked: { ray: string; chat: string; turn: string; to: string; text: string },
) {
  const text = String(asked.text ?? "").trim();
  if (!text) throw Error("NOT ASKED: write the question.");
  if (text.length > 2000)
    throw Error("NOT ASKED: keep the question under 2,000 characters.");
  return passOn(
    o,
    from,
    {
      ray: asked.ray,
      to: asked.to,
      ref: "message:" + asked.chat + "/" + asked.turn,
      note: text,
    },
    2000,
  );
}

function passOn(o: Board, from: string, sent: Forward, most: number) {
  const ray = String(sent?.ray ?? ""),
    ref = String(sent?.ref ?? ""),
    wanted = String(sent?.to ?? "")
      .trim()
      .replace(/^@/, "")
      .toLowerCase(),
    note = String(sent?.note ?? "")
      .trim()
      .slice(0, most);
  // A turn no person started looks with the owner's eyes; the receiver is checked on their own below.
  const thing = lookUp(o, from || "owner", ray, ref);
  if (!thing)
    throw Error(
      "NOT FORWARDED: no such document or decision is open to this person in " +
        ray +
        ".",
    );
  const others = peopleOf(o.accounts, ray).filter(({ id }) => id !== from),
    named = others.filter(
      ({ name, handle }) =>
        handle.toLowerCase() === wanted || name.toLowerCase() === wanted,
    );
  if (named.length !== 1)
    throw Error(
      "NOT FORWARDED: " +
        (named.length
          ? "several people have this name: " +
            named.map(({ handle }) => handle).join(", ")
          : "nobody named " +
            JSON.stringify(sent?.to ?? "") +
            " has a login that opens the whole workspace " +
            ray +
            ". Those who have: " +
            (others.map(({ handle }) => handle).join(", ") || "nobody else")) +
        ".",
    );
  const to = named[0]!;
  if (!lookUp(o, to.id, ray, ref))
    throw Error("NOT FORWARDED: " + to.handle + " may not open it.");
  const id = Date.now() + "-" + randomUUID(),
    folder = folderOf(o.dir, to.id),
    temp = path.join(folder, id + ".tmp"),
    kept: Kept = {
      id,
      ray,
      ref,
      from,
      at: new Date().toISOString(),
      ...(note ? { note } : {}),
    };
  mkdirSync(folder, { recursive: true });
  writeFileSync(temp, JSON.stringify(kept), { mode: 0o600 });
  renameSync(temp, path.join(folder, id + ".json"));
  return { to: to.handle, title: thing.title };
}

/** What others passed on to this person and they may still open. */
export function forwardsFor(
  o: Board,
  person: string,
  seen: Set<string>,
): Notice[] {
  const folder = folderOf(o.dir, person);
  let names: string[];
  try {
    names = readdirSync(folder).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
  return names
    .sort()
    .reverse()
    .slice(0, MOST)
    .flatMap((name): Notice[] => {
      let kept: Kept;
      try {
        kept = JSON.parse(readFileSync(path.join(folder, name), "utf8"));
      } catch {
        return [];
      }
      const thing = lookUp(o, person, kept.ray, kept.ref);
      if (!thing) return [];
      const who =
        peopleOf(o.accounts, kept.ray).find(({ id }) => id === kept.from)
          ?.name ?? "";
      if (thing.message) {
        const { id, chat, topic } = thing.message,
          place = new URLSearchParams({
            ...(thing.project ? { project: thing.project } : {}),
            ...(topic ? { topic: chat } : {}),
          });
        return [
          {
            ids: [kept.id],
            kind: "asked" as const,
            who,
            ray: kept.ray,
            project: titleOf(o.root, kept.ray, thing.project),
            text: kept.note ?? thing.title,
            at: kept.at,
            seen: seen.has(kept.id),
            href: "/board/p/" + kept.ray + "?" + place + "#turn-" + id,
            chat: kept.ray + "/" + chat,
          },
        ];
      }
      const query = new URLSearchParams(
        thing.decision
          ? { decision: thing.decision }
          : {
              ...(thing.project ? { project: thing.project } : {}),
              doc: kept.ref,
            },
      );
      return [
        {
          ids: [kept.id],
          kind: "forward" as const,
          who,
          ray: kept.ray,
          project: titleOf(o.root, kept.ray, thing.project),
          text: thing.title,
          ...(kept.note ? { note: kept.note } : {}),
          at: kept.at,
          seen: seen.has(kept.id),
          href: "/board/p/" + kept.ray + "?" + query,
          ...(thing.decision
            ? { decision: thing.decision }
            : { doc: kept.ref }),
        },
      ];
    });
}

const titles = new Map<string, { mtime: number; title: string }>();
/** A document's first heading, read again only when the file changed. */
function headingOf(file: string, mtime: number) {
  const known = titles.get(file);
  if (known?.mtime === mtime) return known.title;
  let title = "";
  try {
    if (/\.(md|markdown)$/i.test(file))
      title = firstSourceHeading(readFileSync(file, "utf8"));
  } catch {}
  title ||= path.basename(file);
  if (titles.size > 20_000) titles.clear();
  titles.set(file, { mtime, title });
  return title;
}

/** Documents and decisions this person can open whose title, file name or question holds the words, closest first. */
export function forwardable(
  o: Board,
  person: string,
  text: string,
  only = "",
): Forwardable[] {
  const words = [
      ...new Set(
        text
          .toLowerCase()
          .split(/[\s,;|]+/)
          .filter((word) => word.length > 1),
      ),
    ],
    rows: (Forwardable & { score: number })[] = [];
  for (const ray of opens(o, person)) {
    if (only && only !== ray) continue;
    const to = peopleOf(o.accounts, ray)
        .filter(({ id }) => id !== person)
        .map(({ handle }) => handle),
      projects = boardProjects(o.root, ray),
      listed = new Set<string>();
    const add = (
      row: Pick<Forwardable, "kind" | "title" | "ref" | "at" | "project">,
      more: string,
    ) => {
      const title = row.title.toLowerCase(),
        rest = more.toLowerCase(),
        score = words.reduce(
          (sum, word) =>
            sum + (title.includes(word) ? 2 : rest.includes(word) ? 1 : 0),
          0,
        );
      if (score || !words.length) rows.push({ ...row, ray, to, score });
    };
    for (const row of o.decisions.list([ray]))
      if (row.decision)
        add(
          {
            kind: "decision",
            title: row.decision.title,
            ref: "decision:" + row.id,
            at: row.decision.createdAt,
            project:
              projects.find(({ id }) => id === row.decision!.project)?.title ??
              "",
          },
          row.decision.question ?? "",
        );
    for (const { id, title: project } of projects) {
      const repo = projectCodeRepository(o.root, ray, id);
      for (const file of repo ? repositoryPreviews(repo) : []) {
        const abs = path.join(repo!, file.name);
        if (!DOCUMENT.test(file.name) || listed.has(abs)) continue;
        listed.add(abs);
        add(
          {
            kind: "document",
            title: headingOf(abs, file.mtime),
            ref: "repo:" + id + "/" + file.name,
            at: new Date(file.mtime).toISOString(),
            project,
          },
          file.name,
        );
      }
      for (const item of listArtifacts(o.root, ray, id))
        if (
          item.kind === "note" ||
          (item.kind === "file" && DOCUMENT.test(item.filename))
        )
          add(
            {
              kind: "document",
              title: item.title,
              ref: "artifact:" + id + "/" + item.id,
              at: item.createdAt,
              project,
            },
            item.kind === "file" ? item.filename : "",
          );
    }
    for (const item of docsList(o.root, ray))
      if (DOCUMENT.test(item.path) && !listed.has(path.join(o.root, item.path)))
        add(
          {
            kind: "document",
            title: item.title,
            ref: "rays:" + item.path,
            at: new Date(item.mtime).toISOString(),
            project: "",
          },
          item.path,
        );
  }
  return rows
    .sort((a, b) => b.score - a.score || b.at.localeCompare(a.at))
    .slice(0, 25)
    .map(({ score: _, ...row }) => row);
}

/** The same as the personal agent reads it. */
export function forwardableText(found: Forwardable[], away: string[]) {
  const who = new Map(
    found.map(({ board, ray, to }) => [
      ray + (board ? " on the " + board + " board" : ""),
      to,
    ]),
  );
  return [
    found.length
      ? "Closest first: reference | place | kind | date | title"
      : "No document or decision holds these words. Try other words of its title.",
    ...found.map((row) =>
      [
        "- " + row.ref,
        [row.board, row.ray, row.project].filter(Boolean).join(" / "),
        row.kind,
        row.at.slice(0, 10),
        row.title,
      ].join(" | "),
    ),
    ...[...who].map(
      ([place, to]) =>
        "Who can get something from " +
        place +
        ": " +
        (to.join(", ") || "nobody, no other person has a login that opens it") +
        ".",
    ),
    ...away,
  ].join("\n");
}
