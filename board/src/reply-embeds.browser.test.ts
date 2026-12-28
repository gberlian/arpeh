import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "bun:test";
import type { Page } from "puppeteer-core";
import { showMessages, withTeam } from "./shared-chat-fixture.ts";

const chat = randomUUID(),
  turn = randomUUID(),
  link = "/board/p/hidden#turn-" + turn,
  answer = [
    "The oven is **ready**.",
    "",
    "Order a lamp today.",
    "",
    "The door closes well and the seal is new. ".repeat(40).trim(),
  ].join("\n");
const shots = process.env.EMBED_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, name + ".png") });
};
const frames = (page: Page) =>
  page.$$eval(".reply-embed", (all) =>
    all.map((box) => ({
      open: (box as HTMLDetailsElement).open,
      head: box.querySelector(".doc-embed-name")!.textContent!,
      body: box.querySelector(".doc-embed-body")!.textContent!.trim(),
    })),
  );

test("replies of another chat stand in a message, from the saved words and only for readers who may open it", async () => {
  await withTeam(
    async ({ dir, project, browser, owner, origin, post, ann, loginAs }) => {
      const id = randomUUID(),
        text = [
          "Look at this:",
          "",
          "![[" + link + '#"Order a lamp"]]',
          "",
          "![[" + link + "]]",
          "",
          "![[" + link + '#"Order two lamps"]]',
        ].join("\n");
      expect(
        (await post("/projects/" + project + "/chat", { id, text })).status,
      ).toBeLessThan(300);
      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(owner + "/board/p/team?project=" + project);
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".reply-embed .doc-embed-name b").length ===
          3,
      );
      const [part, whole, lost] = await frames(page);
      expect(part).toMatchObject({ open: true, body: "Order a lamp today." });
      expect(part!.head).toContain("hidden");
      expect(whole).toMatchObject({ open: false, body: "" });
      expect(lost!.body).toBe("The passage named here is not in that reply.");
      await shot(page, "folded-wide");
      await page.evaluate(() =>
        document
          .querySelectorAll<HTMLElement>(".reply-embed > summary")[1]!
          .click(),
      );
      await page.waitForFunction(() =>
        document
          .querySelectorAll(".reply-embed")[1]!
          .textContent!.includes("The oven is ready."),
      );
      await shot(page, "unfolded-wide");
      // The frame's link opens the original in this page, and Back returns.
      await page.evaluate(() => {
        (window as any).samePage = true;
        document
          .querySelector<HTMLElement>(
            "#parallel-chat-log .reply-source, .reply-embed .reply-source",
          )!
          .click();
      });
      await page.waitForSelector("[id='turn-" + turn + "']");
      expect(await page.evaluate(() => (window as any).samePage)).toBe(true);

      // A selected part goes into the message box of the chat the person picks.
      await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await page.$$eval(".msg[data-quote-part=reply] p", (all) => {
        const words = [...all].find((p) =>
          p.textContent!.includes("lamp"),
        )!.firstChild!;
        getSelection()!.setBaseAndExtent(words, 0, words, 12);
      });
      await page.waitForSelector("#quote-elsewhere", { visible: true });
      await shot(page, "selected-wide");
      await page.click("#quote-elsewhere");
      await page.waitForSelector(".reply-pick[open]");
      await shot(page, "pick-wide");
      await page.type(".reply-pick input", "demo");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        document
          .querySelector("#chat-replies .doc-embed-body")
          ?.textContent!.includes("Order a lamp today."),
      );
      expect(new URL(page.url()).pathname).toBe("/board/p/team");
      expect(await page.$eval("#chat-text", (e: any) => e.value)).toContain(
        link + '#"Order a lamp"]]',
      );
      await shot(page, "preview-wide");
      await page.setViewport({
        width: 390,
        height: 844,
        isMobile: true,
        hasTouch: true,
      });
      await Bun.sleep(600);
      await shot(page, "preview-phone");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await page.close();

      // The other chat holds only where the passage stands.
      const chats = path.join(dir, "workspaces/team/.board/harness/chats"),
        saved = readdirSync(chats)
          .map((name) => path.join(chats, name, "turns", id + ".json"))
          .flatMap((file) => {
            try {
              return [JSON.parse(readFileSync(file, "utf8")).text as string];
            } catch {
              return [];
            }
          });
      expect(saved).toHaveLength(1);
      expect(saved[0]).toContain(link + "#L3-L3]]");
      expect(saved[0]).not.toContain("lamp");

      loginAs(ann);
      const hers = await browser.newPage();
      hers.setDefaultTimeout(15000);
      await hers.setViewport({ width: 1440, height: 900 });
      await hers.goto(origin + "/board/p/team?project=" + project);
      await hers.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await showMessages(hers, "all");
      await hers.waitForFunction(
        () => document.querySelectorAll(".reply-embed.broken").length === 3,
      );
      for (const frame of await frames(hers))
        expect(frame.body).toBe("You do not have access to this reply.");
      expect(await hers.content()).not.toContain("Order a lamp");
      await shot(hers, "no-access-wide");
    },
    {
      prepare: (dir) => {
        const hidden = path.join(dir, "workspaces", "hidden"),
          folder = path.join(hidden, ".board/harness/chats", chat);
        mkdirSync(path.join(folder, "turns"), { recursive: true });
        writeFileSync(path.join(hidden, "GOALS.md"), "# hidden");
        writeFileSync(
          path.join(folder, "chat.json"),
          JSON.stringify({ id: chat, workspace: true, title: "hidden" }),
        );
        writeFileSync(
          path.join(folder, "turns", turn + ".json"),
          JSON.stringify({
            id: turn,
            text: "How is the oven?",
            at: "2026-12-01T10:00:00.000Z",
            endedAt: "2026-12-01T10:01:00.000Z",
            answer,
          }),
        );
        return {};
      },
    },
  );
}, 180_000);
