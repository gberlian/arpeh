/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import { laneTitle, type Lane } from "../card-lane.ts";

type TopicSource = { chat: string; turn: string; sender: string; text: string };
/** A project's chats as its topic picker shows them. The first one has no topic and is called General. */
export type TopicChat = {
  id: string;
  title: string;
  projectId?: string;
  busy?: boolean;
  queued?: boolean;
  quotaWait?: unknown;
  conflict?: string[];
  topic?: { by?: string; card?: string; from?: TopicSource };
};

export const topicName = (chat: TopicChat) =>
  chat.topic ? chat.title : "General";
const topicState = (chat: TopicChat) =>
  chat.busy
    ? "Working"
    : chat.quotaWait || chat.queued
      ? "Waiting"
      : chat.conflict
        ? "Conflict"
        : "";

/** A requirement card as the topic controls show it. */
export type TopicCard = { id: string; text: string; lane: Lane };
const LANES: Lane[] = ["failing", "inbox", "passing"];
const short = (text: string, most: number) =>
  text.length > most ? text.slice(0, most - 1).trimEnd() + "…" : text;
/** On a requirement card: start its topic, or open the one it has and say what it is doing. */
export const cardTopicLabel = (chat?: TopicChat) =>
  chat
    ? ["Open topic", topicState(chat)].filter(Boolean).join(" · ")
    : "Discuss";
const topicOption = (chat: TopicChat) => (
  <option key={chat.id} value={chat.id}>
    {[topicName(chat), topicState(chat)].filter(Boolean).join(" · ")}
  </option>
);
/** Topics under the status of their card; one whose card is not on the board is under No card. */
function topicGroups(topics: TopicChat[], cards: TopicCard[]) {
  const place = (chat: TopicChat) =>
    cards.findIndex((card) => card.id === chat.topic?.card);
  return [
    ...LANES.map((lane) => ({
      label: laneTitle(lane),
      chats: topics
        .filter((chat) => cards[place(chat)]?.lane === lane)
        .sort((a, b) => place(a) - place(b)),
    })),
    { label: "No card", chats: topics.filter((chat) => place(chat) < 0) },
  ].filter((group) => group.chats.length);
}
const cardOptions = (cards: TopicCard[]) => [
  <option key="none" value="">
    No card
  </option>,
  ...LANES.flatMap((lane) => cards.filter((card) => card.lane === lane)).map(
    (card) => (
      <option key={card.id} value={card.id}>
        {laneTitle(card.lane) + " · " + short(card.text, 90)}
      </option>
    ),
  ),
];

export function topicHref(
  ray: string,
  project: string,
  chat?: string,
  turn?: string,
) {
  const query = new URLSearchParams({ project });
  if (chat && chat !== project) query.set("topic", chat);
  return (
    "/board/p/" +
    encodeURIComponent(ray) +
    "?" +
    query +
    (turn ? "#turn-" + turn : "")
  );
}

/** The row above a project's chat: which topic is open, what the others are doing, and a new one. */
export function topicBar(props: {
  ray: string;
  chats: TopicChat[];
  active: string;
  pick: (id: string) => void;
  start: () => void;
  cards: TopicCard[];
  mayChange: boolean;
  attach: (card: string) => void;
  openCard: (card: string) => void;
}) {
  const general = props.chats.filter((chat) => !chat.topic),
    topics = props.chats.filter((chat) => chat.topic).reverse();
  const others = props.chats.filter(
    (chat) => chat.busy && chat.id !== props.active,
  );
  const open = props.chats.find((chat) => chat.id === props.active);
  const card = props.cards.find((item) => item.id === open?.topic?.card);
  return (
    <>
      <select
        key="picker"
        id="topic-picker"
        aria-label="Topic"
        onChange={(e: Event) =>
          props.pick((e.currentTarget as HTMLSelectElement).value)
        }
      >
        {general.map(topicOption)}
        {topicGroups(topics, props.cards).map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.chats.map(topicOption)}
          </optgroup>
        ))}
      </select>
      {others.length ? (
        <button
          key="others"
          id="topics-working"
          type="button"
          title={others.map(topicName).join(", ")}
          onClick={() => props.pick(others[0]!.id)}
        >
          {"● " + others.length + " working"}
        </button>
      ) : null}
      {open?.topic ? (
        <button
          key="link"
          id="copy-topic-link"
          type="button"
          onClick={async (e: Event) => {
            const label = (e.currentTarget as HTMLElement).firstChild!;
            await navigator.clipboard.writeText(
              location.origin +
                topicHref(props.ray, open.projectId || "", open.id),
            );
            label.nodeValue = "Copied";
            setTimeout(() => (label.nodeValue = "Copy link"), 1500);
          }}
        >
          Copy link
        </button>
      ) : null}
      <button key="new" id="new-topic" type="button" onClick={props.start}>
        New topic
      </button>
      {open?.topic ? (
        <span key="card" class="topic-card">
          <select
            id="topic-card"
            aria-label="Requirement card of this topic"
            disabled={props.mayChange ? undefined : true}
            onChange={(e: Event) =>
              props.attach((e.currentTarget as HTMLSelectElement).value)
            }
          >
            {cardOptions(props.cards)}
          </select>
          {card ? (
            <button
              id="open-topic-card"
              type="button"
              onClick={() => props.openCard(card.id)}
            >
              Open card
            </button>
          ) : null}
        </span>
      ) : null}
    </>
  );
}

