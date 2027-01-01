import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";
import { boardStatus } from "./harness/board-status.ts";
import { historySearch } from "./harness/history-search.ts";
import { localCardChat } from "./harness/card-messages.ts";
import { getBoardProject } from "./delivery-projects.ts";
import { findBoardTask } from "./board-tasks.ts";

test("Archive hides a branch and its existing conversation from links, agents and checks until restored", async () => {
  await withTeam(async ({ board, browser, owner, project, post }) => {
    const root = path.dirname(path.dirname(board)),
      ray = "team",
      base = `/projects/${project}`,
      url = `${owner}/board/p/team?project=${project}`,
      id = crypto.randomUUID(),
      other = crypto.randomUUID(),
      name = "Garden light";
    for (const [card, title] of [
      [id, name],
      [other, "Door opens"],
    ] as const)
      expect(
        (
          await post(base + "/tasks", {
            id: card,
            name: title,
            text: title + " works",
          })
        ).ok,
      ).toBeTrue();
    const { id: chat } = await (
      await post(base + "/topics", { card: id })
    ).json();
    const turn = crypto.randomUUID(),
      dir = path.join(board, "harness", "chats", chat, "turns"),
      file = path.join(dir, turn + ".json"),
      at = new Date().toISOString(),
      text = "ArchivedGardenQuestion";
    const heard = { id: turn, at, text };
    writeFileSync(file, JSON.stringify({ ...heard, pid: process.pid }));
    const task = base + "/tasks/" + id;
    expect((await post(task, { archive: true })).status).toBe(409);
    writeFileSync(
      file,
      JSON.stringify({ ...heard, endedAt: at, answer: "Turn on at dusk" }),
    );
    const history = () =>
      historySearch(
        { workspace: path.dirname(board), projectId: project, chatId: project },
        { turn_id: turn },
      );
    expect(history()).toContain(text);
    const page = await browser.newPage(),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.setDefaultTimeout(12000);
    await page.setViewport({ width: 1600, height: 950 });
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
    };
    let agree = false;
    page.on("dialog", (d) => void (agree ? d.accept() : d.dismiss()));
    const menu = ".branch-actions summary",
      archive = "[data-archive-branch]",
      card = `[data-task-id="${id}"]`,
      restore = `[data-card-action="restore"][data-task-ref="${id}"]`;
    const open = async () => {
      await page.goto(url + "&card=" + id);
      await page.waitForSelector(menu, { visible: true });
    };
    await open();
    await page.locator(menu).click();
    await page.waitForSelector(archive, { visible: true });
    const sidebar = (card: string) => `a[data-tree="team/${project}/${card}"]`;
    await page.waitForSelector(sidebar(id), { visible: true });
    await page.waitForSelector(sidebar(other), { visible: true });
    await shot("branch");
    await page.click(archive);
    expect(boardStatus(root, ray, project)).toContain(name);
    agree = true;
    await open();
    await page.locator(menu).click();
    await page.locator(archive).click();
    await page.waitForSelector(restore);
    expect(await page.$(card)).toBeNull();
    expect(new URL(page.url()).searchParams.has("card")).toBeFalse();
    const state = async () =>
      (await (await fetch(owner + "/api/board/tree")).json()).workspaces
        .find((w: any) => w.ray === ray)
        .projects.find((p: any) => p.id === project);
    await page.waitForFunction(
      async (id, chat) => {
        const tree = JSON.stringify(
          await (await fetch("/api/board/tree")).json(),
        );
        return !tree.includes(id) && !tree.includes(chat);
      },
      {},
      id,
      chat,
    );
    expect(JSON.stringify(await state())).toContain(other);
    await page.waitForSelector(sidebar(id), { hidden: true });
    expect(await page.$(sidebar(other))).not.toBeNull();
    expect(boardStatus(root, ray, project)).not.toContain(name);
    expect(history()).not.toContain(text);
    expect(() => findBoardTask(root, ray, project, id)).toThrow();
    await expect(
      localCardChat(root, ray, getBoardProject(root, ray, project), {
        card: name,
      }),
    ).rejects.toThrow("No requirement");
    expect(
      (await post(base + "/topics", { card: id, improve: true })).status,
    ).toBe(404);
    expect(
      (
        await post("/chats/" + chat, {
          id: crypto.randomUUID(),
          text: "Try a stale link",
        })
      ).status,
    ).toBe(404);
    expect((await fetch(owner + "/api/rays/team/chats/" + chat)).status).toBe(
      404,
    );
    expect((await post(task, {})).status).toBe(404);
    await page.goto(url + "&card=" + id);
    await page.waitForSelector(".archived-branches > summary", {
      visible: true,
    });
    expect(await page.$(archive)).toBeNull();
    await page.locator(".archived-branches > summary").click();
    await page.waitForSelector(restore, { visible: true });
    await shot("restore");
    await page.locator(restore).click();
    await page.waitForSelector(card, { visible: true });
    await page.waitForSelector(sidebar(id), { visible: true });
    expect(history()).toContain(text);
    expect((await (await post(base + "/topics", { card: id })).json()).id).toBe(
      chat,
    );
    await page.hover(card);
    await page.locator(card + " .card-menu summary").click();
    await page.locator(card + ' [data-card-action="archive"]').click();
    await page.waitForSelector(restore);
    expect(await page.$(card)).toBeNull();
    expect(errors).toEqual([]);
  });
}, 90000);
