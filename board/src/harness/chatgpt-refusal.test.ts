// Owner 27 Dec: requests on the Ultra level were refused before their first step and nobody was told why. ChatGPT is simulated here.
import { expect, test } from "bun:test";
import { jsx } from "jsx-ai/jsx-runtime";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";

const prompt = () =>
  jsx("prompt", {
    children: [jsx("message", { role: "user", children: "Say ok" })],
  }) as any;
const stream = (event: object) =>
  new Response("data: " + JSON.stringify(event) + "\n\n");
function ask(answer: () => Response, effort = "high") {
  const sent: any[] = [];
  const call = createChatGPTPlanCall({
    credential: async () => "token",
    waits: [1, 1, 1],
    fetcher: (async (_url: unknown, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return answer();
    }) as any,
  });
  const reply = call(prompt(), {
    model: "gpt-6.3-astra",
    codex: { modelReasoningEffort: effort },
  } as any);
  return { sent, reply };
}

test("the Ultra level is sent as max, the highest one ChatGPT accepts", async () => {
  const { sent, reply } = ask(
    () =>
      stream({
        type: "response.completed",
        response: {
          status: "completed",
          output: [
            { type: "message", content: [{ type: "output_text", text: "ok" }] },
          ],
        },
      }),
    "ultra",
  );
  expect((await reply).text).toBe("ok");
  expect(sent.map((body) => body.reasoning)).toEqual([{ effort: "max" }]);
});

test("a refused request says why, hides keys and is asked once", async () => {
  const { sent, reply } = ask(() =>
    Response.json(
      {
        error: {
          code: "invalid_value",
          message: "Invalid value for sk-abc123.\nUse another.",
        },
      },
      { status: 400 },
    ),
  );
  const error = await reply.then(
    () => "",
    (e) => String(e.message),
  );
  expect(error).toBe(
    "ChatGPT refused this request (HTTP 400, invalid_value): Invalid value for [hidden] Use another.",
  );
  expect(sent).toHaveLength(1);
});

test("content refused after work was done is named and never asked again", async () => {
  const { sent, reply } = ask(() =>
    stream({
      type: "response.failed",
      response: { status: "failed", error: { code: "invalid_prompt" } },
    }),
  );
  const error = await reply.then(
    () => "",
    (e) => String(e.message),
  );
  expect(error).toContain("because of its content (invalid_prompt)");
  expect(sent).toHaveLength(1);
});

test("a refusal that arrives inside the answer keeps its code and reason and is asked once", async () => {
  const { sent, reply } = ask(() =>
    stream({
      type: "response.failed",
      response: {
        status: "failed",
        error: { code: "context_length_exceeded", message: "Too long." },
      },
    }),
  );
  const error = await reply.then(
    () => "",
    (e) => String(e.message),
  );
  expect(error).toBe(
    "ChatGPT refused this request (context_length_exceeded): Too long.",
  );
  expect(sent).toHaveLength(1);
});
