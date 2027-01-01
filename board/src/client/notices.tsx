/** @jsxImportSource tradjs/client */
/** Notifications in the personal agent: new ones beside the conversation, all of them in a separate window,
 * and the names offered after an @. */
import { render } from "tradjs/client";
import type { Notice, Notices } from "../notice-types.ts";
import { chime, enable } from "./assignments";

const ADDRESS = "/api/personal/notices",
  SOUND = "notice-sound",
  EVERY = 5000;
const title = (n: Notice) =>
  n.kind === "reply"
    ? "Chat reply"
    : n.kind === "decision"
      ? "Decision"
      : n.kind === "delay"
        ? "Request may have stopped: " + n.who
        : PRIVATE[n.kind]
          ? n.who + PRIVATE[n.kind]
          : n.kind === "assigned"
            ? (n.who || "Someone") + " assigned you a decision"
            : n.kind === "asked"
              ? (n.who || "An agent") + " asks you"
              : n.kind === "forward"
                ? (n.who || "Someone") +
                  " forwarded you a " +
                  (n.decision ? "decision" : "document")
                : n.kind === "mention"
                  ? n.who + " mentioned you"
                  : n.ids.length > 1
                    ? n.who + ": " + n.ids.length + " messages"
                    : n.who + " wrote";
const PRIVATE: Partial<Record<Notice["kind"], string>> = {
  letter: " wrote to you",
  task: " gave you a task",
  accepted: " accepted your task",
  done: " finished your task",
};
const where = (n: Notice) => [n.ray, n.project].filter(Boolean).join(" / ");
const when = (at: string) =>
  at
    ? new Date(at).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

