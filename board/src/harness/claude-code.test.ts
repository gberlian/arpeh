import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { jsx } from "jsx-ai/jsx-runtime";
import {
  callClaudeCode,
  partialText,
  type ModelProgress,
} from "./claude-code.ts";
import { LiveOutput, type LiveMap } from "./turn-progress.ts";

test("partialText reads the reply out of an unfinished answer", () => {
  expect(partialText('{"text": "Hel')).toBe("Hel");
  expect(partialText('{"text": "a\\nb\\')).toBe("a\nb");
  expect(partialText('{"te')).toBe("");
});

test("while the model is thinking the chat gets its thinking tokens and the text written so far", async () => {
  if (process.platform === "win32") return;
  const bin = mkdtempSync(path.join(tmpdir(), "fake-claude-"));
  const lines = [
    {
      type: "system",
      subtype: "thinking_tokens",
      estimated_tokens: 300,
      estimated_tokens_delta: 300,
    },
    {
      type: "stream_event",
      event: {
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: "Hello " },
      },
    },
    {
      type: "stream_event",
      event: {
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: "there" },
      },
    },
    {
      type: "result",
      subtype: "success",
      is_error: false,
      result: "Hello there",
    },
  ];
  writeFileSync(
    path.join(bin, "lines.jsonl"),
    lines.map((line) => JSON.stringify(line)).join("\n") + "\n",
  );
  writeFileSync(
    path.join(bin, "claude"),
    '#!/bin/sh\ncat >/dev/null\ncat "' + path.join(bin, "lines.jsonl") + '"\n',
  );
  chmodSync(path.join(bin, "claude"), 0o755);
  const before = process.env.PATH;
  process.env.PATH = bin + path.delimiter + before;
  try {
    const seen: ModelProgress[] = [];
    const maps: LiveMap[] = [];
    const live = new LiveOutput((map) => maps.push(map), 0);
    const prompt = jsx("prompt", {
      children: [jsx("message", { role: "user", children: "hi" })],
    });
    const reply = await callClaudeCode(prompt, {}, (p) => {
      seen.push({ ...p });
      live.note("model", {
        tail: p.text,
        thinking: p.thinkingTokens,
        chars: p.chars,
      });
    });
    expect(reply.text).toBe("Hello there");
    expect(seen.at(-1)).toEqual({
      thinkingTokens: 300,
      chars: 11,
      text: "Hello there",
    });
    expect(maps.at(-1)?.model).toMatchObject({
      tail: "Hello there",
      thinking: 300,
      chars: 11,
    });
    live.note("model", null);
    expect(maps.at(-1)).toEqual({});
  } finally {
    process.env.PATH = before;
  }
});

import { attemptedCalls } from "./claude-code.ts";
test("board tools the model called directly in Claude Code become the step's calls", () => {
  const line = (content: unknown[]) =>
    JSON.stringify({ type: "assistant", message: { content } });
  const output = [
    line([{ type: "text", text: "Reading the boards." }]),
    line([{ type: "tool_use", name: "board_status", input: { project: "a" } }]),
    line([{ type: "tool_use", name: "board_status", input: { project: "a" } }]),
    line([{ type: "tool_use", name: "StructuredOutput", input: {} }]),
  ].join(String.fromCharCode(10));
  expect(attemptedCalls(output, ["board_status", "run"])).toEqual({
    calls: [{ name: "board_status", args: JSON.stringify({ project: "a" }) }],
    text: "Reading the boards.",
  });
});

import { memoryKills, memoryOut } from "./claude-code.ts";
test("Claude ended by the system for memory is told apart from a sign-in problem", async () => {
  if (process.platform === "win32") return;
  const bin = mkdtempSync(path.join(tmpdir(), "killed-claude-"));
  writeFileSync(
    path.join(bin, "claude"),
    "#!/bin/sh\ncat >/dev/null\nkill -9 $$\n",
  );
  chmodSync(path.join(bin, "claude"), 0o755);
  const before = process.env.PATH,
    count = memoryKills.count;
  process.env.PATH = bin + path.delimiter + before;
  const ask = () =>
    callClaudeCode(
      jsx("prompt", {
        children: [jsx("message", { role: "user", children: "hi" })],
      }),
      {},
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
  try {
    let kills = 0;
    memoryKills.count = () => kills++;
    const killed = await ask();
    expect(memoryOut(killed)).toBe(true);
    expect(memoryOut(Error("wrapped", { cause: killed }))).toBe(true);
    expect(String(killed)).toContain("Memory ran out");
    expect(String(killed)).not.toContain("sign-in");
    // Ended the same way while the system recorded no memory kill: the message stays as it was.
    memoryKills.count = () => 3;
    const other = await ask();
    expect(memoryOut(other)).toBe(false);
    expect(String(other)).toContain("Claude stopped before returning a reply");
  } finally {
    process.env.PATH = before;
    memoryKills.count = count;
  }
});
