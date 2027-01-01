/** Owner 24 Dec: 'Waiting · starts when the board has restarted' told a teammate nothing. */
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { holdTurns } from "./harness/restart-hold.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = process.env.UPDATE_SHOTS;
test(
  "a message sent during a board update says it is saved and starts by itself",
  async () =>
    withTeam(
      async ({
        ann,
        browser,
        origin,
        dir,
        project,
        post,
        loginAs,
        restart,
      }) => {
        const card = crypto.randomUUID();
        await post("/projects/" + project + "/tasks", {
          id: card,
          name: "Shop sign",
          text: "The sign is painted",
        });
        const chat = (await post("/projects/" + project + "/topics", {
          card,
        }).then((r) => r.json())) as { id: string };
        loginAs(ann);
        const tab = await browser.newPage(),
          errors: string[] = [];
        tab.setDefaultTimeout(15_000);
        tab.on("pageerror", (e) => errors.push(String(e)));
        await tab.setViewport({ width: 1280, height: 800 });
        await tab.goto(
          origin + "/board/p/team?project=" + project + "&card=" + card,
          { waitUntil: "domcontentloaded" },
        );
        await tab.waitForSelector("#parallel-model:not(:disabled)");
        // The branch's chat has opened: what is typed now belongs to it.
        await tab.waitForFunction(() =>
          new URL(location.href).searchParams.get("topic"),
        );
        await tab.waitForSelector("#chat-text:not(:disabled)", {
          visible: true,
        });
        await tab.evaluate(() => {
          (window as any).samePage = true;
        });
        holdTurns(path.join(dir, "workspaces"), 60_000);
        await tab.type("#chat-text", "Is my message safe?");
        await tab.keyboard.press("Enter");
        const line = await tab.waitForSelector(
          "[data-waiting-turn] .turn-waiting",
          { visible: true },
        );
        await tab.waitForFunction(
          () =>
            document.querySelector("[data-waiting-turn] .turn-waiting")
              ?.textContent ===
            "The board is updating. Your message is saved and will start by itself.",
        );
        expect(line).toBeTruthy();
        if (shots) {
          mkdirSync(shots, { recursive: true });
          await tab.screenshot({ path: path.join(shots, "waiting.png") });
        }
        await restart();
        await tab.waitForFunction(
          () =>
            !document.querySelector("[data-waiting-turn]") &&
            document
              .querySelector("#parallel-log, #log, body")!
              .textContent!.includes("answered by backup"),
        );
        expect(await tab.evaluate(() => (window as any).samePage)).toBe(true);
        const view = (await ann
          .ask("/chats/" + chat.id)
          .then((r) => r.json())) as any;
        expect(view.turns.map((t: any) => t.text)).toEqual([
          "Is my message safe?",
        ]);
        expect(view.restartWait).toBe(false);
        expect(errors).toEqual([]);
      },
      {
        prepare: (dir) => {
          // Only the stand-in Claude may answer; nothing reaches ChatGPT.
          writeFileSync(
            path.join(dir, "workspaces", "team", ".board", "harness.json"),
            JSON.stringify({
              provider: "claude",
              auth: "oauth",
              model: "claude-opus-5-6",
              effort: "high",
              workflow: "delivery",
            }),
          );
          const block = path.join(dir, "block.ts");
          writeFileSync(
            block,
            'const real = globalThis.fetch; globalThis.fetch = Object.assign(async (input, init) => { if (/openai[.]com|chatgpt[.]com/.test(String(input?.url ?? input))) throw Error("blocked in tests"); return real(input, init); }, { preconnect() {} });',
          );
          return { BUN_OPTIONS: "--preload=" + block };
        },
      },
    ),
  60_000,
);
