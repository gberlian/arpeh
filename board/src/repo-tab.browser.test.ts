import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

// 26 Dec: a new project's Repo tab showed only the browser's own words 'signal timed out', with no way to ask again.
test("a Repo tab the board does not answer says so in plain words and loads on Retry", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.setViewport({ width: 1920, height: 900 });
    let held = true;
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (held && request.url().endsWith("/" + project + "/code")) return;
      void request.continue().catch(() => {});
    });
    await page.goto(owner + "/board/p/team?project=" + project, {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector("[data-open-list=code]", { visible: true });
    await Bun.sleep(1500);
    await page.click("[data-open-list=code]");
    await page.waitForSelector("#project-details [data-detail-retry]", {
      visible: true,
    });
    expect(
      await page.$eval("#project-details .bad > span", (e) => e.textContent),
    ).toBe("The board is taking too long to answer.");
    held = false;
    await page.click("#project-details [data-detail-retry]");
    await page.waitForSelector("#project-details .repo-facts", {
      visible: true,
    });
    expect(await page.$("#project-details [data-detail-retry]")).toBeNull();
  });
}, 120000);
