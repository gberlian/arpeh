import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";
import {
  sessionPath,
  terminalTool,
  workerChannel,
} from "./harness/interactive";
test("owner follows interactive output, takes over and cancels in Turn details", async () => {
  await withTeam(
    async ({ board, agent, ann, owner, browser }) => {
      const id = crypto.randomUUID(),
        turns = path.join(board, "harness", "chats", agent.id, "turns");
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({
          id,
          at: new Date().toISOString(),
          text: "Test script",
          ownerAccess: true,
          pid: process.pid,
          model: "test",
        }),
      );
      const tool = terminalTool(
        sessionPath(path.dirname(path.dirname(board)), "team", agent.id, id),
        process.cwd(),
      );
      try {
        await tool.call({
          action: "start",
          command: `printf 'Wrong account. Retry?';read x;printf '\nOTP: ';read y`,
        });
        expect(
          (
            await ann.ask(`/chats/${agent.id}/turns/${id}`, {
              terminal: { action: "read" },
            })
          ).status,
        ).toBe(403);
        const tab = await browser.newPage();
        tab.on("pageerror", (e) => console.error(String(e)));
        await tab.setViewport({ width: 1360, height: 900 });
        await tab.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        const button = `#turn-${id} button[data-chat-turn]`;
        await tab.waitForSelector(button, { timeout: 30000 });
        await tab.$eval(button, (e) => (e as HTMLElement).click());
        const shows = (s: string) =>
          tab.waitForFunction(
            (t) =>
              document
                .querySelector("[data-terminal]")
                ?.textContent?.includes(t),
            { timeout: 15000 },
            s,
          );
        const click = (s: string) =>
          tab.evaluate(
            (t) =>
              Array.from(
                document.querySelectorAll<HTMLButtonElement>(
                  "[data-terminal] button",
                ),
              )
                .find((b) => b.textContent === t)!
                .click(),
            s,
          );
        await shows("Wrong account");
        await click("Take over");
        await shows("Send line");
        await tab.type("[data-terminal] input", "yes");
        await click("Send line");
        await shows("Private sign-in");
        if (process.env.SHOT_DIR)
          await tab.screenshot({
            path: process.env.SHOT_DIR + "/terminal.png",
          });
        await click("Cancel script");
        await shows("Cancelled");
        await tab.close();
      } finally {
        tool.close();
      }
    },
    { prepare: workerChannel },
  );
}, 160000);
