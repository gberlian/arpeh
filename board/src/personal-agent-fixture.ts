/** Opens the signed-in person's own agent as a person does. On a computer it is a page in a frame, so what a test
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

/** The only message box of a page: the personal agent's, in its window in the corner, once its conversation is open. */
export async function messageBox(page: Page): Promise<Frame> {
  await page.waitForSelector("#personal-pane iframe", { timeout: 20000 });
  if (await page.$(".board-shell:not(.agent-wide) > #personal-pane:not(.open)"))
    await page.locator("#personal-open").click();
  for (let i = 0; i < 100 && !agentFrame(page); i++) await Bun.sleep(100);
  const agent = agentFrame(page)!;
  await agent.waitForFunction(
    async () => {
      const chat =
        document.querySelector<HTMLElement>("#parallel-model")?.dataset.chat;
      return !!chat && (await fetch("/api/personal/chats/" + chat)).ok;
    },
    { timeout: 20000, polling: 300 },
  );
  // With a voice service the pane opens on Voice, which has no message box.
  await agent.locator("[data-personal-view=text]").click();
  await agent.waitForSelector("#chat-text", { visible: true, timeout: 20000 });
  return agent;
}
