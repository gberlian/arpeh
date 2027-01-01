import { expect, test } from "bun:test";
import { runAgent } from "jsx-ai";
import { jsx } from "jsx-ai/jsx-runtime";
import { chatGPTRequest, createChatGPTPlanCall } from "./chatgpt-responses.ts";
import type { ModelProgress } from "./claude-code.ts";
import { scheduleTools } from "./project-chat-agent.tsx";
import { projectChatRequest } from "./project-chat-prompt.ts";

const tools = {
  type: "fragment" as const,
  children: [
    jsx("tool", {
      name: "run",
      description: "Read a file",
      children: jsx("param", { name: "file", type: "string", required: true }),
    }),
    jsx("tool", { name: "checkpoint", description: "Save context" }),
  ],
};
const request = (turn: Parameters<typeof projectChatRequest>[5] = []) =>
  projectChatRequest(
    "Use the workspace tools.",
    tools,
    "Context",
    "Read a and b.",
    undefined,
    turn,
  );
const credential = async () => "test-plan-token";
const frame = (event: unknown) => "data: " + JSON.stringify(event) + "\n\n";
const callItem = (name: string, file?: string) => ({
  type: "function_call",
  id: "fc-" + (file ?? name),
  call_id: "call-" + (file ?? name),
  namespace: "apetown",
  name,
  arguments: JSON.stringify(file ? { file } : {}),
  status: "completed",
});
const usage = {
  input_tokens: 30,
  output_tokens: 20,
  input_tokens_details: { cached_tokens: 24 },
  output_tokens_details: { reasoning_tokens: 8 },
};
const output = [
  {
    type: "reasoning",
    id: "rs_test",
    summary: [],
    encrypted_content: "opaque",
  },
  callItem("run", "a"),
  callItem("run", "b"),
  callItem("checkpoint"),
];
const answer = [
  {
    type: "message",
    role: "assistant",
    content: [{ type: "output_text", text: "Both files read." }],
  },
];

test("direct Responses requests preserve tool batches, replay and usage in the jsx-ai loop", async () => {
  const bodies: any[] = [];
  const events: string[] = [];
  const runBoth = Promise.withResolvers<void>();
  let running = 0;
  const executeTool = scheduleTools(async (call) => {
    events.push("start " + call.id);
    if (call.name === "run") {
      if (++running === 2) runBoth.resolve();
      await runBoth.promise;
    }
    events.push("end " + call.id);
    return { content: "result " + call.id };
  });
  const call = createChatGPTPlanCall({
    credential,
    fetcher: (async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.openai.com/v1/responses");
      expect(new Headers(init.headers).get("authorization")).toBe(
        "Bearer test-plan-token",
      );
      bodies.push(JSON.parse(String(init.body)));
      const first = bodies.length === 1;
      const completed = frame({
        type: "response.completed",
        response: {
          id: "resp-" + bodies.length,
          status: "completed",
          output: first ? output : answer,
          usage,
        },
      });
      const ready = frame({
        type: "response.output_item.done",
        item: output[1],
      });
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(ready + completed.slice(0, 21)),
            );
          },
          pull(controller) {
            expect(events.filter((e) => e.startsWith("start")).length).toBe(
              first ? 0 : 3,
            );
            controller.enqueue(new TextEncoder().encode(completed.slice(21)));
            controller.close();
          },
        }),
      );
    }) as unknown as typeof fetch,
  });
  const result = await runAgent({
    call,
    history: [],
    buildPrompt: (history) => request([...history]),
    executeTool: (tool, ctx) => executeTool(tool, ctx.step),
    onEvent: (event) => {
      if (event.type === "model_end")
        events.push("model " + event.context.step);
    },
    callOptions: {
      model: "gpt-6.2-sol",
      codex: { modelReasoningEffort: "high" },
    },
    parallelToolCalls: true,
    nativeToolExecution: false,
  });
  expect(result.steps).toHaveLength(2);
  expect(result.steps[1]?.response.text).toBe("Both files read.");
  expect(result.steps[0]?.response.usage?.cacheReadTokens).toBe(24);
  expect(events).toEqual([
    "model 0",
    "start call-a",
    "start call-b",
    "end call-a",
    "end call-b",
    "start call-checkpoint",
    "end call-checkpoint",
    "model 1",
  ]);
  expect(bodies[0]).toMatchObject({
    model: "gpt-6.2-sol",
    reasoning: { effort: "high" },
    store: false,
    stream: true,
    instructions: "Use the workspace tools.",
    parallel_tool_calls: true,
    tools: [
      {
        type: "namespace",
        name: "apetown",
        tools: [{ name: "run" }, { name: "checkpoint" }],
      },
    ],
  });
  expect(bodies[1].input.slice(1)).toEqual([
    ...output,
    {
      type: "function_call_output",
      call_id: "call-a",
      output: "result call-a",
    },
    {
      type: "function_call_output",
      call_id: "call-b",
      output: "result call-b",
    },
    {
      type: "function_call_output",
      call_id: "call-checkpoint",
      output: "result call-checkpoint",
    },
  ]);
  expect(JSON.stringify(result.steps[0]?.response.request)).not.toContain(
    "test-plan-token",
  );
});

