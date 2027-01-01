// Ann gives Bob a task through her personal agent. He is told, accepts and finishes it in their thread and answers there, and
// Ann is told each time. Only the model is a stand-in.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { personalAgent } from "./personal-agent-fixture.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const TASK = "Please paint the boat before Sunday.",
  ANSWER = "It is painted blue.";
const FAKE_GPT = `const real = globalThis.fetch, end = String.fromCharCode(10);
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const body = JSON.parse(init.body), all = JSON.stringify(body.input), sent = body.input.some((x) => x.type === "function_call_output");
  const may = !sent && JSON.stringify(body.tools ?? []).includes('"letter_send"');
  const args = !may ? null : all.includes(${JSON.stringify(ANSWER)}) ? { to: "Ann", words: ${JSON.stringify(ANSWER)} } : all.includes(${JSON.stringify(TASK)}) ? { to: "Bob", task: "yes", words: ${JSON.stringify(TASK)} } : null;
  const text = sent ? "It is with them now." : "Noted.";
  const output = args ? [{ type: "function_call", id: "f1", call_id: "c1", name: "letter_send", arguments: JSON.stringify(args), status: "completed" }] : [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }];
  const events = [...(args ? [] : [{ type: "response.output_text.delta", delta: text }]), { type: "response.completed", response: { status: "completed", output, usage: { input_tokens: 1, output_tokens: 1 } } }];
  return new Response(events.map((e) => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;

test("a task reaches a teammate, who accepts, finishes and answers it in the same thread, and the giver is told each time", async () => {
  await withTeam(
    async ({ origin, browser, ann, bob, loginAs }) => {
      const errors: string[] = [];
      const shot = async (page: Page, name: string) => {
        const to = process.env.LETTER_SHOTS;
        if (!to) return;
        mkdirSync(to, { recursive: true });
        await page.screenshot({
          path: path.join(to, name + ".png") as `${string}.png`,
        });
      };
      const open = async (width: number, height: number) => {
        const page = await browser.newPage();
        page.setDefaultTimeout(15_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width, height });
        await page.goto(origin + "/board/p/team");
        return page;
      };
      const shows = (page: Page, at: string, text: string) =>
        page.waitForFunction(
          (s, t) =>
            [...document.querySelectorAll<HTMLElement>(s)].some(
              (e) => e.getClientRects().length && e.innerText.includes(t),
            ),
          {},
          at,
          text,
        );
      // The mouse goes to the middle of the button, as a person's does.
      const press = async (page: Page, name: string) => {
        const at = await page.waitForFunction(
          (t) => {
            const button = [
              ...document.querySelectorAll<HTMLButtonElement>(
                "dialog.letters button",
              ),
            ].find((e) => e.textContent === t && !e.disabled);
            if (!button) return null;
            const { x, y, width, height } = button.getBoundingClientRect();
            return { x: x + width / 2, y: y + height / 2 };
          },
          {},
          name,
        );
        const { x, y } = (await at.jsonValue())!;
        await page.mouse.click(x, y);
      };
      const write = async (agent: Page, text: string) => {
        await agent.waitForSelector(
          "#parallel-model[data-chat]:not(:disabled)",
        );
        await agent.waitForSelector("#chat-text:not(:disabled)", {
          visible: true,
        });
        await agent.type("#chat-text", text);
        await agent.waitForFunction(
          (words) =>
            document
              .querySelector<HTMLTextAreaElement>("#chat-text")!
              .value.includes(words),
          {},
          text,
        );
        await agent.locator("#chat-send:not(:disabled)").click();
        await shows(agent, "#parallel-log", "It is with them now.");
      };
      const kinds = (page: Page) =>
        page.evaluate(async () =>
          (await (await fetch("/api/personal/notices")).json()).items.map(
            (n: { kind: string }) => n.kind,
          ),
        );
      let now: Page | undefined;
      try {
        loginAs(ann);
        now = await open(1440, 900);
        // She tags him: the list offers her teammates, Enter takes the name, and the message goes to him.
        const tags = await personalAgent(now, "text");
        await tags.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        await tags.waitForSelector("#chat-text:not(:disabled)", {
          visible: true,
        });
        await tags.type("#chat-text", "@");
        await tags.waitForSelector("#mention-list [role=option]", {
          visible: true,
        });
        expect(
          (
            await tags.$$eval("#mention-list [role=option]", (all) =>
              all.map((e) => e.textContent!),
            )
          ).sort(),
        ).toEqual(["Bob", "Owner"]);
        await tags.type("#chat-text", "Bo");
        await shot(now, "tag-1440");
        await now.keyboard.press("Enter");
        expect(
          await tags.$eval(
            "#chat-text",
            (e) => (e as HTMLTextAreaElement).value,
          ),
        ).toBe("@Bob ");
        await write(tags, TASK);
        await shot(now, "given-1440");
        await now.close();

        loginAs(bob);
        now = await open(390, 844);
        await now.click("#pick-btn");
        await now.waitForSelector("[data-tree-personal]", { visible: true });
        const small = await personalAgent(now, "text");
        await small.locator("#notice-open").click();
        await shows(
          small,
          "dialog.notice-list .notice-row",
          "Ann gave you a task",
        );
        await shows(small, "dialog.notice-list .notice-row", TASK);
        await shot(now, "told-390");
        await small.click("dialog.notice-list .notice-row");
        await shows(now, "dialog.letters", TASK);
        await shot(now, "thread-390");
        await press(now, "Accept");
        await shows(now, "dialog.letters", "Task accepted");
        await now.close();

        now = await open(1440, 900);
        const his = await personalAgent(now, "text");
        // Opened once, so it is no longer new; the list keeps it.
        await his.locator("#notice-strip .notice-all").click();
        await his.locator("dialog.notice-list .notice-row").click();
        await shows(now, "dialog.letters", "Task accepted");
        await press(now, "Mark as done");
        await shows(now, "dialog.letters", "Task done");
        await shot(now, "done-1440");
        await press(now, "Reply");
        await his.waitForFunction(
          () =>
            document.querySelector<HTMLTextAreaElement>("#chat-text")!.value ===
            "Write to Ann: ",
        );
        await write(his, ANSWER);
        await now.close();

        loginAs(ann);
        now = await open(1440, 900);
        expect(await kinds(now)).toEqual(["letter", "done", "accepted"]);
        const hers = await personalAgent(now, "text");
        await shows(
          hers,
          "#notice-strip .notice-row",
          "Bob finished your task",
        );
        await shot(now, "back-1440");
        await hers.click("#notice-strip .notice-row");
        await shows(now, "dialog.letters", ANSWER);
        await shows(now, "dialog.letters", "Task done");
        await shot(now, "answer-1440");
        expect(
          await now.$$eval("dialog.letters button", (all) =>
            all.map((e) => e.textContent),
          ),
        ).toEqual(["Close", "Reply"]);
        // One look at the thread settles everything in it.
        await now.waitForFunction(
          async () =>
            !(await (await fetch("/api/personal/notices")).json()).unseen,
        );
      } catch (error) {
        if (now) await shot(now, "stuck");
        throw error;
      }
      expect(errors).toEqual([]);
    },
    {
      prepare(dir) {
        writeFileSync(dir + "/ai.ts", FAKE_GPT);
        return {
          BUN_OPTIONS: "--preload=" + dir + "/ai.ts",
          APETOWN_QUOTA_FILE: dir + "/usage.json",
        };
      },
    },
  );
}, 150_000);
