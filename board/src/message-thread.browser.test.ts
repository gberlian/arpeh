import { test, expect } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { messageBox } from "./personal-agent-fixture.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("the personal agent continues the selected project message, not the last turn", async () => {
  await withTeam(
    async ({ owner, board, browser, project, post, claude, dir }) => {
      const card = crypto.randomUUID();
      await post(`/projects/${project}/tasks`, {
        id: card,
        text: "Choose paint",
        name: "Colours",
      });
      const { id: chat } = await (
        await post(`/projects/${project}/topics`, { card })
      ).json();
      expect(
        (await post(`/chats/${chat}/model`, { model: claude, effort: "high" }))
          .ok,
      ).toBe(true);
      const old = crypto.randomUUID(),
        next = crypto.randomUUID();
      const add = async (id: string, text: string) => {
        expect((await post(`/chats/${chat}`, { id, text })).ok).toBe(true);
        for (let i = 0; i < 120; i++) {
          const file = `${board}/harness/chats/${chat}/turns/${id}.json`;
          const turn = JSON.parse(readFileSync(file, "utf8"));
          if (turn.error) throw Error(turn.error);
          if (turn.answer) return;
          await Bun.sleep(125);
        }
        throw Error("No initial reply");
      };
      await add(old, "Which paint for the door?");
      await add(next, "Choose a curtain instead.");
      const p = await browser.newPage(),
        errors: string[] = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      p.setDefaultTimeout(16000);
      await p.setViewport({ width: 1440, height: 900 });
      const home = owner + `/board/p/team?project=${project}&card=${card}`;
      const shot = async (name: string) => {
        if (process.env.SHOT_DIR)
          await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
      };
      await p.goto(home + "#turn-" + old);
      let a = await messageBox(p);
      const row = `a[data-tree="team/${project}/${old}"]`;
      try {
        await p.waitForSelector(".tree-level-2 a");
        expect(await p.$(row)).toBeNull();
        await p.waitForSelector("#turn-" + old, { visible: true });
        expect(await p.$("#turn-" + next)).toBeNull();
        expect(
          await p.$eval("#chat-compose", (e) => e.getClientRects().length),
        ).toBe(0);
        await a.waitForSelector("[data-following]:not([hidden])", {
          visible: true,
        });
        await a.type("#chat-text", "Why that colour?");
        await a.click("#chat-send");
        await p.waitForFunction(() =>
          document
            .querySelector("#parallel-log")
            ?.textContent.includes("It matches the teal trim."),
        );
        const lines = await p.$$eval("#parallel-log .ex", (all) =>
          all.map((e) => ({
            text: e.textContent,
            top: e.getBoundingClientRect().top,
          })),
        );
        expect(lines).toHaveLength(2);
        expect(lines[0]!.text).toContain("Use teal.");
        expect(lines[1]!.text).toContain("Why that colour?");
        expect(lines[1]!.top).toBeGreaterThan(lines[0]!.top);
        const prompt = readdirSync(dir + "/home")
          .filter((f) => f.startsWith("fixture-prompt-"))
          .map((f) => readFileSync(dir + "/home/" + f, "utf8"))
          .find((t) => t.includes("Why that colour?"))!
          .split("# The conversation this message carries on")
          .at(-1)!;
        expect(prompt).toContain("Which paint for the door?");
        expect(prompt).not.toContain("Choose a curtain instead.");
        await shot("continued");
        await a.waitForSelector('#parallel-log a[href*="#turn-"]', {
          visible: true,
        });
        await a.click('#parallel-log a[href*="#turn-"]');
        await p.waitForFunction(
          (old) =>
            location.hash.startsWith("#turn-") && !location.hash.endsWith(old),
          {},
          old,
        );
        await p.waitForSelector("#turn-" + old, { visible: true });
        await p.reload();
        a = await messageBox(p);
        await p.waitForSelector(
          "#parallel-log .ex:nth-child(2) .session .msg",
          { visible: true },
        );
        await p.click("[data-message-home]");
        await p.waitForSelector("#turn-" + next + " [data-open-message]", {
          visible: true,
        });
        await a.waitForSelector("[data-following]", { hidden: true });
        // The open window lies over this part of the page; its button puts it away and brings it back.
        await p.click("#personal-open");
        await p.waitForSelector("#personal-pane:not(.open)");
        await p.click("#turn-" + next + " [data-open-message]");
        await p.waitForSelector("[data-message-home]", { visible: true });
        await p.click("#personal-open");
        await p.waitForSelector("#personal-pane.open", { visible: true });
        expect(await p.$("#turn-" + old)).toBeNull();
        await a.type("#chat-text", "Already in progress");
        await p.evaluate((id) => {
          location.hash = "#turn-" + id;
        }, old);
        await p.waitForSelector("#turn-" + old, { visible: true });
        await a.waitForFunction(() =>
          document
            .querySelector("[data-following]")
            ?.textContent?.includes("Personal agent only"),
        );
        expect(
          await a.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value),
        ).toBe("Already in progress");
        await a.$eval("#chat-text", (e) => {
          (e as HTMLTextAreaElement).value = "";
          e.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await p.goBack();
        await p.waitForSelector("#turn-" + next, { visible: true });
        expect(await p.$("#turn-" + old)).toBeNull();
        // Switching the destination must not copy a private message into a shared project.
        await a.waitForSelector("[data-following]:not([hidden])", {
          visible: true,
        });
        await a.click("[data-following] button");
        await a.waitForSelector("#parallel-model:not(:disabled)");
        await Promise.all([
          p.waitForResponse(
            (r) =>
              r.url().endsWith("/model") && r.request().method() === "POST",
          ),
          a.select("#parallel-model", claude),
        ]);
        await a.waitForSelector("#parallel-model:not(:disabled)");
        await a.type("#chat-text", "Separate question");
        const req = p.waitForRequest(
          (r) =>
            r.method() === "POST" &&
            r.url().includes("/api/personal/chats/") &&
            !!r.postData()?.includes("Separate question"),
        );
        await a.click("#chat-send");
        expect(JSON.parse((await req).postData()!).seen.turn).toBeUndefined();
        await a.waitForFunction(() =>
          document
            .querySelector("#parallel-log")!
            .textContent!.includes("Use teal."),
        );
        expect(
          (await (await fetch(owner + "/api/rays/team/chats/" + chat)).json())
            .turns,
        ).toHaveLength(3);
        expect(errors).toEqual([]);
      } catch (e) {
        await shot("failure");
        console.error(
          p.url(),
          errors,
          await a.$eval("#parallel-log", (e) => e.textContent!.slice(-500)),
          await p.$eval("#parallel-log", (e) => e.textContent!.slice(-500)),
        );
        throw e;
      }
    },
    {
      prepare(dir) {
        // Only the model is a stand-in. Its third answer requires the first reply in the new request, not just in history.
        const file = dir + "/bin/claude";
        writeFileSync(
          file,
          readFileSync(file, "utf8")
            .replace(
              'echo \'{"type":"result","is_error":false',
              `if tr '\n' ' ' < "$HOME/fixture-prompt" | grep -q 'The conversation this message carries on.*Use teal.*Why that colour?'; then words='It matches the teal trim.'; elif grep -q 'Choose a curtain instead' "$HOME/fixture-prompt"; then words='Use linen.'; else words='Use teal.'; fi
echo '{"type":"result","is_error":false`,
            )
            .replace("answered by backup", `'"$words"'`),
        );
        return {};
      },
    },
  );
}, 75000);
