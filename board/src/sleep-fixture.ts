/** Preloaded into a test board (BUN_OPTIONS): a computer that goes to sleep during a reply, and the ChatGPT it talks to.
 * As on a Mac, the ordinary clock and every timer go on during sleep while the awake clock stands still. */
import path from "node:path";
import { clock } from "./harness/awake.ts";

const now = Date.now,
  awakeNow = performance.now.bind(performance),
  later = globalThis.setTimeout,
  cancel = globalThis.clearTimeout,
  send = globalThis.fetch;
let wall = 0,
  awake = 0;
Date.now = () => now() + wall;
performance.now = () => awakeNow() + awake;
// 90 seconds on a real board.
clock.settledMs = 1000;

const timers = new Map<unknown, { due: number; fire: () => void }>();
globalThis.setTimeout = ((
  run: (...args: unknown[]) => void,
  ms = 0,
  ...args: unknown[]
) => {
  const fire = () => {
    cancel(timer);
    timers.delete(timer);
    run(...args);
  };
  const timer = later(fire, ms);
  timers.set(timer, { due: Date.now() + ms, fire });
  return timer;
}) as any;
globalThis.clearTimeout = ((timer: any) => {
  timers.delete(timer);
  cancel(timer);
}) as any;
/** Lets time go by. Every timer that came due fires, as right after a real sleep. */
function pass(minutes: number, asleep: boolean) {
  wall += minutes * 60_000;
  if (!asleep) awake += minutes * 60_000;
  for (const timer of [...timers.values()])
    if (timer.due <= Date.now()) timer.fire();
}

const answer = (item: object) =>
  new Response(
    "data: " +
      JSON.stringify({
        type: "response.completed",
        response: { status: "completed", output: [item] },
      }) +
      "\n\n",
  );
/** A connection on which nothing arrives any more. */
const silent = (signal: AbortSignal) =>
  new Response(
    new ReadableStream({
      start(c) {
        signal.addEventListener("abort", () => c.error(signal.reason));
      },
    }),
  );
let asked = 0;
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
    if (body.includes("Say nothing")) {
      // Owner 1 Jan: the backup is another GPT model, never Claude.
      if (JSON.parse(body).model === "gpt-6.3-sol")
        return answer({
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "The backup answers." }],
        });
      later(() => pass(11, false), 500);
      return silent(init.signal);
    }
    if (!body.includes("function_call_output")) {
      // Asleep for 20 minutes while a command with a limit of 10 seconds runs.
      later(() => pass(20, true), 1500);
      return answer({
        type: "function_call",
        id: "fc",
        call_id: "save",
        namespace: "apetown",
        name: "run",
        arguments: JSON.stringify({
          description: "Save the note",
          command:
            "sleep 3; echo saved >> " +
            JSON.stringify(path.join(process.env.SLEEP_DIR!, "saved")),
          timeout_seconds: "10",
        }),
        status: "completed",
      });
    }
    if (!asked++) {
      // Asleep for 20 more while the model answers: that connection is lost.
      later(() => pass(20, true), 500);
      return silent(init.signal);
    }
    return answer({
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "The note is saved." }],
    });
  },
  { preconnect() {} },
) as typeof fetch;
