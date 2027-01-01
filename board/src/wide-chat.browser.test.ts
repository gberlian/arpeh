import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const counts = (page: Page) =>
  page.$$eval(
    ".tree-level-1:has(.tree-name), .tree-level-2:has(.tree-name)",
    (rows) =>
      rows.map(
        (row) =>
          row.querySelector(".tree-name")!.textContent +
          " " +
          (row.querySelector(".tree-unread")?.textContent ?? "-"),
      ),
  );

test(
  "a project opens on its page, its lists and earlier messages open from it, and it has no message box of its own",
  async () =>
    withTeam(async ({ owner, browser, project }) => {
      const page = await browser.newPage();
      page.setDefaultTimeout(9000);
      const look = () =>
        page.evaluate(() =>
          [
            ".main-pane",
            "#parallel-log",
            "#chat-compose",
            "#project-detail-tabs",
          ].map((s) => document.querySelector(s)!.getClientRects().length > 0),
        );
      for (const width of [1920, 1000]) {
        await page.setViewport({ width, height: 900 });
        await page.goto(owner + "/board/p/team?project=" + project);
        await page.locator(".page-tools:not([open]) > summary").click();
        await page.waitForSelector("[data-open-list=code]", { visible: true });
        expect(await look()).toEqual([true, false, false, false]);
        const lists = await page.$$eval(".page-facts [data-open-list]", (all) =>
          all.map((e) => (e as HTMLElement).dataset.openList!),
        );
        // Nobody talks to a project, only to its branches.
        expect(lists).not.toContain("messages");
        for (const list of lists) {
          await page.click(`[data-open-list=${list}]`);
          await page.waitForSelector("#list-window", { visible: true });
          await page.keyboard.press("Escape");
          await page.waitForSelector("#list-window", { hidden: true });
          expect(await look()).toEqual([true, false, false, false]);
        }
      }
      await Bun.sleep(2500);
    }),
  60000,
);

test(
  "the tree counts new messages until this person opens the project",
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
        // Its page shows what its replies did, so opening it is enough.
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
