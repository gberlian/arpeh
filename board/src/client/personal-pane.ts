/** Owner 29 Dec: on a wide screen the person's own agent always stands at the right. It is a page of its own in a frame, so
 * its conversation, draft and voice go on while the page beside it changes. */
import type { ChatQuote } from "../chat-quote-text.ts";

const WIDTH = "board-agent-width";
/** Words and quotes the page puts into the personal agent's message box. */
export type AgentWords = { text?: string; quotes?: ChatQuote[] };
type Agent = {
  focus(): void;
  talking(): boolean;
  stop(): void;
  add(words: AgentWords): void;
};

export function mountPersonalPane(o: {
  address(): string;
  /** The screen became wide enough for the pane, or too narrow. */
  changed(on: boolean): void;
}) {
  const host = document.getElementById("personal-pane")!,
    shell = host.parentElement!,
    grip = document.createElement("div"),
    wide = matchMedia("(min-width:1200px)");
  let frame: HTMLIFrameElement | undefined;
  const agent = () =>
    (
      frame?.contentWindow as unknown as
        { __arpehPersonal?: Agent } | null | undefined
    )?.__arpehPersonal;
  function arrange() {
    if (wide.matches && !frame) {
      frame = document.createElement("iframe");
      frame.title = "Personal agent";
      frame.allow = "microphone; autoplay; clipboard-write";
      frame.src = o.address();
      host.append(frame);
    } else if (!wide.matches && frame) {
      frame.remove();
      frame = undefined;
    }
    o.changed(wide.matches);
  }

  grip.className = "personal-grip";
  grip.tabIndex = 0;
  grip.title = "Drag to resize";
  grip.setAttribute("role", "separator");
  grip.setAttribute("aria-orientation", "vertical");
  grip.setAttribute("aria-label", "Personal agent width");
  host.append(grip);
  const set = (width: number) => {
    const most = innerWidth - 770,
      px = Math.round(Math.max(340, Math.min(width, most)));
    shell.style.setProperty("--agentw", px + "px");
    grip.setAttribute("aria-valuemin", "340");
    grip.setAttribute("aria-valuemax", String(most));
    grip.setAttribute("aria-valuenow", String(px));
  };
  const keep = () => {
    const px = parseInt(shell.style.getPropertyValue("--agentw"));
    try {
      if (px) localStorage.setItem(WIDTH, String(px));
    } catch {}
  };
  try {
    const saved = Number(localStorage.getItem(WIDTH));
    if (saved >= 340) shell.style.setProperty("--agentw", saved + "px");
  } catch {}
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    grip.classList.add("on");
    const move = (ev: PointerEvent) => set(innerWidth - ev.clientX);
    const up = () => {
      grip.classList.remove("on");
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      keep();
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  });
  grip.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
    if (!step) return;
    e.preventDefault();
    set(host.offsetWidth + step);
    keep();
  });

  wide.addEventListener("change", arrange);
  arrange();
  return {
    on: () => !!frame,
    talking: () => !!agent()?.talking(),
    /** One microphone at a time: dictation on the page ends the spoken conversation. */
    quiet: () => agent()?.stop(),
    /** Over the page too, or back to its own pane. Nothing in the conversation starts again. */
    widen: (on: boolean) => shell.classList.toggle("agent-wide", on),
    add(words: AgentWords) {
      frame?.contentWindow?.focus();
      if (agent()) agent()!.add(words);
      else
        frame?.addEventListener("load", () => agent()?.add(words), {
          once: true,
        });
    },
    focus() {
      frame?.contentWindow?.focus();
      agent()?.focus();
    },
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
