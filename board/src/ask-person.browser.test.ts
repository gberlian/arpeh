// Ann asks a requirement's agent to get something from Bob. He is told that Ann asks him, opens that discussion, answers beside
// it, and Ann is told. No decision is made of it. Only the model is a stand-in.
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { personalAgent } from "./personal-agent-fixture.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const WISH = "Ask Bob to invite me to the club account, I am annrows there.",
  QUESTION =
    "Please invite annrows to the club account: open Members, then press Invite.",
  ANSWER = "Which role should she get?";
const FAKE_GPT = `const real = globalThis.fetch, end = String.fromCharCode(10);
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://")) return real(input, init);
  if (!url.endsWith("/responses")) return new Response("{}", { status: 404 });
  const body = JSON.parse(init.body), all = JSON.stringify(body.input), sent = body.input.some((x) => x.type === "function_call_output");
  const asks = JSON.stringify(body.tools ?? []).includes('"ask_person"') && all.includes(${JSON.stringify(WISH)}) && !all.includes(${JSON.stringify(ANSWER)}) && !sent;
  const text = sent ? "I asked Bob to invite you." : "Noted.";
  const output = asks ? [{ type: "function_call", id: "f1", call_id: "c1", name: "ask_person", arguments: JSON.stringify({ to: "Bob", text: ${JSON.stringify(QUESTION)} }), status: "completed" }] : [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }];
  const events = [...(asks ? [] : [{ type: "response.output_text.delta", delta: text }]), { type: "response.completed", response: { status: "completed", output, usage: { input_tokens: 1, output_tokens: 1 } } }];
  return new Response(events.map((e) => "data: " + JSON.stringify(e) + end + end).join(""), { headers: { "content-type": "text/event-stream" } });
}, { preconnect() {} });`;

test("a teammate is asked by the person who wants something, answers in that discussion, and that person is told", async () => {
  await withTeam(
    async ({
      owner,
      origin,
      board,
      project,
      browser,
      ann,
      bob,
      loginAs,
      post,
    }) => {
      const errors: string[] = [];
      const shot = async (page: Page, name: string) => {
        const to = process.env.ASK_SHOTS;
        if (!to) return;
        mkdirSync(to, { recursive: true });
        await page.screenshot({
          path: path.join(to, name + ".png") as `${string}.png`,
        });
      };
      const card = crypto.randomUUID();
      await post(`/projects/${project}/tasks`, {
        id: card,
        text: "The club has an account people read.",
        name: "Club account",
      });
      const { id: chat } = await (
        await post(`/projects/${project}/topics`, { card })
      ).json();
      const wish = crypto.randomUUID(),
        turn = (id: string) => {
          try {
            return JSON.parse(
              readFileSync(
                `${board}/harness/chats/${chat}/turns/${id}.json`,
                "utf8",
              ),
            );
          } catch {
            return {};
          }
        };
      expect(
        (await ann.ask(`/chats/${chat}`, { id: wish, text: WISH })).ok,
      ).toBe(true);
      for (let i = 0; i < 150 && !turn(wish).answer; i++) {
        if (turn(wish).error) throw Error(turn(wish).error);
        await Bun.sleep(100);
      }
      expect(turn(wish).answer).toBe("I asked Bob to invite you.");

      const open = async (width: number, height: number) => {
        const page = await browser.newPage();
        page.setDefaultTimeout(15_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.setViewport({ width, height });
        await page.goto(origin + "/board/p/team");
        return page;
      };
      const notices = (page: Page) =>
        page.evaluate(async () =>
          (await fetch("/api/personal/notices")).json(),
        );
      loginAs(bob);
      const phone = await open(390, 844);
      await phone.click("#pick-btn");
      await phone.waitForSelector("[data-tree-personal]", { visible: true });
      const small = await personalAgent(phone, "text");
      await small.locator("#notice-open").click();
      await small.waitForSelector("dialog.notice-list .notice-row", {
        visible: true,
      });
      await shot(phone, "asked-390");
      // The whole question is readable, not only its first line.
      expect(
        await small.$eval(
          "dialog.notice-list .notice-row span",
          (e) =>
            e.scrollWidth <= e.clientWidth + 1 &&
            e.scrollHeight <= e.clientHeight + 1,
        ),
      ).toBe(true);
      await phone.close();

      const page = await open(1440, 900),
        agent = await personalAgent(page, "text");
      try {
        await agent.waitForSelector("#notice-strip .notice-row", {
          visible: true,
        });
        const row = await agent.$eval("#notice-strip .notice-row", (e) =>
          (e as HTMLElement).innerText.replace(/\s+/g, " "),
        );
        expect(row).toContain("Ann asks you");
        expect(row).toContain("team / Demo");
        expect(row).toContain(QUESTION);
        await shot(page, "asked-1440");
        await agent.click("#notice-strip .notice-row");
        await page.waitForSelector("#turn-" + wish, { visible: true });
        await agent.waitForSelector("[data-following]:not([hidden])", {
          visible: true,
        });
        await shot(page, "discussion-1440");
        await agent.waitForSelector(
          "#parallel-model[data-chat]:not(:disabled)",
        );
        await agent.type("#chat-text", ANSWER);
        await agent.click("#chat-send");
        await page.waitForFunction(
          (t) =>
            [...document.querySelectorAll("#parallel-log .ex")]
              .at(-1)
              ?.textContent!.includes(t),
          {},
          ANSWER,
        );
        await shot(page, "answered-1440");
        expect((await notices(page)).unseen).toBe(0);
      } catch (error) {
        await shot(page, "stuck");
        throw error;
      }
      loginAs(ann);
      const hers = await notices(page);
      expect(hers.items).toHaveLength(1);
      expect(hers.items[0]).toMatchObject({
        kind: "message",
        who: "Bob",
        text: ANSWER,
      });
      const reply = turn(hers.items[0].ids[0]);
      expect(reply).toMatchObject({ by: "Bob", follows: wish });
      expect(
        JSON.stringify(
          await (await fetch(owner + "/api/decisions?ray=team")).json(),
        ),
      ).not.toContain("annrows");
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
}, 120_000);
