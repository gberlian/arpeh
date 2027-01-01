import { homeReplies } from "./board-tree";
import { readMarks } from "./read-marks";
import { choiceTaken } from "./decision-kind";
import { watchView } from "./harness/order-watch.ts";
import { personFolder } from "./harness/personal-login.ts";
import { archivedTopic } from "./board-tasks.ts";
/** What a person is told in their personal agent: a decision assigned to them, their name in a message, and messages of
 * teammates and in chats they follow. Only the place of a message is kept. Its words, and whether this person may still
 * read them, are looked up again each time. No model is asked. */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { installDir, settings } from "./config.ts";
import type { Notice } from "./notice-types.ts";
import type { DecisionService } from "./decisions.ts";
import { getBoardProject } from "./delivery-projects.ts";
import { forward, forwardable, forwardsFor } from "./forwards.ts";
import { parseChatImages } from "./harness/chat-images.ts";
import {
  letterFile,
  lettersFor,
  lettersText,
  markTask,
  sendLetter,
  others,
  threadOf,
} from "./letters.ts";
import { authorIn, memberAuthor, memberName } from "./people.ts";
import { projectNames } from "./projects.ts";
import { remoteBoards } from "./remote-boards.ts";
import { contactsAway } from "./remote-notices.ts";
import { TeamAccounts } from "./team-accounts.ts";

export const NOTICES_ROUTE = "/api/personal/notices";
const MOST = 200,
  ID = /^[a-z0-9][a-z0-9-]{0,80}$/i;

export type Place = { dir: string; root: string; accounts: TeamAccounts };
type Kept = {
  id: string;
  kind: "mention" | "message";
  ray: string;
  chat: string;
  at: string;
};
/** `chats` and `people`: true is followed, false is unfollowed by hand, nothing is the default. */
type Book = {
  chats: Record<string, boolean>;
  people: Record<string, boolean>;
  items: Kept[];
  seen: string[];
};

function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return;
  }
}
function bookFile(dir: string, person: string) {
  if (!ID.test(person)) throw Error("Unknown person.");
  return path.join(dir, "notices", person + ".json");
}
const bookOf = (dir: string, person: string): Book => ({
  chats: {},
  people: {},
  items: [],
  seen: [],
  ...read<Partial<Book>>(bookFile(dir, person)),
});
function keep(dir: string, person: string, book: Book) {
  const file = bookFile(dir, person),
    temp = file + "." + randomUUID();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(temp, JSON.stringify(book), { mode: 0o600 });
  renameSync(temp, file);
}

/** Everyone with a personal agent who may open every chat of this workspace. */
export function peopleOf(accounts: TeamAccounts, ray: string) {
  const all = [
    { id: "owner", name: "Owner", login: "owner" },
    ...accounts
      .list(ray)
      .filter((member) => !member.projectId)
      .map(({ id, name, username }) => ({ id, name, login: username })),
  ];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  // Two people with one name are told apart by their login.
  return all.map(({ id, name, login }) => ({
    id,
    name,
    handle:
      all.filter((other) => same(other.name, name)).length > 1 ? login : name,
  }));
}
export function opens({ root, accounts }: Place, person: string) {
  const all = projectNames(root);
  if (person === "owner") return all;
  const login = accounts.all().find((account) => account.id === person);
  if (!login || login.projectId) return [];
  return [login.workspace, ...(login.also ?? [])].filter((ray) =>
    all.includes(ray),
  );
}

const inWord = (sign: string | undefined) =>
  !!sign &&
  (sign.toLowerCase() !== sign.toUpperCase() ||
    (sign >= "0" && sign <= "9") ||
    sign === "_");
/** The people whose @name stands in the text. The longest name wins, so @Ann Lee does not also call Ann. */
export function mentioned(
  text: string,
  people: { id: string; handle: string }[],
) {
  const found = new Set<string>(),
    names = [...people].sort((a, b) => b.handle.length - a.handle.length),
    lower = text.toLowerCase();
  for (let at = lower.indexOf("@"); at >= 0; at = lower.indexOf("@", at + 1)) {
    // An @ inside a word, as in an email address, names nobody.
    if (inWord(lower[at - 1])) continue;
    const hit = names.find(
      ({ handle }) =>
        lower.startsWith(handle.toLowerCase(), at + 1) &&
        !inWord(lower[at + 1 + handle.length]),
    );
    if (hit) found.add(hit.id);
  }
  return found;
}

