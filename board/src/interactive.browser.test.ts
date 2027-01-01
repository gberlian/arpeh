import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";
import {
  sessionPath,
  terminalTool,
  workerChannel,
} from "./harness/interactive";
test("owner follows interactive output, takes over and cancels inline in chat", async () => {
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
      const calls = ["start", "read", "read"].map((action, i) =>
        JSON.stringify({
          kind: "start",
          id: "call" + i,
          step: i,
          name: "interactive",
          title: "Check account",
          at: new Date().toISOString(),
          input: { action },
        }),
      );
      writeFileSync(path.join(turns, id + ".jsonl"), calls.join("\n") + "\n");
      const tool = terminalTool(
        sessionPath(path.dirname(path.dirname(board)), "team", agent.id, id),
        process.cwd(),
      );
      try {
        await tool.call({
          action: "start",
          command: `printf 'Wrong account. Retry?';read x;printf '\nhttps://example.org/login OTP: ';read y`,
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
        if (process.env.TERMINAL_BOARD) {
          const bundle = await fetch(
            process.env.TERMINAL_BOARD + "/board/client/workspace.js",
          );
          expect(bundle.ok).toBe(true);
          const body = await bundle.text();
          await tab.setRequestInterception(true);
          tab.on("request", (r) => {
            if (r.url().includes("/board/client/workspace.js"))
              void r.respond({
                status: 200,
                contentType: "text/javascript",
                body,
              });
            else void r.continue();
          });
        }
        await tab.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await tab.locator(".page-tools:not([open]) > summary").click();
        await tab.locator("[data-open-list=messages]").click();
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
        // Every tool call keeps its row, a status poll too; only the starting one has the terminal.
        expect(
          await tab.$$eval("#parallel-log .tstep", (steps) =>
            steps.map((step) => [
              step.querySelectorAll(".trow").length,
              step.querySelectorAll("[data-terminal]").length,
            ]),
          ),
        ).toEqual([
          [1, 1],
          [1, 0],
          [1, 0],
        ]);
        await click("Take over");
        await shows("Send line");
        await tab.type("[data-terminal] input", "yes");
        await click("Send line");
        await shows("Private sign-in");
        for (const width of [1360, 390]) {
          await tab.setViewport({ width, height: 844 });
          await Bun.sleep(1200);
          expect(
            await tab.$$eval(
              "#parallel-log [data-terminal]",
              (els) => els.length,
            ),
          ).toBe(1);
          expect(
            await tab.$eval("[data-terminal]", (el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width > 240 &&
                r.right <= innerWidth &&
                r.bottom <= innerHeight &&
                document.documentElement.scrollWidth <= innerWidth &&
                el.querySelector("a")?.rel.includes("noreferrer")
              );
            }),
          ).toBe(true);
          if (process.env.SHOT_DIR)
            await tab.screenshot({
              path: process.env.SHOT_DIR + `/terminal-${width}.png`,
            });
        }
        await tab.type("[data-terminal] input", "fake-pin");
        await Bun.sleep(1100);
        expect(
          await tab.$eval(
            "[data-terminal] input",
            (el) => (el as HTMLInputElement).value,
          ),
        ).toBe("fake-pin");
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
