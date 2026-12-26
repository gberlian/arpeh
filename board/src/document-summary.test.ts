import { expect, test } from "bun:test";
import { documentSummary, plainText } from "./client/document-summary.ts";

const lines = (...all: string[]) => all.join(String.fromCharCode(10));
test("a document preview is its opening prose without Markdown marks", () => {
  expect(
    documentSummary(
      lines(
        "---",
        "name: x",
        "---",
        "# Title",
        "| Part | Does |",
        "|---|---|",
        "| Board | One |",
        "- [Only a link](#here)",
        "![[other.md]]",
        "Run `bunx arpeh` and open **the board** at [Home](/board).",
      ),
    ),
  ).toBe("Run bunx arpeh and open the board at Home.");
  expect(
    documentSummary(
      lines(
        "# T",
        "```mermaid",
        "flowchart LR",
        "```",
        "Uses snake_case_names.",
      ),
    ),
  ).toBe("Uses snake_case_names.");
});
test("a document without prose shows its section titles", () => {
  expect(
    documentSummary(
      lines("# T", "## Parts", "| A | B |", "|---|---|", "## Data flow"),
    ),
  ).toBe("Parts · Data flow");
});
test("a long preview is cut between words and says there is more", () => {
  expect(documentSummary("word ".repeat(100), 22)).toBe("word word word word…");
  expect(documentSummary(lines("Install it:", "Then open the board."))).toBe(
    "Then open the board.",
  );
});
test("a line cut inside a link keeps its words", () => {
  expect(plainText("Published [the kit 1.2](https://a.example/pa")).toBe(
    "Published the kit 1.2",
  );
});
