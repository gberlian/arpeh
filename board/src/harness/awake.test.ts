// Owner 26 Dec: six replies were cut off within seconds of the Mac waking. Sleep is simulated here: timers and the
// ordinary clock go on, the awake clock stands still.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { runAgent } from "jsx-ai";
import { jsx } from "jsx-ai/jsx-runtime";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  acrossSleep,
  awakeTimeout,
  clock,
  LostInSleep,
  silence,
} from "./awake.ts";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";
import { callClaudeCode } from "./claude-code.ts";
import { Confined, executeTool } from "./tool-execution.ts";
import { activeDeadline, quotaRefused } from "./turn-routing.ts";

const real = { ...clock };
let lost = 0,
  extra = 0,
  closed: number | undefined;
clock.awake = () => (closed ?? performance.now()) - lost;
clock.wall = () => Date.now() + extra;
clock.tickMs = 10;
clock.settledMs = 200;
afterAll(() => {
  Object.assign(clock, real);
});
// Let the previous test's sleep pass out of sight.
beforeEach(() => Bun.sleep(300));
/** Closes the lid for 20 minutes; ms is how long the timers of this test really run meanwhile. */
async function sleepFor(ms: number) {
  const from = performance.now();
  closed = from;
  await Bun.sleep(ms);
  lost += performance.now() - from;
  extra += 20 * 60_000;
  closed = undefined;
}

test("a limit that comes due during sleep waits for the time awake that was left", async () => {
  let fired = false;
  awakeTimeout(() => {
    fired = true;
  }, 500);
  await Bun.sleep(50);
  await sleepFor(700);
  expect(fired).toBe(false);
  await Bun.sleep(60);
  expect(fired).toBe(false);
  await Bun.sleep(800);
  expect(fired).toBe(true);
});

test("the turn limit does not count sleep and still ends the turn", async () => {
  const turn = activeDeadline(250);
  await sleepFor(350);
  expect(turn.signal.aborted).toBe(false);
  await Bun.sleep(700);
  expect(turn.signal.aborted).toBe(true);
});

test("a command goes on after sleep and its result says so", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "awake-")),
    ray = path.join(root, "alpha");
  mkdirSync(ray);
  writeFileSync(path.join(ray, "README.md"), "# alpha\n");
  const run = (command: string, timeout_seconds: unknown) =>
    executeTool(new Confined(root, "alpha"), {
      id: "1",
      name: "run",
      args: { command, timeout_seconds },
    } as any);
  try {
    const answer = run("sleep 2.5; echo finished", 2);
    await Bun.sleep(50);
    await sleepFor(1700);
    const { content, isError } = await answer;
    expect(content).toMatch(/^exit 0 /);
    expect(content).toContain("finished");
    expect(content).toContain("was asleep for 20 min");
    expect(isError).toBeUndefined();
    expect((await run("sleep 5", 0.3)).content).toMatch(/^exit 124 /);
    // 26 Dec: models write the limit as text; 262 commands were refused.
    for (const seconds of ["60", " 5 ", "1.5", 60, undefined])
      expect((await run("echo hi", seconds)).content).toMatch(/^exit 0 /);
    expect((await run("echo hi", "180")).content).toContain("name the build");
    for (const seconds of [
      "",
      "abc",
      "60 s",
      "-5",
      "1e3",
      "0x10",
      "1801",
      1801,
      0,
      true,
      [60],
    ]) {
      const refused = await run("echo hi", seconds);
      expect(refused.isError).toBe(true);
      expect(refused.content).toContain("up to 1800");
      expect(refused.content).toContain("received " + JSON.stringify(seconds));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("silence counts time awake only, and a connection quiet after waking is given up", async () => {
  const watch = () => {
    const stopped: any[] = [];
    const quiet = silence(
      1000,
      (error) => {
        stopped.push(error);
        quiet.end();
      },
      () => Error("silent"),
    );
    return { stopped, quiet };
  };
  const awake = watch();
  await Bun.sleep(1500);
  expect(awake.stopped.map((e) => [e.message, e.awake])).toEqual([
    ["silent", true],
  ]);
  const answering = watch(),
    dead = watch();
  await sleepFor(1200);
  await Bun.sleep(30);
  answering.quiet.heard();
  expect(dead.stopped).toEqual([]);
  await Bun.sleep(500);
  expect(dead.stopped[0]).toBeInstanceOf(LostInSleep);
  expect(answering.stopped).toEqual([]);
  await Bun.sleep(1000);
  expect(answering.stopped.map((e) => e.message)).toEqual(["silent"]);
});

const prompt = (count = 0) =>
  jsx("message", { role: "user", children: "Save once. " + count });
const frame = (output: object[]) =>
  "data: " +
  JSON.stringify({
    type: "response.completed",
    response: { status: "completed", output },
  }) +
  "\n\n";
/** An answer that never sends anything, like a connection that died while the computer slept. */
const hanging = (signal: AbortSignal) =>
  new Response(
    new ReadableStream({
      start(c) {
        signal.addEventListener("abort", () => c.error(signal.reason));
      },
    }),
  );

test("a ChatGPT turn goes on after sleep: the lost step is asked again, finished actions are not", async () => {
  const bodies: string[] = [],
    waiting = Promise.withResolvers<void>();
  let saved = 0,
    again = 0;
  const call = createChatGPTPlanCall({
    waits: [0, 0, 0],
    credential: async () => "test-token",
    fetcher: (async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      if (bodies.length === 1)
        return new Response(
          frame([
            {
              type: "function_call",
              id: "fc-1",
              call_id: "once",
              namespace: "apetown",
              name: "save",
              arguments: "{}",
              status: "completed",
            },
          ]),
        );
      if (bodies.length === 2) {
        waiting.resolve();
        return hanging(init.signal as AbortSignal);
      }
      return new Response(
        frame([
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Saved." }],
          },
        ]),
      );
    }) as unknown as typeof fetch,
  });
  const turn = runAgent({
    history: [],
    buildPrompt: (messages) =>
      ({
        type: "fragment",
        children: [
          jsx("tool", { name: "save", description: "Save" }),
          prompt(messages.length),
        ],
      }) as any,
    callOptions: { model: "gpt-plan-test", timeoutMs: 1000 },
    nativeToolExecution: false,
    maxSteps: 4,
    call: (built, options) =>
      acrossSleep(() => call(built, options), { again: () => again++ }),
    executeTool: async () => {
      saved++;
      return { content: "saved" };
    },
  });
  await waiting.promise;
  await Bun.sleep(30);
  await sleepFor(1200);
  expect((await turn).steps.at(-1)?.response.text).toBe("Saved.");
  expect(saved).toBe(1);
  expect(again).toBe(1);
  expect(bodies).toHaveLength(3);
  expect(bodies[2]).toBe(bodies[1]!);
});

