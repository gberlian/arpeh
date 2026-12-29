import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const counts = (page: Page) =>
  page.$$eval(".tree-row", (rows) =>
    rows.map(
      (row) =>
        row.querySelector(".tree-name")!.textContent +
        " " +
        (row.querySelector(".tree-unread")?.textContent ?? "-"),
    ),
  );

test(
  "on a wide screen the chat stays beside the page and keeps its dragged width",
  async () =>
    withTeam(async ({ owner, browser, project }) => {
      const page = await browser.newPage();
      page.setDefaultTimeout(9000);
      // The tree takes 290 px and the personal agent 480; the page and its chat share the rest, up to 1440.
      await page.setViewport({ width: 1920, height: 900 });
      await page.goto(owner + "/board/p/team?project=" + project);
      await page.waitForSelector("#parallel-model:not(:disabled)");
      // The message box appears once the chat list has arrived.
      await page.waitForSelector("#chat-text", { visible: true });
      const look = () =>
        page.evaluate(() => {
          const box = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect();
          const left = ["#project-details", ".main-pane"]
            .map(box)
            .find((r) => r.width > 0);
          return {
            tab: document.querySelector(
              "#project-detail-tabs [aria-pressed=true]",
            )!.firstChild!.textContent,
            touching:
              Math.round(left?.right ?? 0) === Math.round(box(".chat").left),
            chat: Math.round(box(".chat").width),
            draft:
              document.querySelector<HTMLTextAreaElement>("#chat-text")!.value,
          };
        });
      await page.type("#chat-text", "draft");
      const first = await look();
      await page.waitForSelector("[data-open-list=code]", { visible: true });
      const lists = await page.$$eval(".page-facts [data-open-list]", (all) =>
        all.map((e) => (e as HTMLElement).dataset.openList!),
      );
      expect(lists).toContain("code");
      for (const list of lists) {
        await page.click(`[data-open-list=${list}]`);
        await page.waitForSelector("#list-window", { visible: true });
        await page.keyboard.press("Escape");
        await page.waitForSelector("#list-window", { hidden: true });
        expect(await look()).toEqual(first);
      }
      await page.focus("#chat-resize");
      await page.keyboard.press("ArrowLeft");
      expect((await look()).chat).toBe(first.chat + 24);
      const x = await page.$eval(
        "#chat-resize",
        (e) => e.getBoundingClientRect().left + 4,
      );
      await page.mouse.move(x, 400);
      await page.mouse.down();
      await page.mouse.move(x - 100, 400, { steps: 4 });
      await page.mouse.up();
      const dragged = (await look()).chat;
      expect(Math.abs(dragged - first.chat - 124)).toBeLessThan(3);
      await page.reload();
      await page.waitForSelector("#project-detail-tabs [aria-pressed=true]");
      expect((await look()).chat).toBe(dragged);
      // However far it is dragged, both panes stay usable.
      await page.mouse.move(1440 - dragged, 400);
      await page.mouse.down();
      await page.mouse.move(20, 400, { steps: 4 });
      await page.mouse.up();
      expect((await look()).chat).toBe(1440 - 290 - 400);
      await page.setViewport({ width: 1000, height: 800 });
      await page.waitForSelector("[data-project-detail=chat]", {
        visible: true,
      });
      await page.click("[data-project-detail=chat]");
      expect(
        await page.$eval(".main-pane", (e) => e.getClientRects().length),
      ).toBe(0);
      await Bun.sleep(2500);
    }),
  60000,
);

test(
  "the tree counts new messages until this person opens the chat",
  async () =>
    withTeam(
      async ({ owner, origin, browser, board, project, ann, loginAs }) => {
        const reply = () => {
          const id = crypto.randomUUID(),
            at = new Date().toISOString(),
            turns = board + "/harness/chats/" + project + "/turns/";
          mkdirSync(turns, { recursive: true });
          writeFileSync(
            turns + id + ".json",
            JSON.stringify({
              id,
              at,
              endedAt: at,
              text: "Hot?",
              answer: "Yes.",
            }),
          );
        };
        const visit = async (url: string) => {
          const page = await browser.newPage();
          page.setDefaultTimeout(12000);
          await page.setViewport({ width: 1440, height: 900 });
          await page.goto(url);
          await page.waitForSelector(".tree-level-2");
          return page;
        };
        loginAs(ann);
        const hers = await visit(origin + "/board/p/team"),
          his = await visit(owner + "/board/p/team");
        expect(await counts(his)).toEqual(["Team -", "Demo -"]);
        reply();
        await Bun.sleep(5);
        reply();
        await his.waitForSelector(".tree-level-2 .tree-unread");
        expect(await counts(his)).toEqual(["Team -", "Demo 2"]);
        await his.click("[data-tree-toggle=team]");
        expect(await counts(his)).toEqual(["Team 2"]);
        // With the tree closed its button carries the number.
        await his.click("#pick-btn");
        expect(
          await his.$eval("#pick-btn", (e) => e.getAttribute("aria-label")),
        ).toBe("Workspaces and projects, 2 new messages");
        await his.click("#pick-btn");
        await his.click("[data-tree-toggle=team]");
        await his.click(
          "a[data-tree=" + JSON.stringify("team/" + project) + "]",
        );
        await his.waitForFunction(
          () => !document.querySelector(".tree-unread"),
        );
        await Bun.sleep(2500);
        const device = await visit(owner + "/board/p/team");
        expect(await counts(device)).toEqual(["Team -", "Demo -"]);
        await hers.bringToFront();
        await hers.waitForSelector(".tree-unread");
        expect(await counts(hers)).toEqual(["Team -", "Demo 2"]);
        await Bun.sleep(2500);
      },
    ),
  60000,
);
