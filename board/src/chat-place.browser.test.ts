import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture";

test("the chat keeps the place a reader scrolled to, and Working now clears with the end of the reply", async () => {
  await withTeam(
    async ({ owner, browser, board, project, post, claude, serverPid }) => {
      await post("/chats/" + project + "/model", {
        model: claude,
        effort: "high",
      });
      const turns = board + "/harness/chats/" + project + "/turns/";
      mkdirSync(turns, { recursive: true });
      const ids = Array.from({ length: 30 }, () => crypto.randomUUID());
      const start = Date.now() - 40000;
      const write = (i: number, answer?: string) =>
        writeFileSync(
          turns + ids[i] + ".json",
          JSON.stringify({
            id: ids[i],
            at: new Date(start + i * 1000).toISOString(),
            by: "Voice workspace agent",
            text: "History " + i,
            model: claude,
            ...(answer ? { answer } : { pid: serverPid }),
          }),
        );
      for (let i = 0; i < 29; i++) write(i, "Reply " + i);
      write(29);
      const page = await browser.newPage();
      page.setDefaultTimeout(12500);
      await page.setViewport({ width: 1920, height: 900 });
      // Without the 5 s refresh of the list of chats, only the chat itself can tell the Overview that the reply ended.
      await page.evaluateOnNewDocument(() => {
        const real = window.setInterval as any;
        (window as any).setInterval = (run: any, ms: number, ...rest: any[]) =>
          ms === 5000 ? 0 : real(run, ms, ...rest);
      });
      await page.goto(owner + "/board/p/team?project=" + project, {
        waitUntil: "domcontentloaded",
      });
      await page.locator(".page-tools:not([open]) > summary").click();
      await page.waitForFunction(() =>
        document.body.innerText.includes("Thinking"),
      );
      await page.select("[data-ps=audience]", "all");
      const shows = (text: string) =>
        page.waitForFunction(
          (t) =>
            document.querySelector("#parallel-log")!.textContent!.includes(t),
          {},
          text,
        );
      await shows("Reply 28");
      await page.waitForSelector("[data-overview=working]", { visible: true });
      // The reader scrolls up 30 ms after a redraw; the next redraw must not go back to the end.
      const scrolled = page.evaluate(
        () =>
          new Promise<number>((done) => {
            const log = document.querySelector("#parallel-log")!;
            const look = () => {
              if (!log.textContent!.includes("first mark"))
                return void requestAnimationFrame(look);
              setTimeout(() => {
                log.scrollTop -= 400;
                done(log.scrollTop);
              }, 30);
            };
            look();
          }),
      );
      await Bun.sleep(100);
      write(3, "Reply 3 first mark");
      const place = await scrolled;
      write(3, "Reply 3 second mark");
      await shows("second mark");
      await Bun.sleep(300);
      const now = await page.$eval("#parallel-log", (log) => log.scrollTop);
      expect(Math.abs(now - place)).toBeLessThan(5);
      write(29, "All done.");
      await shows("All done.");
      await page.waitForFunction(
        () => !document.querySelector("[data-overview=working]"),
      );
    },
  );
}, 60000);
