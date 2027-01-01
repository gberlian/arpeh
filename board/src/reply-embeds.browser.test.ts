import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "bun:test";
import type { Page } from "puppeteer-core";
import { openLog, showMessages, withTeam } from "./shared-chat-fixture.ts";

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

const prepare = (dir: string) => {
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
};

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
      await openLog(page);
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

      // A selected part goes to the personal agent, with the place it was taken from.
      await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await page.$$eval(".msg[data-quote-part=reply] p", (all) => {
        const words = [...all].find((p) =>
          p.textContent!.includes("lamp"),
        )!.firstChild!;
        getSelection()!.setBaseAndExtent(words, 0, words, 12);
      });
      await page.waitForSelector("#quote-selection", { visible: true });
      await shot(page, "selected-wide");
      await page.click("#quote-selection");
      const agent = (await (await page.waitForSelector(
        "#personal-pane iframe",
      ))!.contentFrame())!;
      await agent.waitForFunction(() =>
        document
          .querySelector("#chat-quotes")!
          .textContent!.includes("Order a lamp"),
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
      await openLog(hers);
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
      prepare,
    },
  );
}, 180_000);

test("a person puts a reply, or a chosen part of it, into a branch and keeps the draft there", async () => {
  await withTeam(
    async ({ dir, project, browser, owner, post, claude }) => {
      const card = randomUUID(),
        base = "/projects/" + project;
      expect(
        (await post(base + "/tasks", { id: card, text: "Door colours" }))
          .status,
      ).toBe(201);
      const topic = (await (await post(base + "/topics", { card })).json())
        .id as string;
      await post("/chats/" + topic + "/model", {
        model: claude,
        effort: "high",
      });
      const page = await browser.newPage();
      page.setDefaultTimeout(10000);
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(
        owner + "/board/p/team?project=" + project + "&card=" + card,
      );
      await page.waitForSelector("#chat-text:not(:disabled)", {
        visible: true,
      });
      await page.focus("#chat-text");
      await page.keyboard.sendCharacter("Keep this draft");

      const reply = "[id='turn-" + turn + "'] .msg[data-quote-part=reply]";
      const original = async () => {
        await page.goto(owner + link);
        await page.waitForSelector(reply, { visible: true });
        await page.waitForFunction(() =>
          document.body.textContent!.includes("Demo"),
        );
      };
      const pick = async () => {
        await page.waitForSelector(".reply-pick-list button", {
          visible: true,
        });
        const offered = await page.$$eval(".reply-pick-list button", (all) =>
          all.map((button) => button.firstChild!.textContent),
        );
        // Only a branch has a message box, so a project or a workspace is not offered.
        expect(offered).toEqual(["Door colours"]);
        await shot(page, "picker-wide");
        await page.click(".reply-pick-list button");
      };
      const shown = (count: number) =>
        page.waitForFunction(
          (count) =>
            document.querySelectorAll(
              "#chat-replies .reply-embed .doc-embed-name b",
            ).length === count,
          {},
          count,
        );

      await original();
      await page.$$eval(reply + " p", (all) => {
        const words = [...all].find((p) =>
          p.textContent!.includes("lamp"),
        )!.firstChild!;
        getSelection()!.setBaseAndExtent(words, 0, words, 12);
      });
      await page.waitForSelector("#quote-elsewhere", { visible: true });
      await page.click("#quote-elsewhere");
      await pick();
      await shown(1);
      expect(new URL(page.url()).searchParams.get("card")).toBe("door-colours");
      expect((await frames(page)).at(-1)).toMatchObject({
        open: true,
        body: "Order a lamp today.",
      });

      await original();
      await page.waitForSelector(".reply-elsewhere", { visible: true });
      await page.click(".reply-elsewhere");
      await pick();
      await shown(2);
      await shot(page, "branch-draft-wide");
      await page.click("#chat-send");
      await page.waitForFunction(
        () =>
          document.querySelectorAll(
            "#parallel-log .reply-embed .doc-embed-name b",
          ).length === 2,
      );
      // The answer is saved before the board goes, so nothing is written into a removed folder.
      await page.waitForFunction(() =>
        document
          .querySelector("#parallel-log")!
          .textContent!.includes("answered by backup"),
      );
      const turns = path.join(
          dir,
          "workspaces/team/.board/harness/chats",
          topic,
          "turns",
        ),
        saved = readdirSync(turns)
          .filter((name) => name.endsWith(".json"))
          .map(
            (name) =>
              JSON.parse(readFileSync(path.join(turns, name), "utf8")).text,
          )
          .filter(Boolean);
      expect(saved).toEqual([
        [
          "Keep this draft",
          "![[" + link + "#L3-L3]]",
          "![[" + link + "]]",
        ].join("\n\n"),
      ]);
    },
    { prepare },
  );
}, 180_000);
