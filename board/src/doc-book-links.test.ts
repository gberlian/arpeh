import { expect, test } from "bun:test";
import { readingHtml } from "./doc-book.ts";

test("a report and the one it replaces show each other once, then only a link", () => {
  const texts: Record<string, string> = {
    "new.md": "New finding.\n\nReplaces:\n\n![[old.md]]",
    "old.md": "Replaced on 2026-12-29 by:\n\n![[new.md]]\n\nOld finding.",
  };
  const html = readingHtml(
    [{ ref: "rays:ws/new.md", text: texts["new.md"]! }],
    "ws",
    () => null,
    (_from, target) => ({
      source: "rays:ws/" + target,
      title: target,
      kind: "md",
      text: texts[target],
    }),
  );
  expect(html.split("Old finding.").length).toBe(2);
  expect(html.split("New finding.").length).toBe(2);
  expect(html).toContain('data-source="rays:ws/new.md"');
});
