import { expect, test } from "bun:test";
import { countsOneRequest, readableTokens, shouldFold } from "./context-fold.ts";

test("hidden reasoning and picture bytes do not count as readable context", () => {
  const plain = readableTokens({ text: "a".repeat(4000) });
  expect(readableTokens({ text: "a".repeat(4000), encrypted_content: "x".repeat(1_000_000) })).toBeLessThan(plain + 20);
  const image = readableTokens({ image_url: "data:image/png;base64," + "x".repeat(1_000_000) });
  expect(image).toBeGreaterThan(1000); expect(image).toBeLessThan(2000);
});

test("a long turn shortens its earlier tool output a few times, not at every step", () => {
  const limit = 100_000, messages: { role: string; content: string }[] = [];
  let from = 0, folds = 0, base = 20_000;
  for (let step = 0; step < 80; step++) {
    const before = messages.length;
    messages.push({ role: "assistant", content: "b".repeat(2_000) }, { role: "tool", content: "t".repeat(32_000) });
    const size = () => base + messages.reduce((n, m, i) => n + (i < from && m.role === "tool" ? 20 : readableTokens(m)), 0);
    if (shouldFold(size(), limit, messages.slice(from, before))) { from = before; folds++; expect(size()).toBeLessThan(limit); }
  }
  expect(folds).toBeGreaterThan(3); expect(folds).toBeLessThan(20);
  // Nothing left to shorten: no fold, however full the request is.
  expect(shouldFold(limit * 3, limit, [{ role: "assistant", content: "x".repeat(900_000) }])).toBe(false);
});

test("only an answer to one request reports the size of that request", () => {
  expect(countsOneRequest({ output: [] })).toBe(true);
  expect(countsOneRequest({ content: [] })).toBe(true);
  expect(countsOneRequest({ items: [], usage: {} })).toBe(false);
  expect(countsOneRequest(undefined)).toBe(false);
});