test("a partial Responses stream cannot execute a tool", async () => {
  const call = createChatGPTPlanCall({
    waits: [0, 0, 0],
    credential,
    fetcher: (async () =>
      new Response(
        frame({ type: "response.output_item.done", item: output[1] }),
      )) as unknown as typeof fetch,
  });
  let ran = false;
  await expect(
    runAgent({
      call,
      buildPrompt: () => request(),
      callOptions: { model: "gpt-plan-test" },
      executeTool: async () => {
        ran = true;
        return { content: "" };
      },
    }),
  ).rejects.toThrow("ended before completion");
  expect(ran).toBe(false);
});

test("independent inactivity windows keep active responses alive across steps, not past the turn deadline", async () => {
  const signals: AbortSignal[] = [];
  const call = createChatGPTPlanCall({
    credential,
    fetcher: (async (_url: any, init: any) => {
      const signal = init.signal as AbortSignal;
      signals.push(signal);
      const index = signals.length;
      return new Response(
        new ReadableStream({
          async start(c) {
            signal.addEventListener("abort", () => c.error(signal.reason));
            if (index >= 3) return;
            for (let i = 0; i < 5 && !signal.aborted; i++) {
              await Bun.sleep(25);
              if (!signal.aborted)
                c.enqueue(
                  new TextEncoder().encode(
                    i === 4
                      ? frame({
                          type: "response.completed",
                          response: { status: "completed", output: answer },
                        })
                      : ": streaming\n\n",
                  ),
                );
            }
          },
        }),
      );
    }) as unknown as typeof fetch,
  });
  const run = (signal?: AbortSignal) =>
    call(request(), { model: "gpt-6.2-sol", timeoutMs: 90, signal });
  const turn = AbortSignal.timeout(2000);
  for (let i = 0; i < 2; i++)
    expect((await run(turn)).text).toBe("Both files read.");
  await expect(run(turn)).rejects.toThrow("no data");
  expect(signals.map((s) => s.aborted)).toEqual([false, false, true]);
  const deadline = AbortSignal.timeout(25);
  await expect(run(deadline)).rejects.toThrow();
  expect(signals[3]?.reason).toBe(deadline.reason);
  expect(turn.aborted).toBe(false);
});

test("truncated stream retries only the unfinished step with completed tool results intact", async () => {
  const bodies: string[] = [],
    ran: string[] = [];
  const call = createChatGPTPlanCall({
    waits: [0, 0, 0],
    credential,
    fetcher: (async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      if (bodies.length === 2)
        return new Response(
          frame({ type: "response.output_item.done", item: output[2] }) +
            'data: {"type":"res',
        );
      return new Response(
        frame({
          type: "response.completed",
          response: {
            status: "completed",
            output: bodies.length === 1 ? [output[1]] : answer,
          },
        }),
      );
    }) as unknown as typeof fetch,
  });
  const result = await runAgent({
    call,
    history: [],
    buildPrompt: (h) => request([...h]),
    callOptions: { model: "gpt-plan-test" },
    nativeToolExecution: false,
    executeTool: async (tool) => {
      ran.push(tool.id);
      return { content: "saved once" };
    },
  });
  expect(bodies).toHaveLength(3);
  expect(bodies[2]).toBe(bodies[1]);
  expect(JSON.parse(bodies[2]!).input.at(-1)).toEqual({
    type: "function_call_output",
    call_id: "call-a",
    output: "saved once",
  });
  expect(ran).toEqual(["call-a"]);
  expect(result.steps.at(-1)?.response.text).toBe("Both files read.");
});

test("truncated stream recovery stops after three retries and skips cancellation, refusals and quota", async () => {
  for (const kind of [
    "eof",
    "reset",
    "stop",
    "cancelled",
    "failed",
    "incomplete",
    "filtered",
    "503",
    "quota",
    "429",
  ]) {
    const controller = new AbortController();
    let count = 0;
    const call = createChatGPTPlanCall({
      waits: [0, 0, 0],
      credential,
      fetcher: (async () => {
        count++;
        if (kind === "stop") controller.abort(Error("explicit stop"));
        if (kind === "503") return new Response(null, { status: 503 });
        if (kind === "filtered")
          return new Response(
            frame({
              type: "response.incomplete",
              response: {
                status: "incomplete",
                incomplete_details: { reason: "content_filter" },
              },
            }),
          );
        if (kind === "429") return new Response(null, { status: 429 });
        if (kind === "quota")
          return new Response(
            frame({ type: "error", code: "rate_limit_exceeded" }),
          );
        if (kind === "reset")
          return new Response(
            new ReadableStream({
              start(c) {
                c.error(new TypeError("socket closed"));
              },
            }),
          );
        return new Response(
          kind === "failed" || kind === "incomplete" || kind === "cancelled"
            ? frame({ type: "response." + kind })
            : "",
        );
      }) as unknown as typeof fetch,
    });
    await expect(
      call(request(), { model: "gpt-plan-test", signal: controller.signal }),
    ).rejects.toThrow(
      kind === "stop"
        ? "explicit stop"
        : kind === "cancelled"
          ? "cancelled"
          : kind === "quota" || kind === "429"
            ? "rate limited"
            : kind === "503"
              ? "HTTP 503"
              : kind === "filtered"
                ? "because of its content"
                : "before",
    );
    expect(count).toBe(
      ["eof", "reset", "failed", "incomplete", "503"].includes(kind) ? 4 : 1,
    );
  }
});

