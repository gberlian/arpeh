/** The conversation on the right of the notifications: a voice screen, or the text of the same conversation. Changing between them only
 * changes what is shown; the conversation, the draft and the history stay where they are. */
import type { createConversation } from "./conversation";
import { mountVoiceShape } from "./voice-shape";

type View = "voice" | "text";
const VIEW = "arpeh-personal-view";
const STATE = {
  off: "Press to talk",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};
const PRESS = {
  off: "Start talking",
  listening: "End the conversation",
  thinking: "End the conversation",
  speaking: "Interrupt",
};
/** The part of the dictation line that the large state already says. */
const SAID =
  /^(Listening|Speaking|Thinking…|Finishing dictation…|Starting microphone…)( · )?/;

export function mountPersonalScreen(o: {
  conversation: ReturnType<typeof createConversation>;
  /** Whether speech can be recognised in this browser. */
  canTalk(): boolean;
  /** The message box's own attach button and waiting files; the voice screen borrows them while it is shown. */
  attach: HTMLElement;
  drafts: HTMLElement;
  /** The dictation line and the message box of the chat. */
  status: HTMLElement;
  field: HTMLTextAreaElement;
  /** In its window in the corner the conversation starts as text, with Talk beside the message box. */
  beside?: boolean;
  /** The text has just come into sight. */
  textShown(): void;
}) {
  const layout = document.getElementById("project-layout")!,
    head = document.getElementById("personal-head")!,
    waitLine = document.getElementById("personal-wait")!,
    stage = document.getElementById("voice-screen")!,
    press = document.getElementById("voice-press") as HTMLButtonElement,
    part = (name: string) => stage.querySelector<HTMLElement>(name)!,
    shape = mountVoiceShape(
      stage.querySelector("canvas")!,
      o.conversation.levels,
    );
  const borrowed = [o.drafts, o.attach].map((element) => {
    const home = document.createComment("");
    element.before(home);
    return { element, home };
  });
  const bar = document.querySelector(".project-top")!;
  let open = false,
    opening = false,
    failed = "",
    view: View = o.beside ? "text" : "voice";
  // The pane and the full view of a narrower window are two pages; the choice made in one holds in the other.
  function recall() {
    try {
      const kept = sessionStorage.getItem(VIEW);
      if (kept === "text" || kept === "voice") view = kept;
      else if (o.beside) sessionStorage.setItem(VIEW, view);
    } catch {}
  }
  recall();

  // A status line is read aloud when it changes, so it is only written when it does.
  const write = (element: HTMLElement, text: string) => {
    if (element.textContent !== text) element.textContent = text;
  };
  function paint() {
    const mode = o.conversation.mode(),
      aside = o.conversation.aside(),
      said = o.status.hidden ? "" : o.status.textContent!,
      line = aside ? said.replace(" · " + aside, "") : said,
      starting = mode === "listening" && line.startsWith("Starting"),
      caption = o.conversation.caption().text.trim();
    // The browser's own recognition: its language, and whether the board's service was expected instead.
    const browser = /^Listening · ([^·]+?)( · .+)?$/.exec(line);
    let note = failed || line.replace(SAID, "");
    if (browser && !failed)
      note =
        "This browser recognises your words, in " +
        browser[1] +
        "." +
        (browser[2]?.includes("not available")
          ? " The speech service is not available."
          : "");
    if (mode === "listening" && aside && !failed)
      note = [note, aside + "."].filter(Boolean).join(" ");
    const why = line.split("press to interrupt · ")[1];
    if (mode === "speaking")
      note = line.includes("talk to interrupt")
        ? "Talk or press to interrupt"
        : (line.includes("browser voice")
            ? "This is the browser's voice" + (why ? ": " + why : "") + ". "
            : "") + "Press to interrupt. Talking may not stop this voice.";
    if (mode === "off" && !note && !o.canTalk())
      note = "This browser cannot recognise speech. Press to write instead.";
    if (mode === "off" && !note && open && !opening && o.field.value.trim())
      note = "Your unsent words are kept in Text.";
    stage.dataset.mode = mode;
    write(
      part(".voice-state"),
      failed
        ? "The personal agent did not open"
        : opening
          ? "Opening…"
          : starting
            ? "Starting microphone…"
            : STATE[mode],
    );
    write(
      part(".voice-caption"),
      mode === "off"
        ? ""
        : caption.length > 170
          ? "…" + caption.slice(-170)
          : caption,
    );
    write(part(".voice-note"), note.charAt(0).toUpperCase() + note.slice(1));
    press.setAttribute("aria-label", PRESS[mode]);
    press.title = PRESS[mode];
    press.disabled = !open || opening;
    shape.mode(starting ? "off" : mode);
  }
  function arrange() {
    // Text must not flash the microphone or show the previous chat while the agent is opening.
    const voice = open && view === "voice";
    waitLine.hidden = !open || !opening || voice;
    if (!waitLine.hidden) write(waitLine, failed || "Opening…");
    layout.classList.toggle("personal-view", open);
    layout.classList.toggle("voice-view", voice);
    layout.classList.toggle("personal-opening", open && opening);
    // The top bar has this heading only while the personal agent is open.
    head.hidden = !open;
    if (!open) head.remove();
    else if (head.parentElement !== bar) bar.append(head);
    stage.hidden = !voice;
    const box = part(".voice-files");
    for (const { element, home } of borrowed)
      if (voice && element.parentElement !== box) box.append(element);
      else if (!voice && element.parentElement === box) home.after(element);
    for (const button of head.querySelectorAll<HTMLElement>(
      "[data-personal-view]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.personalView === view),
      );
    paint();
    shape.visible(voice);
  }
  function focus() {
    if (opening) return;
    if (view === "voice") press.focus({ preventScroll: true });
    else o.textShown();
  }
  function choose(next: View) {
    view = next;
    try {
      sessionStorage.setItem(VIEW, next);
    } catch {}
    arrange();
    focus();
  }
  head.addEventListener("click", (e) => {
    const next = (e.target as Element).closest<HTMLElement>(
      "[data-personal-view]",
    )?.dataset.personalView as View | undefined;
    if (next && next !== view) choose(next);
  });
  press.onclick = () => {
    if (!o.conversation.on() && !o.canTalk()) return choose("text");
    if (o.conversation.mode() === "speaking") o.conversation.interrupt();
    else o.conversation.toggle();
    paint();
  };
  new MutationObserver(paint).observe(o.status, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
  });
  o.field.addEventListener("input", paint);
  return {
    /** `wait`: the screen is there already, its conversation is still being opened. */
    show(on: boolean, wait = false) {
      if (on && !open) recall();
      if (on === open && wait === opening) return;
      open = on;
      opening = wait;
      failed = "";
      arrange();
      if (on && o.beside)
        window.frameElement?.dispatchEvent(new Event("personal-ready"));
    },
    fail(message: string) {
      failed = message;
      arrange();
    },
    focus,
  };
}
