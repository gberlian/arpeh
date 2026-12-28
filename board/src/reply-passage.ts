/** Finds the part of a saved reply that some of its words point at. It gives whole paragraphs, list items, tables or code
 * blocks as they were saved, and nothing when the words are not there. */
import MarkdownIt from "markdown-it";
import { quoteCore } from "./chat-quote-text.ts";
import { seen } from "./harness/chat-quotes.ts";

const BLOCKS = new Set([
  "paragraph_open",
  "heading_open",
  "list_item_open",
  "table_open",
  "fence",
  "code_block",
]);
const md = new MarkdownIt({ html: false });
const key = (source: string) =>
  quoteCore(seen(source).text)
    .core.toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/…/g, "...");

const linesIn = (text: string) => text.replace(/\r\n/g, "\n").split("\n");

/** The lines of the reply, counted from 1, that hold the words. */
export function placeOf(
  reply: string,
  from: string,
  to = "",
): [number, number] | null {
  const lines = linesIn(reply);
  const blocks = md
    .parse(lines.join("\n"), {})
    .filter((token) => token.map && BLOCKS.has(token.type))
    .map(({ map }) => ({
      start: map![0],
      end: map![1],
      key: key(lines.slice(map![0], map![1]).join("\n")),
    }));
  /** The first block that holds the words, and in it the innermost one. */
  const find = (words: string, after = 0) => {
    const wanted = key(words);
    if (!wanted) return undefined;
    const hits = blocks.filter(
      (block) => block.start >= after && block.key.includes(wanted),
    );
    return hits.find(
      (block) =>
        !hits.some(
          (other) =>
            other.start >= block.start &&
            other.end <= block.end &&
            other.end - other.start < block.end - block.start,
        ),
    );
  };
  const first = find(from),
    last = to ? first && find(to, first.start) : first;
  return first && last
    ? [first.start + 1, Math.max(first.end, last.end)]
    : null;
}
export function linesOf(reply: string, [start, end]: [number, number]) {
  const lines = linesIn(reply);
  if (start < 1 || end < start || end > lines.length) return null;
  const part = lines.slice(start - 1, end),
    indent = /^\s*/.exec(part[0]!)![0].length;
  return part
    .map((line) => line.slice(Math.min(indent, /^\s*/.exec(line)![0].length)))
    .join("\n")
    .trimEnd();
}
export function passageOf(reply: string, from: string, to = "") {
  const place = placeOf(reply, from, to);
  return place && linesOf(reply, place);
}
