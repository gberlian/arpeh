/** How a message names a reply of another chat to show in place: ![[<message link>]] on a line of its own, for a part
 * ![[<message link>#"words"]] or ![[<message link>#"first words" … "last words"]]. The words only point at the part;
 * what is shown always comes from the saved reply. */
export type ReplyRef = {
  /** The address of the original message. */ href: string;
  /** The board it names; empty for a link without one. */ board: string;
  ray: string;
  turn: string;
  /** The part as it was written, after the second #. */ part?: string;
  from?: string;
  to?: string;
  /** First and last line of the saved reply; the board stores a part this way, so no word of it stands in another chat. */ lines?: [
    number,
    number,
  ];
  /** A part is named in a way that cannot be read. */ unclear?: true;
};
const LINK =
    /^((https?:\/\/[^/\s]+)?\/board\/[pw]\/([a-z0-9][a-z0-9-]{0,63})[^#\s]*#turn-([a-f0-9-]{36}))(?:#(.+))?$/i,
  PART = /^["“](.+?)["”](?:\s*(?:…|[.]{3})\s*["“](.+)["”])?$/,
  EMBED = /^ {0,3}!\[\[(.{1,1500}?)\]\]\s*$/,
  FENCE = /^ {0,3}(`{3,}|~{3,})/;

export function replyRef(ref: string): ReplyRef | null {
  const link = LINK.exec(ref.trim());
  if (!link) return null;
  const written = link[5]?.trim(),
    lines = written ? /^L([0-9]{1,6})-L([0-9]{1,6})$/.exec(written) : null,
    part = written && !lines ? PART.exec(written) : null;
  return {
    href: link[1]!,
    board: link[2] ?? "",
    ray: link[3]!,
    turn: link[4]!,
    ...(written ? { part: written } : {}),
    ...(lines
      ? { lines: [Number(lines[1]), Number(lines[2])] as [number, number] }
      : {}),
    ...(part ? { from: part[1]! } : {}),
    ...(part?.[2] ? { to: part[2] } : {}),
    ...(written && !part && !lines ? { unclear: true as const } : {}),
  };
}
/** The reply a line shows. A person's bare message link on a line of its own counts too. */
export function replyLine(line: string, bare = false) {
  const embed = EMBED.exec(line);
  return embed
    ? replyRef(embed[1]!)
    : bare && /^ {0,3}\S+\s*$/.test(line)
      ? replyRef(line)
      : null;
}

export function eachLine(text: string, bare: boolean) {
  let fence = "";
  return text.split("\n").map((line) => {
    const mark = FENCE.exec(line)?.[1]![0];
    if (mark) fence = !fence ? mark : fence === mark ? "" : fence;
    return { line, ref: mark || fence ? null : replyLine(line, bare) };
  });
}
export const replyRefs = (text: string, bare = false) =>
  eachLine(text, bare).flatMap(({ ref }) => (ref ? [ref] : []));
/** The writer's own words, for reading aloud and for one-line summaries. */
export const withoutReplies = (text: string) =>
  text.includes("![[")
    ? eachLine(text, false)
        .filter(({ ref }) => !ref)
        .map(({ line }) => line)
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    : text;
/** The line that shows a reply, or the part of it between these words. */
export function replyEmbedLine(href: string, from = "", to = "") {
  const words = (text: string) =>
    '"' + text.replace(/\s+/g, " ").replaceAll("]]", "").trim() + '"';
  return (
    "![[" +
    href +
    (from ? "#" + words(from) + (to ? " … " + words(to) : "") : "") +
    "]]"
  );
}
/** For people who may not open the original: the words that point at a part are left out. */
export const withoutPointers = (text: string) =>
  text.includes("![[")
    ? eachLine(text, false)
        .map(({ line, ref }) =>
          ref?.part && !ref.lines ? "![[" + ref.href + "]]" : line,
        )
        .join(String.fromCharCode(10))
    : text;
/** The words at both ends of a selection, enough to find it again in the saved reply. */
export function endsOf(text: string): [string, string] {
  const lines = text
      .split(String.fromCharCode(10))
      .map((line) => line.trim())
      .filter((line) => /[\p{L}\p{N}]/u.test(line)),
    first = (lines[0] ?? "").split(/\s+/),
    last = (lines.at(-1) ?? "").split(/\s+/);
  return lines.length < 2 && first.length <= 16
    ? [first.join(" "), ""]
    : [first.slice(0, 16).join(" "), last.slice(-16).join(" ")];
}
