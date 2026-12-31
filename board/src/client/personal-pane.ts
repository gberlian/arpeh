/** Owner 31 Dec: no agent at the right side any more. The person's own agent is a messenger: a round button in the bottom
 * right corner and a small window above it. The conversation is a page of its own in a frame that keeps running while the
 * window is closed, so its draft, its answers and its voice go on while the page under it changes. */
import type { ChatQuote } from "../chat-quote-text.ts";

const OPEN = "board-agent-open",
  SEEN = "board-agent-seen";
/** Words and quotes the page puts into the personal agent's message box. */
export type AgentWords = { text?: string; quotes?: ChatQuote[] };
type Agent = {
  focus(): void;
  talking(): boolean;
  stop(): void;
  add(words: AgentWords): void;
};
const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};

export function mountPersonalPane(o: {
  address(): string;
  /** The screen became wide enough for the window, or too narrow. */
  changed(on: boolean): void;
  /** Opens the personal agent in place of the page, where a window has no room. */
  full(): void;
  /** The window was opened or closed. */
  toggled(): void;
}) {
  const host = document.getElementById("personal-pane")!,
    start = host.querySelector<HTMLElement>(".agent-start")!,
    shell = host.parentElement!,
    button = document.getElementById("personal-open")!,
    count = button.querySelector("b")!,
    room = matchMedia("(min-width:901px)");
  let frame: HTMLIFrameElement | undefined,
    open = read(OPEN) === "1",
    notices = 0,
    answer = "";
  const agent = () =>
    (
      frame?.contentWindow as unknown as
        { __arpehPersonal?: Agent } | null | undefined
    )?.__arpehPersonal;
  const enlarged = () => shell.classList.contains("agent-wide");
  const inSight = () => !!frame && (open || enlarged());

  function paint() {
    const answered = !!answer && answer !== read(SEEN),
      total = notices + (answered ? 1 : 0),
      // A microphone that is on is never out of sight: the button shows it while the window is closed.
      talking = !!agent()?.talking(),
      label = [
        "Personal agent",
        notices &&
          notices +
            (notices === 1 ? " new notification" : " new notifications"),
        answered && "new answer",
        talking && "voice conversation on",
      ]
        .filter(Boolean)
        .join(", ");
    host.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(!!frame && open));
    button.toggleAttribute("data-talking", talking);
    button.setAttribute("aria-label", label);
    button.title = label;
    count.hidden = !total;
    count.textContent = total > 99 ? "99+" : String(total);
  }
  function show(on: boolean) {
    open = on;
    write(OPEN, on ? "1" : "0");
    if (on && answer) write(SEEN, answer);
    paint();
    o.toggled();
  }
  function focus() {
    frame?.contentWindow?.focus();
    agent()?.focus();
  }
  /** The button inside the frame shows whether it enlarges or shrinks. */
  const tellSize = () =>
    frame?.contentDocument?.body?.toggleAttribute("data-wide", enlarged());
  function arrange() {
    if (room.matches && !frame) {
      frame = document.createElement("iframe");
      frame.title = "Personal agent";
      frame.allow = "microphone; autoplay; clipboard-write";
      frame.src = o.address();
      // The frame can arrive well after the first click. Never expose its empty document.
      start.hidden = false;
      // A load event can precede the async markdown import and the first render.
      const pane = frame,
        line = start.querySelector("span")!;
      line.textContent = "Opening…";
      const timeout = setTimeout(() => {
        if (frame === pane && !start.hidden)
          line.textContent =
            "Still waiting for the personal agent. Reload the page to try again.";
      }, 30000);
      pane.addEventListener(
        "personal-ready",
        () => {
          clearTimeout(timeout);
          if (pane !== frame) return;
          tellSize();
          start.hidden = true;
        },
        { once: true },
      );
      host.append(frame);
    } else if (!room.matches && frame) {
      frame.remove();
      frame = undefined;
    }
    paint();
    o.changed(room.matches);
  }

  button.onclick = () => {
    if (!frame) return o.full();
    show(!open);
    if (open) focus();
  };
  room.addEventListener("change", arrange);
  arrange();
  return {
    on: () => !!frame,
    /** Whether the person sees the conversation now. */
    inSight,
    talking: () => !!agent()?.talking(),
    /** One microphone at a time: dictation on the page ends the spoken conversation. */
    quiet: () => agent()?.stop(),
    /** Over the page, or back to its corner. Nothing in the conversation starts again. */
    widen(on: boolean) {
      shell.classList.toggle("agent-wide", on);
      // A page opened from the large conversation leaves it open in its corner, so the person can go on writing.
      if (on) {
        open = true;
        write(OPEN, "1");
        if (answer) write(SEEN, answer);
      }
      tellSize();
      paint();
    },
    notices(unseen: number) {
      notices = unseen;
      paint();
    },
    /** The newest finished answer; one that came while the window was closed counts as new until it is opened. */
    answered(id: string) {
      if (answer === id && !inSight()) return;
      answer = id;
      if (inSight() || !read(SEEN)) write(SEEN, id);
      paint();
    },
    paint,
    add(words: AgentWords) {
      if (!inSight()) show(true);
      frame?.contentWindow?.focus();
      if (agent()) agent()!.add(words);
      else
        frame?.addEventListener("load", () => agent()?.add(words), {
          once: true,
        });
    },
    focus,
  };
}

/** In the frame: the theme, text size and language settings of the page around it. */
export function followPageLook() {
  const from = window.parent.document.documentElement,
    to = document.documentElement;
  const copy = () => {
    for (const { name, value } of [...from.attributes])
      if (to.getAttribute(name) !== value) to.setAttribute(name, value);
    for (const name of to.getAttributeNames())
      if (!from.hasAttribute(name)) to.removeAttribute(name);
    const theirs = window.parent.document.getElementById("apetown-theme"),
      ours = document.getElementById("apetown-theme");
    if (theirs && ours)
      ours.setAttribute("media", theirs.getAttribute("media") || "all");
  };
  copy();
  new MutationObserver(copy).observe(from, { attributes: true });
}