/** A person sent a message. Whoever writes in a chat follows it from then on, until they stop following it. */
export function tell(
  o: Place,
  sent: { id: string; ray: string; chat: string; text: string; from: string },
) {
  const people = peopleOf(o.accounts, sent.ray),
    named = mentioned(sent.text, people),
    chat = sent.ray + "/" + sent.chat;
  for (const { id } of people) {
    const book = bookOf(o.dir, id);
    if (id === sent.from) {
      if (book.chats[chat] !== undefined) continue;
      book.chats[chat] = true;
    } else {
      const follows = book.chats[chat] ?? book.people[sent.from] ?? false;
      if (
        (!named.has(id) && !follows) ||
        book.items.some((item) => item.id === sent.id)
      )
        continue;
      book.items = [
        {
          id: sent.id,
          kind: named.has(id) ? ("mention" as const) : ("message" as const),
          ray: sent.ray,
          chat: sent.chat,
          at: new Date().toISOString(),
        },
        ...book.items,
      ].slice(0, MOST);
    }
    keep(o.dir, id, book);
  }
}

/** Passes on what the chat answered and tells the others afterwards, so that sending never waits for it. */
export function told<T extends { id: string; probe?: boolean }>(
  result: T,
  req: Request,
  root: string,
  ray: string,
  chat: string,
  text: unknown,
): T {
  const author = memberAuthor(req),
    named = memberName(req);
  if (!result.probe && root === settings().root)
    setTimeout(() => {
      try {
        const accounts = new TeamAccounts(installDir()),
          from = named
            ? accounts.list(ray).find((m) => authorIn(ray, m.id) === author)?.id
            : "owner";
        if (from)
          tell(
            { dir: installDir(), root, accounts },
            { id: result.id, ray, chat, text: String(text ?? ""), from },
          );
      } catch (error) {
        console.error("Could not notify about a message:", error);
      }
    });
  return result;
}

type Saved = { text?: string; by?: string };
const briefs = new Map<string, { at: number; saved: Saved }>();
/** A saved turn can be large and the page asks often, so its first words are read again only when the file changed. */
function brief(file: string) {
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (!at) return;
  const kept = briefs.get(file);
  if (kept?.at === at) return kept.saved;
  const full = read<Saved>(file);
  if (!full) return;
  const saved = { text: String(full.text ?? "").slice(0, 400), by: full.by };
  if (briefs.size > 2000) briefs.clear();
  briefs.set(file, { at, saved });
  return saved;
}

/** The message where it stands now: answered, waiting, or joined with the one before it. Nothing once it is deleted. */
export function messageAt(
  root: string,
  item: Pick<Kept, "ray" | "chat" | "id">,
) {
  const dir = path.join(
      root,
      item.ray,
      ".board",
      "harness",
      "chats",
      item.chat,
    ),
    chat = read<{ projectId?: string; topic?: { card?: string } }>(
      path.join(dir, "chat.json"),
    );
  if (!chat || archivedTopic(path.join(root, item.ray), chat)) return;
  const turn = (id: string) => brief(path.join(dir, "turns", id + ".json")),
    waiting = () => {
      const queued = path.join(dir, "queued"),
        name =
          existsSync(queued) &&
          readdirSync(queued).find((file) =>
            file.endsWith("-" + item.id + ".json"),
          );
      return name ? read<Saved>(path.join(queued, name)) : undefined;
    };
  let id = item.id,
    saved = turn(id) ?? waiting();
  if (!saved) {
    id =
      read<Record<string, string>>(path.join(dir, "joined.json"))?.[id] ?? "";
    saved = id ? turn(id) : undefined;
  }
  return (
    saved && { id, project: chat.projectId, topic: !!chat.topic, ...saved }
  );
}
export function titleOf(root: string, ray: string, project?: string) {
  try {
    if (project) return getBoardProject(root, ray, project).title;
  } catch {}
  return "";
}

type Assigned = Record<
  string,
  { to: string; event: string; by?: string; at?: string }
