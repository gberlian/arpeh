// Files in the private conversation: attached in Text, dropped and chosen while talking, passed on with a task. The models,
// the speech service and the microphone are stand-ins; the project's stand-in opens the file it was given.
import { personalAgent } from "./personal-agent-fixture.ts";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";
import { KEY, speechService } from "./speech-service-fixture.ts";

const ORDER = "Give this plan to Demo.";
const FAKE_GPT = String.raw`import { readFileSync } from "node:fs";
const real = globalThis.fetch, end = String.fromCharCode(10);
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const body = JSON.parse(init.body), all = JSON.stringify(body.input);
  const outputs = body.input.filter((x) => x.type === "function_call_output").map((x) => JSON.stringify(x.output));
  const paint = (s) => /Paint the \w+ \w+/.exec(s)?.[0] ?? "nothing";
  let text = "", call;
  if (JSON.stringify(body.tools ?? []).includes("file_read")) {
    const name = /- (\S+) · with this message/.exec(all)?.[1] ?? "";
    if (name.endsWith(".png")) text = all.includes("input_image") ? "I see the picture." : "No picture came.";
    else if (!name) text = "No file came.";
    else if (!outputs.length) call = ["file_read", { name }];
    else if (!name.endsWith("plan.md")) text = "The spoken file says: " + paint(outputs[0]) + ".";
    else if (outputs.length === 1) call = ["task_models", { workspace: "team" }];
    else if (outputs.length === 2) call = ["workspace_message", { workspace: "team", model:"gpt-6.3-astra", thinking:"low", project: "Demo", card: "Repairs", words: "${ORDER}", text: "Follow the plan.", files: name }];
    else text = outputs[2].includes("Sent to") ? "Passed on: " + paint(outputs[0]) + "." : "Not sent: " + outputs[2];
  } else {
    const said = body.input.flatMap((x) => typeof x.content === "string" ? [x.content] : (x.content ?? []).map((c) => c.text ?? "")).join(end);
    const file = [...said.matchAll(/^- \S+: (\/.+chat-images.+)$/gm)].at(-1)?.[1];
    text = file ? "The project read: " + paint(readFileSync(file, "utf8")) + "." : "The project got no file.";
  }
  const output = call
    ? [{ type: "function_call", id: "fc" + outputs.length, call_id: "c" + outputs.length, name: call[0], arguments: JSON.stringify(call[1]), status: "completed" }]
    : [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }];
  const events = [...(text ? [{ type: "response.output_text.delta", delta: text }] : []),
    { type: "response.completed", response: { status: "completed", output, usage: { input_tokens: 1, output_tokens: 1 } } }];
  return new Response(events.map((e) => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;

/** A microphone that is silent until speak() plays numbered words. */
function simulate() {
  const w = window as any;
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(),
      s = c.createConstantSource(),
      d = c.createMediaStreamDestination();
    await c.resume();
    s.offset.value = 0;
    s.connect(d);
    s.start();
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

test("files attached to the personal agent are read, stay private and go with a task to the project", async () => {
  const fish = speechService();
  try {
    await withTeam(
      async ({
        owner,
        origin,
        project,
        post,
        browser,
        ann,
        bob,
        loginAs,
        dir,
      }) => {
        const card = crypto.randomUUID();
        await post(`/projects/${project}/tasks`, {
          id: card,
          name: "Repairs",
          text: "Make the repairs.",
        });
        const errors: string[] = [],
          file = (name: string, text: string) => {
            const target = path.join(dir, name);
            writeFileSync(target, text);
            return target;
          },
          // Larger than an ordinary request may be.
          long = " ".repeat(90_000),
          plan = file("plan.md", "Paint the hull blue." + long),
          hers = file("ann-plan.md", "Paint the door green." + long),
          spoken = file("spoken.txt", "Paint the mast white.");
        const shot = async (page: Page, name: string) => {
          const to = process.env.FILES_SHOTS;
          if (!to) return;
          mkdirSync(to, { recursive: true });
          await page.screenshot({
            path: path.join(to, name + ".png") as `${string}.png`,
          });
        };
        const open = async (base: string, width: number, height: number) => {
          const page = await browser.newPage();
          page.setDefaultTimeout(20_000);
          page.on("pageerror", (e) => errors.push(String(e)));
          await page.setViewport({ width, height });
          await page.evaluateOnNewDocument(simulate);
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
          const agent = await personalAgent(page);
          await agent.waitForSelector("#voice-press:not(:disabled)", {
            visible: true,
          });
          return agent;
        };
        const says = async (page: Page, text: string) => {
          try {
            await page.waitForFunction(
              (t) =>
                document
                  .querySelector("#parallel-log")!
                  .textContent!.includes(t),
              {},
              text,
            );
          } catch {
            await shot(page, "stuck");
            throw Error(
              "Never said: " +
                text +
                ". The chat: " +
                (await page.$eval("#parallel-log", (e) =>
                  e.textContent!.slice(-900),
                )),
            );
          }
        };
        const choose = async (page: Page) => {
          await page.waitForSelector("#chat-attach-image", { visible: true });
          const [chooser] = await Promise.all([
            page.waitForFileChooser(),
            page.click("#chat-attach-image"),
          ]);
          return chooser;
        };
        const fits = (page: Page) =>
          page.$eval(
            "#chat-attach-image",
            (e) => e.getBoundingClientRect().bottom <= innerHeight,
          );
        const link = (page: Page, name: string) =>
          page.$$eval(
            "#parallel-log a.chat-file",
            (all, n) =>
              all.find((a) => a.textContent === n)?.getAttribute("href") ?? "",
            name,
          );
        const get = (page: Page, address: string) =>
          page.evaluate(async (a) => {
            const r = await fetch(a);
            return { status: r.status, text: (await r.text()).slice(0, 25) };
          }, address);
        const passOn = async (page: Page, source: string) => {
          await page.click("[data-personal-view=text]");
          await page.waitForSelector("#parallel-model:not(:disabled)");
          await (await choose(page)).accept([source]);
          await page.waitForSelector(".chat-image-draft", { visible: true });
          await page.type("#chat-text", ORDER);
          await shot(page, "text-" + page.viewport()!.width);
          await page.click("#chat-send");
        };

        const page = await open(owner, 1440, 900);
        await passOn(page, plan);
        await says(page, "Passed on: Paint the hull blue.");
        const mine = await link(page, "plan.md");
        expect(mine).toStartWith("/api/personal/chat-images/");
        expect(await get(page, mine)).toEqual({
          status: 200,
          text: "Paint the hull blue.     ",
        });
        console.log("read and passed on from Text: ok");

        // On the voice screen: dropped, then chosen while the conversation goes on.
        await page.click("[data-personal-view=voice]");
        await page.$eval("#voice-screen", (screen) => {
          const data = new DataTransfer(),
            bytes = Uint8Array.from(
              atob(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWioAAAAASUVORK5CYII=",
              ),
              (c) => c.charCodeAt(0),
            );
          data.items.add(new File([bytes], "dot.png", { type: "image/png" }));
          screen.dispatchEvent(
            new DragEvent("drop", {
              dataTransfer: data,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        await page.waitForSelector("#voice-screen .chat-image-draft", {
          visible: true,
        });
        expect(
          await page.$eval("#voice-files-note", (e) => e.textContent),
        ).toBe("Goes with what you say next.");
        const mode = (wanted: string) =>
          page.waitForFunction(
            (m) =>
              document.querySelector<HTMLElement>("#voice-screen")!.dataset
                .mode === m,
            {},
            wanted,
          );
        const speak = (words: number[]) =>
          page.evaluate((n) => (window as any).speak(n), words);
        await page.click("#voice-press");
        await mode("listening");
        await page.waitForFunction(() => !!(window as any).speak);
        await Bun.sleep(400);
        await shot(page, "voice-1440");
        expect(await fits(page)).toBe(true);
        await speak([1, 2]);
        await says(page, "I see the picture.");
        await mode("listening");
        expect(await page.$("#voice-screen .chat-image-draft")).toBeNull();
        console.log(
          "dropped on the voice screen and sent with spoken words: ok",
        );

        const cover = (hidden: boolean) =>
          page.evaluate((h) => {
            Object.defineProperty(document, "hidden", {
              configurable: true,
              get: () => h,
            });
            document.dispatchEvent(new Event("visibilitychange"));
          }, hidden);
        const chooser = await choose(page);
        await cover(true);
        await speak([3, 4]);
        await Bun.sleep(4000);
        // A phone's file window covers the page: the words wait for the file.
        expect(
          await page.$eval(
            "#voice-screen",
            (e) => (e as HTMLElement).dataset.mode,
          ),
        ).toBe("listening");
        await cover(false);
        await chooser.accept([spoken]);
        await says(page, "The spoken file says: Paint the mast white.");
        await says(page, "w3 w4");
        await mode("listening");
        // Leaving the page still ends the conversation.
        await cover(true);
        await mode("off");
        await cover(false);
        console.log("chosen while talking, nothing lost: ok");

        loginAs(ann);
        const phone = await open(origin, 390, 844);
        await (await choose(phone)).accept([hers]);
        await phone.waitForSelector("#voice-screen .chat-image-draft", {
          visible: true,
        });
        await shot(phone, "voice-390");
        expect(await fits(phone)).toBe(true);
        await phone.click("#voice-screen .chat-image-draft button");
        await phone.waitForFunction(
          () => !document.querySelector(".chat-image-draft"),
        );
        await passOn(phone, hers);
        await says(phone, "Passed on: Paint the door green.");
        const annFile = await link(phone, "ann-plan.md");
        expect((await get(phone, annFile)).status).toBe(200);
        expect((await get(phone, mine)).status).toBe(404);
        loginAs(bob);
        for (const address of [mine, annFile])
          for (const place of [
            address,
            address.replace("/api/personal/", "/api/rays/owner/"),
            address.replace("/api/personal/", "/api/rays/team/"),
          ])
            expect((await get(phone, place)).text).not.toContain("Paint");
        expect((await get(page, annFile)).status).toBe(404);
        console.log("nobody else opens a private file: ok");

        const chat = await browser.newPage();
        chat.setDefaultTimeout(20_000);
        await chat.setViewport({ width: 1440, height: 900 });
        await chat.goto(
          owner + "/board/p/team?project=" + project + "&card=" + card,
        );
        await chat.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        await says(chat, "The project read: Paint the hull blue.");
        // A branch shows both senders.
        await says(chat, "The project read: Paint the door green.");
        const copy = await link(chat, "plan.md");
        expect(copy).toStartWith("/api/rays/team/chat-images/");
        expect((await get(chat, copy)).text).toContain("Paint the hull blue.");
        await shot(chat, "project-1440");
        expect(errors).toEqual([]);
        console.log("the project's agent opened both files: ok");
      },
      {
        prepare: (dir) => {
          const fake = path.join(dir, "fake-gpt.ts");
          writeFileSync(fake, FAKE_GPT);
          writeFileSync(
            path.join(dir, "data", "speech.json"),
            JSON.stringify({ key: KEY, url: fish.url }),
            { mode: 0o600 },
          );
          return {
            BUN_OPTIONS: "--preload=" + fake,
            APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
          };
        },
      },
    );
  } finally {
    fish.stop();
  }
}, 180_000);
