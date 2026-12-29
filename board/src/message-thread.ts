/** Owner 29 Dec: a message is a page of its own under its project. What a person writes while it is open carries on from it, and
 * the answers stand under it. A follow-up names the message it carries on from; both are in the same chat. */
type Linked = { id: string; follows?: string };

/** The message this one belongs to and all that carried on from it, oldest first. `turns` are in the order they were written. */
export function threadOf<T extends Linked>(turns: T[], id: string): T[] {
  const byId = new Map(turns.map((turn) => [turn.id, turn])),
    passed = new Set<string>();
  let first = byId.get(id);
  while (first?.follows && byId.has(first.follows) && !passed.has(first.id)) {
    passed.add(first.id);
    first = byId.get(first.follows);
  }
  if (!first) return [];
  const inside = new Set([first.id]);
  return turns.filter((turn) => {
    if (turn.follows && inside.has(turn.follows)) inside.add(turn.id);
    return inside.has(turn.id);
  });
}

type Said = Linked & {
  text: string;
  answer?: string;
  at: string;
  sender?: string;
};
const EACH = 6_000,
  NL = String.fromCharCode(10);
const cut = (text: string) =>
  text.length > EACH ? text.slice(0, EACH) + " [cut here]" : text;

/** Always include the selected exchange, even when later replies fill the budget. */
export function threadText(turns: Said[], selected: string, most = 24_000) {
  const part = (turn: Said) =>
    [
      (turn.id === selected ? "[Selected] " : "") +
        (turn.sender || "Owner") +
        ", " +
        turn.at +
        ":",
      cut(turn.text),
      turn.answer ? "Reply:" + NL + cut(turn.answer) : "No reply yet.",
    ].join(NL);
  const anchor = turns.find((t) => t.id === selected);
  let left = most - (anchor ? part(anchor).length : 0);
  const kept: string[] = [];
  let skipped = false;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]!,
      text = part(t);
    if (t !== anchor && (left -= text.length + 2) < 0) {
      if (!skipped) kept.push("(Some exchanges omitted.)");
      skipped = true;
      continue;
    }
    skipped = false;
    kept.push(text);
  }
  return kept.reverse().join(NL + NL);
}

type Written = Linked & { at: string; text: string };
/** What a message is called in the tree: its first line without the marks of who passed it on. */
export function messageName(text: string) {
  let rest = text.trim();
  for (
    let end = rest.indexOf("]");
    rest.startsWith("[") && end > 0 && end < 120;
    end = rest.indexOf("]")
  )
    rest = rest.slice(end + 1).trim();
  return rest.split(NL, 1)[0]!.trim().slice(0, 80);
}

/** The conversations of a chat, the one written in last first: each with its first message and its newest one. */
export function conversations<T extends Written>(turns: T[]) {
  const known = new Map<string, { first: T; last: T }>();
  for (const turn of turns) {
    const own = (turn.follows && known.get(turn.follows)) || {
      first: turn,
      last: turn,
    };
    own.last = turn;
    known.set(turn.id, own);
  }
  return [...new Set(known.values())].sort((a, b) =>
    b.last.at.localeCompare(a.last.at),
  );
}
