import { expect, test } from "bun:test";
import path from "node:path";
import { askDecision } from "./harness/board-tools.ts";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 27 Dec: closing a window returns to the same place, also the first time after an address was opened directly.
test("closing a question opened from Needs you leaves the page where it was", async () => {
  await withTeam(async ({ owner, browser, project, board, post }) => {
    // Questions stand on the workspace page; these projects make it long enough to scroll.
    for (const title of [
      "Bread",
      "Cakes",
      "Coffee",
      "Garden",
      "Flowers",
      "Tea",
      "Fruit",
    ])
      expect(
        (
          await post("/projects", {
            id: crypto.randomUUID(),
            title,
            repository: { kind: "new" },
          })
        ).status,
      ).toBe(201);
    for (const title of ["Colour", "Size", "Shape", "Name"])
      askDecision(
        path.dirname(board),
        {
          title,
          question: "Which " + title + "?",
          options: JSON.stringify([
            { key: "a", label: "One" },
            { key: "b", label: "Another" },
          ]),
        },
        project,
      );
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.setViewport({ width: 1440, height: 500 });
    // This browser last showed the page, not the chat.
    await page.evaluateOnNewDocument(() => {
      try {
        localStorage.setItem("apetown-pane:team", "board");
      } catch {}
    });
    await page.goto(owner + "/board/p/team");
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector("#rpm [data-overview-decision]", {
      visible: true,
    });
    await Bun.sleep(900);
    const place = () =>
      page.evaluate(() =>
        Math.round(document.querySelector("#rpm")!.parentElement!.scrollTop),
      );
    await page.evaluate(() => {
      document.querySelector("#rpm")!.parentElement!.scrollTop = 90;
    });
    expect(await place()).toBe(90);
    for (const round of [1, 2]) {
      await page.$eval("#rpm [data-overview-decision]", (e) =>
        (e as HTMLElement).click(),
      );
      await page.waitForSelector("#panel", { visible: true });
      await Bun.sleep(500);
      await page.keyboard.press("Escape");
      await page.waitForSelector("#panel", { hidden: true });
      await Bun.sleep(500);
      expect([round, await place()]).toEqual([round, 90]);
    }
    // In a window too low for the question, nothing scrolls through below the bar with Submit.
    await page.setViewport({ width: 1440, height: 400 });
    await page.$eval("#rpm [data-overview-decision]", (e) =>
      (e as HTMLElement).click(),
    );
    await page.waitForSelector("#panel .dec-bar", { visible: true });
    await Bun.sleep(500);
    const bar = await page.$eval("#panel", (panel) => ({
      scrolls: panel.scrollHeight > panel.clientHeight + 40,
      below: Math.round(
        panel.getBoundingClientRect().bottom -
          panel.querySelector(".dec-bar")!.getBoundingClientRect().bottom,
      ),
    }));
    expect(bar.scrolls).toBe(true);
    expect(bar.below).toBeLessThanOrEqual(1);
  });
}, 60_000);
