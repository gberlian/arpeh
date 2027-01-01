import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture";

// The "Assign to" bar loads after the question is drawn; arriving late it pushed the answers away from under a click.
test("the answers stay put while the assignment bar loads", async () => {
  await withTeam(async ({ owner, browser, board, project, post, claude }) => {
    await post("/chats/" + project + "/model", {
      model: claude,
      effort: "high",
    });
    const dir = board + "/../decisions/pending/";
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      dir + "look.json",
      JSON.stringify({
        id: "look",
        title: "Which look?",
        createdAt: "2026-12-01T10:00:00Z",
        question: "Pick one",
        options: [{ key: "a", label: "A" }],
        allowNote: true,
        project,
        chat: project,
      }),
    );
    const page = await browser.newPage();
    let held: import("puppeteer-core").HTTPRequest[] = [],
      holding = true;
    await page.setRequestInterception(true);
    page.on(
      "request",
      (r) =>
        void (holding && r.url().includes("/assignments")
          ? held.push(r)
          : r.continue()),
    );
    for (const [width, height] of [
      [1440, 900],
      [390, 800],
    ]) {
      holding = true;
      await page.setViewport({ width, height });
      await page.goto(owner + "/board/p/team?decision=look", {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("#card-decision-form input[value=a]", {
        visible: true,
      });
      await Bun.sleep(300);
      const spot = () =>
        page.$eval("#card-decision-form input[value=a]", (e) =>
          Math.round(e.getBoundingClientRect().y),
        );
      const early = await spot();
      holding = false;
      for (const r of held.splice(0)) await r.continue();
      await page.waitForSelector(".assign-picker select:enabled");
      expect(await spot()).toBe(early);
    }
  });
}, 90000);
