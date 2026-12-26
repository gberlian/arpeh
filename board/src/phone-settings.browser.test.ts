import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

// 26 Dec: on a phone the handle of the personal settings covered the first letters of the line at the bottom.
test("on a phone the personal settings open from the foot of the tree and nothing covers the page", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    for (const [width, height] of [
      [390, 844],
      [320, 668],
    ] as const) {
      await page.setViewport({ width, height });
      await page.goto(owner + "/board/p/team?project=" + project, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("[data-project-detail=documents]", {
        visible: true,
      });
      await Bun.sleep(1200);
      const handle = "#personal-sidebar-toggle";
      expect(await page.$eval(handle, (e) => e.getClientRects().length)).toBe(
        0,
      );
      await page.click("#pick-btn");
      await page.waitForSelector(handle, { visible: true });
      await Bun.sleep(300);
      expect(
        await page.$eval(handle, (e) => {
          const at = e.getBoundingClientRect(),
            tree = document
              .getElementById("board-tree")!
              .getBoundingClientRect();
          return (
            at.left >= tree.left &&
            at.right <= tree.right &&
            at.bottom <= tree.bottom
          );
        }),
      ).toBe(true);
      await page.click(handle);
      await page.waitForSelector("#personal-sidebar", { visible: true });
      await page.click(handle);
      await page.waitForSelector("#personal-sidebar", { hidden: true });
      await page.keyboard.press("Escape");
      await page.waitForSelector(handle, { hidden: true });
    }
    await Bun.sleep(1500);
  });
}, 120000);
