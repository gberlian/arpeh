import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withTeam } from "./shared-chat-fixture";

const shots = process.env.SLEEP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

test(
  "a reply goes on after the computer slept and says so, and a model silent while it is awake is stopped and another one answers",
  () =>
    withTeam(
      async ({ owner, browser, project, board, dir, post }) => {
        // Both sleeps together are longer than the turn may take.
        writeFileSync(
          path.join(board, "settings.json"),
          JSON.stringify({ maxTurnMinutes: 30 }),
        );
        const chat = await post("/projects/" + project + "/enable", {}).then(
          (r) => r.json(),
        );
        const ask = async (text: string) => {
          const id = randomUUID();
          expect((await post("/chats/" + chat.id, { id, text })).ok).toBe(true);
          for (let i = 0; i < 300; i++) {
            const { turns } = (await (
                await fetch(owner + "/api/rays/team/chats/" + chat.id)
              ).json()) as any,
              turn = turns.find((t: any) => t.id === id);
            if (turn?.answer || turn?.error) return turn;
            await Bun.sleep(100);
          }
          throw Error("No reply to " + text);
        };
        const slept = await ask("Save the note, then report");
        expect([slept.answer, slept.error]).toEqual([
          "The note is saved.",
          undefined,
        ]);
        expect(readFileSync(path.join(dir, "saved"), "utf8")).toBe("saved\n");
        expect(slept.asleep.again).toBe(1);
        const silent = await ask("Say nothing");
        // The silence ends that model's try; another model gives the answer and the chat says why.
        expect(silent.error).toBeUndefined();
        expect(silent.answer).toBe("The backup answers.");
        expect(silent.model).toBe("gpt-6.3-sol");
        expect(silent.switched?.down?.why).toContain("no data");
        expect(silent.asleep).toBeUndefined();

        const errors: string[] = [];
        for (const [name, width, height] of [
          ["desktop", 1440, 900],
          ["phone", 390, 844],
        ] as const) {
          const page = await browser.newPage();
          page.on("pageerror", (e) => errors.push(String(e)));
          await page.setViewport({ width, height });
          await page.goto(
            owner + "/board/p/team?project=" + project + "#turn-" + slept.id,
            { waitUntil: "domcontentloaded" },
          );
          const line = await page.waitForSelector(
            "#turn-" + slept.id + " [data-turn-asleep]",
            { timeout: 20_000 },
          );
          expect(await line!.evaluate((e) => e.textContent)).toMatch(
            /^The (Mac|computer) was asleep for 40 min during this reply[.] That time does not count towards its limits[.] The step it interrupted was asked again; nothing already done was repeated[.]$/,
          );
          expect(await page.$$("[data-turn-asleep]")).toHaveLength(1);
          await Bun.sleep(1500);
          if (shots)
            await page.screenshot({
              path: path.join(shots, name + ".png") as `${string}.png`,
            });
          await page.click("#turn-" + slept.id + " button[data-chat-turn]");
          const detail = await page.waitForSelector(
            "#pbody [data-turn-asleep]",
            { timeout: 20_000 },
          );
          expect(await detail!.evaluate((e) => e.textContent)).toContain(
            "was asleep for 40 min",
          );
          await Bun.sleep(1500);
          if (shots)
            await page.screenshot({
              path: path.join(shots, name + "-details.png") as `${string}.png`,
            });
          await Bun.sleep(1500);
          await page.close();
        }
        expect(errors).toEqual([]);
      },
      {
        gpt: ["gpt-6.3-sol"],
        prepare: (dir) => ({
          SLEEP_DIR: dir,
          BUN_OPTIONS:
            "--preload=" +
            fileURLToPath(new URL("./sleep-fixture.ts", import.meta.url)),
        }),
      },
    ),
  90_000,
);
