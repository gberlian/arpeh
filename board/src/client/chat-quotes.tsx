/** @jsxImportSource tradjs/client */
/** Quoting earlier messages of a chat in the message box: the exact words of a selection, the Quote button beside it, the
 * quotes as they are shown, and the way back to the original place. */
import {
  LINE,
  quoteCore,
  type ChatQuote,
  type QuoteLink,
} from "../chat-quote-text.ts";

const APART = /^(?:P|H[1-6]|PRE|UL|OL|BLOCKQUOTE|TABLE)$/;
const LEFT_OUT =
  ".quote-list,.chat-image-message,.reply-embed,button:not(.inline-value),.inline-value[data-empty],script,style";

/** The words of a range as they read: lines, list numbers, table cells and code spacing stay. */
export function wordsIn(range: Range, root: Node) {
  const links: QuoteLink[] = [];
  let out = "",
    marker = "";
  const gap = (lines: number) => {
    out = out.replace(/ $/, "");
    if (!out) return;
    const have = /\n*$/.exec(out)![0].length;
    if (have < lines) out += "\n".repeat(lines - have);
  };
  const add = (text: string, raw: boolean) => {
    if (!raw) {
      text = text.replace(/\s+/g, " ");
      if (!out || marker || /\s$/.test(out)) text = text.replace(/^ /, "");
    }
    if (!text) return;
    out += marker + text;
    marker = "";
  };
  const startsInside = (el: Element) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = texts.nextNode();
    while (text && !text.nodeValue?.trim()) text = texts.nextNode();
    return !!text && range.comparePoint(text, 0) >= 0;
  };
  const visit = (node: Node, raw: boolean, inItem: boolean) => {
    if (!range.intersectsNode(node)) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? "";
      add(
        text.slice(
          node === range.startContainer ? range.startOffset : 0,
          node === range.endContainer ? range.endOffset : text.length,
        ),
        raw,
      );
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element,
      tag = el.tagName;
    if (el.matches(LEFT_OUT)) return;
    if (tag === "BR") {
      if (out && !marker) out = out.replace(/ $/, "") + "\n";
      return;
    }
    const lines = APART.test(tag)
      ? inItem
        ? 1
        : 2
      : tag === "LI" || tag === "TR"
        ? 1
        : 0;
    if (lines) gap(lines);
    if (tag === "LI") {
      const list = el.parentElement!;
      marker = !startsInside(el)
        ? ""
        : (inItem ? "  " : "") +
          (list.tagName === "OL"
            ? Number(list.getAttribute("start") ?? 1) +
              [...list.children].indexOf(el) +
              ". "
            : "- ");
    }
    if (
      (tag === "TD" || tag === "TH") &&
      el.previousElementSibling &&
      range.intersectsNode(el.previousElementSibling)
    )
      out = out.replace(/ $/, "") + " | ";
    const lead = marker,
      from = out.length;
    for (const child of el.childNodes)
      visit(
        child,
        raw || tag === "PRE" || tag === "CODE",
        inItem || tag === "LI",
      );
    const href = tag === "A" ? el.getAttribute("href") : "",
      text = out.slice(from + (marker ? 0 : lead.length)).trim();
    if (href && text) links.push({ text, href });
    if (lines) gap(lines);
  };
  for (const child of root.childNodes) visit(child, false, false);
  return { text: out.replace(/^\n+/, "").trimEnd(), links };
}

/** What a reader sees of a whole message, for its preview. The parsed page is never shown, so it loads nothing. */
export function plainWords(html: string) {
  const page = new DOMParser().parseFromString(html, "text/html"),
    range = page.createRange();
  range.selectNodeContents(page.body);
  return wordsIn(range, page.body).text;
}

/** One quote for each message the selection touches. */
function quotesIn(range: Range, log: HTMLElement): ChatQuote[] {
  if (!log.matches(".chat-log")) {
    const { text } = wordsIn(range, log);
    return quoteCore(text).core ? [{ turn: "", part: "page", text }] : [];
  }
  return [...log.querySelectorAll<HTMLElement>(".msg[data-quote-part]")]
    .filter((message) => range.intersectsNode(message))
    .flatMap((message) => {
      const { text, links } = wordsIn(range, message);
      return quoteCore(text).core
        ? [
            {
              turn: message.dataset.quoteTurn!,
              part: message.dataset.quotePart as ChatQuote["part"],
              text,
              ...(links.length ? { links } : {}),
            },
          ]
        : [];
    });
}

