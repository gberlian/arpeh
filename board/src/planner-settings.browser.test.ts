import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

test("planner starts without a services button and dismisses New chat and Manage subscriptions only on outside clicks", async () => {
  await withTeam(async ({ owner, browser, dir, board }) => {
    // The delivery workspace has no New chat button. Open a regular planner.
    const config = await Bun.file(board + "/harness.json").json();
    delete config.workflow;
    const root = dir + "/workspaces/planner";
    await Bun.write(root + "/GOALS.md", "# Planner");
    await Bun.write(root + "/.board/harness.json", JSON.stringify(config));
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.setViewport({ width: 1320, height: 820 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(owner + "/board/p/planner?tasks=1");
    const dismiss = async (button: string, id: string) => {
      await page.waitForSelector(button, { visible: true });
      await page.click(button);
      await page.click(`#${id}[open] h2`);
      expect(await page.$eval("dialog[open]", (d) => d.id)).toBe(id);
      await page.mouse.click(6, 6);
      expect(await page.$("dialog[open]")).toBeNull();
    };
    await dismiss("#new-chat", "new-chat-dialog");
    await page.click("[data-place=settings]");
    await dismiss("[data-open-subscriptions]", "subscriptions-dialog");
    expect(errors).toEqual([]);
  });
}, 40000);
