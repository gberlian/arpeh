/** Opens the signed-in person's own agent as a person does. On a wide screen it is in the pane at the right, so what a test
 * looks for or presses goes there; everything else, such as screenshots and the keyboard, stays with the page. */
import type { Frame, Page } from "puppeteer-core";

const INSIDE = new Set([
  "$",
  "$$",
  "$eval",
  "$$eval",
  "evaluate",
  "waitForSelector",
  "waitForFunction",
  "click",
  "type",
  "select",
  "focus",
  "tap",
  "hover",
  "locator",
]);
export const agentFrame = (page: Page): Frame | undefined =>
  page.frames().find((frame) => frame.url().includes("beside=1"));

export async function personalAgent(
  page: Page,
  view: "voice" | "text" = "voice",
): Promise<Page> {
  await page.locator("[data-tree-personal]").click();
  if (await page.$("#personal-pane iframe"))
    for (let i = 0; i < 100 && !agentFrame(page); i++) await Bun.sleep(100);
  const agent = new Proxy(page, {
    get(target, key) {
      const from = ((INSIDE.has(String(key)) && agentFrame(target)) ||
        target) as any;
      const value = from[key];
      return typeof value === "function" ? value.bind(from) : value;
    },
  });
  await agent.locator("[data-personal-view=" + view + "]").click();
  return agent;
}
