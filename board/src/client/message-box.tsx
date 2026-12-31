/** @jsxImportSource tradjs/client */
/** The message box of a chat. Without quotes it is one text field. Each quote stands at its own line: the words before it
 * and the words under it are fields of their own, and all of them read and are kept as one text. */
import { render } from "tradjs/client";
import {
  joinParts,
  LINE,
  splitParts,
  type ChatQuote,
} from "../chat-quote-text.ts";
import { QuoteItem } from "./chat-quotes";

const LIMIT = 16_000;
const placed = (quote: ChatQuote) => ({ ...quote, pos: quote.pos ?? 0 });
const same = (a: readonly ChatQuote[], b: readonly ChatQuote[]) =>
  a.length === b.length &&
  a.every(
    (quote, i) =>
      quote === b[i] ||
      JSON.stringify(placed(quote)) === JSON.stringify(placed(b[i]!)),
  );

export function createMessageBox(
  last: HTMLTextAreaElement,
  o: {
    shown(quote: ChatQuote): string;
    open(quote: ChatQuote): void;
    /** A quote was added or removed. */ changed(): void;
  },
) {
  const lines = last.parentElement!,
    above = document.getElementById("chat-quotes")!,
    rows: { area: HTMLTextAreaElement; item: HTMLElement }[] = [],
    carets = new WeakMap<HTMLTextAreaElement, number>();
  let text = last.value,
    quotes: ChatQuote[] = [],
    drawn = [last.value],
    current: HTMLTextAreaElement = last;
  const areas = () => [...rows.map((row) => row.area), last];

  /** All fields together hold as much as one message may. */
  function limit() {
    for (const area of areas())
      area.maxLength = Math.max(0, LIMIT - (text.length - area.value.length));
  }
  /** Takes over what was typed or dictated into the fields. */
  function sync() {
    if (!rows.length) {
      text = last.value;
      drawn[0] = text;
      return;
    }
    const now = areas().map((area) => area.value);
    if (now.every((value, i) => value === drawn[i])) return;
    ({ text, quotes } = joinParts(now, quotes));
    drawn = now;
    limit();
  }
  function grow() {
    const top = lines.scrollTop;
    areas().forEach((area, i) => {
      area.classList.toggle("bare", !i && rows.length > 0 && !area.value);
      area.style.height = "auto";
      if (area.scrollHeight) area.style.height = area.scrollHeight + "px";
    });
    lines.scrollTop = top;
  }
  function draw() {
    while (rows.length > quotes.length) {
      const { area, item } = rows.pop()!;
      render(null, item);
      area.remove();
      item.remove();
      if (current === area) current = last;
    }
    while (rows.length < quotes.length) {
      const area = document.createElement("textarea"),
        item = document.createElement("div"),
        n = rows.length;
      area.className = "quote-part";
      area.rows = 1;
      area.enterKeyHint = "enter";
      area.setAttribute(
        "aria-label",
        n ? "Message under quote " + n : "Message above quote 1",
      );
      item.className = "quote-line";
      above.append(area, item);
      rows.push({ area, item });
    }
    const parts = splitParts(text, quotes);
    areas().forEach((area, i) => {
      if (area.value !== parts[i]) {
        area.value = parts[i]!;
        carets.delete(area);
      }
    });
    drawn = areas().map((area) => area.value);
    rows.forEach(({ item }, i) =>
      render(
        <QuoteItem
          quote={quotes[i]!}
          shown={o.shown}
          open={o.open}
          remove={() => remove(i)}
          label={"Remove quote " + (i + 1)}
        />,
        item,
      ),
    );
    above.hidden = !rows.length;
    lines.classList.toggle("quoted", rows.length > 0);
    limit();
    grow();
  }
  function set(parts: string[], list: ChatQuote[]) {
    ({ text, quotes } = joinParts(parts, list));
    draw();
    o.changed();
  }
  /** Puts the cursor into one field and brings that field into sight inside the box, without moving the page. */
  function place(i: number, at: number) {
    const area = areas()[i]!;
    current = area;
    carets.set(area, at);
    area.focus({ preventScroll: true });
    area.setSelectionRange(at, at);
    const box = lines.getBoundingClientRect(),
      line = area.getBoundingClientRect();
    // For a long suffix show the start (the quote and the caret), not its last line.
    if (!at && i) {
      const quote = rows[i - 1]!.item.getBoundingClientRect();
      if (line.top + 36 > box.bottom || quote.top < box.top)
        lines.scrollTop += quote.top - box.top;
    } else if (line.bottom > box.bottom)
      lines.scrollTop += line.bottom - box.bottom;
    else if (line.top < box.top) lines.scrollTop -= box.top - line.top;
  }
  /** The words around a removed quote stay, each on its own line. */
  function remove(i: number) {
    sync();
    const parts = [...drawn],
      before = parts[i]!,
      after = parts[i + 1]!;
    parts.splice(i, 2, [before, after].filter(Boolean).join(LINE));
    set(
      parts,
      quotes.filter((_, n) => n !== i),
    );
    place(i, before.length + (before && after ? 1 : 0));
  }
  /** Puts quotes in at the cursor, with the cursor under them for the comment. */
  function add(added: ChatQuote[]) {
    sync();
    const all = areas(),
      i = Math.max(0, all.indexOf(current)),
      area = all[i]!,
      // A restored draft that was never focused has no cursor yet: the quote goes under it.
      cut = carets.get(area) ?? area.value.length,
      prefix = area.value.slice(0, cut),
      suffix = area.value.slice(cut),
      // The boundary between fields already accounts for one newline. Keep indentation and blank lines.
      before =
        prefix.endsWith(LINE) && prefix.length > 1
          ? prefix.slice(0, -1)
          : prefix,
      after =
        !prefix.endsWith(LINE) && before && suffix.startsWith(LINE)
          ? suffix.slice(1)
          : suffix;
    const parts = [...drawn],
      list = [...quotes];
    parts.splice(i, 1, before, ...added.slice(1).map(() => ""), after);
    list.splice(i, 0, ...added);
    set(parts, list);
    place(i + added.length, 0);
  }

  lines.addEventListener("focusin", (event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    current = event.target;
    carets.set(current, current.selectionEnd);
  });
  // Selecting an earlier message in this very document can reset the focused
  // textarea's selectionEnd to zero. Use the last selection *in that field*.
  function remember(event: Event) {
    const area = event.target;
    if (area instanceof HTMLTextAreaElement)
      carets.set(area, area.selectionEnd);
  }
  lines.addEventListener("selectionchange", remember, true);
  lines.addEventListener("keyup", remember);
  lines.addEventListener("pointerup", remember);
  lines.addEventListener("input", remember);
  lines.addEventListener("input", sync);
  // Changing the width of the pane reflows the text, even without typing.
  let width = 0;
  new ResizeObserver(() => {
    if (width === lines.clientWidth) return;
    width = lines.clientWidth;
    if (width && rows.length) grow();
  }).observe(lines);
  // The fields read as one text: the arrows go on past a quote, and deleting at its edge removes it.
  lines.addEventListener("keydown", (event) => {
    const area = event.target;
    if (
      !rows.length ||
      !(area instanceof HTMLTextAreaElement) ||
      event.isComposing ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      area.selectionStart !== area.selectionEnd
    )
      return;
    const i = areas().indexOf(area),
      first = area.selectionStart === 0 && i > 0,
      end = area.selectionStart === area.value.length && i < rows.length;
    if (first && (event.key === "ArrowUp" || event.key === "ArrowLeft"))
      place(i - 1, rows[i - 1]!.area.value.length);
    else if (end && (event.key === "ArrowDown" || event.key === "ArrowRight"))
      place(i + 1, 0);
    // A key held down to erase words stops at the quote.
    else if (first && event.key === "Backspace" && !event.repeat) remove(i - 1);
    else if (end && event.key === "Delete" && !event.repeat) remove(i);
    else return;
    event.preventDefault();
  });

  return {
    lines,
    /** The whole text, without the quotes. */
    get value() {
      sync();
      return text;
    },
    set value(next: string) {
      sync();
      const clean = String(next ?? "").replace(/\r\n?/g, LINE);
      if (clean === text) return;
      text = clean;
      quotes = quotes.map((quote) => ({
        ...quote,
        pos: Math.min(quote.pos ?? 0, clean.length),
      }));
      draw();
    },
    /** The quotes, each with its place in the text. */
    get quotes() {
      sync();
      return quotes;
    },
    show(next: readonly ChatQuote[] = []) {
      sync();
      if (same(next, quotes)) return;
      quotes = next.map(placed);
      draw();
    },
    add,
    grow,
    /** The field the cursor is in, or was in last. */
    at: () => current,
    focus(options?: FocusOptions) {
      current.focus(options);
    },
  };
}
