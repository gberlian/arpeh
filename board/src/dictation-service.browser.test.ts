import { expect, test } from "bun:test";
import { decode, encode } from "@msgpack/msgpack";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const KEY = "speech-key-not-for-the-page";

/** Hears numbered words: word n is a constant level of n/40 for 0.35 s, words are apart by silence, 0.6 s of silence ends
 * a phrase. A busy computer cuts short gaps into the simulated microphone, so silence under 0.08 s belongs to the word.
 * A word that lasts too long was sent twice and is heard twice. */
function listener(rate: number, sealed: () => void, word: (n: number) => void) {
  const frame = Math.round(rate / 100);
  let sum = 0,
    count = 0,
    silent = 8,
    length = 0,
    told = 0,
    open = false;
  let levels = new Map<number, number>();
  return (pcm: Uint8Array) => {
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (let i = 0; i + 1 < pcm.length; i += 2) {
      sum += view.getInt16(i, true);
      if (++count < frame) continue;
      const level = Math.round((sum / count / 32768) * 40);
      sum = count = 0;
      if (level === 0) {
        if (++silent === 60 && open) {
          open = false;
          sealed();
        }
        continue;
      }
      if (silent >= 8) {
        levels = new Map();
        length = told = 0;
      } else length += silent;
      silent = 0;
      length++;
      const heard = (levels.get(level) ?? 0) + 1;
      levels.set(level, heard);
      if ((!told && heard === 15) || (told === 1 && length > 43)) {
        told++;
        open = true;
        word(level);
      }
    }
  };
}
function speechService() {
  const control = {
    credit: "5",
    terms: [] as string[],
    files: 0,
    sockets: new Set<any>(),
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req, server) {
      if (req.headers.get("authorization") !== "Bearer " + KEY)
        return new Response(null, { status: 401 });
      const p = new URL(req.url).pathname;
      if (p === "/v1/asr/realtime")
        return server.upgrade(req, { data: {} as any })
          ? undefined
          : new Response(null, { status: 400 });
      if (p === "/wallet/self/api-credit")
        return Response.json({ credit: control.credit });
      if (p === "/v1/asr") {
        const form = await req.formData(),
          words: string[] = [];
        const wav = new Uint8Array(
          await (form.get("audio") as Blob).arrayBuffer(),
        );
        control.files++;
        control.terms = form.getAll("keyterms").map(String);
        listener(
          new DataView(wav.buffer).getUint32(24, true),
          () => {},
          (n) => words.push("W" + n),
        )(wav.subarray(44));
        return Response.json({ text: words.join(" ") });
      }
      return new Response(null, { status: 404 });
    },
    websocket: {
      open(ws: any) {
        control.sockets.add(ws);
      },
      close(ws: any) {
        control.sockets.delete(ws);
      },
      message(ws: any, raw: any) {
        const m: any = decode(new Uint8Array(raw)),
          say = (x: object) => ws.send(encode(x));
        if (m.type === "config") {
          let words: string[] = [];
          ws.data.hear = listener(
            m.audio.sample_rate,
            () => {
              say({ type: "committed", text: words.join(" ") });
              words = [];
            },
            (n) => {
              words.push("w" + n);
              say({ type: "draft", text: words.join(" ") });
            },
          );
          say({ type: "session_started" });
        } else if (m.type === "audio") ws.data.hear(m.data);
      },
    },
  });
  return {
    control,
    url: "http://127.0.0.1:" + server.port,
    stop: () => server.stop(true),
  };
}

