/** Replies of other chats inside a message. The message holds only where each stands; its words come from the board when the
 * frame is on screen, and the board checks each time whether this reader may open that chat. Nothing here marks a reply as read. */
import { replyRef } from "../reply-embed-ref.ts";
import { sameBoard } from "../session-chat-render.ts";
import { markdownInto } from "./document-markdown.js";

type Shown = {
  ray?: string;
  chat?: string;
  projectId?: string;
  project?: string;
  card?: string;
  by?: string;
  at?: string;
  whole?: boolean;
  unread?: boolean;
  long?: boolean;
  text?: string;
  error?: string;
};
type Draw = (text: string, env: Record<string, unknown>) => string;

const el = (tag: string, className: string, text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });
const when = (at?: string) =>
  at
    ? new Date(at).toLocaleString([], {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const loads = new WeakMap<Element, () => void>();
let watcher: IntersectionObserver | undefined;
function whenSeen(place: Element, load: () => void) {
  loads.set(place, load);
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        if (isIntersecting) {
          watcher!.unobserve(target);
          loads.get(target)?.();
        }
    },
    { rootMargin: "200px" },
  );
  watcher.observe(place);
}

/** A chat that stood at its end stays there when a frame in it grows. */
function keepingEnd(box: Element, change: () => void) {
  let pane = box.parentElement;
  while (
    pane &&
    !(
      pane.scrollHeight > pane.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(pane).overflowY)
    )
  )
    pane = pane.parentElement;
  const end =
    !!pane && pane.scrollHeight - pane.scrollTop - pane.clientHeight < 8;
  change();
  if (end) pane!.scrollTop = pane!.scrollHeight;
}

export function mountReplyFrames(container: Element, draw: Draw, depth = 0) {
  for (const place of container.querySelectorAll<HTMLElement>(
    "[data-reply-embed]",
  ))
    frame(place, draw, depth);
}

function frame(place: HTMLElement, draw: Draw, depth: number) {
  const ref = replyRef(place.dataset.replyEmbed!);
  if (!ref) return;
  const box = el("details", "doc-embed reply-embed") as HTMLDetailsElement,
    head = el("summary", ""),
    name = el("span", "doc-embed-name", "Reply"),
    link = el(
      "a",
      "doc-embed-source reply-source",
      "Open",
    ) as HTMLAnchorElement,
    body = el("div", "doc-embed-body");
  link.href = ref.href;
  link.title = "Open the original message";
  head.append(name, link);
  box.append(head, body);
  place.replaceWith(box);
  const say = (text: string) => {
    box.classList.add("broken");
    box.open = true;
    body.textContent = text;
  };
  if (ref.board && !sameBoard(new URL(ref.board), new URL(location.href))) {
    name.textContent = "Reply on " + new URL(ref.board).host;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    say("Replies of another board are not shown here yet. Open the original.");
    return;
  }
  const read = async (full: boolean): Promise<Shown> => {
    const response = await fetch(
      "/api/rays/" +
        encodeURIComponent(ref.ray) +
        "/reply?" +
        new URLSearchParams({
          turn: ref.turn,
          ...(ref.part ? { part: ref.part } : {}),
          ...(full ? { full: "1" } : {}),
        }),
      { cache: "no-store", signal: AbortSignal.timeout(20_000) },
    );
    if (response.status === 403 || response.status === 401)
      return { error: "You do not have access to this reply." };
    const data = await response.json().catch(() => null);
    return data ?? { error: "This reply could not be loaded." };
  };
  const words = (shown: Shown) => {
    body.classList.add("msg");
    markdownInto(
      body,
      draw(shown.text!, {
        ray: shown.ray,
        project: shown.projectId,
        chat: shown.chat,
      }),
    );
    if (depth < 1) mountReplyFrames(body, draw, depth + 1);
    else
      for (const inner of body.querySelectorAll<HTMLElement>(
        "[data-reply-embed]",
      )) {
        const more = el(
          "a",
          "reply-source",
          "Another reply",
        ) as HTMLAnchorElement;
        more.href = replyRef(inner.dataset.replyEmbed!)?.href ?? "#";
        inner.replaceWith(more);
      }
  };
  let busy = false,
    have = false;
  const load = async (full: boolean) => {
    if (busy || have) return;
    busy = true;
    try {
      const shown = await read(full);
      if (shown.project) {
        name.replaceChildren(
          el("b", "", shown.project + (shown.card ? " · " + shown.card : "")),
          " · " + [shown.by, when(shown.at)].filter(Boolean).join(" · "),
          ...(shown.whole === false ? [" · part of the reply"] : []),
          ...(shown.unread ? [" ", el("span", "reply-unread", "Unread")] : []),
        );
        name.setAttribute("data-no-translate", "");
        if (shown.ray)
          link.href =
            "/board/p/" +
            shown.ray +
            (shown.projectId ? "?project=" + shown.projectId : "") +
            "#turn-" +
            ref.turn;
      }
      if (shown.error) {
        have = true;
        say(shown.error);
      }
      if (!shown.error && shown.text !== undefined) {
        have = true;
        box.classList.remove("broken");
        keepingEnd(box, () => {
          words(shown);
          if (!full) box.open = true;
        });
      }
    } catch {
      say("This reply could not be loaded. Fold and unfold it to try again.");
    } finally {
      busy = false;
    }
  };
  // A long reply came without its words; they are asked for when it is unfolded.
  box.addEventListener("toggle", () => {
    if (box.open && !have) void load(true);
  });
  whenSeen(box, () => void load(false));
}