>;
/** Everything this person may see now, newest first. */
export function noticesFor(
  o: Place & { decisions: Pick<DecisionService, "list"> },
  person: string,
) {
  const mine = opens(o, person),
    book = bookOf(o.dir, person),
    seen = new Set(book.seen),
    out: Notice[] = [];
  for (const item of book.items) {
    if (!mine.includes(item.ray)) continue;
    const message = messageAt(o.root, item);
    if (!message) continue;
    const chat = item.ray + "/" + item.chat,
      isSeen = seen.has(item.id),
      group =
        item.kind === "message" &&
        out.find(
          (row) =>
            row.kind === "message" && row.chat === chat && row.seen === isSeen,
        );
    if (group) {
      group.ids.push(item.id);
      const who = message.by || "Owner";
      if (!group.who.split(", ").includes(who)) group.who += ", " + who;
      continue;
    }
    const query = new URLSearchParams({
      ...(message.project ? { project: message.project } : {}),
      ...(message.topic ? { topic: item.chat } : {}),
    });
    out.push({
      ids: [item.id],
      kind: item.kind,
      who: message.by || "Owner",
      ray: item.ray,
      project: titleOf(o.root, item.ray, message.project),
      text: String(message.text ?? "")
        .trim()
        .slice(0, 240),
      at: item.at,
      seen: isSeen,
      href: "/board/p/" + item.ray + "?" + query + "#turn-" + message.id,
      chat,
    });
  }
  for (const ray of mine) {
    const saved =
        read<Assigned>(path.join(o.root, ray, ".board", "assignments.json")) ??
        {},
      ids = Object.keys(saved).filter(
        (id) => saved[id]!.to === person && saved[id]!.by !== person,
      );
    if (!ids.length) continue;
    const people = peopleOf(o.accounts, ray);
    for (const row of o.decisions.list([ray], ids)) {
      const given = saved[row.id];
      if (
        !given ||
        !ids.includes(row.id) ||
        row.state !== "pending" ||
        !row.decision
      )
        continue;
      out.push({
        ids: [given.event],
        kind: "assigned",
        who: people.find(({ id }) => id === given.by)?.name ?? "",
        ray,
        project: "",
        text: row.decision.title,
        at: given.at ?? "",
        seen: seen.has(given.event),
        href: "/board/p/" + ray + "?decision=" + encodeURIComponent(row.id),
        decision: row.id,
      });
    }
  }
  const { alerts, watch } = watchView(
    path.join(
      process.env.APETOWN_PERSONAL_ROOT || path.join(o.dir, "personal"),
      personFolder(person),
    ),
    o.root,
    person === "owner",
    mine,
    seen,
  );
  out.push(
    ...alerts,
    ...forwardsFor(o, person, seen),
    ...lettersFor(o, person, seen),
  );
  out.sort((a, b) => b.at.localeCompare(a.at));
  const others = new Map<string, string>();
  for (const ray of mine)
    for (const { id, name } of peopleOf(o.accounts, ray))
      if (id !== person) others.set(id, name);
  return {
    watch,
    unseen: out.filter((row) => !row.seen).length,
    items: out.slice(0, 60),
    people: [...others].map(([id, name]) => ({
      id,
      name,
      follows: book.people[id] === true,
    })),
    chats: Object.fromEntries(
      Object.entries(book.chats).filter(([chat]) =>
        mine.includes(chat.split("/")[0]!),
      ),
    ),
  };
}

/** Marks notices as seen, or starts and stops following a person or a chat this person may open. */
export function changeNotices(o: Place, person: string, body: unknown) {
  const { seen, follow, on } = (body ?? {}) as {
      seen?: unknown;
      follow?: { person?: unknown; chat?: unknown };
      on?: unknown;
    },
    book = bookOf(o.dir, person),
    mine = opens(o, person);
  if (Array.isArray(seen))
    book.seen = [
      ...new Set([
        ...seen.filter(
          (id): id is string => typeof id === "string" && ID.test(id),
        ),
        ...book.seen,
      ]),
    ].slice(0, MOST * 3);
  else if (typeof follow?.person === "string" && typeof on === "boolean") {
    const id = follow.person;
    if (
      id === person ||
      !mine.some((ray) => peopleOf(o.accounts, ray).some((x) => x.id === id))
    )
      throw Error("You share no workspace with this person.");
    book.people[id] = on;
  } else if (typeof follow?.chat === "string" && typeof on === "boolean") {
    const [ray = "", chat = "", more] = follow.chat.split("/");
    if (
      more !== undefined ||
      !mine.includes(ray) ||
      !ID.test(chat) ||
      !existsSync(
        path.join(o.root, ray, ".board", "harness", "chats", chat, "chat.json"),
      )
    )
      throw Error("No such chat.");
    book.chats[ray + "/" + chat] = on;
  } else throw Error("Nothing to change.");
  keep(o.dir, person, book);
}

