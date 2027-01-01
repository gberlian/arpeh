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
  commits: { hash: string; subject: string; href: string; files?: string[] }[];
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

type RecordTile = {
  id: string;
  title: string;
  project: string;
  day: string;
  info: string;
};
type DecisionTile = RecordTile & {
  state: "waiting" | "taken" | "answered" | "dismissed";
};
const states = {
  waiting: "Needs you",
  taken: "Already chosen",
  answered: "Answered",
  dismissed: "Dismissed",
};

/** One tile per decision, not a second copy of the open questions. Only those count towards Needs you. */
export function WorkspaceRecords({
  decisions,
  documents,
}: {
  decisions: DecisionTile[];
  documents: RecordTile[];
}) {
  const waiting = decisions.filter((d) => d.state === "waiting").length;
  return (
    <div class="workspace-records">
      {decisions.length ? (
        <section class="overview-part" data-overview="decisions">
          <div data-overview={waiting ? "needs" : undefined}>
            <h3>
              <span>Decisions</span>
              {waiting ? (
                <span class="waiting-total">
                  <span>Needs you</span> <small>{waiting}</small>
                </span>
              ) : null}
              <button
                type="button"
                class="quiet"
                data-open-list="decisions"
                hidden={true}
              >
                Show all
              </button>
            </h3>
            <div class="overview-scroll" data-scroll-key="workspace-decisions">
              {decisions.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  class={
                    d.state === "waiting"
                      ? "record-tile overview-row"
                      : "record-tile"
                  }
                  data-overview-decision={d.id}
                  data-state={d.state}
                  title={d.title}
                >
                  <span class="record-byline">
                    <span>{states[d.state]}</span>
                    <time>{d.day}</time>
                  </span>
                  <strong>{d.title}</strong>
                  {meta([d.project, d.info])}
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : null}
      {documents.length
        ? part(
            "documents",
            "Documents",
            documents.map((d) => (
              <button
                key={d.id}
                type="button"
                class="record-tile"
                data-overview-document={d.id}
                title={d.title}
              >
                <span class="record-byline">
                  <span>{d.project || "Workspace"}</span>
                  <time>{d.day}</time>
                </span>
                <strong>{d.title}</strong>
                {meta([d.info])}
              </button>
            )),
            "documents",
            true,
          )
        : null}
    </div>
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

/** Keep the filename easy to scan, and disambiguate siblings with the same name. */
function commitLine(one: Change["commits"][number]) {
  const files = one.files || [];
  const names = new Map<string, number>();
  const name = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  for (const path of files)
    names.set(name(path), (names.get(name(path)) || 0) + 1);
  const badge = (path: string) => (
    <a
      key={path}
      class="history-file"
      data-history-file={path}
      aria-label={"Show changes to " + path}
      href={one.href + "&file=" + encodeURIComponent(path)}
    >
      {names.get(name(path)) === 1 ? name(path) : path}
    </a>
  );
  return (
    <div key={one.hash} class="history-commit">
      <a class="change-commit" data-change-commit={one.hash} href={one.href}>
        {one.subject}
      </a>
      {files.length ? (
        <div class="history-files">{files.map(badge)}</div>
      ) : null}
    </div>
  );
}

function historyTime(date: Date) {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes >= 0 && minutes < 60)
    return minutes ? minutes + " min ago" : "just now";
  if (minutes >= 60 && minutes < 1440)
    return Math.floor(minutes / 60) + " hr ago";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== new Date().getFullYear()
      ? { year: "numeric" }
      : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

function changeRow(change: Change, links: Links) {
  const { turn, commits, items } = change,
    date = new Date(change.at),
    stamp = (
      <time
        class="commit-time"
        dateTime={change.at}
        title={date.toLocaleString()}
      >
        {historyTime(date)}
      </time>
    );
  return (
    <div
      key={turn || commits[0]?.hash}
      class="change-row"
      data-change={turn || undefined}
    >
      <div class="change-what">
        {change.project ? <strong>{change.project}</strong> : null}
        {change.note ? <small>{change.note}</small> : null}
        {commits.map(commitLine)}
        {items.length ? links(items) : null}
      </div>
      {turn ? (
        <a
          class="change-reply"
          href={change.href}
          title="View activity details"
          aria-label={"View activity details, " + date.toLocaleString()}
        >
          {stamp}
        </a>
      ) : (
        stamp
      )}
    </div>
  );
}
/** Newest first: only replies that did something, with their commit messages and actions, never the text of the reply. */
/** A page holds the newest few, so that a phone gets past them in a few swipes; the window holds all. */
const NEWEST = 4;
export function WhatChanged({
  changes,
  links,
  all = false,
  history = false,
}: {
  changes: Change[];
  links: Links;
  all?: boolean;
  history?: boolean;
}) {
  if (!changes.length) return null;
  if (history)
    return (
      <div data-overview="changed">
        {changes.map((change) => changeRow(change, links))}
      </div>
    );
  const shown = all ? changes : changes.slice(0, NEWEST);
  return part(
    "changed",
    "What changed",
    shown.map((change) => changeRow(change, links)),
    "changed",
    false,
    shown.length < changes.length,
  );
}
