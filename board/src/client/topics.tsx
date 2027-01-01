/** @jsxImportSource tradjs/client */

type TopicSource = { chat: string; turn: string; sender: string; text: string };
/** A chat of a project. The project's own chat has no topic; a card's chat names its card. */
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

const topicState = (chat: TopicChat) =>
  chat.busy
    ? "Working"
    : chat.quotaWait || chat.queued
      ? "Waiting"
      : chat.conflict
        ? "Conflict"
        : "";

/** On a branch: opens its chat and says what its agent is doing. */
export const cardTopicLabel = (chat?: TopicChat) =>
  [chat ? "Open chat" : "Discuss", chat ? topicState(chat) : ""]
    .filter(Boolean)
    .join(" · ");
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

/** Under a message: the chats that were started from it. */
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

/** Above a chat's messages: where it started, why a message waits, and a merge that needs the agent. */
export function topicNotes(
  ray: string,
  data: {
    projectId?: string;
    busy?: boolean;
    topicWait?: boolean;
    boardWait?: boolean;
    conflict?: string[];
    topic?: { from?: TopicSource };
  },
  resolve: () => void,
) {
  const from = data.topic?.from,
    conflict = data.busy ? undefined : data.conflict;
  if (!from && !data.topicWait && !data.boardWait && !conflict) return null;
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
          Other chats of this project are working. Your message starts when one
          finishes.
        </span>
      ) : data.boardWait ? (
        <span key="wait" role="status" data-board-wait="">
          The computer is busy with other replies. This request starts when one
          finishes.
        </span>
      ) : null}
      {conflict ? (
        <span key="conflict" class="bad" role="status" data-topic-conflict="">
          {"Not merged: this chat's work and the main branch changed the same lines" +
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
