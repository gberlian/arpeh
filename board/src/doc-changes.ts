/** Owner 29 Dec: a document opened at one commit shows that commit's changes in the document itself: what it removed is
 * crossed out, what it added is green. Both versions arrive as rendered HTML and are compared as a reader sees them:
 * blocks first, then list items, table rows and code lines, then the words of a reworded paragraph. */
type Node = {
  /** "#" is text (its HTML in open); "" is a run of inline content that stands beside blocks. */
  tag: string;
  open: string;
  kids: Node[];
  closed: boolean;
};
type Side = "old" | "new";
type Chunk<T> = { same: T[]; old: T[]; fresh: T[] };
type Word = { around: Node[]; html: string; key: string };

const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const VOID = new Set(
  "area base br col embed hr img input link meta source track wbr".split(" "),
);
const INLINE = new Set(
  "# a abbr b br code del em i img input ins kbd label mark s small span strong sub sup u".split(
    " ",
  ),
);
/** Inline elements whose words are compared one by one; any other inline element changes as a whole. */
const SPLIT = new Set(
  "a abbr b del em i ins kbd mark s small strong sub sup u".split(" "),
);
/** Elements that must stay direct children of their list, table or page: they carry the mark themselves. */
const OWN_MARK = new Set(
  "li tr td th thead tbody tfoot dt dd h1 h2 h3 h4 h5 h6".split(" "),
);
const PROSE = new Set(["", "p", "tr", "h1", "h2", "h3", "h4", "h5", "h6"]);
const MARK = {
  old: { tag: "del", name: "doc-del" },
  new: { tag: "ins", name: "doc-ins" },
} as const;
const MAX_CELLS = 6_000_000;

function parse(html: string): Node[] {
  const root: Node = { tag: "", open: "", kids: [], closed: false };
  const stack = [root];
  let at = 0;
  const text = (end: number) => {
    if (end > at)
      stack
        .at(-1)!
        .kids.push({
          tag: "#",
          open: html.slice(at, end),
          kids: [],
          closed: true,
        });
  };
  for (const match of html.matchAll(TAG)) {
    text(match.index);
    at = match.index + match[0].length;
    const tag = match[2]!.toLowerCase();
    if (match[1]) {
      const level = stack.findLastIndex((node) => node.tag === tag);
      if (level > 0) stack.length = level;
      continue;
    }
    const closed = VOID.has(tag) || match[3]!.endsWith("/");
    const node: Node = { tag, open: match[0], kids: [], closed };
    stack.at(-1)!.kids.push(node);
    if (!closed) stack.push(node);
  }
  text(html.length);
  return root.kids;
}

const close = (node: Node) =>
  node.closed || !node.tag ? "" : `</${node.tag}>`;
const htmlOf = (node: Node): string =>
  node.open + node.kids.map(htmlOf).join("") + close(node);
const textOf = (node: Node): string =>
  node.tag === "#" ? node.open : node.kids.map(textOf).join("");

/** Line numbers and heading addresses move without the text changing. */
const ADDRESS = / (?:id|data-source-line)="[^"]*"/g;
const keys = new WeakMap<Node, string>();
function keyOf(node: Node) {
  let key = keys.get(node);
  if (key === undefined)
    keys.set(node, (key = htmlOf(node).replace(ADDRESS, "").trim()));
  return key;
}

/** The longest common sequence, as runs: what stayed, then what was removed and added before the next part that stayed. */
function compare<T>(a: T[], b: T[], key: (item: T) => string): Chunk<T>[] {
  const left = a.map(key),
    right = b.map(key);
  let start = 0,
    endA = a.length,
    endB = b.length;
  while (start < endA && start < endB && left[start] === right[start]) start++;
  while (endA > start && endB > start && left[endA - 1] === right[endB - 1]) {
    endA--;
    endB--;
  }
  const out: Chunk<T>[] = [{ same: b.slice(0, start), old: [], fresh: [] }];
  const stay = (items: T[]) => {
    const last = out.at(-1)!;
    if (last.old.length || last.fresh.length)
      out.push({ same: [...items], old: [], fresh: [] });
    else last.same.push(...items);
  };
  const rows = endA - start,
    width = endB - start + 1;
  if (rows * width > MAX_CELLS) {
    out.at(-1)!.old.push(...a.slice(start, endA));
    out.at(-1)!.fresh.push(...b.slice(start, endB));
  } else {
    const best = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--)
      for (let j = width - 2; j >= 0; j--)
        best[i * width + j] =
          left[start + i] === right[start + j]
            ? best[(i + 1) * width + j + 1]! + 1
            : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);
    let i = 0,
      j = 0;
    while (i < rows || j < width - 1) {
      if (i < rows && j < width - 1 && left[start + i] === right[start + j]) {
        stay([b[start + j]!]);
        i++;
        j++;
      } else if (
        j === width - 1 ||
        (i < rows && best[(i + 1) * width + j]! >= best[i * width + j + 1]!)
      )
        out.at(-1)!.old.push(a[start + i++]!);
      else out.at(-1)!.fresh.push(b[start + j++]!);
    }
  }
  stay(b.slice(endB));
  return out;
}

