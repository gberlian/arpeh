import { test, expect } from "bun:test";
import { conversations, threadOf, threadText } from "./message-thread.ts";

const exchange = (id: string, follows?: string) => ({
  id,
  at: id,
  text: "Question " + id,
  answer: "Answer " + id,
  follows,
});
test("a link to any exchange includes siblings, not other conversations", () => {
  const turns = [
    exchange("a"),
    exchange("b"),
    exchange("c", "a"),
    exchange("d", "c"),
    exchange("e", "a"),
  ];
  for (const id of ["a", "c", "d", "e"])
    expect(threadOf(turns, id).map((t) => t.id)).toEqual(["a", "c", "d", "e"]);
  expect(threadOf(turns, "missing")).toEqual([]);
  expect(conversations(turns).map((c) => [c.first.id, c.last.id])).toEqual([
    ["a", "e"],
    ["b", "b"],
  ]);
});
test("a long conversation keeps the selected exchange and recent answers", () => {
  const turns = Array.from({ length: 90 }, (_, i) =>
    exchange(String(i), i ? "0" : undefined),
  );
  const text = threadText(threadOf(turns, "4"), "4", 250);
  expect(text).toContain("[Selected] Owner, 4:");
  expect(text).toContain("Answer 4");
  expect(text).toContain("Answer 89");
  expect(text).not.toContain("Answer 36");
});
test("deleting the parent does not mix its replies with the next conversation", () => {
  const turns = [exchange("b", "a"), exchange("c"), exchange("d", "b")];
  expect(threadOf(turns, "b").map((t) => t.id)).toEqual(["b", "d"]);
});
