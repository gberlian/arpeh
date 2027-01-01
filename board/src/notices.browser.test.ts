// Two people and a third who is not concerned: a name in a message, the count on the button, the notice in the personal agent
// at both sizes, the way to the message, and a teammate's answer in a followed chat. The model is a stand-in.
import { messageBox } from "./personal-agent-fixture.ts";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const FAKE_GPT = `const real = globalThis.fetch, end = String.fromCharCode(10);
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const body = JSON.parse(init.body), all = JSON.stringify(body.input), personal = JSON.stringify(body.tools ?? []).includes("file_read");
  const order = all.includes("I am on it") ? "I am on it" : /@[^ "]+ look at the hull/.exec(all)?.[0];
  const sent = body.input.filter((x) => x.type === "function_call_output").length;
  if (personal && order && sent < 2 && !all.includes("Passed on.")) {
    const output = [{ type: "function_call", id: "fc"+sent, call_id: "c"+sent, name: sent ? "workspace_message" : "task_models", arguments: JSON.stringify(!sent ? {workspace:"team"} : { workspace: "team", model:"gpt-6.3-astra", thinking:"low", project: "Demo", card: "Repairs", words: order, text: "Please do." }), status: "completed" }];
    return new Response("data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", output, usage: { input_tokens: 1, output_tokens: 1 } } }) + end + end, { headers: { "content-type": "text/event-stream" } });
  }
  const text = personal ? "Passed on." : "Noted.";
  const events = [{ type: "response.output_text.delta", delta: text }, { type: "response.completed", response: { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }], usage: { input_tokens: 1, output_tokens: 1 } } }];
  return new Response(events.map((e) => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;

test("a teammate's name and answer reach the person in their personal agent and nobody else", async () => {
  await withTeam(
    async ({ owner, origin, project, post, browser, ann, bob, loginAs }) => {
      const card = crypto.randomUUID();
      await post(`/projects/${project}/tasks`, {
        id: card,
        name: "Repairs",
        text: "Make the repairs.",
      });
      const errors: string[] = [];
      const shot = async (page: Page, name: string) => {
        const to = process.env.NOTICE_SHOTS;
        if (!to) return;
        mkdirSync(to, { recursive: true });
        await page.screenshot({
          path: path.join(to, name + ".png") as `${string}.png`,
        });
      };
      const open = async (base: string, width: number, height: number) => {
        const page = await browser.newPage();
        page.setDefaultTimeout(15_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width, height });
        await page.goto(base + "/board/p/team?project=" + project);
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        return page;
      };
      const step = async <T>(
        page: Page,
        name: string,
        run: () => Promise<T>,
      ) => {
        try {
          return await run();
        } catch (error) {
          await shot(page, "stuck");
          throw Error(name + ": " + (error as Error).message);
        }
      };
      const says = (page: Page, selector: string, text: string) =>
        step(page, "wait for " + text, () =>
          page.waitForFunction(
            (s, t) => !!document.querySelector(s)?.textContent!.includes(t),
            {},
            selector,
            text,
          ),
        );
      const unseen = (page: Page) =>
        page.evaluate(
          async () =>
            (await (await fetch("/api/personal/notices")).json())
              .unseen as number,
        );
      const reached = (page: Page, text: string) =>
        step(page, "reach " + text, () =>
          page.waitForFunction(
            (t) => {
              const at = document.getElementById(location.hash.slice(1));
              return (
                !!at?.getClientRects().length && at.textContent!.includes(t)
              );
            },
            {},
            text,
          ),
        );

      const { here } = await (
          await fetch(owner + "/api/personal/notices?ray=team")
        ).json(),
        handle = here.find((x: { handle: string }) => /ann/i.test(x.handle))
          .handle as string;
      const page = await open(owner, 1440, 900);
      // People write to their personal agent; a name in it calls the teammate once the message is passed on.
      const beside = (await messageBox(page)) as unknown as Page;
      await beside.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await beside.waitForSelector("#chat-text", { visible: true });
      await beside.type("#chat-text", "@");
      await step(page, "offer names", () =>
        beside.waitForSelector("#mention-list [role=option]", {
          visible: true,
        }),
      );
      expect(
        await beside.$$eval("#mention-list [role=option]", (all) =>
          all.map((e) => e.textContent!),
        ),
      ).toEqual(here.map((x: { handle: string }) => x.handle));
      await beside.type("#chat-text", handle.slice(0, 2));
      await shot(page, "names-1440");
      await page.keyboard.press("Enter");
      expect(
        await beside.$eval(
          "#chat-text",
          (e) => (e as HTMLTextAreaElement).value,
        ),
      ).toBe("@" + handle + " ");
      await beside.type("#chat-text", "look at the hull");
      await beside.click("#chat-send");
      await says(beside, "#parallel-log", "Passed on.");
      await page.goto(owner + "/board/p/team");
      console.log("named with the picker: ok");

      loginAs(ann);
      const phone = await open(origin, 390, 844);
      await phone.click("#pick-btn");
      await step(phone, "count on the button", () =>
        phone.waitForSelector("[data-tree-personal] [data-notices]", {
          visible: true,
        }),
      );
      expect(
        await phone.$eval("[data-tree-personal] [data-notices]", (e) =>
          e.textContent!.trim(),
        ),
      ).toBe("1");
      await shot(phone, "button-390");
      await phone.locator("[data-tree-personal]").click();
      await phone.waitForSelector("#notice-open b", { visible: true });
      expect(await phone.$(".chat .notice-row")).toBeNull();
      await shot(phone, "voice-390");
      expect(
        await phone.$eval(
          "#chat-attach-image",
          (e) => e.getBoundingClientRect().bottom <= innerHeight,
        ),
      ).toBe(true);
      await phone.click("#notice-open");
      await says(phone, "dialog.notice-list", "Owner mentioned you");
      await phone.click("dialog.notice-list header button");
      await phone.click("[data-personal-view=text]");
      await phone.waitForSelector("#chat-text", { visible: true });
      await phone.type("#chat-text", "draft");
      await shot(phone, "text-390");
      await phone.click("#notice-open");
      await phone.waitForSelector("dialog.notice-list[open] .notice-row", {
        visible: true,
      });
      await shot(phone, "notices-390");
      expect(await unseen(phone)).toBe(1);
      await phone.click("dialog.notice-list header button");
      expect(
        await phone.$eval(
          "#chat-text",
          (e) => (e as HTMLTextAreaElement).value,
        ),
      ).toBe("draft");
      await phone.focus("#chat-text");
      for (let i = 0; i < 5; i++) await phone.keyboard.press("Backspace");
      await phone.click("#notice-open");
      await phone.click("dialog.notice-list .notice-row");
      await reached(phone, "look at the hull");
      expect(await unseen(phone)).toBe(0);
      console.log("told, opened and seen on a phone: ok");

      await phone.locator("#personal-open").click();
      await phone.locator("[data-personal-view=text]").click();
      await phone.waitForSelector("#chat-text", { visible: true });
      await phone.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await phone.type("#chat-text", "I am on it");
      await phone.click("#chat-send");
      await says(phone, "#parallel-log", "Passed on.");
      await page.bringToFront();
      await step(page, "count for the owner", () =>
        page.waitForSelector("[data-tree-personal] [data-notices]", {
          visible: true,
        }),
      );
      // While the window is closed, what has just come stands above its button.
      if (await page.$("#personal-pane.open"))
        await page.click("#personal-open");
      await step(page, "news above the button", () =>
        page.waitForSelector("#agent-news .notice-row", { visible: true }),
      );
      await says(page, "#agent-news", " wrote");
      expect(await page.$eval("#personal-open b", (e) => e.textContent)).toBe(
        "1",
      );
      await shot(page, "news-1440");
      const agent = (await messageBox(page)) as unknown as Page;
      await agent.waitForSelector("#notice-open b", { visible: true });
      expect(await agent.$(".chat .notice-row")).toBeNull();
      await shot(page, "corner-1440");
      await agent.click("#notice-open");
      await agent.locator("[data-personal-view=voice]").click();
      await agent.waitForSelector(
        ".personal-view > #notice-strip .notice-row",
        {
          visible: true,
        },
      );
      const split = (selector: string) =>
        agent.evaluate((selector) => {
          const box = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect();
          const middle = box("#notice-strip"),
            right = box(selector);
          return (
            middle.width > 0 &&
            middle.left === 0 &&
            middle.right <= right.left &&
            right.width > 0 &&
            right.right <= innerWidth &&
            !document.querySelector(".chat .notice-row")
          );
        }, selector);
      expect(await split("#voice-screen")).toBe(true);
      await shot(page, "voice-1440");
      await agent.click("[data-personal-view=text]");
      await says(agent, "#notice-strip", " wrote");
      expect(await split("#chat-compose")).toBe(true);
      expect(await split("#parallel-log")).toBe(true);
      expect(await unseen(page)).toBe(1);
      await agent.waitForSelector("#notice-reports .board-event", {
        visible: true,
        timeout: 45000,
      });
      expect(await agent.$(".chat .board-event")).toBeNull();
      await says(agent, "#notice-reports", "Ended: Demo");
      await says(agent, "#parallel-log", "look at the hull");
      await shot(page, "text-1440");
      await agent.click(".notice-all");
      await agent.waitForSelector("dialog.notice-list[open] .notice-row", {
        visible: true,
      });
      await shot(page, "all-1440");
      await agent.click("dialog.notice-list .notice-row");
      await reached(page, "I am on it");
      expect(await unseen(page)).toBe(0);
      console.log("an answer in a followed chat: ok");

      loginAs(bob);
      await phone.bringToFront();
      const other = await phone.evaluate(
        async () => (await (await fetch("/api/personal/notices")).json()).items,
      );
      expect(other).toEqual([]);
      expect(errors).toEqual([]);
    },
    {
      prepare: (dir) => {
        const fake = path.join(dir, "fake-gpt.ts");
        writeFileSync(fake, FAKE_GPT);
        return {
          BUN_OPTIONS: "--preload=" + fake,
          APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
        };
      },
    },
  );
}, 150_000);
