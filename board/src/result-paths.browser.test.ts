import { test, expect } from "bun:test";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { addBoardTask } from "./board-tasks.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("renaming a project and a branch moves their pages and keeps bookmarks and the selected page", async () => {
  await withTeam(async ({ dir, owner, project, browser, post }) => {
    const card = crypto.randomUUID(),
      tasks = "/projects/" + project + "/tasks",
      ws = dir + "/workspaces/team/";
    addBoardTask(dir + "/workspaces", "team", project, {
      id: card,
      name: "Door bell",
      text: "A visitor rings the bell",
    });
    const old = "results/demo/branches/door-bell/",
      next = "results/front-desk/branches/entry-bell/";
    mkdirSync(ws + old, { recursive: true });
    const code = 'document.getElementById("app").textContent="Ringing";';
    writeFileSync(ws + old + "index.tsx", code);
    writeFileSync(ws + old + "sound.txt", "chime");
    const page = await browser.newPage(),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.setDefaultTimeout(10000);
    const home = owner + "/board/p/team?project=",
      bookmark = home + "demo&card=door-bell",
      address = home + "front-desk&card=entry-bell";
    const shown = async (url: string) =>
      page.waitForFunction(
        (u) =>
          location.href === u &&
          document
            .querySelector<HTMLIFrameElement>(".branch-artifact iframe")
            ?.contentDocument?.body?.innerText.includes("Ringing"),
        {},
        url,
      );
    await page.goto(bookmark);
    await shown(bookmark);
    expect(
      (await post("/projects/" + project + "/edit", { title: "Front Desk" }))
        .ok,
    ).toBe(true);
    const rename = await post(tasks + "/" + card, { name: "Entry bell" });
    if (!rename.ok) throw Error(await rename.text());
    await shown(address);
    expect(existsSync(ws + "results/demo")).toBe(false);
    expect(existsSync(ws + "results/front-desk/branches/door-bell")).toBe(
      false,
    );
    expect(readFileSync(ws + next + "index.tsx", "utf8")).toBe(code);
    expect(readFileSync(ws + next + "sound.txt", "utf8")).toBe("chime");
    for (const link of [bookmark, home + project + "&card=" + card, address]) {
      await page.goto(link);
      await shown(address);
      expect(
        await page.$eval(
          "[data-open-artifact-page]",
          (e) => (e as HTMLAnchorElement).href,
        ),
      ).toBe(address + "&pane=artifact");
      await page.waitForFunction(
        () =>
          document.body.innerText.includes("Entry bell") &&
          document.body.innerText.includes("Front Desk"),
      );
    }
    await page.goto(home + "front-desk");
    await page.waitForSelector(
      `a[href="/board/p/team?project=front-desk&card=entry-bell"]`,
    );
    await page.evaluate(() =>
      document
        .querySelector<HTMLAnchorElement>(
          'a[href="/board/p/team?project=front-desk&card=entry-bell"]',
        )!
        .click(),
    );
    await shown(address);
    await page.goBack();
    await page.waitForFunction(
      (u) => location.href === u,
      {},
      home + "front-desk",
    );
    expect(errors).toEqual([]);
    await page.close();
  });
}, 45000);
