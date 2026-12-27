// Owner 27 Dec: one private conversation above all workspaces, opened from the top of the tree. The AI account is a fixture.
import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

test("the personal agent opens beside the page, keeps its own words and stays closed to teammates", async () => {
  await withTeam(
    async ({ owner, origin, browser, project, post, claude, ann, loginAs }) => {
      await post("/chats/" + project + "/model", {
        model: claude,
        effort: "high",
      });
      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(owner + "/board/p/team?project=" + project);
      // Typed only once the project's own chat is open; before that the box takes no words.
      await page.waitForSelector("[data-tree-personal]", { visible: true });
      await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
      await page.type("#chat-text", "for the project");
      expect(
        await page.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value),
      ).toBe("for the project");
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
      await page.click("[data-tree-personal]");
      await titled("Personal agent", true);
      expect(await words()).toBe("");
      expect(page.url()).toBe(address);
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
      await page.click("[data-tree-personal]");
      await titled("Personal agent", false);
      expect(await words()).toBe("for the project");
      await page.click('a[data-tree="team"]');
      await Bun.sleep(600);
      await page.click("[data-tree-personal]");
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

      loginAs(ann);
      const hers = await browser.newPage();
      await hers.setViewport({ width: 1440, height: 900 });
      await hers.goto(origin + "/board/p/team");
      await hers.waitForSelector('a[data-tree="team"]', { visible: true });
      await Bun.sleep(800);
      expect(await hers.$("[data-tree-personal]")).toBeNull();
      const refused = await hers.evaluate(async () => {
        const { token } = await (
          await fetch("/api/board/page-token", { method: "POST" })
        ).json();
        const headers = {
          "x-decision-token": token,
          "content-type": "application/json",
        };
        return Promise.all(
          [
            fetch("/api/personal", { method: "POST", headers, body: "{}" }),
            fetch("/api/personal/chats"),
          ].map(async (r) => (await r).status),
        );
      });
      for (const status of refused) expect([403, 404]).toContain(status);
    },
  );
}, 120_000);