function marked(side: Side, node: Node) {
  const { tag, name } = MARK[side];
  if (!OWN_MARK.has(node.tag))
    return `<${tag} class="${name}">${htmlOf(node)}</${tag}>`;
  const open = / class="/.test(node.open)
    ? node.open.replace(/ class="/, ` class="${name} `)
    : node.open.replace(/^<[\w-]+/, `$& class="${name}"`);
  return open + node.kids.map(htmlOf).join("") + close(node);
}

/** The children of an element as blocks; inline content between them counts as one block. */
function blocks(kids: Node[]): Node[] {
  const out: Node[] = [];
  let run: Node[] = [];
  const flush = () => {
    if (run.some((node) => node.tag !== "#" || node.open.trim()))
      out.push({ tag: "", open: "", kids: run, closed: false });
    run = [];
  };
  for (const kid of kids)
    if (INLINE.has(kid.tag)) run.push(kid);
    else {
      flush();
      out.push(kid);
    }
  flush();
  return out;
}

const wordCounts = new WeakMap<Node, Map<string, number>>();
function wordsIn(node: Node) {
  let count = wordCounts.get(node);
  if (!count) {
    count = new Map();
    // Cells and list items end a word even without a space between them.
    for (const word of htmlOf(node).replace(TAG, " ").match(/\S+/g) ?? [])
      count.set(word, (count.get(word) ?? 0) + 1);
    wordCounts.set(node, count);
  }
  return count;
}
/** Whether a removed and an added block are one block that was reworded. */
function alike(was: Node, now: Node) {
  if (was.tag !== now.tag) return false;
  if (was.tag === "tr" && cells(was).length !== cells(now).length) return false;
  const a = wordsIn(was),
    b = wordsIn(now);
  let shared = 0,
    total = 0;
  for (const [word, n] of a) {
    total += n;
    shared += Math.min(n, b.get(word) ?? 0);
  }
  for (const n of b.values()) total += n;
  return total > 0 && (2 * shared) / total >= (PROSE.has(now.tag) ? 0.5 : 0.3);
}

function mergeBlocks(a: Node[], b: Node[]): string {
  let out = "";
  for (const { same, old, fresh } of compare(a, b, keyOf)) {
    out += same.map(htmlOf).join("\n");
    let from = 0,
      added = "";
    for (const now of fresh) {
      const at = old.findIndex((was, i) => i >= from && alike(was, now));
      if (at < 0) {
        added += marked("new", now);
        continue;
      }
      out += old
        .slice(from, at)
        .map((node) => marked("old", node))
        .join("");
      out += added + reworded(old[at]!, now);
      added = "";
      from = at + 1;
    }
    out += old
      .slice(from)
      .map((node) => marked("old", node))
      .join("");
    out += added;
  }
  return out;
}

const cells = (row: Node) => row.kids.filter((kid) => kid.tag !== "#");

function reworded(was: Node, now: Node): string {
  if (!now.tag) return mergeWords(was.kids, now.kids);
  if (now.tag === "pre") return mergeLines(was, now);
  if (now.tag === "tr") {
    const before = cells(was);
    return (
      now.open +
      cells(now)
        .map((cell, i) => reworded(before[i]!, cell))
        .join("") +
      close(now)
    );
  }
  return (
    now.open + mergeBlocks(blocks(was.kids), blocks(now.kids)) + close(now)
  );
}

function mergeLines(was: Node, now: Node) {
  const code = now.kids.find((kid) => kid.tag === "code");
  const lines = (node: Node) => textOf(node).replace(/\n$/, "").split("\n");
  const line = (side: Side) => (text: string) =>
    `<${MARK[side].tag} class="${MARK[side].name} doc-line">${text || " "}</${MARK[side].tag}>`;
  const body = compare(lines(was), lines(now), (text) => text)
    .map(
      ({ same, old, fresh }) =>
        same.map((text) => text + "\n").join("") +
        old.map(line("old")).join("") +
        fresh.map(line("new")).join(""),
    )
    .join("");
  return now.open + (code ? code.open + body + "</code>" : body) + close(now);
}

function words(kids: Node[], around: Node[] = []): Word[] {
  const outer = around.map((node) => node.open).join("");
  return kids.flatMap((kid) => {
    if (kid.tag === "#")
      return (kid.open.match(/\S+\s*|\s+/g) ?? []).map((html) => ({
        around,
        html,
        key: outer + html.trimEnd(),
      }));
    if (SPLIT.has(kid.tag)) return words(kid.kids, [...around, kid]);
    return [{ around, html: htmlOf(kid), key: outer + keyOf(kid) }];
  });
}

function wordsHtml(list: Word[]) {
  let out = "",
    at = 0;
  while (at < list.length) {
    const { around } = list[at]!;
    let inner = "";
    while (at < list.length && list[at]!.around === around)
      inner += list[at++]!.html;
    out +=
      around.map((node) => node.open).join("") +
      inner +
      around.toReversed().map(close).join("");
  }
  return out;
}

function mergeWords(was: Node[], now: Node[]) {
  const mark = (side: Side, list: Word[]) =>
    list.length
      ? `<${MARK[side].tag} class="${MARK[side].name}">${wordsHtml(list)}</${MARK[side].tag}>`
      : "";
  return compare(words(was), words(now), (word) => word.key)
    .map(
      ({ same, old, fresh }) =>
        wordsHtml(same) + mark("old", old) + mark("new", fresh),
    )
    .join("");
}

/** The newer version's HTML with everything it removed crossed out in place and everything it added marked. */
export function markChanges(before: string, after: string): string {
  return mergeBlocks(
    // A crossed-out heading keeps no address, so links and the contents reach the one that is there now.
    blocks(parse(before.replace(TAG, (tag) => tag.replace(ADDRESS, "")))),
    blocks(parse(after)),
  );
}
