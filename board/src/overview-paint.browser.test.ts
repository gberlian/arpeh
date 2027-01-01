import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 26 Dec: moving around must be smooth. The Overview once drew before the editing rights arrived and again after,
// which pushed its cards down under the cursor.
test("the Overview draws its cards in place once, and still shows them when the workspace data fails or never comes", async () => {
  await withTeam(async ({ owner, browser, project, post }: any) => {
    const id = crypto.randomUUID();
    await post("/projects/" + project + "/tasks", {
      id,
      text: "Opening hours are on the site",
    });
    await Bun.sleep(1200);
    await post("/projects/" + project + "/tasks/" + id, {
      script: "echo hours found",
    });
    for (const way of ["late", "fails", "never"]) {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page.setViewport({ width: 1600, height: 900 });
      await page.evaluateOnNewDocument(() => {
        try {
          localStorage.setItem("apetown-pane:team", "board");
        } catch {}
        const w = window as any;
        w.tops = [];
        setInterval(() => {
          const card = document.querySelector(".board-task-card");
          if (!card?.getClientRects().length) return;
          const top = Math.round(card.getBoundingClientRect().top);
          if (w.tops.at(-1) !== top) w.tops.push(top);
        }, 4);
      });
      await page.setRequestInterception(true);
      page.on("request", (r: any) => {
        if (new URL(r.url()).pathname !== "/api/board/project/team")
          return void r.continue();
        if (way === "fails") return void r.abort();
        if (way === "late")
          setTimeout(() => void r.continue().catch(() => {}), 700);
      });
      await page.goto(owner + "/board/p/team?project=" + project, {
        waitUntil: "domcontentloaded",
      });
      await page.locator(".page-tools:not([open]) > summary").click();
      await page.waitForSelector(".board-task-card", { visible: true });
      await Bun.sleep(1500);
      const tops = await page.evaluate(() => (window as any).tops);
      console.log(
        "workspace data " + way + ": card drawn at " + tops.join(", then "),
      );
      expect(tops).toHaveLength(1);
      expect(!!(await page.$(".task-add textarea"))).toBe(way === "late");
      await page.close();
    }
  });
}, 60_000);
