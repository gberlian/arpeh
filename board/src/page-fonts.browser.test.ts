import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

// 28 Dec: while Google's fonts did not answer, every board page stayed empty.
test("a board page is drawn while Google's fonts do not answer", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const page = await browser.newPage();
    let held = 0;
    page.setDefaultTimeout(9000);
    await page.setViewport({ width: 1280, height: 860 });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url().includes("fonts.googleapis.com")) held++;
      else void request.continue();
    });
    await page.goto(owner + "/board/p/team?project=" + project, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector(".tree-row", { visible: true });
    expect(held).toBeGreaterThan(0);
  });
}, 60000);
