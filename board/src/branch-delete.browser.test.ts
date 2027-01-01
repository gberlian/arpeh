/** Owner 31 Dec: branches have a delete button. */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

test("a branch is deleted with the button on its page or in its menu, after a question and never while its agent works", async () => {
  await withTeam(async ({ board, owner, browser, project, claude, post }) => {
    const door = crypto.randomUUID(),
      oven = crypto.randomUUID(),
      sign = crypto.randomUUID(),
      errors: string[] = [],
      asked: string[] = [];
    await post("/chats/" + project + "/model", {
      model: claude,
      effort: "high",
    });
    for (const [id, name, text] of [
      [door, "Door opens", "The door opens for every guest"],
      [oven, "Oven heat", "The oven reaches 200 degrees"],
      [sign, "Shop sign", "The sign is lit at night"],
    ])
      await post("/projects/" + project + "/tasks", { id, name, text });
    let answer = false;
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("dialog", (dialog) => {
      asked.push(dialog.message());
      void (answer ? dialog.accept() : dialog.dismiss());
    });
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR + "/" + name + ".png") as `${string}.png`,
        });
    };
    const listed = () =>
      page.$$eval(".board-task-card", (rows) =>
        rows.map((row) => (row as HTMLElement).dataset.taskId!).sort(),
      );
    const gone = (id: string) =>
      page.waitForFunction(
        (id) =>
          !!document.querySelector(".board-task-card") &&
          !document.querySelector(`[data-task-id="${id}"]`),
        {},
        id,
      );
    const list = async () => {
      await page.goto(owner + "/board/p/team?project=" + project);
      await page.waitForSelector(".project-lists > summary", { visible: true });
      if (!(await page.$(".project-lists[open]")))
        await page.click(".project-lists > summary");
      await page.waitForSelector(".board-task-card", { visible: true });
    };
    const actions = ".branch-actions .row-menu > summary";
    const remove = async () => {
      await page.locator(actions).click();
      await page.locator("[data-delete-branch]").click();
    };
    await page.setViewport({ width: 1600, height: 950 });
    const open = async (id: string) => {
      await page.goto(
        owner + "/board/p/team?project=" + project + "&card=" + id,
      );
      await page.waitForSelector(actions, { visible: true });
    };

    // Saying no keeps the branch.
    await open(door);
    await shot("delete-page");
    await remove();
    expect(asked.at(-1)).toContain("Door opens");
    await list();
    expect(await listed()).toEqual([door, oven, sign].sort());

    // While its agent works the branch stays, and the page says why.
    await open(door);
    await page.waitForSelector("#chat-text", { visible: true });
    await page.type("#chat-text", "Which hinge?");
    await page.waitForSelector("#chat-send:not(:disabled)");
    await page.click("#chat-send");
    await page.waitForFunction(
      () =>
        document
          .querySelector("#parallel-log")!
          .textContent!.includes("answered by"),
      { timeout: 30000 },
    );
    await page.waitForSelector("#stop-turn", { hidden: true });
    const chats = path.join(board, "harness/chats"),
      chat = readdirSync(chats)
        .filter((id) => !id.startsWith("."))
        .find(
          (id) =>
            JSON.parse(readFileSync(path.join(chats, id, "chat.json"), "utf8"))
              .topic?.card === door,
        )!,
      turn = crypto.randomUUID(),
      at = new Date().toISOString(),
      file = path.join(chats, chat, "turns", turn + ".json"),
      running = { id: turn, at, pid: process.pid, text: "Oil the hinge" };
    writeFileSync(file, JSON.stringify(running));
    answer = true;
    await remove();
    await page.waitForFunction(() =>
      document
        .querySelector(".task-error-line")
        ?.textContent?.includes("still working"),
    );
    await shot("delete-refused");

    // Once it has replied, Delete removes the branch and the project's list is shown.
    writeFileSync(
      file,
      JSON.stringify({ ...running, endedAt: at, answer: "Oiled" }),
    );
    await open(door);
    await remove();
    await gone(door);
    expect(new URL(page.url()).searchParams.get("card")).toBeNull();
    expect(await listed()).toEqual([oven, sign].sort());
    await shot("delete-done");

    // The same from the menu in the list, and it stays gone after a reload.
    await page.waitForSelector(".project-lists > summary", { visible: true });
    if (!(await page.$(".project-lists[open]")))
      await page.click(".project-lists > summary");
    const menu = `[data-task-id="${oven}"] .card-menu`;
    await page.hover(`[data-task-id="${oven}"]`);
    await page.click(menu + " > summary");
    await page.locator(menu + ' [data-card-action="delete"]').click();
    await gone(oven);
    expect(asked.at(-1)).toContain("Oven heat");
    await list();
    expect(await listed()).toEqual([sign]);
    expect(errors).toEqual([]);
  });
}, 180000);
