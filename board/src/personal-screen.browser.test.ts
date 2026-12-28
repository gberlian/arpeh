// The personal agent fills both panes with one voice screen. The models, the speech service and the microphone are stand-ins.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";
import { KEY, speechService } from "./speech-service-fixture.ts";

const FAKE_GPT = `const real = globalThis.fetch, end = String.fromCharCode(10); globalThis.fetch = Object.assign(async (input, init) => { const url = String(input?.url ?? input); if (!url.startsWith("https://")) return real(input, init); if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  await new Promise(r => setTimeout(r, 2000)); const text = "The flower shop moved furthest today. The bakery waits for your answer.";
  const events = [{ type: "response.output_text.delta", delta: text }, { type: "response.completed", response: { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }], usage: { input_tokens: 1, output_tokens: 1 } } }]; return new Response(events.map(e => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } }); }, { preconnect() {} });`;

/** A microphone that is silent until speak() plays numbered words; without `speech` the browser recognises nothing. */
function simulate(speech: boolean) {
  const w = window as any;
  w.tracks = [];
  if (!speech) {
    w.SpeechRecognition = w.webkitSpeechRecognition = undefined;
    delete w.AudioWorkletNode;
  }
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
      await new Promise((r) => setTimeout(r, (t - c.currentTime) * 1000));
    };
    return d.stream;
  };
}

test("the personal agent fills both panes, follows the sound and keeps the conversation between voice and text", async () => {
  const fish = speechService();
  try {
    await withTeam(
      async ({ owner, origin, project, browser, ann, loginAs }) => {
        const errors: string[] = [];
        const open = async (
          base: string,
          width: number,
          height: number,
          speech = true,
        ) => {
          const page = await browser.newPage();
          page.setDefaultTimeout(15_000);
          page.on("pageerror", (e) => errors.push(String(e)));
          await page.setViewport({ width, height });
          await page.evaluateOnNewDocument(simulate, speech);
          const known = page.waitForResponse((r) =>
            r.url().endsWith("/api/board/dictation"),
          );
          await page.goto(base + "/board/p/team?project=" + project);
          await known;
          await page.waitForSelector(
            "#parallel-model[data-chat]:not(:disabled)",
          );
          if (width < 901) await page.click("#pick-btn");
          await page.waitForSelector("[data-tree-personal]", { visible: true });
          await page.locator("[data-tree-personal]").click();
          await page.waitForSelector("#voice-press:not(:disabled)", {
            visible: true,
          });
          return page;
        };
        type Page = Awaited<ReturnType<typeof open>>;
        const layout = (page: Page) =>
          page.evaluate(() => {
            const box = (s: string) =>
                document.querySelector(s)!.getBoundingClientRect(),
              screen = box(".voice-screen");
            return {
              tree: Math.max(0, Math.round(box("#board-tree").right)),
              left: Math.round(screen.left),
              right: Math.round(screen.right),
              bottom: Math.round(screen.bottom),
              page: Math.round(box(".main-pane").width),
              log: Math.round(box("#parallel-log").width),
              shape: Math.round(box(".voice-shape canvas").width),
              microphones: (window as any).tracks.length as number,
            };
          });
        const mode = (page: Page, wanted: string) =>
          page.waitForFunction(
            (m) =>
              document.querySelector<HTMLElement>(".voice-screen")!.dataset
                .mode === m,
            {},
            wanted,
          );
        const modeNow = (page: Page) =>
          page.$eval(".voice-screen", (e) => (e as HTMLElement).dataset.mode);
        const ink = (page: Page) =>
          page.evaluate(() => {
            const c = document.querySelector<HTMLCanvasElement>(
                ".voice-shape canvas",
              )!,
              d = c
                .getContext("2d")!
                .getImageData(0, 0, c.width, c.height).data;
            let sum = 0;
            for (let i = 3; i < d.length; i += 4) sum += d[i]!;
            return sum / d.length;
          });
        const view = (page: Page, name: string) =>
          page.click("[data-personal-view=" + name + "]");

        const page = await open(owner, 1440, 900),
          wide = await layout(page);
        expect(wide).toMatchObject({
          left: wide.tree,
          right: 1440,
          bottom: 900,
          page: 0,
          log: 0,
          microphones: 0,
        });
        expect(wide.tree).toBeGreaterThan(200);
        expect(wide.shape).toBeGreaterThan(500);
        expect(await modeNow(page)).toBe("off");

        await page.click("#voice-press");
        await mode(page, "listening");
        await page.waitForFunction(
          () =>
            document.querySelector(".voice-state")!.textContent === "Listening",
        );
        await Bun.sleep(900);
        const silent = await ink(page);
        await Bun.sleep(700);
        // In silence nothing swells by itself.
        expect(Math.abs((await ink(page)) / silent - 1)).toBeLessThan(0.1);
        const spoken = page.evaluate(() => (window as any).speak([10, 11, 12]));
        await Bun.sleep(900);
        expect(await ink(page)).toBeGreaterThan(silent * 1.3);
        await spoken;
        await mode(page, "thinking");
        await mode(page, "speaking");
        let loudest = 0;
        for (let i = 0; i < 10; i++) {
          loudest = Math.max(loudest, await ink(page));
          await Bun.sleep(70);
        }
        expect(loudest).toBeGreaterThan(silent * 1.3);

        await view(page, "text");
        expect((await layout(page)).log).toBeGreaterThan(900);
        expect(await page.$eval("#chat-talk", (e) => e.textContent)).toBe(
          "End talk",
        );
        await view(page, "voice");
        expect(await modeNow(page)).toBe("speaking");
        await page.waitForFunction(
          () =>
            document.querySelector(".voice-caption")!.textContent ===
            "The bakery waits for your answer.",
        );
        await page.click("#voice-press");
        await mode(page, "listening");
        await page.click("#voice-press");
        await mode(page, "off");
        await page.waitForFunction(() =>
          (window as any).tracks.every((t: any) => t.readyState === "ended"),
        );

        await view(page, "text");
        await page.waitForFunction(() => {
          const text = document.querySelector("#parallel-log")!.textContent!;
          return (
            text.includes("w10 w11 w12") &&
            text.includes("The bakery waits for your answer.")
          );
        });
        await page.type("#chat-text", "half a thought");
        await view(page, "voice");
        await page.goBack();
        await page.waitForSelector(".main-pane", { visible: true });
        expect(page.url()).not.toContain("personal=");
        expect((await layout(page)).shape).toBe(0);
        await page.goForward();
        await page.waitForSelector("#voice-press:not(:disabled)", {
          visible: true,
        });
        await page.reload();
        await page.waitForSelector("#voice-press:not(:disabled)", {
          visible: true,
        });
        await view(page, "text");
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLTextAreaElement>("#chat-text")!.value ===
            "half a thought",
        );
        await page.close();

        const phone = await open(owner, 390, 844);
        expect(await layout(phone)).toMatchObject({
          left: 0,
          right: 390,
          bottom: 844,
          page: 0,
          log: 0,
          microphones: 0,
        });
        await phone.close();

        const mute = await open(owner, 1440, 900, false);
        await mute.waitForFunction(() =>
          document
            .querySelector(".voice-note")!
            .textContent!.includes("cannot recognise speech"),
        );
        await mute.click("#voice-press");
        await mute.waitForFunction(
          () => document.activeElement?.id === "chat-text",
        );
        await mute.close();

        loginAs(ann);
        const hers = await open(origin, 1440, 900);
        await hers.click("#voice-press");
        await mode(hers, "listening");
        await hers.click("#voice-press");
        await mode(hers, "off");
        expect(errors).toEqual([]);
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
}, 120_000);
