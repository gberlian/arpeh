/** Checks the quotes of a new chat message against the chat they come from. The page names a turn and the words; who wrote
 * them and when is always read from the stored turn, and only turns of the same chat can be quoted. */
import MarkdownIt from "markdown-it";
import { createChatMarkdown } from "../session-chat-render.ts";
import {
  MAX_QUOTES,
  quoteCore,
  quoteProblem,
  type ChatQuote,
  type QuotePlace,
} from "../chat-quote-text.ts";

export class QuoteError extends Error {}
export type QuotedTurn = {
  id: string;
  text: string;
  answer?: string;
  by?: string;
  at?: string;
};

/** Other places a quote may come from. Each answers only for what this person can open. */
export type QuoteSources = {
  turn(
    from: unknown,
    id: string,
  ): { turn: QuotedTurn; from: QuotePlace; name: string } | undefined;
  page(from: unknown): { from: QuotePlace; name: string } | undefined;
};

const BLOCK_TAG =
  /<\/?(?:p|div|h[1-6]|ul|ol|li|blockquote|pre|table|thead|tbody|tr|td|th|hr|br)\b[^>]*>/g;
const decoded = (html: string) =>
  html
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", String.fromCharCode(34))
    .replaceAll("&amp;", "&");
let draw: ReturnType<typeof createChatMarkdown> | undefined;
/** The words and link addresses a reader of this message sees. */
export function seen(source: string) {
  draw ??= createChatMarkdown(MarkdownIt);
  const html = draw(source);
  return {
    text: decoded(html.replace(BLOCK_TAG, "\n").replace(/<[^>]+>/g, "")),
    links: new Set(
      [...html.matchAll(/ href=.([^\x22]*)\x22/g)].map((m) => decoded(m[1]!)),
    ),
  };
}
const local = (href: string) => {
  try {
    const url = new URL(href);
    return url.pathname + url.search + url.hash;
  } catch {
    return href;
  }
};

export function settleQuotes(
  value: unknown,
  find: (turn: string) => QuotedTurn | undefined,
  elsewhere?: QuoteSources,
): ChatQuote[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new QuoteError("Invalid quotes.");
  if (value.length > MAX_QUOTES) throw new QuoteError(quoteProblem(value));
  const quotes = value.map((raw): ChatQuote => {
    const part = raw?.part;
    if (part === "page") {
      const at = elsewhere?.page(raw.from),
        text = typeof raw.text === "string" ? raw.text : "";
      if (!at)
        throw new QuoteError(
          "That page cannot be quoted here. Remove that quote and send again.",
        );
      if (!quoteCore(text).core)
        throw new QuoteError("A quote is empty. Remove it.");
      return { turn: "", part, text, from: at.from, place: at.name };
    }
    if (
      typeof raw?.turn !== "string" ||
      (part !== "message" && part !== "reply")
    )
      throw new QuoteError("Invalid quotes.");
    const outside = !!raw.from && !!elsewhere,
      other = outside ? elsewhere!.turn(raw.from, raw.turn) : undefined,
      original = outside ? other?.turn : find(raw.turn),
      source = part === "reply" ? original?.answer : original?.text;
    if (!original || !source)
      throw new QuoteError(
        "A quoted message is no longer in this chat. Remove that quote and send again.",
      );
    const whole = raw.whole === true,
      text = whole ? source : typeof raw.text === "string" ? raw.text : "";
    const core = quoteCore(text).core;
    if (!whole && !core) throw new QuoteError("A quote is empty. Remove it.");
    const from = {
      turn: original.id,
      part: part as ChatQuote["part"],
      text,
      by: part === "reply" ? "Agent" : original.by || "Owner",
      ...(original.at ? { at: original.at } : {}),
      ...(other ? { from: other.from, place: other.name } : {}),
    };
    if (whole) return { ...from, whole };
    const shown = seen(source);
    const links = (Array.isArray(raw.links) ? raw.links : [])
      .filter(
        (link: any) =>
          typeof link?.text === "string" &&
          typeof link.href === "string" &&
          text.includes(link.text) &&
          (shown.links.has(link.href) || shown.links.has(local(link.href))),
      )
      .slice(0, 40)
      .map(({ text, href }: any) => ({ text, href }));
    return {
      ...from,
      ...(links.length ? { links } : {}),
      ...(quoteCore(shown.text).core.includes(core) ||
      quoteCore(source).core.includes(core)
        ? {}
        : { unmatched: true as const }),
    };
  });
  const problem = quoteProblem(quotes);
  if (problem) throw new QuoteError(problem);
  return quotes.map((quote, i) => {
    const pos = value[i]?.pos;
    return Number.isSafeInteger(pos) && pos >= 0 ? { ...quote, pos } : quote;
  });
}