/** The Quote button beside a selection in the chat. It never changes the selection, so copying works as before. A mouse gets
 * it at the end of the selection; a touch screen at the foot of the chat, clear of the system's own menu and handles. */
export function mountQuoteButton(
  areas: HTMLElement[],
  allowed: (area: HTMLElement) => boolean,
  quote: (quotes: ChatQuote[]) => void,
  other: { allowed: () => boolean; quote: (quotes: ChatQuote[]) => void },
) {
  const bar = document.createElement("div");
  bar.id = "quote-actions";
  const button = document.createElement("button");
  button.type = "button";
  button.id = "quote-selection";
  button.textContent = "Quote";
  button.title = "Quote in your message (Q)";
  button.setAttribute("aria-keyshortcuts", "Q");
  const elsewhere = document.createElement("button");
  elsewhere.type = "button";
  elsewhere.id = "quote-elsewhere";
  elsewhere.textContent = "In another chat";
  elsewhere.title = "Show this part of the reply in another chat";
  bar.hidden = true;
  bar.append(button, elsewhere);
  document.body.append(bar);
  let log = areas[0]!,
    found: ChatQuote[] = [],
    held = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  // The selection's place within the messages, so scrolling moves the button without reading the selection again.
  let first = 0,
    end = 0,
    right = 0,
    tall = 0;
  const update = () => {
    const selection = getSelection(),
      here = areas.find((one) => one.contains(selection?.anchorNode ?? null));
    if (here) log = here;
    const range =
      here && selection?.rangeCount && !selection.isCollapsed && allowed(here)
        ? selection.getRangeAt(0)
        : null;
    found = range ? quotesIn(range, log) : [];
    bar.hidden = !found.length;
    if (!range || bar.hidden) return;
    elsewhere.hidden =
      !other.allowed() || !found.some((item) => item.part === "reply");
    const area = log.getBoundingClientRect(),
      lines = [...range.getClientRects()].filter((r) => r.width > 0),
      last = lines.at(-1) ?? area,
      from = area.top - log.scrollTop;
    first = (lines[0] ?? area).top - from;
    end = last.bottom - from;
    right = last.right - area.left;
    tall = log.scrollHeight;
    place();
  };
  const place = () => {
    const whole = log.getBoundingClientRect(),
      { width, height } = bar.getBoundingClientRect(),
      from = whole.top - log.scrollTop,
      // A log that scrolls with its page is taller than the window.
      area = {
        left: whole.left,
        right: whole.right,
        width: whole.width,
        top: Math.max(whole.top, 0),
        bottom: Math.min(whole.bottom, innerHeight),
      };
    let left = area.left + right - width / 2,
      top = from + end + 6;
    if (matchMedia("(pointer: coarse)").matches) {
      left = area.left + (area.width - width) / 2;
      top = area.bottom - height - 12;
    } else if (top + height > area.bottom) top = from + first - height - 6;
    const within = (value: number, low: number, high: number) =>
      Math.max(low, Math.min(value, high));
    bar.style.left =
      within(left, area.left + 6, area.right - width - 14) + "px";
    bar.style.top = within(top, area.top + 6, area.bottom - height - 6) + "px";
  };
  const soon = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(update, ms);
  };
  // Taking the press would end the selection before the click arrives.
  bar.onmousedown = (event) => event.preventDefault();
  const take = (use: (quotes: ChatQuote[]) => void) => () => {
    // The selection can have grown since it was last read: what is quoted is what is selected at the press.
    if (getSelection()?.isCollapsed === false) update();
    const quotes = found;
    if (!quotes.length) return;
    getSelection()?.removeAllRanges();
    bar.hidden = true;
    use(quotes);
  };
  button.onclick = take(quote);
  elsewhere.onclick = take(other.quote);
  document.addEventListener("pointerdown", (event) => {
    if (bar.contains(event.target as Node) || event.pointerType !== "mouse")
      return;
    held = true;
    bar.hidden = true;
  });
  for (const end of ["pointerup", "pointercancel"] as const)
    document.addEventListener(end, () => {
      if (!held) return;
      held = false;
      soon(0);
    });
  document.addEventListener("selectionchange", () => {
    if (!held) soon(250);
  });
  document.addEventListener(
    "scroll",
    () => {
      if (bar.hidden) return;
      // Messages were added or changed height, so the kept place no longer holds.
      if (log.scrollHeight === tall) place();
      else update();
    },
    { passive: true, capture: true },
  );
  addEventListener("resize", () => {
    if (!bar.hidden) update();
  });
  document.addEventListener("keydown", (event) => {
    if (bar.hidden) return;
    if (event.key === "Escape") bar.hidden = true;
    if (
      event.code !== "KeyQ" ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (event.target as Element).closest?.(
        "input,textarea,select,[contenteditable]",
      )
    )
      return;
    event.preventDefault();
    button.click();
  });
}

