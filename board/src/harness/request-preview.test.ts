import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "bun:test";
import { callLLM, type FragmentNode } from "jsx-ai";
import { Fragment } from "jsx-ai/jsx-runtime";
import { nextRequest } from "./request-preview.ts";
import { projectChatOptions, projectChatRequest, checkpointTool, boardStatusTool } from "./project-chat-prompt.ts";
import { CLAUDE_CODE_INTRO } from "jsx-ai";
import type { HarnessConfig } from "./provider.ts";

// A turn sets jsx-ai's environment for its own process; here it must not reach the tests that run after this one.
const realFetch = globalThis.fetch, realEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith("JSX_AI_")));
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of Object.keys(process.env)) if ((name.startsWith("JSX_AI_") || name === "ANTHROPIC_API_KEY") && !(name in realEnv)) delete process.env[name];
  Object.assign(process.env, realEnv);
});

const tools = () => Fragment({ children: [boardStatusTool(), checkpointTool()] }) as unknown as FragmentNode;
// The board never writes the Claude Code line: jsx-ai adds it for the Claude Code login only.
const system = "You are an independent Apetown agent.";
const cfg: HarnessConfig = { provider: "claude", auth: "oauth", model: "claude-sonnet-5-5" };

test("the Context window's instructions and tools are the ones a turn sends", async () => {
  // An API key goes straight to Anthropic; a subscription goes through Anthropic's own program (claude-program.ts).
  process.env.ANTHROPIC_API_KEY = "test";
  const cfg: HarnessConfig = { provider: "claude", auth: "apikey", model: "claude-sonnet-5-5" };
  const before = { cache: process.env.JSX_AI_PROMPT_CACHE, auth: process.env.JSX_AI_ANTHROPIC_AUTH };
  const preview = nextRequest(system, tools(), "# Context\n\nBrief.", cfg, "C:/tmp/checkout");
  // The server's own environment is left as it was.
  expect<string | undefined>(process.env.JSX_AI_PROMPT_CACHE).toBe(before.cache);
  expect<string | undefined>(process.env.JSX_AI_ANTHROPIC_AUTH).toBe(before.auth);

  let sent: any = null;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200 });
  }) as typeof fetch;
  await callLLM(projectChatRequest(system, tools(), "# Context\n\nBrief.", "hello"), { ...projectChatOptions(cfg, "C:/tmp/checkout"), retries: 0 } as any);

  expect(preview.system).toBe([sent.system].flat().map((block: any) => typeof block === "string" ? block : block.text).join("\n\n"));
  expect(preview.system).toStartWith("You are an independent Apetown agent.");
  expect(preview.system).not.toContain(CLAUDE_CODE_INTRO);
  expect(preview.added).toEqual([]);
  expect(preview.tools.map(tool => tool.name)).toEqual(["board_status", "checkpoint"]);
  expect(preview.tools.map(tool => tool.schema)).toEqual(sent.tools.map((tool: any) => tool.input_schema));
  expect(preview.tools.every(tool => tool.tokens > 0)).toBe(true);
  const { context, instructions, tools: toolTokens, total } = preview.tokens;
  expect(toolTokens).toBe(preview.tools.reduce((sum, tool) => sum + tool.tokens, 0));
  expect(total).toBe(context + instructions + toolTokens);
});

test("no Claude Code line for a subscription, an API key or Codex", () => {
  for (const other of [cfg, { ...cfg, auth: "apikey" }, { provider: "codex", auth: "oauth", model: "gpt-5.6-sol" }] as HarnessConfig[]) {
    const preview = nextRequest(system, tools(), "# Working memory", other, "C:/tmp/checkout");
    expect(preview.system).not.toContain("Claude Code");
    expect(preview.added).toEqual([]);
  }
});
