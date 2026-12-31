// Owner 31 Dec: an agent keeps its context with checkpoints and the history of its turns, and that keeps the cache.
import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { contextHistory } from "jsx-ai";
import { jsx } from "jsx-ai/jsx-runtime";
import { callClaudeCode } from "./claude-code.ts";
import { openingBlocks, withFacts } from "./opening-blocks.ts";

const NL = String.fromCharCode(10),
  record = (n: number) =>
    ["## Turn " + n + " · 2026-12-31 05:00 UTC", "**Reply:** done " + n].join(
      NL + NL,
    ),
  file = (...turns: string[]) =>
    ["# Working memory", "The door is red.", "# Previous turns", ...turns].join(
      NL + NL,
    ) + NL,
  opening = (context: string, facts: string, message: string) =>
    contextHistory(withFacts(context, facts), message)[0]!.content as string;

test("a new turn leaves the earlier blocks of the context as they were", () => {
  const first = opening(file(record(1)), "Works: door", "Paint it"),
    second = opening(file(record(1), record(2)), "Fails: door", "Why?"),
    a = openingBlocks(first),
    b = openingBlocks(second);
  expect(a.context).toHaveLength(2);
  expect(b.context).toHaveLength(3);
  expect(b.context.slice(0, 2)).toEqual(a.context);
  expect(b.context.join("") + b.rest).toBe(second);
  // What changes between turns stands after the context.
  expect(b.context.join("")).not.toContain("Fails: door");
  expect(b.rest).toContain("Fails: door");
  expect(b.rest).toEndWith("Why?");
  expect(openingBlocks("Just a question").context).toEqual([]);
});

async function askFake(refuse: boolean) {
  const bin = mkdtempSync(path.join(tmpdir(), "fake-claude-")),
    at = (name: string) => path.join(bin, name),
    result = (value: object) =>
      JSON.stringify({ type: "result", subtype: "success", ...value }) + NL;
  writeFileSync(at("answered"), result({ is_error: false, result: "fine" }));
  writeFileSync(
    at("refused"),
    result({
      is_error: true,
      result: "API Error: 400 A maximum of 4 blocks with cache_control",
    }),
  );
  writeFileSync(
    at("claude"),
    [
      "#!/bin/sh",
      "cat > " + at("input"),
      "echo call >> " + at("calls"),
      "echo $CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS > " + at("git"),
      ...(refuse
        ? [
            "if grep -q cache_control " + at("input") + "; then",
            "cat " + at("refused"),
            "exit 1",
            "fi",
          ]
        : []),
      "cat " + at("answered"),
      "",
    ].join(NL),
  );
  chmodSync(at("claude"), 0o755);
  const before = process.env.PATH;
  process.env.PATH = bin + path.delimiter + before;
  try {
    const reply = await callClaudeCode(
      jsx("prompt", {
        children: [
          jsx("message", {
            role: "user",
            children: opening(
              file(record(1), record(2)),
              "Works: door",
              "Why?",
            ),
          }),
        ],
      }),
    );
    return {
      text: reply.text,
      calls: readFileSync(at("calls"), "utf8").trim().split(NL).length,
      git: readFileSync(at("git"), "utf8").trim(),
      content: JSON.parse(readFileSync(at("input"), "utf8")).message
        .content as { text: string; cache_control?: object }[],
    };
  } finally {
    process.env.PATH = before;
  }
}

test("Claude gets the end of the context marked for the cache and no Git status", async () => {
  if (process.platform === "win32") return;
  const sent = await askFake(false),
    marked = sent.content.filter((block) => block.cache_control);
  expect(sent.text).toBe("fine");
  expect(sent.calls).toBe(1);
  expect(sent.git).toBe("1");
  expect(marked).toHaveLength(1);
  expect(marked[0]!.text).toContain("## Turn 2");
  expect(sent.content.at(-1)!.text).toContain("Works: door");
  expect(sent.content.at(-1)!.text).toContain("Why?");
});

test("a refused cache mark does not cost the reply", async () => {
  if (process.platform === "win32") return;
  const sent = await askFake(true);
  expect(sent.text).toBe("fine");
  expect(sent.calls).toBe(2);
  expect(sent.content.some((block) => block.cache_control)).toBe(false);
});
