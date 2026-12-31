// The personal agent fills both panes with one voice screen. The models, the speech service and the microphone are stand-ins.
import { messageBox } from "./personal-agent-fixture.ts";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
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

test("the conversation beside notifications follows the sound and keeps the conversation between voice and text", async () => {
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
              notices: Math.round(box("#notice-strip").right),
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

        const page = await open(owner, 900, 900),
          wide = await layout(page);
        expect(wide).toMatchObject({
          left: wide.notices,
          right: 900,
          bottom: 900,
          page: 0,
          log: 0,
          microphones: 0,
        });
        expect(wide.notices).toBeGreaterThan(wide.tree);
        expect(wide.shape).toBeGreaterThan(450);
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
        expect((await layout(page)).log).toBe(900 - wide.notices);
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
        await page.waitForFunction(
          () => !document.querySelector(".personal-view"),
        );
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

        // On a computer the button above Find opens notifications and the conversation beside the tree.
        const large = await browser.newPage();
        large.setDefaultTimeout(15_000);
        await large.setViewport({ width: 1199, height: 900 });
        await large.evaluateOnNewDocument(simulate, true);
        await large.goto(owner + "/board/p/team?project=" + project);
        const inside = await messageBox(large);
        await inside.click("[data-personal-view=voice]");
        await large.click("[data-tree-personal]");
        await large.waitForFunction(() =>
          location.search.includes("personal=1"),
        );
        await Bun.sleep(500);
        const around = await large.evaluate(() => {
          const box = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect();
          return {
            tree: Math.round(box("#board-tree").right),
            left: Math.round(box("#personal-pane iframe").left),
            right: Math.round(box("#personal-pane iframe").right),
            page: Math.round(box("#project-layout").width),
          };
        });
        expect(around.tree).toBeGreaterThan(200);
        expect(around).toMatchObject({
          left: around.tree,
          right: 1199,
          page: 0,
        });
        expect(
          await inside.$eval(
            ".voice-shape canvas",
            (e) => e.getBoundingClientRect().width,
          ),
        ).toBeGreaterThan(450);
        await large.close();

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

        const mute = await open(owner, 900, 900, false);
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
        const hers = await open(origin, 900, 900);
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

test("a voice that fails in the middle of an answer stays named on the screen until the next answer", async () => {
  const fish = speechService();
  fish.control.refuses = (text) => text.includes("bakery");
  try {
    await withTeam(
      async ({ owner, project, browser }) => {
        const page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(20_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 900, height: 900 });
        await page.evaluateOnNewDocument(simulate, true);
        // The browser's own voice is a silent stand-in that reads each sentence to its end.
        await page.evaluateOnNewDocument(() => {
          const w = window as any;
          w.read = [];
          Object.defineProperty(window, "speechSynthesis", {
            value: {
              getVoices: () => [],
              cancel() {},
              speak(u: any) {
                if (!u.text.trim()) return;
                w.read.push(u.text);
                u.onstart?.({});
                setTimeout(() => u.onend?.({}), 900);
              },
            },
          });
        });
        const known = page.waitForResponse((r) =>
          r.url().endsWith("/api/board/dictation"),
        );
        await page.goto(owner + "/board/p/team?project=" + project);
        await known;
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        await page.click("#pick-btn");
        await page.locator("[data-tree-personal]").click();
        await page.waitForSelector("#voice-press:not(:disabled)", {
          visible: true,
        });
        const state = (text: string) =>
            page.waitForFunction(
              (t) => document.querySelector(".voice-state")!.textContent === t,
              {},
              text,
            ),
          note = (text: string) =>
            page.waitForFunction(
              (t) =>
                document.querySelector(".voice-note")!.textContent!.includes(t),
              {},
              text,
            ),
          records = async (count: number): Promise<any[]> => {
            for (let i = 0; i < 200; i++) {
              const { answers } = await (
                await fetch(owner + "/api/board/voice-answers")
              ).json();
              if (answers.length >= count) return answers;
              await Bun.sleep(100);
            }
            throw Error("No record of the answer");
          },
          LEFT =
            "Part of the last answer used the browser's voice: Fish Audio refused, HTTP 503";
        await page.click("#voice-press");
        await state("Listening");
        await Bun.sleep(300);
        await page.evaluate(() => (window as any).speak([10, 11, 12]));
        await note("This is the browser's voice: Fish Audio refused, HTTP 503");
        await state("Listening");
        await note(LEFT);
        expect(await page.evaluate(() => (window as any).read)).toEqual([
          "The bakery waits for your answer.",
        ]);
        const [first] = await records(1);
        expect(first).toMatchObject({
          voice: "speech service + browser",
          service: "HTTP 503",
          why: "finished",
          share: 1,
          sentences: 2,
        });
        const shots = path.resolve(
          import.meta.dir,
          "../../.board/scratch/shots/voice",
        );
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: path.join(shots, "failed-wide.png") });
        await page.setViewport({ width: 390, height: 844 });
        await Bun.sleep(400);
        await page.screenshot({ path: path.join(shots, "failed-phone.png") });
        await page.setViewport({ width: 900, height: 900 });
        await page.click("[data-personal-view=text]");
        expect(
          await page.$eval("#chat-dictation-status", (e) => e.textContent),
        ).toBe("Listening · " + LEFT);
        await page.click("[data-personal-view=voice]");

        // The next answer is whole in the chosen voice, and the remark is gone.
        fish.control.refuses = undefined;
        await page.evaluate(() => (window as any).speak([10, 11, 12]));
        await state("Speaking");
        await records(2);
        await state("Listening");
        expect(
          await page.$eval(".voice-note", (e) => e.textContent),
        ).not.toContain("last answer");
        expect(await page.evaluate(() => (window as any).read.length)).toBe(1);
        await page.click("#voice-press");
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

test("a spoken conversation in the corner goes on while the page under it changes", async () => {
  const fish = speechService();
  try {
    await withTeam(
      async ({ owner, project, browser }) => {
        const page = await browser.newPage(),
          errors: string[] = [];
        page.setDefaultTimeout(20_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width: 1440, height: 900 });
        await page.evaluateOnNewDocument(simulate, true);
        const known = page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/board/dictation") &&
            !!r.frame()?.url().includes("beside=1"),
        );
        await page.goto(owner + "/board/p/team?project=" + project);
        await known;
        const agent = await messageBox(page);
        await agent.waitForSelector(
          "#parallel-model[data-chat]:not(:disabled)",
        );
        await agent.waitForSelector("#chat-talk", { visible: true });
        const state = (text: string) =>
            agent.waitForFunction(
              (t) => document.querySelector(".voice-state")!.textContent === t,
              // A closed window draws no frames, so the state is read by the clock.
              { polling: 100 },
              text,
            ),
          open = async (row: string, inProject: boolean) => {
            await page.click('a[data-tree="' + row + '"]');
            await page.waitForFunction(
              (p) => location.search.includes("project=") === p,
              {},
              inProject,
            );
          },
          live = () =>
            agent.evaluate(
              () =>
                (window as any).tracks.filter(
                  (t: any) => t.readyState === "live",
                ).length as number,
            );
        await agent.click("#chat-talk");
        await state("Listening");
        await open("team", false);
        await Bun.sleep(700);
        expect(await live()).toBeGreaterThan(0);
        await state("Listening");
        // The window is closed: the conversation goes on and the button shows it.
        await page.click("#personal-open");
        await page.waitForSelector("#personal-pane:not(.open)");
        await page.waitForSelector("#personal-open[data-talking]", {
          visible: true,
        });
        if (process.env.SHOT_DIR)
          await page.screenshot({
            path: (process.env.SHOT_DIR +
              "/talking-closed-1440.png") as `${string}.png`,
          });
        // Asked on the workspace page, answered aloud while the project opens.
        await agent.evaluate(() => (window as any).speak([10, 11, 12]));
        await state("Thinking");
        await open("team/" + project, true);
        await state("Speaking");
        await page.click("#personal-open");
        await page.waitForSelector("#personal-pane.open", { visible: true });
        await agent.click("[data-personal-view=voice]");
        if (process.env.SHOT_DIR)
          await page.screenshot({
            path: (process.env.SHOT_DIR + "/voice-1440.png") as `${string}.png`,
          });
        await state("Listening");
        expect(fish.control.spoken.join(" ")).toContain(
          "The bakery waits for your answer.",
        );
        await agent.click("#voice-press");
        await state("Press to talk");
        expect(await live()).toBe(0);
        await agent.click("[data-personal-view=text]");
        await agent.waitForFunction(() => {
          const text = document.querySelector("#parallel-log")!.textContent!;
          return (
            text.includes("w10 w11 w12") &&
            text.includes("The bakery waits for your answer.")
          );
        });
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
