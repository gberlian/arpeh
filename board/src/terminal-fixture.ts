/** Preloaded into a test board (BUN_OPTIONS): the ChatGPT of a reply that runs one interactive script to its end. */
const send = globalThis.fetch;
const say = (item: object) =>
  new Response(
    "data: " +
      JSON.stringify({
        type: "response.completed",
        response: { status: "completed", output: [item] },
      }) +
      String.fromCharCode(10, 10),
  );
const words = (text: string) =>
  say({
    type: "message",
    role: "assistant",
    content: [{ type: "output_text", text }],
  });
const terminal = (args: object) =>
  say({
    type: "function_call",
    id: "fc",
    call_id: crypto.randomUUID(),
    namespace: "apetown",
    name: "interactive",
    arguments: JSON.stringify({ description: "Ask for a name", ...args }),
    status: "completed",
  });
globalThis.fetch = Object.assign(
  async (input: any, init: any) => {
    const url = String(input?.url ?? input);
    if (
      !url.startsWith("https://api.openai.com/") &&
      !url.startsWith("https://chatgpt.com/")
    )
      return send(input, init);
    if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
    const body = String(init.body);
    if (body.includes("Then say goodbye")) return words("Goodbye.");
    const last = (JSON.parse(body).input as any[])
      .filter((item) => item.type === "function_call_output")
      .at(-1);
    if (!last)
      return terminal({
        action: "start",
        command: process.env.TERMINAL_SCRIPT,
      });
    return JSON.stringify(last.output).includes("Exit 0")
      ? words("The script has its answer.")
      : terminal({ action: "read", wait_ms: 20000 });
  },
  { preconnect() {} },
) as unknown as typeof fetch;
