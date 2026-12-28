import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { addBoardTask, boardTask, saveBoardTask } from "./board-tasks.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = process.env.GLANCE_SHOTS;

// Owner 28 Dec: a project with 200 requirements must be understood without reading a flat list.
test("a large project shows its parts with what does not work; a small one keeps its plain list", async () => {
  await withTeam(async ({ owner, browser, dir, project, post }) => {
    const root = dir + "/workspaces",
      ids: string[] = [];
    const add = (i: number) => {
      const task = addBoardTask(root, "team", project, {
        id: crypto.randomUUID(),
        text: "The shop does thing number " + i,
        name: "Thing " + i,
      });
      ids.push(task.id);
      const run = { at: task.at, exit: i === 1 ? 1 : 0, output: "seen" };
      saveBoardTask(root, "team", {
        ...task,
        area: i % 2 ? "Chat" : "Payments",
        ...(i
          ? { script: "echo seen", verdict: run, runs: [run] }
          : { plan: "Pay with a card and see the receipt." }),
      });
    };
    for (let i = 0; i < 12; i++) add(i);
    const page = await browser.newPage(),
      errors: string[] = [];
    page.setDefaultTimeout(9000);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 1440, height: 900 });
    const url = owner + "/board/p/team?project=" + project;
    await page.goto(url);
    await page.waitForSelector(".task-lane.failing .board-task-card");
    expect(await page.$("[data-part]")).toBeNull();
    for (let i = 12; i < 14; i++) add(i);
    await page.goto(url);
    await page.waitForSelector("[data-part]");
    const heads = () =>
      page.$$eval(".part-head", (all) =>
        all.map((e) => [...e.children].map((c) => c.textContent)),
      );
    expect(await heads()).toEqual([
      ["Chat", "6 of 7 work", "Does not work: Thing 1"],
      ["Payments", "6 of 7 work", "Not built yet: Thing 0"],
    ]);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: shots + "/parts-wide.png" });
    }
    await page.click("[data-part=Payments] .part-head");
    await page.waitForSelector("[data-part=Payments] .part-card");
    expect(
      await page.$$eval(".part-card", (all) => [
        all.length,
        all[0]!.textContent,
        all[0]!.querySelector(".tree-lane")!.getAttribute("aria-label"),
      ]),
    ).toEqual([7, "Thing 0", "Not built yet"]);
    await page.click(".state-words summary");
    if (shots) await page.screenshot({ path: shots + "/parts-open.png" });
    // A person corrects the part and the explanation.
    await post("/projects/" + project + "/tasks/" + ids[2], { area: "chat" });
    await post("/projects/" + project + "/tasks/" + ids[2], {
      proves: "Opens the shop and pays.",
    });
    const saved = boardTask(root, "team", project, ids[2]!);
    expect([saved.area, saved.proves]).toEqual([
      "Chat",
      "Opens the shop and pays.",
    ]);
    expect(errors).toEqual([]);
  });
}, 90000);
