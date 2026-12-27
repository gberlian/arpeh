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
export type Reply = {
  turn: string;
  href: string;
  at: string;
  line: string;
  commits: number;
  cards: { id: string; change: string }[];
  /** What the reply did to the requirement whose page shows it. */
  note?: string;
};
export type Lanes = { failing: number; passing: number; inbox: number };
const SHOWN = 4;
const count = (n: number, word: string) =>
  n ? n + " " + word + (n === 1 ? "" : "s") : "";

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

/** How many requirements fail and pass; a click goes down to them. */
export function RequirementState({ failing, passing, inbox }: Lanes) {
  if (!failing && !passing && !inbox) return null;
  return (
    <button
      key="state"
      type="button"
      class="overview-state"
      data-overview-requirements=""
    >
      {failing ? <span class="bad">{failing + " failing"}</span> : null}
      {passing ? <span>{passing + " passing"}</span> : null}
      {inbox ? <span>{inbox + " in Inbox"}</span> : null}
    </button>
  );
}

export function NeedsYou({ questions }: { questions: Question[] }) {
  if (!questions.length) return null;
  return (
    <section key="needs" class="overview-part" data-overview="needs">
      <h3>
        Needs you <small>{questions.length}</small>
      </h3>
      {questions.slice(0, SHOWN).map((q) => (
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
      ))}
      {questions.length > SHOWN ? (
        <button type="button" class="quiet" data-overview-all="">
          {"All " + questions.length + " questions"}
        </button>
      ) : null}
    </section>
  );
}

export function WorkingNow({ work }: { work: Work[] }) {
  if (!work.length) return null;
  return (
    <section key="working" class="overview-part" data-overview="working">
      <h3>Working now</h3>
      {work.map((w) => (
        <a key={w.id} class="overview-row" href={w.href}>
          <span class="overview-line">
            {w.project ? <strong>{w.project + " "}</strong> : null}
            {w.line}
          </span>
          <small>{ago(w.at)}</small>
        </a>
      ))}
    </section>
  );
}

/** Recent replies, newest first; each one opens in the chat. */
export function WhatChanged({ replies }: { replies: Reply[] }) {
  if (!replies.length) return null;
  return (
    <section key="changed" class="overview-part" data-overview="changed">
      <h3>What changed</h3>
      {replies.map((r) => (
        <a key={r.turn} class="overview-row" href={r.href}>
          <span class="overview-line">{r.line}</span>
          <small>{ago(r.at)}</small>
          {meta([
            r.note ?? count(r.cards.length, "requirement"),
            count(r.commits, "commit"),
          ])}
        </a>
      ))}
    </section>
  );
}