/** Under a message: the topics that were started from it. */
export function topicLinks(ray: string, chats: TopicChat[], turn: string) {
  const from = chats.filter((chat) => chat.topic?.from?.turn === turn);
  return from.length ? (
    <p key="topics" class="turn-topics">
      {"Continued in "}
      {from.map((chat) => (
        <a
          key={chat.id}
          data-topic-link={chat.id}
          href={topicHref(ray, chat.projectId || "", chat.id)}
        >
          {chat.title}
        </a>
      ))}
    </p>
  ) : null;
}

/** Above a topic's messages: where it started, why a message waits, and a merge that needs the agent. */
export function topicNotes(
  ray: string,
  data: {
    projectId?: string;
    busy?: boolean;
    topicWait?: boolean;
    conflict?: string[];
    topic?: { from?: TopicSource };
  },
  resolve: () => void,
) {
  const from = data.topic?.from,
    conflict = data.busy ? undefined : data.conflict;
  if (!from && !data.topicWait && !conflict) return null;
  return (
    <span key="topic" class="topic-notes">
      {from ? (
        <a
          key="from"
          data-topic-source=""
          href={topicHref(ray, data.projectId || "", from.chat, from.turn)}
        >
          {"Started from a message by " + from.sender}
        </a>
      ) : null}
      {data.topicWait ? (
        <span key="wait" role="status" data-topic-wait="">
          Other topics of this project are working. Your message starts when one
          finishes.
        </span>
      ) : null}
      {conflict ? (
        <span key="conflict" class="bad" role="status" data-topic-conflict="">
          {"Not merged: this topic and the main branch changed the same lines" +
            (conflict.length ? " in " + conflict.join(", ") : "") +
            ". Both versions are kept. "}
          <button type="button" class="quiet" onClick={resolve}>
            Ask the agent to resolve it
          </button>
        </span>
      ) : null}
    </span>
  );
}

export function openTopicDialog(
  from: { sender: string; text: string } | null,
  cards: TopicCard[],
  create: (title: string, card: string) => Promise<void>,
) {
  const dialog = document.createElement("dialog");
  dialog.id = "topic-dialog";
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  async function submit(e: Event) {
    e.preventDefault();
    const form = dialog.querySelector("form")!,
      button = form.querySelector<HTMLButtonElement>("[type=submit]")!,
      said = form.querySelector("output")!;
    if (button.disabled) return;
    button.disabled = true;
    said.textContent = "Preparing the topic…";
    try {
      const sent = new FormData(form);
      await create(
        String(sent.get("title") || "").trim(),
        String(sent.get("card") || ""),
      );
      dialog.close();
    } catch (error) {
      said.textContent = (error as Error).message;
      button.disabled = false;
    }
  }
  let filled = "";
  function nameFromCard(e: Event) {
    const id = (e.currentTarget as HTMLSelectElement).value,
      card = cards.find((item) => item.id === id),
      name = dialog.querySelector("input")!;
    if (name.value && name.value !== filled) return;
    name.value = filled = card ? short(card.text, 80) : "";
  }
  const first = from?.text.trim().split(String.fromCharCode(10))[0] || "";
  render(
    <form onSubmit={submit}>
      <h2>New topic</h2>
      {from ? (
        <blockquote>
          <small>{from.sender}</small>
          <p>{from.text.slice(0, 300)}</p>
        </blockquote>
      ) : null}
      {cards.length ? (
        <label>
          Card
          <select name="card" onChange={nameFromCard}>
            {cardOptions(cards)}
          </select>
        </label>
      ) : null}
      <label>
        Name
        <input
          name="title"
          maxlength={80}
          required
          autocomplete="off"
          value={first.slice(0, 60)}
        />
      </label>
      <output aria-live="polite" />
      <div class="topic-actions">
        <button type="button" onClick={() => dialog.close()}>
          Cancel
        </button>
        <button type="submit">Start topic</button>
      </div>
    </form>,
    dialog,
  );
  dialog.showModal();
  dialog.querySelector("input")?.select();
}
