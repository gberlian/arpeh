/** @jsxImportSource tradjs/client */
/** The private messages of this person and one teammate, in a window over the page. Answers are written in the one message
 * box, to the personal agent. */
import { render } from "tradjs/client";
import type { Thread } from "../notice-types.ts";

const ADDRESS = "/api/personal/notices",
  EVERY = 5000;
let closeOpen = () => {};

export function showLetters(
  other: string,
  o: {
    openDecision(ray: string, id: string): void;
    openDocument(ray: string, ref: string): void;
    post(url: string, body: object): Promise<any>;
    /** Starts an answer in the message box. */
    reply(name: string): void;
  },
) {
  closeOpen();
  const box = document.createElement("dialog"),
    route = ADDRESS + "?letters=" + encodeURIComponent(other);
  let thread: Thread | null | undefined,
    problem = "",
    busy = false;
  box.className = "notice-list letters";
  box.setAttribute("aria-label", "Private messages");

  async function mark(id: string, state: "accepted" | "done") {
    busy = true;
    problem = "";
    paint();
    try {
      const { task } = await o.post(ADDRESS, { task: { id, state } });
      if (!task) throw Error("This task was not found. Nothing was changed.");
    } catch (error) {
      problem = (error as Error).message;
    }
    busy = false;
    paint();
    await load();
  }
  function item(one: Thread["items"][number]) {
    const { task, document: doc } = one;
    return (
      <article key={one.id} class={"letter" + (one.mine ? " mine" : "")}>
        <small>
          <span data-no-translate="">
            {one.mine ? "" : thread!.name + " · "}
          </span>
          <time datetime={one.at}>
            {new Date(one.at).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        </small>
        {one.text ? <p data-no-translate="">{one.text}</p> : null}
        {doc ? (
          doc.title ? (
            <button
              type="button"
              class="letter-document"
              data-no-translate=""
              onClick={() => {
                box.close();
                if (doc.decision) o.openDecision(doc.ray, doc.decision);
                else o.openDocument(doc.ray, doc.doc!);
              }}
            >
              {doc.title}
            </button>
          ) : (
            <small>The document is no longer open to you.</small>
          )
        ) : null}
        {one.files.map(({ file, name }) => (
          <a
            key={file}
            data-no-translate=""
            download={name}
            href={route + "&file=" + encodeURIComponent(file)}
          >
            {name}
          </a>
        ))}
        {task ? (
          <div class="letter-task">
            <strong>
              {task.done
                ? "Task done"
                : task.accepted
                  ? "Task accepted"
                  : one.mine
                    ? "Task not accepted yet"
                    : "Task for you"}
            </strong>
            {!one.mine && !task.accepted ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void mark(one.id, "accepted")}
              >
                Accept
              </button>
            ) : null}
            {!one.mine && task.accepted && !task.done ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void mark(one.id, "done")}
              >
                Mark as done
              </button>
            ) : null}
          </div>
        ) : null}
      </article>
    );
  }
  function paint() {
    render(
      <>
        <header>
          <h2 data-no-translate="">{thread?.name ?? ""}</h2>
          <button type="button" onClick={() => box.close()}>
            Close
          </button>
        </header>
        <div class="letter-items">
          {thread ? (
            thread.items.length ? (
              thread.items.map(item)
            ) : (
              <p>No messages yet.</p>
            )
          ) : thread === null ? (
            <p>You share no workspace with this person.</p>
          ) : problem ? null : (
            <p>Loading…</p>
          )}
        </div>
        {problem ? <p role="alert">{problem}</p> : null}
        {thread ? (
          <button
            type="button"
            class="letter-reply"
            onClick={() => {
              const { name } = thread!;
              box.close();
              o.reply(name);
            }}
          >
            Reply
          </button>
        ) : null}
      </>,
      box,
    );
  }
  async function load() {
    try {
      const r = await fetch(route, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw Error();
      const before = thread?.items.length;
      thread = (await r.json()).thread as Thread | null;
      paint();
      if (thread && thread.items.length !== before)
        box
          .querySelector(".letter-items")
          ?.lastElementChild?.scrollIntoView({ block: "nearest" });
    } catch {
      if (thread) return;
      problem = "The messages could not be loaded.";
      paint();
    }
  }

  const timer = setInterval(() => {
    if (!document.hidden && !busy) void load();
  }, EVERY);
  box.onclick = (e) => {
    if (e.target === box) box.close();
  };
  box.onclose = () => {
    clearInterval(timer);
    box.remove();
  };
  closeOpen = () => box.close();
  paint();
  document.body.append(box);
  box.showModal();
  void load();
}