test("a model that is silent while awake, a used-up quota and a stopped turn are never asked again", async () => {
  let asked = 0;
  const call = createChatGPTPlanCall({
    credential: async () => "test-token",
    fetcher: (async (_: string, init: RequestInit) => {
      asked++;
      return hanging(init.signal as AbortSignal);
    }) as unknown as typeof fetch,
  });
  const ask = (signal?: AbortSignal) =>
    acrossSleep(
      () => call(prompt(), { model: "gpt-plan-test", timeoutMs: 200, signal }),
      { signal },
    );
  await expect(ask()).rejects.toThrow("no data");
  expect(asked).toBe(1);
  const stop = new AbortController(),
    stopped = ask(stop.signal);
  await Bun.sleep(20);
  await sleepFor(50);
  stop.abort(Error("Stopped by the owner."));
  await expect(stopped).rejects.toThrow("Stopped by the owner.");
  expect(asked).toBe(2);
  let refused = 0;
  const quota = acrossSleep(
    async () => {
      refused++;
      await sleepFor(20);
      throw Object.assign(Error("quota exceeded"), { status: 429 });
    },
    { known: quotaRefused },
  );
  await expect(quota).rejects.toThrow("quota exceeded");
  expect(refused).toBe(1);
});

test("a Claude step is asked again after sleep, and stopped when Claude is silent while awake", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "awake-claude-")),
    count = path.join(dir, "count"),
    program = path.join(dir, "claude");
  // The first and third time it is asked it says nothing.
  writeFileSync(
    program,
    `#!/bin/sh
cat >/dev/null
echo asked >>'${count}'
[ $(($(wc -l <'${count}') % 2)) -eq 1 ] && exec sleep 30
echo '{"type":"result","is_error":false,"result":"Saved."}'
`,
  );
  chmodSync(program, 0o755);
  const keep = { ...process.env };
  Object.assign(process.env, {
    APETOWN_HOME: dir,
    APETOWN_PIN_SUBSCRIPTIONS: "1",
    PATH: dir + path.delimiter + process.env.PATH,
  });
  const times = () => readFileSync(count, "utf8").trim().split("\n").length;
  const ask = (timeoutMs: number) =>
    acrossSleep(() =>
      callClaudeCode(prompt(), { model: "claude-opus-5-6", timeoutMs }),
    );
  try {
    const answer = ask(10_000);
    // A program started for the first time can take a second on a busy machine.
    while (!existsSync(count)) await Bun.sleep(20);
    await sleepFor(100);
    expect((await answer).text).toBe("Saved.");
    expect(times()).toBe(2);
    await Bun.sleep(300);
    await expect(ask(2500)).rejects.toThrow("sent nothing");
    expect(times()).toBe(3);
  } finally {
    for (const key of ["APETOWN_HOME", "APETOWN_PIN_SUBSCRIPTIONS", "PATH"])
      if (keep[key] === undefined) delete process.env[key];
      else process.env[key] = keep[key];
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