const when = (at?: string) =>
  at
    ? " · " +
      new Date(at).toLocaleString([], {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
/** Where the original stands: in this chat, or on the page it was taken from. */
export function quotedAt({ from, turn }: ChatQuote) {
  const hash = turn ? "#turn-" + turn : "";
  if (!from) return hash;
  const query = new URLSearchParams();
  if (from.project) query.set("project", from.project);
  if (from.card) query.set("card", from.card);
  if (from.item) query.set("item", from.item);
  return "/board/p/" + from.ray + (query.size ? "?" + query : "") + hash;
}
type Shown = {
  shown: (quote: ChatQuote) => string;
  open: (quote: ChatQuote) => void;
};
/** One quote, in the message box (with a way to remove it) or in a sent message. */
export function QuoteItem(
  props: Shown & {
    key?: number;
    quote: ChatQuote;
    remove?: () => void;
    label?: string;
  },
) {
  const { quote, shown, open, remove, label } = props;
  return (
    <div class="quote-item">
      <a
        key="ref"
        class="quote-ref"
        href={quotedAt(quote)}
        title="Show the original"
        data-no-translate=""
        onClick={(event: MouseEvent) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          open(quote);
        }}
      >
        <small key="by">
          {(quote.place ? quote.place + (quote.turn ? " · " : "") : "") +
            (quote.turn ? quote.by || "Owner" : "") +
            when(quote.at) +
            (quote.whole ? " · whole message" : "")}
        </small>
        <span key="words" class="quote-words">
          {shown(quote).replace(/\n{2,}/g, LINE)}
        </span>
      </a>
      {remove ? (
        <button
          key="remove"
          type="button"
          aria-label={label}
          title="Remove quote"
          onClick={() => remove()}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}
/** The quotes of a message sent before quotes had a line of their own: they stand above its text. */
export function QuoteList(props: Shown & { quotes: ChatQuote[] }) {
  const { quotes, shown, open } = props;
  return (
    <div class="quote-list">
      {quotes.map((quote, i) => (
        <QuoteItem key={i} quote={quote} shown={shown} open={open} />
      ))}
    </div>
  );
}

/** The quoted words inside their message, found the same way the board checks them. */
function placeIn(message: Element, quote: ChatQuote) {
  const wanted = quote.whole ? "" : quoteCore(quote.text).core;
  if (!wanted) return null;
  const texts = document.createTreeWalker(
      message,
      NodeFilter.SHOW_TEXT,
      (node) =>
        // What the message itself quotes is not its own words.
        node.parentElement?.closest(".quote-list")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    ),
    nodes: { node: Node; from: number }[] = [];
  let all = "";
  while (texts.nextNode()) {
    nodes.push({ node: texts.currentNode, from: all.length });
    all += texts.currentNode.nodeValue ?? "";
  }
  const { core, kept } = quoteCore(all),
    at = core.indexOf(wanted);
  if (at < 0) return null;
  const range = document.createRange();
  const point = (index: number) => {
    const { node, from } = nodes.findLast((item) => item.from <= index)!;
    return [node, index - from] as const;
  };
  const [start, first] = point(kept[at]!),
    [end, last] = point(kept[at + wanted.length - 1]!);
  range.setStart(start, first);
  range.setEnd(end, last + 1);
  return range;
}
let marked: Element | undefined;
export function forgetQuoted() {
  marked?.removeAttribute("data-quoted");
  marked = undefined;
  CSS.highlights?.delete("quoted");
}
/** Brings the quoted words into view and marks them; the whole message when they cannot be told apart in it. */
export function showQuoted(message: Element, quote: ChatQuote) {
  forgetQuoted();
  const range = placeIn(message, quote);
  if (range && CSS.highlights)
    CSS.highlights.set("quoted", new Highlight(range));
  else {
    marked = message;
    message.setAttribute("data-quoted", "");
  }
  (range?.startContainer.parentElement ?? message).scrollIntoView({
    block: range ? "center" : "start",
  });
}
