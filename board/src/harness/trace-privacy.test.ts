import { test, expect } from "bun:test";
import { safePayload, traceText } from "./trace-privacy.ts";
import { capturePayload, type RuntimeCapture } from "./turn-trace.ts";
test("raw captures hide transport secrets, private blocks, links, nested tool credentials and historic tokens", () => {
  const input = {
    model: "gpt",
    headers: { authorization: "private-example" },
    input: [
      {
        type: "reasoning",
        encrypted_content: "private-example",
        summary: "private-example",
      },
      { type: "input_image", image_url: "private-example" },
      {
        type: "function_call",
        arguments: JSON.stringify({
          apiKey: "private-example",
          command: "inspect logs",
        }),
      },
      {
        text: "https://example.test/login/private-example Bearer private-example otp: private-example",
      },
    ],
  };
  const capture: RuntimeCapture = {};
  capturePayload(capture, "request", input);
  for (const view of [capture.request, safePayload(JSON.stringify(input))]) {
    expect(view).toContain("inspect logs");
    expect(view).not.toContain("private-example");
  }
  expect(traceText("ACCESS_TOKEN=private-example")).not.toContain(
    "private-example",
  );
  capturePayload(capture, "request", { input: "x".repeat(2100000) });
  expect(capture.request).toBeUndefined();
  expect(capture.requestOmitted).toBe(true);
});

test("a password written conversationally stays out of trace previews", () => {
  expect(traceText("try password madeup-42 then report")).toBe(
    "try password [redacted] then report",
  );
  expect(traceText("pwd && cat file; password field")).toBe(
    "pwd && cat file; password field",
  );
});
