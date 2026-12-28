import { expect, test } from "bun:test";
import {
  replyEmbedLine,
  replyRef,
  replyRefs,
  withoutReplies,
} from "./reply-embed-ref.ts";
import { passageOf } from "./reply-passage.ts";

const turn = "11111111-2222-4333-8444-555555555555",
  link = "/board/p/bakery?project=abc#turn-" + turn;
const reply = [
  "**The oven is ready.** See [the log](/board/p/bakery).",
  "",
  "## Findings",
  "",
  "1. It reached *204* degrees.",
  "2. The door closes:",
  "   - the seal is “new”",
  "",
  "| Part | State |",
  "|---|---|",
  "| Lamp | broken |",
  "",
  "Order a lamp today.",
].join("\n");

test("a part is found by its words and shown exactly as it was saved", () => {
  expect(passageOf(reply, "the oven is ready. See the log")).toBe(
    "**The oven is ready.** See [the log](/board/p/bakery).",
  );
  expect(passageOf(reply, "reached 204 degrees")).toBe(
    "1. It reached *204* degrees.",
  );
  expect(passageOf(reply, 'the seal is "new"')).toBe("- the seal is “new”");
  expect(passageOf(reply, "broken")).toBe(
    "| Part | State |\n|---|---|\n| Lamp | broken |",
  );
  expect(passageOf(reply, "Lamp", "Order a lamp")).toEndWith(
    "| Lamp | broken |\n\nOrder a lamp today.",
  );
});
test("words that are not in the reply give nothing, never something similar", () => {
  for (const words of ["reached 205 degrees", "The oven was ready", "  "])
    expect(passageOf(reply, words)).toBeNull();
  expect(passageOf(reply, "Order a lamp", "The oven is ready")).toBeNull();
});
test("a message names a reply on a line of its own, outside code", () => {
  const part = replyEmbedLine(link, "The oven", 'a "new" lamp');
  expect(replyRefs(part)).toEqual([
    {
      href: link,
      board: "",
      ray: "bakery",
      turn,
      part: '"The oven" … "a "new" lamp"',
      from: "The oven",
      to: 'a "new" lamp',
    },
  ]);
  expect(replyRef("https://b.example" + link)?.board).toBe("https://b.example");
  expect(replyRef(link + "#Findings")?.unclear).toBe(true);
  const text = ["Look:", part, link, "```", part, "```", "![[notes.md]]"];
  expect(replyRefs(text.join("\n"))).toHaveLength(1);
  expect(replyRefs(text.join("\n"), true)).toHaveLength(2);
  expect(withoutReplies("One.\n\n" + part + "\n\nTwo.")).toBe("One.\n\nTwo.");
});