export function watchNotices(o: {
  home?: boolean;
  openLink(href: string): void;
  /** Open the full personal agent from the corner window. */
  enlarge?(): void;
  /** Shown here, but another part of the window already makes the sounds. */
  silent?: boolean;
  openDecision(ray: string, id: string): void;
  openDocument(ray: string, ref: string): void;
  openLetters(person: string): void;
  post(url: string, body: object): Promise<any>;
  /** A spoken conversation is going on: nothing may sound into it. */
  talking(): boolean;
  /** The open chat as workspace/chat, or nothing. */
  chat(): string;
  changed(): void;
  /** Where a notification that has just come stands, above the button of the messenger. */
  news?: HTMLElement | null;
  /** The messenger is open and shows its notifications itself. */
  covered?(): boolean;
}) {
  // Only Home requests the broader feed. Never make a badge or a sound for a history row.
  const address = ADDRESS + (o.home ? "?home=1" : "");
  const strip = document.getElementById("notice-strip")!,
    bell = document.getElementById("notice-open")!,
    count = bell.querySelector("b")!,
    menu = document.getElementById("agent-menu"),
    trigger = document.getElementById("agent-menu-trigger");
  let state: Notices | undefined,
    known: Set<string> | undefined,
    held: Notice[] = [],
    dialog: HTMLDialogElement | undefined,
    latest = "",
    busy = false;
  // Reports are turns of the personal agent. Keep one copy of their working links and controls,
  // including when the phone opens the notification list in a dialog.
  const feed = document.createElement("div");
  const reports = document.createElement("div");
  reports.id = "notice-reports";
  strip.append(feed, reports);
  const opened = new Date().toISOString();
  if (o.home) {
    strip.hidden = false;
    render(<p role="status">Opening…</p>, feed);
  }
  const soundOn = () => localStorage.getItem(SOUND) === "on";

  async function change(body: object) {
    take(await o.post(address, body));
  }
  const see = (ids: string[]) => void change({ seen: ids }).catch(() => {});
  function go(e: MouseEvent, n: Notice) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (o.home) {
      // Leave the Home frame only after recording a personal alert as read.
      void Promise.race([
        n.seen || n.kind === "decision" || n.kind === "reply"
          ? null
          : change({ seen: n.ids }).catch(() => {}),
        new Promise((done) => setTimeout(done, 2000)),
      ]).then(() => window.top!.location.assign(n.href));
      return;
    }
    // The thread shows all of its messages at once.
    const ids = (n.letters ? state!.items : [n])
      .filter((one) => !one.seen && one.letters === n.letters)
      .flatMap((one) => one.ids);
    if (ids.length) see(ids);
    dialog?.close();
    if (n.decision) o.openDecision(n.ray, n.decision);
    else if (n.doc) o.openDocument(n.ray, n.doc);
    else if (n.letters) o.openLetters(n.letters);
    else o.openLink(n.href);
  }
  const row = (n: Notice) => (
    <a
      key={n.kind + ":" + n.ids[0]}
      data-kind={n.kind}
      data-at={n.at}
      class={
        "notice-row" +
        (n.seen ? "" : " new") +
        (["asked", "letter", "task"].includes(n.kind) ? " asked" : "")
      }
      href={n.href}
      onClick={(e: MouseEvent) => go(e, n)}
    >
      <strong
        data-no-translate={
          n.kind === "decision" || n.kind === "reply" ? undefined : ""
        }
      >
        {title(n)}
      </strong>
      <small data-no-translate="">
        {[
          where(n),
          n.kind === "reply" && n.who !== n.project ? n.who : "",
          when(n.at),
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
      <span data-no-translate="">{n.text}</span>
      {n.note ? <span data-no-translate="">{"“" + n.note + "”"}</span> : null}
    </a>
  );
  let filter = "all";
  function paint() {
    if (!state) return;
    const fresh = state.items.filter((n) => !n.seen);
    const updates = o.home
      ? [...state.items, ...(state.activity ?? [])].sort(
          (a, b) => Date.parse(b.at) - Date.parse(a.at),
        )
      : [];
    const shown =
      filter === "all"
        ? updates
        : updates.filter((n) =>
            filter === "decision" ? !!n.decision : n.kind === filter,
          );
    const total = state.unseen > 99 ? "99+" : String(state.unseen);
    bell.hidden = strip.hidden = false;
    count.hidden = !state.unseen;
    count.textContent = total;
    render(
      <>
        <header>
          <h2>Notifications{state.unseen ? <b>{total}</b> : null}</h2>
          <button type="button" class="notice-all" onClick={show}>
            All notifications
          </button>
          {o.home ? (
            <div class="stream-filter">
              {[
                ["all", "All"],
                ["decision", "Decisions"],
                ["reply", "Chat replies"],
              ].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={String(filter === key)}
                  onClick={() => {
                    filter = key!;
                    paint();
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </header>
        <div class="notice-items">
          {o.home ? (
            shown.length ? (
              shown.map(row)
            ) : (
              <p>No updates yet.</p>
            )
          ) : fresh.length ? (
            fresh.map(row)
          ) : (
            <p>No new notifications</p>
          )}
        </div>
      </>,
      feed,
    );
    if (o.home) reports.hidden = !dialog && filter !== "all";
    if (dialog) paintAll(dialog);
    paintNews();
  }
  function paintNews() {
    if (!o.news || !state) return;
    const n = state.items.find((one) => !one.seen && one.ids.includes(latest));
    o.news.hidden = !n || !!o.covered?.();
    if (n)
      render(
        <>
          {row(n)}
          <button
            type="button"
            class="news-hide"
            aria-label="Hide"
            title="Hide"
            onClick={() => {
              latest = "";
              paintNews();
            }}
          >
            ×
          </button>
        </>,
        o.news,
      );
  }
  function paintAll(box: HTMLDialogElement) {
    const { items, people, unseen } = state!;
    render(
      <>
        <header>
          <h2>Notifications</h2>
          <button type="button" onClick={() => box.close()}>
            Close
          </button>
        </header>
        <div class="notice-tools">
          <button
            type="button"
            disabled={!unseen}
            onClick={() =>
              see(items.filter((n) => !n.seen).flatMap((n) => n.ids))
            }
          >
            Mark all as seen
          </button>
          <button
            type="button"
            aria-pressed={String(soundOn())}
            onClick={() => {
              if (!soundOn()) enable();
              localStorage.setItem(SOUND, soundOn() ? "off" : "on");
              paint();
            }}
          >
            {soundOn() ? "Sound on" : "Sound off"}
          </button>
        </div>
        <div class="notice-items">
          {items.length ? items.map(row) : <p>Nothing yet.</p>}
        </div>
        <div class="notice-reports-slot" />
        {people.length ? (
          <fieldset>
            <legend>Tell me about every message of</legend>
            {people.map((person) => (
              <label key={person.id}>
                <input
                  type="checkbox"
                  checked={person.follows}
                  onChange={(e: Event) =>
                    void change({
                      follow: { person: person.id },
                      on: (e.target as HTMLInputElement).checked,
                    }).catch(() => paint())
                  }
                />{" "}
                <span data-no-translate="">{person.name}</span>
              </label>
            ))}
            <p>
              You follow a chat once you write in it. Its ⋯ menu stops that.
            </p>
          </fieldset>
        ) : null}
      </>,
      box,
    );
  }
  function show() {
    const box = document.createElement("dialog");
    box.className = "notice-list";
    box.setAttribute("aria-label", "Notifications");
    box.onclick = (e) => {
      if (e.target === box) box.close();
    };
    box.onclose = () => {
      if (box.contains(reports)) strip.append(reports);
      if (o.home) reports.hidden = filter !== "all";
      dialog = undefined;
      box.remove();
    };
    dialog = box;
    if (o.home) reports.hidden = false;
    paintAll(box);
    if (matchMedia("(max-width:599px)").matches)
      box.querySelector(".notice-reports-slot")!.append(reports);
    document.body.append(box);
    box.showModal();
  }

  /** A sound or a system notice, only where the person allowed it, and without the words of the message. */
  function announce() {
    if (o.silent) held = [];
    if (!held.length || o.talking()) return;
    for (const n of held) {
      if (soundOn()) chime(SOUND, n.ids[0]!);
      if (
        "Notification" in window &&
        Notification.permission === "granted" &&
        localStorage.getItem("apetown-notify") === "on"
      )
        try {
          const shown = new Notification(title(n), {
            body: where(n),
            tag: n.ids[0],
          });
          shown.onclick = () => {
            window.focus();
            shown.close();
            go(new MouseEvent("click"), n);
          };
        } catch {}
    }
    held = [];
  }
  function take(next: Notices) {
    const fresh = next.items.filter((n) => !n.seen);
    latest =
      (known &&
        fresh.find((n) => n.at > opened && !known!.has(n.ids[0]!))?.ids[0]) ||
      latest;
    if (known)
      held.push(
        ...fresh.filter((n) => n.at > opened && !known!.has(n.ids[0]!)),
      );
    known = new Set(next.items.flatMap((n) => n.ids));
    state = next;
    paint();
    o.changed();
    announce();
  }
  /** A message that stands on the screen has been seen. One that the chat leaves out has not. */
  function seenOnPage() {
    if (document.hidden || !state) return;
    const ids = state.items
      .filter((n) => !n.seen && n.kind !== "assigned")
      .flatMap((n) => n.ids)
      .filter((id) => {
        const at = document
          .getElementById("turn-" + id)
          ?.getBoundingClientRect();
        return !!at?.height && at.top < innerHeight && at.bottom > 0;
      });
    if (ids.length) see(ids);
  }
  async function poll() {
    if (busy || (document.hidden && (!o.home || state))) return;
    busy = true;
    try {
      const r = await fetch(address, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) take(await r.json());
      else if (r.status === 403) {
        state = undefined;
        bell.hidden = strip.hidden = true;
        if (o.news) o.news.hidden = true;
        dialog?.close();
        o.changed();
      } else if (o.home && !state)
        render(<p role="status">Notifications unavailable</p>, feed);
      seenOnPage();
    } catch {
      if (o.home && !state)
        render(<p role="status">Notifications unavailable</p>, feed);
    } finally {
      busy = false;
    }
  }

  if (o.home) {
    const chat = document.createElement("button");
    chat.className = "stream-chat";
    chat.type = "button";
    chat.textContent = "Chat";
    chat.onclick = () => document.body.classList.add("stream-chat-open");
    strip.prepend(chat);
    bell.onclick = () => document.body.classList.remove("stream-chat-open");
  } else bell.onclick = () => (o.enlarge ? o.enlarge() : show());
  const follow = document.createElement("button");
  follow.type = "button";
  follow.id = "follow-chat";
  menu?.append(follow);
  const paintFollow = () => {
    const chat = o.chat();
    follow.hidden = !chat || !state?.people.length;
    follow.textContent = state?.chats[chat]
      ? "Stop following this chat"
      : "Follow this chat";
  };
  paintFollow();
  trigger?.addEventListener("toggle", paintFollow);
  follow.onclick = () => {
    const chat = o.chat();
    void change({ follow: { chat }, on: !state?.chats[chat] })
      .then(paintFollow)
      .catch((error) => (follow.textContent = error.message));
  };
  window.addEventListener("pointerdown", () => {
    if (soundOn()) enable();
  });
  document.addEventListener("visibilitychange", () => void poll());
  void poll();
  setInterval(poll, EVERY);
  return { unseen: () => state?.unseen ?? 0, paint, reports };
}

/** Offers the people who can open this chat after an @ in the message box. */
export function mountMentions(
  /** Holds every text field of the message. */ box: HTMLElement,
  first: HTMLTextAreaElement,
  ray: () => string,
) {
  let field = first;
  const list = document.createElement("div");
  list.id = "mention-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "People in this chat");
  list.hidden = true;
  box.before(list);
  let names: { id: string; handle: string }[] = [],
    from = "",
    asked = 0,
    hits: string[] = [],
    chosen = 0,
    start = 0;
  const close = () => {
    hits = [];
    list.hidden = true;
    field.removeAttribute("aria-activedescendant");
  };
  function pick(handle: string) {
    const end = field.selectionStart;
    field.setRangeText("@" + handle + " ", start, end, "end");
    close();
    field.focus();
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  let filter = "all";
  function paint() {
    list.hidden = !hits.length;
    if (!hits.length) return close();
    list.replaceChildren(
      ...hits.map((handle, i) => {
        const option = document.createElement("div");
        option.id = "mention-" + i;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(i === chosen));
        option.setAttribute("data-no-translate", "");
        option.textContent = handle;
        // Keeps the message box focused, so the keyboard of a phone stays open.
        option.onpointerdown = (e) => e.preventDefault();
        option.onclick = () => pick(handle);
        return option;
      }),
    );
    field.setAttribute("aria-activedescendant", "mention-" + chosen);
  }
  async function look() {
    const at = ray(),
      before = field.value.slice(0, field.selectionStart),
      sign = before.lastIndexOf("@"),
      typed = before.slice(sign + 1).toLowerCase(),
      led = before[sign - 1];
    if (
      !at ||
      sign < 0 ||
      typed.length > 60 ||
      (led && led.trim() && led !== "(")
    )
      return close();
    if (from !== at || Date.now() - asked > 30_000) {
      from = at;
      asked = Date.now();
      names = [];
      const answer = await fetch(
        ADDRESS + "?contacts=1&ray=" + encodeURIComponent(at),
        {
          cache: "no-store",
        },
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (ray() !== at) return;
      names = answer?.here ?? [];
      return look();
    }
    // A finished name with a space after it is done: Enter sends again.
    const done =
      typed.endsWith(" ") &&
      names.some((x) => x.handle.toLowerCase() === typed.trimEnd());
    start = sign;
    chosen = 0;
    hits = done
      ? []
      : names
          .map((x) => x.handle)
          .filter((handle) => handle.toLowerCase().startsWith(typed))
          .slice(0, 8);
    paint();
  }
  box.addEventListener("focusin", (e) => {
    if (e.target === field || !(e.target instanceof HTMLTextAreaElement))
      return;
    close();
    field = e.target;
  });
  box.addEventListener("input", (e) => {
    if (e.target === field) void look();
  });
  box.addEventListener("focusout", () =>
    setTimeout(() => {
      // Back in the box by then: the names stay.
      if (document.activeElement !== field) close();
    }, 150),
  );
  // Before the message box's own keys: Enter chooses a name here and does not send.
  box.addEventListener(
    "keydown",
    (e) => {
      if (e.target !== field || !hits.length || e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        chosen =
          (chosen + (e.key === "ArrowDown" ? 1 : hits.length - 1)) %
          hits.length;
        paint();
      } else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab")
        pick(hits[chosen]!);
      else if (e.key === "Escape") close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