/** Home shares the inbox's waiting rule and the tree's visible workspaces. Do not count history as new alerts. */
export function homeActivity(
  o: Place & { decisions: Pick<DecisionService, "list"> },
  person: string,
  notices: Notice[],
) {
  const mine = opens(o, person);
  const activity = homeReplies(o.root, mine, readMarks(o.dir, person));
  const assigned = new Map(
    mine.map((ray) => [
      ray,
      read<Assigned>(path.join(o.root, ray, ".board", "assignments.json")) ??
        {},
    ]),
  );
  for (const { ray, id, decision, state, answer } of o.decisions.list(
    person === "owner" ? undefined : mine,
  )) {
    if (
      !decision ||
      state !== "pending" ||
      answer ||
      choiceTaken(decision) ||
      !assigned.has(ray)
    )
      continue;
    const given = assigned.get(ray)?.[id];
    if (given && given.to !== person) continue;
    if (notices.some((n) => n.ray === ray && n.decision === id))
      continue;
    activity.push({
      kind: "decision",
      ids: [ray + ":" + id],
      ray,
      who: "",
      project: titleOf(o.root, ray, decision.project),
      decision: id,
      text: decision.title,
      at: given?.at || decision.createdAt,
      seen: false,
      href:
        "/board/p/" +
        encodeURIComponent(ray) +
        "?decision=" +
        encodeURIComponent(id),
    });
  }
  return activity;
}

export async function handleNotices(
  req: Request,
  person: string,
  trusted: boolean,
  root: string,
  accounts: TeamAccounts,
  decisions: DecisionService,
) {
  const o = { dir: installDir(), root, accounts, decisions },
    headers = { "cache-control": "private, no-store" };
  if (person !== "owner" && !opens(o, person).length)
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const asked = new URL(req.url).searchParams;
  if (req.method === "POST") {
    if (!trusted)
      return Response.json({ error: "Forbidden" }, { status: 403, headers });
    try {
      const body = await req.json().catch(() => null);
      if (body?.letter)
        return Response.json(
          {
            letter: sendLetter(
              o,
              person,
              body.letter,
              parseChatImages(body.letter.images, person),
            ),
          },
          { headers },
        );
      if (body?.task)
        return Response.json(
          {
            task: markTask(o, person, body.task.id, body.task.state) ?? null,
          },
          { headers },
        );
      if (body?.forward)
        return Response.json(
          { forwarded: forward(o, person, body.forward) },
          { headers },
        );
      // A follow action from an older, still open page must not target a local namesake.
      if (body?.board !== undefined)
        throw Error("Change notifications on that board.");
      changeNotices(o, person, body);
    } catch (error) {
      return Response.json(
        { error: (error as Error).message },
        { status: 400, headers },
      );
    }
  } else if (req.method !== "GET")
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  const other = asked.get("letters"),
    file = asked.get("file");
  if (other && file) {
    const saved = letterFile(o, person, other, file, req.headers.get("range"));
    saved.headers.set("cache-control", headers["cache-control"]);
    return saved;
  }
  if (other !== null)
    return Response.json(
      other
        ? { thread: threadOf(o, person, other) ?? null }
        : { recent: lettersText(o, person) },
      { headers },
    );
  const find = asked.get("find");
  if (find !== null)
    return Response.json(
      {
        found: forwardable(o, person, find, asked.get("workspace") ?? ""),
      },
      { headers },
    );
  const ray = asked.get("ray") ?? "",
    contacts = asked.has("contacts"),
    away =
      ray === "*" && person === "owner" && !asked.has("local")
        ? await contactsAway(remoteBoards())
        : [],
    // The personal agent asks for everyone this person can write to, whatever page is open.
    here =
      ray === "*"
        ? [...others(o, person), ...away]
            .filter(
              ({ handle }, i, list) =>
                list.findIndex(
                  (one) => one.handle.toLowerCase() === handle.toLowerCase(),
                ) === i,
            )
            .map(({ id, handle }) => ({ id, handle }))
        : opens(o, person).includes(ray)
          ? peopleOf(accounts, ray)
              .filter(({ id }) => id !== person)
              .map(({ id, handle }) => ({ id, handle }))
          : undefined;
  if (contacts) return Response.json({ here }, { headers });
  const all = noticesFor(o, person);
  const activity =
    asked.get("home") === "1" ? homeActivity(o, person, all.items) : undefined;
  return Response.json({ ...all, here, activity }, { headers });
}
