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
/** A reply that did something: the messages of its commits and the links that stand under it in the chat. */
export type Change = {
  turn: string;
  href: string;
  at: string;
  project: string;
  /** What it did to the requirement whose page shows it. */
  note?: string;
  commits: { hash: string; subject: string; href: string }[];
  actions: Drawn | null;
};
export type Lanes = { failing: number; passing: number; inbox: number };
const SHOWN = 3;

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

/** Owner 27 Dec: a part with more rows than fit scrolls in place, and its button opens all of them in a window. */
function part(
  name: string,
  title: string,
  rows: Drawn[],
  list = "",
  counted = false,
) {
  const more = rows.length > SHOWN;
  return (
    <section key={name} class="overview-part" data-overview={name}>
      <h3>
        <span>{title}</span>
        {counted ? <small>{rows.length}</small> : null}
        {list && more ? (
          <button type="button" class="quiet" data-open-list={list}>
            Show all
          </button>
        ) : null}
      </h3>
      <div
        class="overview-scroll"
        data-scroll-key={"part-" + name}
        tabindex={more ? "0" : undefined}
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

const COMMITS = 3;
function changeRow(change: Change, open: Set<string>) {
  const all = change.commits,
    fits = all.length <= COMMITS + 1 ? all.length : COMMITS,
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
    <div key={change.turn} class="change-row" data-change={change.turn}>
      <div class="change-what">
        {change.project ? <strong>{change.project}</strong> : null}
        {change.note ? <small>{change.note}</small> : null}
        {all.slice(0, fits).map(line)}
        {all.length > fits ? (
          <details data-change-more={change.turn} open={open.has(change.turn)}>
            <summary>{all.length - fits + " more commits"}</summary>
            {all.slice(fits).map(line)}
          </details>
        ) : null}
        {change.actions}
      </div>
      <a class="change-reply" href={change.href}>
        <span>Reply</span> <small>{ago(change.at)}</small>
      </a>
    </div>
  );
}
/** Newest first: only replies that did something, with their commit messages and actions, never the text of the reply. */
export function WhatChanged({
  changes,
  open,
}: {
  changes: Change[];
  open: Set<string>;
}) {
  if (!changes.length) return null;
  return part(
    "changed",
    "What changed",
    changes.map((change) => changeRow(change, open)),
    "changed",
  );
}