test("dictation keeps every word through faults, falls back to the browser and never shows the key", async () => {
  const fish = speechService();
  try {
    await withTeam(
      async ({
        owner,
        origin,
        project,
        board,
        browser,
        post,
        claude,
        restart,
      }) => {
        expect(
          (
            await post("/chats/" + project + "/model", {
              model: claude,
              effort: "high",
            })
          ).ok,
        ).toBe(true);
        const shots = path.resolve(
          import.meta.dir,
          "../../.board/scratch/shots/dictation-service",
        );
        mkdirSync(shots, { recursive: true });
        const errors: string[] = [];
        const open = async (site: string) => {
          const page = await browser.newPage();
          page.on("pageerror", (e) => errors.push(String(e)));
          await page.setViewport({ width: 1280, height: 800 });
          await page.evaluateOnNewDocument(() => {
            const w = window as any,
              real = window.fetch.bind(window);
            w.trouble = "";
            w.recordings = [];
            w.fetch = async (url: any, init: any) => {
              if (!String(url).startsWith("/api/board/dictation?"))
                return real(url, init);
              if (w.trouble === "down") throw TypeError("no connection");
              const answer = await real(url, init);
              if (w.trouble === "lost") throw TypeError("answer lost");
              return answer;
            };
            w.SpeechRecognition = w.webkitSpeechRecognition = class {
              constructor() {
                w.recordings.push(this);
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
              w.tracks = d.stream.getTracks();
              w.speak = async (words: number[], pause = 0) => {
                let t = c.currentTime + 0.05;
                for (const n of words) {
                  s.offset.setValueAtTime(n / 40, t);
                  s.offset.setValueAtTime(0, (t += 0.35));
                  t += 0.12;
                }
                await new Promise((r) =>
                  setTimeout(r, (t + pause - c.currentTime) * 1000),
                );
              };
              return d.stream;
            };
          });
          await load(page, site);
          return page;
        };
        const load = async (page: Page, site: string) => {
          // A page in a background tab is hidden: it loads less, and dictation ends there.
          await page.bringToFront();
          const known = page.waitForResponse((r) =>
            r.url().endsWith("/api/board/dictation"),
          );
          await page.goto(site + "/board/p/team?project=" + project, {
            waitUntil: "load",
          });
          await known;
          await page.waitForSelector(
            "#parallel-model[data-chat]:not(:disabled)",
          );
          await page.waitForSelector("#chat-dictate", { visible: true });
          await Bun.sleep(200);
        };
        const value = (page: Page) =>
          page.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value);
        const status = (page: Page) =>
          page.$eval("#chat-dictation-status", (e) => e.textContent);
        const speak = (page: Page, words: number[], pause = 0) =>
          page.evaluate((n, p) => (window as any).speak(n, p), words, pause);
        const trouble = (page: Page, kind: string) =>
          page.evaluate((k) => {
            (window as any).trouble = k;
          }, kind);
        const shows = (page: Page, text: string) =>
          page.waitForFunction(
            (t) =>
              (
                document.querySelector("#chat-dictation-status") as HTMLElement
              ).textContent!.includes(t),
            { timeout: 15_000 },
            text,
          );
        const start = async (page: Page) => {
          await page.locator("#chat-dictate").click();
          await shows(page, "Listening");
        };
        const stopped = (page: Page) =>
          page.waitForFunction(
            () =>
              document
                .querySelector("#chat-dictate")!
                .getAttribute("aria-pressed") === "false",
            { timeout: 25_000 },
          );
        const stop = async (page: Page) => {
          await page.locator("#chat-dictate").click();
          await stopped(page);
        };
        const clear = (page: Page) =>
          page.$eval("#chat-text", (e) => {
            (e as HTMLTextAreaElement).value = "";
            e.dispatchEvent(new Event("input", { bubbles: true }));
          });

        const page = await open(owner);
        // Words appear while speaking; a pause does not end it; the end is corrected from the whole recording.
        await page.type("#chat-text", "Hello");
        await start(page);
        await speak(page, [1, 2, 3], 2.5);
        expect(await value(page)).toBe("Hello w1 w2 w3");
        await page.screenshot({ path: path.join(shots, "listening.png") });
        await speak(page, [4, 5]);
        await stop(page);
        expect(await value(page)).toBe("Hello W1 W2 W3 W4 W5");
        expect(fish.control.terms).toContain("GitHub");
        expect(
          await page.evaluate(() =>
            (window as any).tracks.every((t: any) => t.readyState === "ended"),
          ),
        ).toBe(true);
        expect(
          await page.evaluate(() => (window as any).recordings.length),
        ).toBe(0);
        console.log("pause and correction: ok");

        // No connection for a while, then answers that get lost on the way back.
        await clear(page);
        await start(page);
        await speak(page, [1, 2]);
        await trouble(page, "down");
        await speak(page, [3, 4, 5], 0.5);
        await shows(page, "Connection lost");
        await trouble(page, "lost");
        await speak(page, [6, 7], 1);
        await trouble(page, "");
        await speak(page, [8]);
        await stop(page);
        expect(await value(page)).toBe("W1 W2 W3 W4 W5 W6 W7 W8");
        console.log("lost connection and lost answers: ok");

        // The board restarts in the middle of a phrase.
        await clear(page);
        await start(page);
        await speak(page, [1, 2], 1.5);
        await speak(page, [3]);
        const restarted = restart(500);
        await speak(page, [4, 5, 6]);
        await restarted;
        await speak(page, [7]);
        await stop(page);
        expect((await value(page)).toLowerCase()).toBe("w1 w2 w3 w4 w5 w6 w7");
        console.log("board restart: ok");

        // The service refuses in the middle: the browser goes on after the words already there.
        await load(page, owner);
        await clear(page);
        await start(page);
        await speak(page, [1, 2], 0.5);
        for (const ws of fish.control.sockets) ws.close(4002, "limit");
        await shows(page, "browser recognition");
        const browserSays = (text: string) =>
          page.evaluate(
            (t) =>
              (window as any).recordings
                .at(-1)
                .onresult({ results: [[{ transcript: t }]] }),
            text,
          );
        await browserSays("from the browser");
        expect(await value(page)).toBe("w1 w2 from the browser");
        await stop(page);
        console.log("refusal in the middle: ok");

        // Low credit: browser recognition from the start, and it starts again when it ends by itself.
        fish.control.credit = "0.10";
        await restart();
        await load(page, owner);
        await clear(page);
        const sockets = fish.control.sockets.size;
        await start(page);
        expect(await status(page)).toContain("browser recognition");
        await browserSays("first words");
        const before = await page.evaluate(() => {
          const all = (window as any).recordings;
          all.at(-1).onend();
          return all.length;
        });
        await page.waitForFunction(
          (n) => (window as any).recordings.length > n,
          {},
          before,
        );
        await browserSays("second words");
        expect(await value(page)).toBe("first words second words");
        await page.screenshot({ path: path.join(shots, "browser.png") });
        await stop(page);
        expect(fish.control.sockets.size).toBe(sockets);
        console.log("low credit: ok");

        // A teammate dictates too, without the key and without reaching another person's recording.
        fish.control.credit = "5";
        await restart();
        const mate = await open(origin);
        await mate.setViewport({ width: 390, height: 844 });
        if (
          !(await mate.$eval(
            "#chat-dictate",
            (e) => !!e.getClientRects().length,
          ))
        )
          await mate.evaluate(() =>
            (
              document.querySelector(
                "[data-pane=agents],[data-pane=chat]",
              ) as HTMLElement
            )?.click(),
          );
        await start(mate);
        await speak(mate, [1, 2, 3]);
        await mate.screenshot({ path: path.join(shots, "teammate-phone.png") });
        await stop(mate);
        expect(await value(mate)).toBe("W1 W2 W3");
        const send = (p: Page, id: string) =>
          p.evaluate(async (id) => {
            const { token } = await (
              await fetch("/api/board/page-token", { method: "POST" })
            ).json();
            const r = await fetch(
              "/api/board/dictation?at=0&rate=16000&id=" + id,
              {
                method: "POST",
                headers: { "x-decision-token": token },
                body: new Uint8Array(3200),
              },
            );
            return r.status;
          }, id);
        const id = crypto.randomUUID();
        expect(await send(mate, id)).toBe(200);
        await load(page, owner);
        expect(await send(page, id)).toBe(403);
        for (const p of [page, mate]) {
          expect(await p.content()).not.toContain(KEY);
          expect(
            await p.evaluate(async () =>
              (await fetch("/api/board/dictation")).text(),
            ),
          ).toBe('{"set":true,"ready":true}');
        }
        expect(
          (
            await fetch(
              owner + "/api/board/dictation?at=0&rate=16000&id=" + id,
              { method: "POST", body: new Uint8Array(2) },
            )
          ).status,
        ).toBe(403);
        console.log("teammate: ok");

        // Send pressed while speaking sends once, with the last words.
        await clear(page);
        await start(page);
        const speaking = speak(page, [1, 2, 3]);
        await Bun.sleep(1450);
        await page.keyboard.press("Tab");
        await page.locator("#chat-send").click();
        await speaking;
        const turns = path.join(board, "harness/chats", project, "turns");
        const sent = () =>
          existsSync(turns)
            ? readdirSync(turns)
                .filter((f) => /^[a-f0-9-]{36}[.]json$/.test(f))
                .map(
                  (f) =>
                    JSON.parse(readFileSync(path.join(turns, f), "utf8")).text,
                )
            : [];
        for (let i = 0; i < 200 && !sent().length; i++) await Bun.sleep(100);
        await Bun.sleep(500);
        expect(sent()).toEqual(["W1 W2 W3"]);
        expect(await value(page)).toBe("");
        console.log("send while speaking: ok");

        // The owner's key in Settings: a wrong one changes nothing, a good one is saved and never shown, a teammate has no access.
        const saved = path.join(board, "../../../data/speech.json");
        const kept = () => JSON.parse(readFileSync(saved, "utf8")).key;
        expect(kept()).toBe(KEY);
        expect(
          await mate.evaluate(
            async () => (await fetch("/api/board/speech-service")).status,
          ),
        ).toBe(403);
        await page.$eval("#open-workspace-settings", (e) =>
          (e as HTMLElement).click(),
        );
        await page.locator("#settings-subscriptions-tab").click();
        await page.waitForSelector("#speech-service", { visible: true });
        const says = (selector: string, text: string) =>
          page.waitForFunction(
            (q, t) => document.querySelector(q)?.textContent?.includes(t),
            { timeout: 15_000 },
            "#speech-service " + selector,
            text,
          );
        await says("[data-speech-state]", "Uses Fish Audio.");
        const enter = async (key: string) => {
          await page.$eval("#speech-service input", (e) => {
            (e as HTMLInputElement).value = "";
          });
          await page.type("#speech-service input", key);
          await page.locator("#speech-service button[type=submit]").click();
        };
        await enter("a-wrong-key");
        await says("output", "did not accept this key");
        expect(kept()).toBe(KEY);
        await enter(KEY);
        await says("output", "It is saved");
        expect(kept()).toBe(KEY);
        expect(statSync(saved).mode & 0o777).toBe(0o600);
        expect(
          await page.$eval(
            "#speech-service input",
            (e) => (e as HTMLInputElement).value,
          ),
        ).toBe("");
        expect(await page.content()).not.toContain(KEY);
        expect(
          await page.evaluate(async () =>
            (await fetch("/api/board/speech-service")).text(),
          ),
        ).toBe('{"set":true,"state":"ready"}');
        await page.$eval("#speech-service", (e) => e.scrollIntoView());
        await page.screenshot({ path: path.join(shots, "settings.png") });
        await page.setViewport({ width: 390, height: 844 });
        await page.$eval("#speech-service", (e) => e.scrollIntoView());
        await page.screenshot({ path: path.join(shots, "settings-phone.png") });
        await page.setViewport({ width: 1280, height: 800 });
        await page.locator("#speech-service [data-speech-remove]").click();
        await says("[data-speech-state]", "browser's own recognition");
        expect(existsSync(saved)).toBe(false);
        console.log("key in settings: ok");
        expect(errors).toEqual([]);
      },
      {
        prepare: (dir) => {
          writeFileSync(
            path.join(dir, "data", "speech.json"),
            JSON.stringify({ key: KEY, url: fish.url }),
            { mode: 0o600 },
          );
          return {};
        },
      },
    );
  } finally {
    fish.stop();
  }
}, 180_000);