test("truncated stream cannot replay an already completed call ID", async () => {
  let requests = 0,
    writes = 0;
  const call = createChatGPTPlanCall({
    waits: [0, 0, 0],
    credential,
    fetcher: (async () =>
      new Response(
        ++requests === 2
          ? ""
          : frame({
              type: "response.completed",
              response: { status: "completed", output: [output[1]] },
            }),
      )) as unknown as typeof fetch,
  });
  await expect(
    runAgent({
      call,
      history: [],
      buildPrompt: (h) => request([...h]),
      callOptions: { model: "gpt-plan-test" },
      nativeToolExecution: false,
      executeTool: async () => {
        writes++;
        return { content: "saved once" };
      },
    }),
  ).rejects.toThrow("action was not repeated");
  expect(requests).toBe(3);
  expect(writes).toBe(1);
});

// Owner 23 Dec: turns 5023c7d1 and 81e406f0 stopped because ChatGPT itself reported a failure, which was never asked again.
test("truncated stream recovery also goes on when ChatGPT itself breaks the answer off", async () => {
  const bodies: string[] = [],
    ran: string[] = [];
  const call = createChatGPTPlanCall({
    waits: [0, 0, 0],
    credential,
    fetcher: (async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      if (bodies.length === 2 || bodies.length === 3)
        return new Response(
          frame({
            type: "response.failed",
            response: { status: "failed", error: { code: "server_error" } },
          }),
        );
      return new Response(
        frame({
          type: "response.completed",
          response: {
            status: "completed",
            output: bodies.length === 1 ? [output[1]] : answer,
          },
        }),
      );
    }) as unknown as typeof fetch,
  });
  const result = await runAgent({
    call,
    history: [],
    buildPrompt: (h) => request([...h]),
    callOptions: { model: "gpt-plan-test" },
    nativeToolExecution: false,
    executeTool: async (tool) => {
      ran.push(tool.id);
      return { content: "saved once" };
    },
  });
  expect(bodies).toHaveLength(4);
  expect(new Set(bodies.slice(1)).size).toBe(1);
  expect(ran).toEqual(["call-a"]);
  expect(result.steps.at(-1)?.response.text).toBe("Both files read.");
});

test("while ChatGPT answers, the text and tool requests it streams raise the count in the chat", async () => {
  const seen: ModelProgress[] = [];
  const call = createChatGPTPlanCall(
    {
      credential,
      fetcher: (async () =>
        new Response(
          [
            { type: "response.created" },
            {
              type: "response.reasoning_summary_text.delta",
              delta: "12345678",
            },
            { type: "response.output_text.delta", delta: "Both files " },
            { type: "response.output_text.delta", delta: "read." },
            { type: "response.function_call_arguments.delta", delta: "{}" },
            {
              type: "response.completed",
              response: { status: "completed", output: answer },
            },
          ]
            .map(frame)
            .join(""),
        )) as unknown as typeof fetch,
    },
    undefined,
    (p) => seen.push(p),
  );
  expect((await call(request(), { model: "gpt-plan-test" })).text).toBe(
    "Both files read.",
  );
  expect(seen).toEqual([
    { thinkingTokens: 2, chars: 0, text: "" },
    { thinkingTokens: 2, chars: 11, text: "Both files " },
    { thinkingTokens: 2, chars: 16, text: "Both files read." },
    { thinkingTokens: 2, chars: 18, text: "Both files read." },
  ]);
});

test("a picture deleted after it was viewed is named as deleted, and the turn goes on", () => {
  const name = "deleted-" + crypto.randomUUID() + ".png";
  const { body } = chatGPTRequest(
    request([
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: "call-a", name: "run", args: { file: "a" } }],
      },
      {
        role: "tool",
        toolCallId: "call-a",
        toolName: "run",
        content: "image attached",
        attachments: [
          { type: "image", path: "/tmp/" + name, mimeType: "image/png" },
        ],
      },
    ]),
    "gpt-plan-test",
  );
  expect((body.input as any[]).at(-1)).toEqual({
    type: "function_call_output",
    call_id: "call-a",
    output: [
      { type: "input_text", text: "image attached" },
      {
        type: "input_text",
        text:
          "(The image " +
          name +
          " was shown earlier and has since been deleted.)",
      },
    ],
  });
});
