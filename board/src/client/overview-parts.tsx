/** @jsxImportSource tradjs/client */
import { ago } from "./workspace-view";

/** Owner 26 Dec: an Overview first says what state it is in, what waits for the owner, what agents are doing and what changed. */
export type Question = {
  id: string;
  title: string;
  asks: string;
  day: string;
  project: string;
};
export type Work = {
  id: string;
  href: string;
  project: string;
  line: string;
  at: string;
};
type Drawn = ReturnType<typeof meta>;
/** A link under a reply; after many documents the last one only says how many more there are. */
type Item = { kind: string; count?: number };
/** Draws links the way they stand under the reply in the chat. */
type Links = (items: Item[]) => Drawn;
/** A reply that did something: the messages of its commits and the links that stand under it in the chat. */
export type Change = {
  turn: string;
  href: string;
  at: string;
  project: string;
  /** What it did to the requirement whose page shows it. */
  note?: string;
  commits: { hash: string; subject: string; href: string }[];
  items: Item[];
};
export type Lanes = {
  failing: number;
  passing: number;
  unbuilt: number;
  unknown: number;
};

/** Each part is its own text, so its label can be translated. */
function meta(parts: string[]) {
  return (
    <span class="overview-meta">
      {parts.filter(Boolean).map((part, index) => (
        <span key={part}>
          {index ? " · " : null}
          <span>{part}</span>
        </span>
      ))}
    </span>
  );
}

/** Owner 27 Dec: a part with more rows than fit scrolls in place, and its button opens all of them in a window.
 * The page measures the part and shows the button only where something is out of sight. */
function part(
  name: string,
  title: string,
  rows: Drawn[],
  list = "",
  counted = false,
  more = false,
) {
  return (
    <section key={name} class="overview-part" data-overview={name}>
      <h3>
        <span>{title}</span>
        {counted ? <small>{rows.length}</small> : null}
        {list ? (
          <button
            type="button"
            class="quiet"
            data-open-list={list}
            hidden={true}
          >
            Show all
          </button>
        ) : null}
      </h3>
      <div
        class="overview-scroll"
        data-scroll-key={"part-" + name}
        data-more={more ? "1" : undefined}
      >
        {rows}
      </div>
    </section>
  );
}

export function NeedsYou({ questions }: { questions: Question[] }) {
  if (!questions.length) return null;
  return part(
    "needs",
    "Needs you",
    questions.map((q) => (
      <button
        key={q.id}
        type="button"
        class="overview-row"
        data-overview-decision={q.id}
      >
        <strong>{q.title}</strong>
        <small>{q.day}</small>
        {meta([q.project, q.asks])}
      </button>
    )),
    "decisions",
    true,
  );
}

/** Only while a reply runs: what its agent wrote last, or the step that runs now. */
export function WorkingNow({ work }: { work: Work[] }) {
  if (!work.length) return null;
  return part(
    "working",
    "Working now",
    work.map((w) => (
      <a key={w.id} class="overview-row" href={w.href}>
        <span class="overview-line">
          {w.project ? <strong>{w.project + " "}</strong> : null}
          <span>{w.line || "Thinking"}</span>
        </span>
        <small>{ago(w.at)}</small>
      </a>
    )),
  );
}

const COMMITS = 3,
  ACTIONS = 6;
/** How many stand in the row itself; a single one is never folded away. */
const fitting = (all: unknown[], limit: number) =>
  all.length <= limit + 1 ? all.length : limit;
/** The rest of a long row, one click away; it stays open when the page is drawn again. */
function folded(
  id: string,
  label: string,
  open: Set<string>,
  rest: Drawn | Drawn[],
) {
  return (
    <details data-change-more={id} open={open.has(id)}>
      <summary>{label}</summary>
      {rest}
    </details>
  );
}
function changeRow(change: Change, open: Set<string>, links: Links) {
  const { turn, commits, items } = change,
    messages = fitting(commits, COMMITS),
    actions = fitting(items, ACTIONS),
    rest = items.slice(actions),
    line = (one: Change["commits"][number]) => (
      <a
        key={one.hash}
        class="change-commit"
        data-change-commit=""
        href={one.href}
      >
        {one.subject}
      </a>
    );
  return (
    <div key={turn} class="change-row" data-change={turn}>
      <div class="change-what">
        {change.project ? <strong>{change.project}</strong> : null}
        {change.note ? <small>{change.note}</small> : null}
        {commits.slice(0, messages).map(line)}
        {commits.length > messages
          ? folded(
              turn,
              commits.length - messages + " more commits",
              open,
              commits.slice(messages).map(line),
            )
          : null}
        {items.length ? links(items.slice(0, actions)) : null}
        {rest.length
          ? folded(
              turn + ":actions",
              rest.reduce((sum, item) => sum + (item.count ?? 1), 0) +
                " more actions",
              open,
              links(rest),
            )
          : null}
      </div>
      <a class="change-reply" href={change.href}>
        <span>Reply</span> <small>{ago(change.at)}</small>
      </a>
    </div>
  );
}
/** Newest first: only replies that did something, with their commit messages and actions, never the text of the reply. */
/** A page holds the newest few, so that a phone gets past them in a few swipes; the window holds all. */
const NEWEST = 4;
export function WhatChanged({
  changes,
  open,
  links,
  all = false,
}: {
  changes: Change[];
  open: Set<string>;
  links: Links;
  all?: boolean;
}) {
  if (!changes.length) return null;
  const shown = all ? changes : changes.slice(0, NEWEST);
  return part(
    "changed",
    "What changed",
    shown.map((change) => changeRow(change, open, links)),
    "changed",
    false,
    shown.length < changes.length,
  );
}
