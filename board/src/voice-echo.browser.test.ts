// The agent's own voice comes back into the test microphone, as from a loudspeaker. Every answer must be heard to its end.
import { personalAgent } from "./personal-agent-fixture.ts";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";
import { KEY, speechService } from "./speech-service-fixture.ts";

const FAKE_GPT = `const real = globalThis.fetch, end = String.fromCharCode(10);
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const said = JSON.stringify(JSON.parse(init.body).input.at(-1));
  const text = said.includes("w10") ? "You spoke over me." : "Two agents are working. The first one tests the build. The second one writes a document.";
  const events = [{ type: "response.output_text.delta", delta: text }, { type: "response.completed", response: { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }], usage: { input_tokens: 1, output_tokens: 1 } } }];
  return new Response(events.map((e) => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;

/** A room: what the page plays, and a person, both reach the microphone. */
function room(browserVoice: boolean) {
  const w = window as any,
    Real = window.Audio,
    players: HTMLAudioElement[] = [];
  w.said = [];
  w.Audio = function () {
    const a = new Real();
    players.push(a);
    return a;
  };
  let c: AudioContext, air: GainNode, person: ConstantSourceNode;
  const open = async () => {
    if (!c) {
      c = new AudioContext();
      air = c.createGain();
      for (const a of players) c.createMediaElementSource(a).connect(air);
      person = c.createConstantSource();
      person.offset.value = 0;
      person.start();
    }
    await c.resume();
  };
  navigator.mediaDevices.getUserMedia = async () => {
    await open();
    const d = c.createMediaStreamDestination();
    air.connect(d);
    person.connect(d);
    return d.stream;
  };
  w.speak = async (words: number[]) => {
    let t = c.currentTime + 0.05;
    for (const n of words) {
      person.offset.setValueAtTime(n / 40, t);
      person.offset.setValueAtTime(0, (t += 0.35));
      t += 0.12;
    }
    await new Promise((r) => setTimeout(r, (t - c.currentTime) * 1000));
  };
  if (!browserVoice) return;
  w.heard = [];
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
  let now: any;
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      getVoices: () => [],
      cancel() {
        const mine = now;
        now = undefined;
        if (!mine) return;
        mine.row.cut = true;
        mine.tone.stop();
        mine.u.onerror?.({ error: "interrupted" });
      },
      async speak(u: any) {
        if (!u.text.trim()) return void setTimeout(() => u.onend?.({}));
        const row = { text: u.text, whole: false, cut: false };
        w.said.push(row);
        await open();
        const tone = c.createOscillator(),
          mine = { u, row, tone };
        now = mine;
        tone.connect(air);
        tone.onended = () => {
          if (now !== mine) return;
          now = undefined;
          row.whole = true;
          u.onend?.({});
        };
        u.onstart?.({});
        tone.start();
        tone.stop(c.currentTime + 1.5);
      },
    },
  });
}

for (const browserVoice of [true, false])
  test(
    (browserVoice ? "the browser's voice" : "the speech service's voice") +
      " is heard to the end when the microphone hears it too, and the owner sees why each answer ended",
    async () => {
      const fish = speechService();
      try {
        await withTeam(
          async ({ owner, origin, project, browser, ann, loginAs }) => {
            let page = await browser.newPage(),
              errors: string[] = [];
            page.setDefaultTimeout(20_000);
            page.on("pageerror", (e) => errors.push(String(e)));
            await page.setViewport({ width: 1280, height: 800 });
            await page.evaluateOnNewDocument(room, browserVoice);
            const known = page.waitForResponse((r) =>
              r.url().endsWith("/api/board/dictation"),
            );
            await page.goto(owner + "/board/p/team?project=" + project);
            await known;
            await page.waitForSelector(
              "#parallel-model[data-chat]:not(:disabled)",
            );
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
            const records = async (): Promise<any[]> =>
              (await (await fetch(owner + "/api/board/voice-answers")).json())
                .answers;
            const until = async (count: number) => {
              for (let i = 0; i < 300; i++) {
                const all = await records();
                if (all.length >= count) return all;
                await Bun.sleep(100);
              }
              throw Error("No record of the answer");
            };
            const ask = () =>
              browserVoice
                ? page.evaluate(() =>
                    (window as any).heard
                      .at(-1)
                      .onresult({ results: [[{ transcript: "what now" }]] }),
                  )
                : page.evaluate(() => (window as any).speak([1, 2]));
            await page.locator("#chat-talk").click();
            await shows("Listening");
            await ask();
            await shows(
              browserVoice ? "press to interrupt" : "talk to interrupt",
            );
            const [first] = await until(1);
            expect(first).toMatchObject({
              person: "Owner",
              why: "finished",
              share: 1,
              sentences: 3,
              voice: browserVoice ? "browser" : "speech service",
              error: "",
            });
            if (browserVoice)
              expect(
                await page.evaluate(() =>
                  (window as any).said.map((r: any) => r.whole && !r.cut),
                ),
              ).toEqual([true, true, true]);
            else expect(first.holds).toBeGreaterThan(0);

            await shows("Listening");
            await Bun.sleep(300);
            await ask();
            await shows("Speaking");
            if (browserVoice) {
              // Only a press stops this voice.
              await Bun.sleep(500);
              await page.locator("#chat-talk").click();
            } else {
              await Bun.sleep(700);
              await page.evaluate(() =>
                (window as any).speak([10, 11, 12, 13, 14]),
              );
              await page.waitForFunction(() =>
                document
                  .querySelector("#parallel-log")!
                  .textContent!.includes("w10 w11 w12"),
              );
            }
            const second = (await until(2)).at(-2);
            expect(second.why).toBe(browserVoice ? "press" : "spoke");
            expect(second.share).toBeLessThan(0.9);
            if (!browserVoice) await until(3);
            expect(errors).toEqual([]);

            const stats = await browser.newPage();
            await stats.setViewport({ width: 1280, height: 800 });
            await stats.goto(owner + "/board/stats", { timeout: 60_000 });
            const seen = await stats.$eval(
              "#voice-answers",
              (e) => (e as HTMLElement).innerText,
            );
            expect(seen).toContain("Playback finished");
            expect(seen).toContain("100%");
            expect(seen + JSON.stringify(await records())).not.toMatch(
              /agents are working|what now|w1 w2|w10/,
            );
            const shots = path.resolve(
              import.meta.dir,
              "../../.board/scratch/shots/voice",
            );
            mkdirSync(shots, { recursive: true });
            const name = browserVoice ? "browser" : "service";
            await stats.screenshot({
              path: path.join(shots, name + "-wide.png"),
            });
            await stats.setViewport({ width: 390, height: 844 });
            await stats.screenshot({
              path: path.join(shots, name + "-phone.png"),
            });

            loginAs(ann);
            const hers = await browser.newPage();
            await hers.goto(origin + "/board/p/team");
            expect(
              await hers.evaluate(async () => [
                (await fetch("/api/board/voice-answers")).status,
                (await (await fetch("/board/stats")).text()).includes(
                  "voice-answers",
                ),
              ]),
            ).toEqual([403, false]);
          },
          {
            prepare: (dir) => {
              const file = path.join(dir, "fake-gpt.ts");
              writeFileSync(file, FAKE_GPT);
              if (!browserVoice)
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
    },
    150_000,
  );
