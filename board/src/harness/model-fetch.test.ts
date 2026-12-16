import { expect, test } from "bun:test";
import { ModelCallError, guardedModelFetch, modelErrorMessage, turnErrorSummary } from "./model-fetch.ts";

const URL_ = "http://relay.test/anthropic/v1/messages";
const init = (signal?: AbortSignal): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "m", messages: [] }), signal });
const noSleep = async () => {};

test("saved Codex startup failures and network failures have distinct short summaries", () => {
  const startup = "Codex app-server exited before the turn completed (code=1, signal=null).\nError: Missing optional dependency @openai/codex-darwin-arm64\n    at findCodexExecutable (/local/codex.js:108:9)";
  expect(turnErrorSummary(startup)).toBe("Codex could not start on this turn because its platform binary was missing.");
  expect(turnErrorSummary("Codex app-server exited before the turn completed: stream disconnected")).toBe("The connection to the model dropped before this turn could finish.");
  expect(turnErrorSummary("This turn reached the workspace limit of 100 model responses.")).toBe("This turn reached the workspace limit of 100 model responses.");
});

/** A fetch that never answers until its signal aborts (a relay that holds the call). */
const hanging = (calls: string[]) => (async (_url: any, i: RequestInit) => {
  calls.push(JSON.parse(String(i.body)).stream ? "stream" : "plain");
  return new Promise<Response>((_, reject) => i.signal!.addEventListener("abort", () => reject(i.signal!.reason), { once: true }));
}) as unknown as typeof fetch;

const sse = (events: object[]) => events.map(e => `event: ${(e as any).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
const MESSAGE = [
  { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hel" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "lo" } },
  { type: "content_block_stop", index: 0 },
  { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "run", input: {} } },
  { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"cmd\":" } },
  { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "\"ls\"}" } },
  { type: "content_block_stop", index: 1 },
  { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 7 } },
  { type: "message_stop" },
];

test("a 429 asking to wait 20 minutes ends the call at once with a plain reason", async () => {
  let calls = 0;
  const base = (async () => { calls++; return new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "This request would exceed your account's rate limit." } }), { status: 429, headers: { "retry-after": "1200" } }); }) as unknown as typeof fetch;
  const t0 = Date.now();
  const error = await guardedModelFetch(base, { sleep: noSleep })(URL_, init()).catch(e => e);
  expect(error).toBeInstanceOf(ModelCallError);
  expect(error.message).toContain("rate limited");
  expect(error.message).toContain("20 min");
  expect(calls).toBe(1);
  expect(Date.now() - t0).toBeLessThan(1000);
});

test("a short retry-after is waited once, then the answer comes through", async () => {
  let calls = 0; const waits: number[] = [];
  const base = (async () => (++calls === 1 ? new Response("{}", { status: 529, headers: { "retry-after": "3" } })
    : new Response(sse(MESSAGE), { headers: { "content-type": "text/event-stream" } }))) as unknown as typeof fetch;
  const r = await guardedModelFetch(base, { sleep: async ms => { waits.push(ms); } })(URL_, init());
  expect(calls).toBe(2); expect(waits).toEqual([3000]);
  expect((await r.json()).content[0].text).toBe("Hello");
});

test("no response headers within the first-byte limit: retried once, then a clear error", async () => {
  const calls: string[] = [];
  const t0 = Date.now();
  const error = await guardedModelFetch(hanging(calls), { firstByteMs: 60, sleep: noSleep })(URL_, init()).catch(e => e);
  expect(calls).toEqual(["stream", "stream"]);
  expect(error).toBeInstanceOf(ModelCallError);
  expect(error.message).toContain("did not answer");
  expect(Date.now() - t0).toBeLessThan(2000);
});

test("headers but no first byte of the body: retried once; the second attempt's answer is assembled", async () => {
  let calls = 0;
  const base = (async (_u: any, i: RequestInit) => {
    calls++;
    if (calls === 1) return new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "text/event-stream" } });
    return new Response(sse(MESSAGE), { headers: { "content-type": "text/event-stream" } });
  }) as unknown as typeof fetch;
  const r = await guardedModelFetch(base, { firstByteMs: 60, sleep: noSleep })(URL_, init());
  const message = await r.json();
  expect(calls).toBe(2);
  expect(message.content).toEqual([{ type: "text", text: "Hello" }, { type: "tool_use", id: "t1", name: "run", input: { cmd: "ls" } }]);
  expect(message.stop_reason).toBe("tool_use");
  expect(message.usage).toEqual({ input_tokens: 10, output_tokens: 7 });
});

test("other requests pass through unchanged, and the turn's own abort is not retried", async () => {
  const seen: string[] = [];
  const base = (async (u: any) => { seen.push(String(u)); return new Response("ok"); }) as unknown as typeof fetch;
  expect(await (await guardedModelFetch(base)("http://x.test/api/state")).text()).toBe("ok");
  expect(seen).toEqual(["http://x.test/api/state"]);
  const calls: string[] = [], turn = new AbortController();
  const pending = guardedModelFetch(hanging(calls), { firstByteMs: 10_000 })(URL_, init(turn.signal)).catch(e => e);
  turn.abort(new Error("turn stopped"));
  expect((await pending).message).toBe("turn stopped");
  expect(calls.length).toBe(1);
});

test("through jsx-ai: a relay answering 429 with retry-after 1200 ends the call within seconds", async () => {
  let hits = 0;
  const server = Bun.serve({ port: 0, fetch() { hits++; return new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "This request would exceed your account's rate limit. Please try again later." } }), { status: 429, headers: { "retry-after": "1200", "content-type": "application/json" } }); } });
  const original = globalThis.fetch;
  try {
    globalThis.fetch = guardedModelFetch(original);
    process.env.JSX_AI_ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.port}`;
    const { callLLM } = await import("jsx-ai");
    const { jsx } = await import("jsx-ai/jsx-runtime") as any;
    const prompt = jsx("prompt", { children: [jsx("system", { children: "Reply OK." }), jsx("message", { role: "user", children: "hi" })] });
    const t0 = Date.now();
    const error = await (callLLM as any)(prompt, { model: "claude-sonnet-5-5", apiKey: "test", retries: 0, timeoutMs: 600_000 }).catch((e: unknown) => e);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(hits).toBe(1);
    expect(modelErrorMessage(error)).toContain("rate limited");
  } finally { globalThis.fetch = original; delete process.env.JSX_AI_ANTHROPIC_BASE_URL; server.stop(true); }
});
