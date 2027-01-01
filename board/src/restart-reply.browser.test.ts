import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openLog, withTeam } from "./shared-chat-fixture.ts";

// Owner 24 Dec: a board update neither waits for a running reply nor cuts it off.
test.skipIf(process.platform !== "darwin")(
  "a running reply and its open terminal go on across a board restart",
  () =>
    withTeam(
      async ({ owner, browser, project, board, dir, post, restart }) => {
        const chat = (
            await (await post("/projects/" + project + "/enable", {})).json()
          ).id as string,
          turns = path.join(board, "harness", "chats", chat, "turns"),
          saved = (id: string) =>
            JSON.parse(readFileSync(path.join(turns, id + ".json"), "utf8")),
          first = randomUUID(),
          second = randomUUID();
        const ended = async (id: string) => {
          for (let i = 0; i < 300; i++) {
            const view = (await (
                await fetch(owner + "/api/rays/team/chats/" + chat)
              ).json()) as any,
              turn = view.turns.find((t: any) => t.id === id);
            if (turn?.answer || turn?.error) return [turn.answer, turn.error];
            await Bun.sleep(100);
          }
          throw Error("No reply");
        };
        expect(
          (
            await post("/chats/" + chat, {
              id: first,
              text: "Run the greeting",
            })
          ).ok,
        ).toBe(true);
        const page = await browser.newPage(),
          errors: string[] = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        page.setDefaultTimeout(20000);
        await page.setViewport({ width: 1360, height: 900 });
        await page.goto(owner + "/board/p/team?project=" + project, {
          waitUntil: "domcontentloaded",
        });
        // The message list is closed at first; a hidden terminal takes no typing.
        await openLog(page);
        const shows = (text: string) =>
          page.waitForFunction(
            (text) =>
              document
                .querySelector("[data-terminal]")
                ?.textContent?.includes(text),
            {},
            text,
          );
        const click = (text: string) =>
          page.waitForFunction(
            (text) => {
              const buttons = document.querySelectorAll<HTMLButtonElement>(
                "[data-terminal] button",
              );
              const button = [...buttons].find((b) => b.textContent === text);
              button?.click();
              return !!button;
            },
            {},
            text,
          );
        await shows("Your name?");
        expect(
          (
            await post("/chats/" + chat, {
              id: second,
              text: "Then say goodbye",
              queue: true,
            })
          ).ok,
        ).toBe(true);

        const update = Bun.spawn(
          [
            process.execPath,
            fileURLToPath(new URL("./wait-idle.ts", import.meta.url)),
            "--port",
            new URL(owner).port,
            "--timeout",
            "6",
            "--hold",
            "--root",
            path.dirname(path.dirname(board)),
          ],
          { stdout: "pipe", stderr: "inherit" },
        );
        const said = await new Response(update.stdout).text();
        console.log(said.trim());
        expect(await update.exited).toBe(0);
        expect(said).toContain("1 running turn(s) go on across the restart");
        const pid = saved(first).pid;
        await restart();

        await click("Take over");
        await shows("Send line");
        await page.type("[data-terminal] input", "Ada");
        await click("Send line");
        expect(await ended(first)).toEqual([
          "The script has its answer.",
          undefined,
        ]);
        expect(saved(first).pid).toBe(pid);
        expect(readFileSync(path.join(dir, "greeted"), "utf8").trim()).toBe(
          "Ada",
        );
        // The message that waited starts once, and nothing is resumed a second time.
        expect(await ended(second)).toEqual(["Goodbye.", undefined]);
        await Bun.sleep(6000);
        expect(
          readdirSync(turns)
            .filter((file) => file.endsWith(".json") && file.length === 41)
            .sort(),
        ).toEqual([first + ".json", second + ".json"].sort());
        expect(errors).toEqual([]);
        await page.close();
      },
      {
        prepare: (dir) => ({
          TERMINAL_SCRIPT:
            "printf " +
            JSON.stringify("Your name? ") +
            "; read name; echo $name >> " +
            JSON.stringify(path.join(dir, "greeted")) +
            "; echo Done",
          BUN_OPTIONS:
            "--preload=" +
            fileURLToPath(new URL("./terminal-fixture.ts", import.meta.url)),
        }),
      },
    ),
  150_000,
);
