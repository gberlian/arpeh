// Owner 27 Dec: one private conversation above all workspaces, opened from the top of the tree. The AI account is a fixture.
import { agentFrame } from "./personal-agent-fixture.ts";
import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

test("the personal agent opens over the page, keeps its own words and is another one for every person", async () => {
  await withTeam(
    async ({
      owner,
      origin,
      browser,
      project,
      post,
      claude,
      ann,
      bob,
      loginAs,
      dir,
    }) => {
      await post("/chats/" + project + "/model", {
        model: claude,
        effort: "high",
      });
      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      await page.setViewport({ width: 900, height: 900 });
      // Too narrow for a window in the corner: the conversation takes the place of the page, and the tree is a drawer.
      const inTree = async (row: string) => {
        await page.click("#pick-btn");
        await page.locator(row).click();
      };
      await page.goto(owner + "/board/p/team?project=" + project);
      // Typed only once the project's own chat is open; before that the box takes no words.
      await page.click("#pick-btn");
      await page.waitForSelector("[data-tree-personal]", { visible: true });
      await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      // The project's page has no message box of its own.
      expect(
        await page.$eval("#chat-compose", (e) => e.getClientRects().length),
      ).toBe(0);
      const address = page.url(),
        words = () =>
          page.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value),
        titled = (title: string, same: boolean) =>
          page.waitForFunction(
            (t, s) =>
              (document.querySelector(".chat-title")?.textContent === t) === s,
            {},
            title,
            same,
          );
      await page.waitForSelector("[data-tree-personal]", { visible: true });
      await page.waitForSelector(".tree-find", { visible: true });
      expect(
        await page.evaluate(() => {
          const top = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect().top;
          return top("[data-tree-personal]") < top(".tree-find");
        }),
      ).toBe(true);
      // The drawer slides in: the button is pressed once it stands still.
      await page.locator("[data-tree-personal]").click();
      await titled("Personal agent", true);
      expect(await words()).toBe("");
      expect(page.url()).toBe(address + "&personal=1");
      await page.click("[data-personal-view=text]");
      await page.waitForSelector("#parallel-model:not(:disabled)");
      // The ChatGPT account of the test board cannot answer; its Claude account can.
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().endsWith("/model") && r.request().method() === "POST",
        ),
        page.select("#parallel-model", claude),
      ]);
      await page.waitForSelector("#parallel-model:not(:disabled)");
      await page.type("#chat-text", "how is it going?");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        document.querySelector(".chat")!.textContent!.includes("answered by"),
      );
      await page.type("#chat-text", "for the personal agent");
      await inTree("[data-tree-personal]");
      await titled("Personal agent", false);
      // Words for the personal agent stay with it.
      expect(await words()).toBe("");
      await inTree('a[data-tree="team"]');
      await Bun.sleep(600);
      await inTree("[data-tree-personal]");
      await titled("Personal agent", true);
      await page.waitForFunction(() =>
        document
          .querySelector(".chat")!
          .textContent!.includes("how is it going?"),
      );
      expect(await words()).toBe("for the personal agent");
      // Sent from the workspace page it stays in this conversation.
      await page.focus("#chat-text");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        document
          .querySelector(".chat")!
          .textContent!.includes("for the personal agent"),
      );
      await titled("Personal agent", true);
      if (process.env.PERSONAL_SHOT)
        await page.screenshot({
          path: process.env.PERSONAL_SHOT as `${string}.png`,
        });
      expect((await fetch(owner + "/api/rays/owner/chats")).status).toBe(404);
      expect(
        (await fetch(owner + "/api/personal", { method: "POST" })).status,
      ).toBe(403);

      // Every request the test AI got that holds these words; the board also sends it short sign-in checks.
      const prompts = (words: string) =>
          readdirSync(path.join(dir, "home"))
            .filter((name) => /^fixture-prompt-[0-9]+$/.test(name))
            .map((name) => readFileSync(path.join(dir, "home", name), "utf8"))
            .filter((text) => text.includes(words)),
        kept = path.join(dir, "data", "personal"),
        chatsOf = (folder: string) =>
          path.join(kept, folder, ".board", "harness", "chats"),
        chatOf = (folder: string) =>
          readdirSync(chatsOf(folder)).find((name) =>
            /^[a-f0-9-]{36}$/.test(name),
          )!;
      // The pages above all workspaces have the button above Find too; it opens the same conversation.
      for (const [from, width] of [
        ["/board/projects", 1440],
        ["/board/stats", 1440],
        ["/board/sharing", 1440],
        ["/board/projects", 390],
      ] as const) {
        const home = await browser.newPage();
        home.setDefaultTimeout(15000);
        await home.setViewport({ width, height: 900 });
        await home.goto(owner + from);
        const inBar = () =>
          home.$eval("[data-nav-personal]", (e) => e.getClientRects().length);
        await home.waitForSelector("[data-tree-personal]");
        // Where the list is out of sight, the bar has the button, so it is always one press away.
        if (width > 900) {
          expect(await inBar()).toBe(0);
          await home.click("#pick-btn");
        }
        await home.waitForSelector("[data-nav-personal]", { visible: true });
        await home.click("#pick-btn");
        await home.waitForSelector("[data-tree-personal]", { visible: true });
        await Bun.sleep(500);
        if (width > 900) expect(await inBar()).toBe(0);
        const bar = await home.evaluate(() => ({
          left: document
            .querySelector("[data-tree-personal]")!
            .getBoundingClientRect().left,
          aboveFind:
            document
              .querySelector("[data-tree-personal]")!
              .getBoundingClientRect().bottom <=
            document.querySelector(".tree-find")!.getBoundingClientRect().top,
          wide: document.documentElement.scrollWidth - innerWidth,
        }));
        expect(bar.left).toBeGreaterThanOrEqual(0);
        expect(bar.left).toBeLessThan(40);
        expect(bar.aboveFind).toBe(true);
        if (process.env.PERSONAL_SHOT)
          await home.screenshot({
            path: process.env.PERSONAL_SHOT.replace(
              ".png",
              "-" + from.split("/").pop() + "-" + width + ".png",
            ) as `${string}.png`,
          });
        if (from === "/board/projects") expect(bar.wide).toBeLessThanOrEqual(0);
        await Promise.all([
          home.waitForNavigation(),
          home.click("[data-tree-personal]"),
        ]);
        if (width > 900) await home.waitForSelector("#personal-pane iframe");
        for (let i = 0; width > 900 && i < 100 && !agentFrame(home); i++)
          await Bun.sleep(100);
        await (agentFrame(home) ?? home).waitForFunction(
          () =>
            document.querySelector(".chat-title")?.textContent ===
              "Personal agent" &&
            document
              .querySelector(".chat")!
              .textContent!.includes("how is it going?"),
        );
        expect(home.url()).toContain("personal=1");
        await home.close();
      }
      // Home opened in a background tab has its list and the button ready when the person turns to it.
      const behind = await browser.newPage(),
        front = await browser.newPage();
      await front.bringToFront();
      await behind.goto(owner + "/board/projects");
      expect(await behind.evaluate(() => document.hidden)).toBe(true);
      await behind.waitForSelector("[data-tree-personal]", { timeout: 15000 });
      await behind.close();
      await front.close();
      const his = prompts("how is it going?");
      expect(his.length).toBeGreaterThan(0);
      for (const text of his) expect(text).toContain("## hidden");
      const ownersChat = chatOf("owner");

      loginAs(ann);
      const hers = await browser.newPage();
      hers.setDefaultTimeout(15000);
      await hers.setViewport({ width: 900, height: 900 });
      await hers.goto(origin + "/board/p/team");
      await hers.click("#pick-btn");
      await hers.waitForSelector("[data-tree-personal]", { visible: true });
      // The list slides in; a click before it has arrived finds nothing.
      await hers.waitForFunction(
        () =>
          document.querySelector("#board-tree")!.getBoundingClientRect().left >=
          0,
      );
      await hers.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await hers.click("[data-tree-personal]");
      await hers.waitForFunction(
        () =>
          document.querySelector(".chat-title")?.textContent ===
          "Personal agent",
      );
      await hers.waitForSelector("#parallel-model:not(:disabled)");
      await Promise.all([
        hers.waitForResponse(
          (r) => r.url().endsWith("/model") && r.request().method() === "POST",
        ),
        hers.select("#parallel-model", claude),
      ]);
      await hers.waitForSelector("#parallel-model:not(:disabled)");
      await hers.click("[data-personal-view=text]");
      await hers.type("#chat-text", "what is new for me?");
      await hers.keyboard.press("Enter");
      await hers.waitForFunction(() =>
        document.querySelector(".chat")!.textContent!.includes("answered by"),
      );
      const shown = await hers.$eval(".chat", (e) => e.textContent!);
      expect(shown).toContain("what is new for me?");
      expect(shown).not.toContain("how is it going?");
      const asked = prompts("what is new for me?");
      expect(asked.length).toBeGreaterThan(0);
      for (const text of asked) {
        expect(text).toContain("## team");
        for (const closed of ["## hidden", "how is it going?"])
          expect(text).not.toContain(closed);
      }
      if (process.env.PERSONAL_SHOT)
        await hers.screenshot({
          path: process.env.PERSONAL_SHOT.replace(
            ".png",
            "-teammate.png",
          ) as `${string}.png`,
        });
      // Hidden folders hold the board's own records, not a person's conversation.
      const herFolder = readdirSync(kept).find(
          (name) => name !== "owner" && !name.startsWith("."),
        )!,
        hersChat = chatOf(herFolder),
        turns = path.join(chatsOf(herFolder), hersChat, "turns"),
        turn = JSON.parse(
          readFileSync(
            path.join(
              turns,
              readdirSync(turns).find((name) =>
                /^[a-f0-9-]{36}[.]json$/.test(name),
              )!,
            ),
            "utf8",
          ),
        );
      expect(turn.by).toBe("Ann");
      expect(turn.ownerAccess).toBeUndefined();
      const status = (address: string) =>
        hers.evaluate(async (url) => (await fetch(url)).status, address);
      expect(await status("/api/personal/chats/" + hersChat)).toBe(200);
      expect(await status("/api/personal/chats/" + ownersChat)).toBe(404);
      expect(await status("/api/rays/" + herFolder + "/chats")).toBe(403);
      await hers.goto(origin + "/board/personal");
      await hers.waitForFunction(
        () =>
          document.querySelector(".chat-title")?.textContent ===
          "Personal agent",
      );
      expect(new URL(hers.url()).pathname).toBe("/board/p/team");
      // Nothing on her Home page names a workspace she cannot open.
      expect(
        await hers.evaluate(
          async () => await (await fetch("/board/projects")).text(),
        ),
      ).not.toContain("/board/w/hidden");
      loginAs(bob);
      expect(await status("/api/personal/chats/" + hersChat)).toBe(404);
    },
    {
      prepare: (dir) => {
        const hidden = path.join(dir, "workspaces", "hidden");
        mkdirSync(path.join(hidden, ".board"), { recursive: true });
        writeFileSync(path.join(hidden, "GOALS.md"), "# Hidden");
        return {};
      },
    },
  );
}, 120_000);
