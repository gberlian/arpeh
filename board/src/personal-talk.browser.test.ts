// One press starts a spoken conversation with the personal agent. The models, the speech service and the microphone are stand-ins.
import { agentFrame, personalAgent } from "./personal-agent-fixture.ts";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sentences } from "./harness/personal-talk.ts";
import { withTeam } from "./shared-chat-fixture.ts";
import { KEY, speechService } from "./speech-service-fixture.ts";

const FAKE_GPT = `const real = globalThis.fetch, end = String.fromCharCode(10);
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const body = JSON.parse(init.body), said = JSON.stringify(body.input.at(-1));
  const text = !JSON.stringify(body).includes("live spoken conversation") ? "The build has been started."
    : said.includes("w7") ? "PASS. I am on it right now."
    : said.includes("w10") ? "You spoke over me."
    : said.includes("что нового") ? "Работают два агента. OK."
    : "Two agents are working. The first one tests the build. The second one writes a document.";
  // Slow enough to go on speaking before the answer.
  if (said.includes("slow") || (said.includes("w5") && !said.includes("w6"))) await new Promise((r) => setTimeout(r, 4000));
  const events = text.split(/(?<= )/).map((delta) => ({ type: "response.output_text.delta", delta }));
  events.push({ type: "response.completed", response: { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 5 } } });
  return new Response(events.map((e) => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;

test("an answer is cut into sentences as it is written", () => {
  expect(sentences("Two agents are working. The fir", false)).toEqual({
    done: ["Two agents are working."],
    rest: "The fir",
  });
  expect(sentences("The first.", true)).toEqual({
    done: ["The first."],
    rest: "",
  });
});

test("a spoken conversation answers aloud, can be interrupted without losing a word, passes work on and is kept as text", async () => {
  const fish = speechService();
  try {
    await withTeam(
      async ({ owner, origin, project, browser, ann, bob, loginAs }) => {
        const shots = path.resolve(
          import.meta.dir,
          "../../.board/scratch/shots/talk",
        );
        mkdirSync(shots, { recursive: true });
        let page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(15_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 1280, height: 800 });
        await page.evaluateOnNewDocument(() => {
          const w = window as any;
          w.tracks = [];
          navigator.mediaDevices.getUserMedia = async () => {
            const c = new AudioContext(),
              s = c.createConstantSource(),
              d = c.createMediaStreamDestination();
            await c.resume();
            s.offset.value = 0;
            s.connect(d);
            s.start();
            w.tracks.push(...d.stream.getTracks());
            w.speak = async (words: number[]) => {
              let t = c.currentTime + 0.05;
              for (const n of words) {
                s.offset.setValueAtTime(n / 40, t);
                s.offset.setValueAtTime(0, (t += 0.35));
                t += 0.12;
              }
              await new Promise((r) =>
                setTimeout(r, (t - c.currentTime) * 1000),
              );
            };
            return d.stream;
          };
        });
        const known = page.waitForResponse((r) =>
          r.url().endsWith("/api/board/dictation"),
        );
        await page.goto(owner + "/board/p/team?project=" + project);
        await known;
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        expect(
          await page.$eval("#chat-talk", (e) => (e as HTMLElement).hidden),
        ).toBe(true);
        page = await personalAgent(page, "text");
        await page.locator("[data-personal-view=text]").click();
        await page.waitForSelector("#chat-talk", { visible: true });
        await page.waitForSelector("#parallel-model:not(:disabled)");
        const status = () =>
          page.$eval("#chat-dictation-status", (e) => e.textContent);
        const wait = async (what: string, check: () => Promise<boolean>) => {
          for (let i = 0; i < 200; i++) {
            if (await check()) return;
            await Bun.sleep(100);
          }
          await page.screenshot({ path: path.join(shots, "stuck.png") });
          throw Error(
            "Never happened: " +
              what +
              ". Status: " +
              (await status()) +
              ". Spoken: " +
              JSON.stringify(fish.control.spoken),
          );
        };
        const shows = (text: string) =>
          wait(text, async () => !!(await status())?.includes(text));
        const chat = (text: string) =>
          wait("chat has " + text, () =>
            page.$eval(
              "#parallel-log",
              (e, t) => e.textContent!.includes(t),
              text,
            ),
          );
        const speak = (words: number[]) =>
          page.evaluate((n) => (window as any).speak(n), words);
        const microphones = () =>
          page.evaluate(() => (window as any).tracks.length as number);

        await page.locator("#chat-talk").click();
        await shows("Listening");
        await speak([1, 2]);
        await shows("Speaking");
        await page.screenshot({ path: path.join(shots, "speaking.png") });
        expect(fish.control.spoken[0]).toBe("Two agents are working.");
        console.log("answers aloud: ok");

        await wait(
          "the microphone listens while the agent talks",
          async () => (await microphones()) === 2,
        );
        await Bun.sleep(400);
        await speak([10, 11, 12]);
        await chat("w10 w11 w12");
        await chat("You spoke over me.");
        await chat("The second one writes a document.");
        console.log("interruption keeps every word: ok");

        await shows("Listening");
        await Bun.sleep(300);
        await speak([7]);
        await chat("The build has been started.");
        await wait("the result is spoken", async () =>
          fish.control.spoken.includes("The build has been started."),
        );
        console.log("work passed on and its result spoken: ok");

        // Going on while the agent still thinks: one message with the whole thought.
        await shows("Listening");
        await Bun.sleep(300);
        const opened = await microphones();
        await speak([5]);
        await shows("Thinking");
        await wait(
          "the microphone listens while the agent thinks",
          async () => (await microphones()) > opened,
        );
        await Bun.sleep(300);
        await speak([6]);
        await chat("w5 w6");
        await Bun.sleep(4500);
        expect(
          await page.$eval(
            "#parallel-log",
            (e) => e.textContent!.split("w5").length - 1,
          ),
        ).toBe(1);
        console.log("going on while it thinks: ok");
        await shows("Listening");

        await page.locator("#chat-talk").click();
        await wait("every microphone is closed", () =>
          page.evaluate(() =>
            (window as any).tracks.every((t: any) => t.readyState === "ended"),
          ),
        );
        expect(await page.$eval("#chat-talk", (e) => e.textContent)).toBe(
          "Talk",
        );
        expect(
          await page.$eval(
            "#chat-text",
            (e) => (e as HTMLTextAreaElement).value,
          ),
        ).toBe("");
        await page.setViewport({ width: 390, height: 844 });
        await Bun.sleep(400);
        await page.screenshot({ path: path.join(shots, "phone.png") });
        expect(await page.content()).not.toContain(KEY);
        expect(errors).toEqual([]);

        // A teammate talks with their own agent; nobody else hears that answer.
        loginAs(ann);
        const hers = await browser.newPage();
        await hers.goto(origin + "/board/p/team");
        await hers.waitForSelector('a[data-tree="team"]');
        const talk = (body: object): Promise<any> =>
          hers.evaluate(async (said) => {
            const { token } = await (
              await fetch("/api/board/page-token", { method: "POST" })
            ).json();
            const r = await fetch("/api/personal/talk", {
              method: "POST",
              headers: {
                "x-decision-token": token,
                "content-type": "application/json",
              },
              body: JSON.stringify(said),
            });
            return { ...(await r.json()), status: r.status };
          }, body);
        const begun = await talk({ text: "hello" });
        expect(begun.status).toBe(200);
        let line = await talk({ id: begun.id, n: 0 });
        while (line.wait) line = await talk({ id: begun.id, n: 0 });
        expect(line.error).toBeUndefined();
        expect(line.text).toBeTruthy();
        loginAs(bob);
        expect((await talk({ id: begun.id, n: 0 })).status).toBe(404);
        console.log("a teammate has their own conversation: ok");
      },
      {
        prepare: (dir) => {
          const file = path.join(dir, "fake-gpt.ts");
          writeFileSync(file, FAKE_GPT);
          writeFileSync(
            path.join(dir, "data", "speech.json"),
            JSON.stringify({ key: KEY, url: fish.url }),
            { mode: 0o600 },
          );
          return {
            BUN_OPTIONS: "--preload=" + file,
            APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
          };
        },
      },
    );
  } finally {
    fish.stop();
  }
}, 150_000);

test("with the speech account low on credit the conversation goes on with the browser's recognition", async () => {
  const fish = speechService();
  fish.control.credit = "0.04";
  fish.control.speaks = 402;
  let saved = "";
  try {
    await withTeam(
      async ({ owner, project, browser }) => {
        let page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(15_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 1280, height: 800 });
        await page.evaluateOnNewDocument(() => {
          const w = window as any;
          w.heard = [];
          w.tracks = [];
          w.finished = 0;
          let current: any;
          Object.defineProperty(window, "speechSynthesis", {
            value: {
              getVoices: () => [],
              cancel() {
                current = undefined;
              },
              speak(u: any) {
                if (!u.text.trim()) return;
                current = u;
                u.onstart?.({});
                setTimeout(() => {
                  if (u === current) {
                    w.finished++;
                    u.onend?.({});
                  }
                }, 650);
              },
            },
          });
          w.SpeechRecognition = w.webkitSpeechRecognition = class {
            constructor() {
              w.heard.push(this);
            }
            start() {
              setTimeout(() => (this as any).onaudiostart?.());
            }
            stop() {
              setTimeout(() => (this as any).onend?.());
            }
            abort() {
              setTimeout(() => (this as any).onend?.());
            }
          };
          navigator.mediaDevices.getUserMedia = async () => {
            const c = new AudioContext(),
              s = c.createConstantSource(),
              d = c.createMediaStreamDestination();
            await c.resume();
            s.offset.value = 0;
            s.connect(d);
            s.start();
            w.tracks.push(...d.stream.getTracks());
            w.loud = () => {
              s.offset.value = 0.25;
            };
            return d.stream;
          };
        });
        const known = page.waitForResponse((r) =>
          r.url().endsWith("/api/board/dictation"),
        );
        await page.goto(owner + "/board/p/team?project=" + project);
        await known;
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        page = await personalAgent(page, "text");
        await page.locator("[data-personal-view=text]").click();
        await page.waitForSelector("#chat-talk", { visible: true });
        await page.waitForSelector("#parallel-model:not(:disabled)");
        const shows = (text: string) =>
          page.waitForFunction(
            (t) =>
              document
                .querySelector("#chat-dictation-status")!
                .textContent!.includes(t),
            {},
            text,
          );
        const chat = (text: string) =>
          page.waitForFunction(
            (t) =>
              document.querySelector("#parallel-log")!.textContent!.includes(t),
            {},
            text,
          );
        const says = (text: string) =>
          page.evaluate(
            (t) =>
              (window as any).heard
                .at(-1)
                .onresult({ results: [[{ transcript: t }]] }),
            text,
          );
        await page.locator("#chat-talk").click();
        await shows("browser recognition");
        await says("what is going on");
        await shows("Speaking");
        await shows("browser voice · press to interrupt");
        await page.waitForFunction(() =>
          (window as any).tracks.every((t: any) => t.readyState === "ended"),
        );
        await Bun.sleep(400);
        const before = await page.evaluate(() => (window as any).heard.length);
        await page.evaluate(() => (window as any).loud());
        await page.waitForFunction(
          (n) => (window as any).heard.length > n,
          {},
          before,
        );
        await shows("Listening");
        expect(await page.evaluate(() => (window as any).finished)).toBe(3);
        expect(fish.control.spoken).toEqual([]);
        // The browser opens the microphone itself, with one gauge beside it.
        const measuring = () =>
          page.waitForFunction(() => {
            const states = (window as any).tracks.map((t: any) => t.readyState);
            return (
              states.at(-1) === "live" &&
              states.filter((s: string) => s === "live").length === 1
            );
          });
        await measuring();
        await says("w10");
        await chat("what is going on");
        await chat("You spoke over me.");
        // A noise while it thinks holds the question back for a moment and never loses it.
        await shows("Listening");
        await measuring();
        const count = await page.evaluate(() => (window as any).tracks.length);
        await says("a slow question");
        await shows("Thinking");
        await page.waitForFunction(
          (n) => (window as any).tracks.length > n,
          {},
          count,
        );
        await Bun.sleep(300);
        await page.evaluate(() => (window as any).loud());
        await shows("Listening");
        await shows("Speaking");
        await page.locator("#chat-talk").click();
        await chat("a slow question");
        expect(
          await page.$eval(
            "#parallel-log",
            (e) => e.textContent!.split("a slow question").length - 1,
          ),
        ).toBe(1);
        // Up to 900 px the agent has no window of its own, so another chat takes its place.
        await page.setViewport({ width: 900, height: 900 });
        while (agentFrame(page)) await Bun.sleep(50);
        await page.waitForSelector(".personal-view");
        await page.waitForSelector("#chat-talk", { visible: true });
        // Leaving the chat in the middle: what was typed before stays in this chat's box.
        await page.type("#chat-text", "typed before");
        await page.locator("#chat-talk").click();
        await shows("Listening");
        await page.click("#pick-btn");
        await page.locator("[data-tree-personal]").click();
        await page.waitForFunction(
          () => (document.querySelector("#chat-talk") as HTMLElement).hidden,
        );
        expect(
          await page.$eval(
            "#chat-text",
            (e) => (e as HTMLTextAreaElement).value,
          ),
        ).toBe("");
        await page.click("#pick-btn");
        await page.locator("[data-tree-personal]").click();
        await page.waitForFunction(
          () =>
            (document.querySelector("#chat-text") as HTMLTextAreaElement)
              .value === "typed before",
        );
        await page.waitForSelector("#chat-talk", { visible: true });
        await page.locator("#chat-talk").click();
        await shows("Listening");
        await page.locator("#chat-talk").click();
        await page.waitForFunction(
          () => document.querySelector("#chat-talk")!.textContent === "Talk",
        );
        await page.waitForFunction(() =>
          (window as any).tracks.every((t: any) => t.readyState === "ended"),
        );
        expect(fish.control.sockets.size).toBe(0);
        expect(fish.control.spoken).toEqual([]);
        // The owner can see why Fish Audio did not speak.
        const answers = await page.evaluate(async () =>
          (await fetch("/api/board/voice-answers")).json(),
        );
        expect(
          answers.answers.some(
            (row: any) => row.voice === "browser" && row.service === "HTTP 402",
          ),
        ).toBe(true);
        // The free voice speaks at the same low balance, with the voice saved on this board.
        fish.control.speaks = 200;
        await page.locator("#chat-talk").click();
        await shows("Listening");
        await says("what is going on");
        for (let i = 0; i < 150 && !fish.control.asked.length; i++)
          await Bun.sleep(100);
        expect(fish.control.asked[0]).toEqual({
          voice: "a".repeat(32),
          model: "s3-pro-free",
        });
        expect(fish.control.sockets.size).toBe(0);
        // A voice kept to Russian leaves English to the browser, and the screen and the record say so.
        for (let i = 0; i < 100 && fish.control.asked.length < 3; i++)
          await Bun.sleep(100);
        await page.locator("#chat-talk").click();
        await page.waitForFunction(
          () => document.querySelector("#chat-talk")!.textContent === "Talk",
        );
        writeFileSync(
          saved,
          JSON.stringify({
            key: KEY,
            url: fish.url,
            voice: "a".repeat(32),
            russianOnly: true,
          }),
        );
        fish.control.asked.length = 0;
        await page.locator("#chat-talk").click();
        await shows("Listening");
        await says("what is going on");
        await shows("Fish Audio speaks only Russian here");
        await shows("Listening");
        await measuring();
        expect(fish.control.asked).toEqual([]);
        // OK is too short to tell its language and keeps the voice of the sentence before it.
        await says("что нового");
        for (let i = 0; i < 150 && fish.control.asked.length < 2; i++)
          await Bun.sleep(100);
        expect(fish.control.asked).toEqual(
          Array(2).fill({ voice: "a".repeat(32), model: "s3-pro-free" }),
        );
        const later = await page.evaluate(async () =>
          (await fetch("/api/board/voice-answers")).json(),
        );
        expect(
          later.answers.some(
            (row: any) =>
              row.voice === "browser" && row.service === "not Russian",
          ),
        ).toBe(true);
        expect(
          later.answers.some((row: any) => row.model === "s3-pro-free"),
        ).toBe(true);
        expect(errors).toEqual([]);
      },
      {
        prepare: (dir) => {
          const file = path.join(dir, "fake-gpt.ts");
          writeFileSync(file, FAKE_GPT);
          saved = path.join(dir, "data", "speech.json");
          writeFileSync(
            saved,
            JSON.stringify({ key: KEY, url: fish.url, voice: "a".repeat(32) }),
            { mode: 0o600 },
          );
          return {
            BUN_OPTIONS: "--preload=" + file,
            APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
          };
        },
      },
    );
  } finally {
    fish.stop();
  }
}, 120_000);
